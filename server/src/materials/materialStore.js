// Private study sources of one room: uploads, extracted questions and draft sets. Everything is in
// memory, belongs to the host, and disappears when it is deleted, cleared or the room ends.
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import { buildStarter, LANGUAGES, LEVELS, RoomError } from '@codestudy/shared';
import { asksToDebug, createConceptExtractor, intentionalDefect, solutionStart } from './conceptExtractor.js';
import { EXTENSIONS, ParseError } from './materialParser.js';
import { promptKey } from './problemValidator.js';

const ROOM_BYTES = 64 * 1024 * 1024;
const TOTAL_BYTES = 512 * 1024 * 1024;
const PACKS_PER_ROOM = 60;

const NOTE = {
  solution: 'Possible solution in the text. Remove it before sharing.',
  key: 'This comes from an answer key, so it is excluded.',
  heading: 'This looks like a title or general instructions, so it is excluded.',
  debugging: 'This may be a debugging exercise. Its defects were kept, because they may be intentional.',
  colon: 'A Python block is missing a colon.',
  broken: 'A Python block does not parse. Compare it with the page.',
  edited: 'You edited this text, so it has no automatic checks.',
  unchecked: 'This question has no automatic checks. Learners see their output only.',
  write: 'Write this question to complete the set.',
  duplicate: 'This repeats another question in the set.',
};
const DELETED = 'That source was deleted.';

const hidden = /[\p{Cc}\p{Cf}]/gu;
const cleanFileName = (name) => path.basename(name.replaceAll('\\', '/')).replace(hidden, '').trim().slice(0, 120) || 'Pasted text.txt';
const lines = (text) => text.split('\n').map((l) => l.trim()).filter(Boolean);

export function createMaterialStore({
  content, retriever, parser, generator, validator, uploadsEnabled = true, limits, maxRoomBytes = ROOM_BYTES, maxTotalBytes = TOTAL_BYTES, logger = { warn() {}, error() {} },
}) {
  const concepts = createConceptExtractor(retriever);
  const rooms = new Map(); // roomId -> { materials, packs, aiUsed, aiBusy }
  let totalBytes = 0;

  const roomOf = (roomId) => rooms.get(roomId) ?? { materials: new Map(), packs: new Map(), aiUsed: 0, aiBusy: false };
  function openRoom(roomId) {
    if (!rooms.has(roomId)) rooms.set(roomId, roomOf(roomId));
    return rooms.get(roomId);
  }
  const bytesIn = (room) => [...room.materials.values()].reduce((sum, m) => sum + m.size, 0);
  function materialOf(room, id) {
    const material = room.materials.get(id);
    if (!material) throw new RoomError('NOT_FOUND');
    return material;
  }
  function itemOf(room, id) {
    for (const material of room.materials.values()) {
      const item = material.items.find((i) => i.id === id);
      if (item) return { material, item };
    }
    throw new RoomError('NOT_FOUND');
  }
  function packOf(room, id) {
    const pack = room.packs.get(id);
    if (!pack) throw new RoomError('NOT_FOUND');
    return pack;
  }

  /* ------------------------------------------------------------------ items */

  /** Everything read from the document. It replaces an earlier reading of the same question. */
  function reading(raw, extension) {
    const text = raw.text;
    const flags = [...(raw.answers ? [NOTE.key] : []), ...(raw.heading ? [NOTE.heading] : []), ...raw.notes];
    const start = solutionStart(text);
    const before = start > 0 ? text.slice(0, start).trimEnd() : '';
    const keepDefects = intentionalDefect(text);
    let suggestion = null;
    if (before.trim().length >= 10) suggestion = { text: before, reason: 'This version leaves out the possible solution.', origin: 'local' };
    else if (raw.fix && !keepDefects) {
      suggestion = { text: raw.fix, reason: 'This version adds the missing colon, so the Python block parses.', origin: 'local' };
      flags.push(NOTE.colon);
    } else if (raw.broken && !keepDefects) flags.push(NOTE.broken);
    if (asksToDebug(text)) flags.push(NOTE.debugging);
    return {
      startPage: raw.startPage, endPage: raw.endPage, method: raw.method, original: text, working: text, flags: [...new Set(flags)],
      suggestion, decision: 'pending', reviewed: 'no', extension,
    };
  }
  const newItem = (raw, extension) => ({
    id: randomUUID(), ...reading(raw, extension), plain: false, excluded: raw.answers || raw.heading, ...concepts.describe(raw.text, extension),
  });
  /** Renew the suggestions that the host has not changed, after the text changed. */
  function refresh(item, before, after) {
    const [old, fresh] = [before, after].map((text) => concepts.describe(text, item.extension));
    if (item.restrictions === old.restrictions) item.restrictions = fresh.restrictions;
    item.unitId ??= fresh.unitId;
    item.language ??= fresh.language;
  }

  function reasonsFor(item) {
    if (item.reviewed === 'confirmed') return [];
    const solution = solutionStart(item.working) >= 0 ? [NOTE.solution] : [];
    return item.reviewed === 'edited' ? solution : [...solution, ...item.flags];
  }
  function statusOf(item) {
    if (!item.working.trim()) return 'unavailable';
    return reasonsFor(item).length ? 'needs-review' : 'ready';
  }
  const itemView = (material, item) => ({
    id: item.id, materialId: material.id, status: statusOf(item), reasons: reasonsFor(item), startPage: item.startPage, endPage: item.endPage,
    method: item.method, original: item.original, working: item.working, suggestion: item.suggestion && { ...item.suggestion }, decision: item.decision,
    excluded: item.excluded, restrictions: item.restrictions, unitId: item.unitId, level: item.level, language: item.language,
  });
  const materialView = (m) => ({
    id: m.id, name: m.name, bytes: m.bytes.length, status: m.status, error: m.error,
    pages: m.pages.map((p) => ({ number: p.number, hasImage: Boolean(p.image), warning: p.warning })), items: m.items.map((i) => itemView(m, i)),
  });

  /* --------------------------------------------------------------- documents */

  function readPages(result) {
    return result.pages.map((p) => ({ number: p.number, text: p.text, warning: p.notes.join(' '), image: p.image ? Buffer.from(p.image, 'base64') : null }));
  }
  function setSize(material, size) {
    totalBytes += size - material.size;
    material.size = size;
  }

  function startReading(room, material) {
    material.status = 'queued';
    material.error = null;
    const { signal } = material.stop;
    parser.parse({ extension: material.extension, bytes: material.bytes }, { signal, onStart: () => { material.status = 'reading'; } }).then((result) => {
      // A deleted source leaves nothing behind, even when its result was already on the way.
      if (signal.aborted) return;
      material.pages = readPages(result);
      material.items = result.items.map((raw) => newItem(raw, material.extension));
      setSize(material, material.bytes.length + material.pages.reduce((sum, p) => sum + (p.image?.length ?? 0) + p.text.length * 4, 0));
      material.status = 'done';
    }).catch((error) => {
      if (signal.aborted) return;
      material.status = 'failed';
      material.error = error instanceof ParseError || error instanceof RoomError ? error.message : 'This file could not be read.';
      if (!(error instanceof ParseError || error instanceof RoomError)) logger.error('material.read', error);
    });
  }

  function discard(room, material) {
    material.stop.abort(new RoomError('NOT_FOUND', DELETED));
    setSize(material, 0);
    room.materials.delete(material.id);
    for (const pack of [...room.packs.values()]) if (pack.materialId === material.id) room.packs.delete(pack.id);
  }

  /* ----------------------------------------------------------------- AI use */

  /** Run one external request at a time per room, within its budget, and drop late results. */
  async function withAi(room, material, work) {
    if (room.aiBusy) throw new RoomError('RATE_LIMITED', 'Another AI request is still running in this room.');
    if (room.aiUsed >= limits.aiRequestsPerRoom) throw new RoomError('RATE_LIMITED', 'This room has used all of its AI requests.');
    room.aiBusy = true;
    room.aiUsed += 1;
    const { signal } = material.stop;
    try {
      const result = await work(signal);
      signal.throwIfAborted();
      return result;
    } finally { room.aiBusy = false; }
  }
  function requireAi(consent, available) {
    if (!consent) throw new RoomError('CONSENT_REQUIRED');
    if (!available) throw new RoomError('AI_UNAVAILABLE');
  }
  const canGenerate = () => generator.configured && validator.available;
  const pageImage = (material, item) => material.pages.find((p) => p.number === item.startPage)?.image?.toString('base64') ?? null;

  /** Checked questions by level, each { exercise } or { note }. */
  async function generateLevels(room, material, item, { unit, levels, language, text, restrictions, avoid }) {
    return withAi(room, material, async (signal) => {
      const languages = item.language ? [item.language] : LANGUAGES.filter((l) => l === language || validator.languages.includes(l));
      const pages = material.pages.filter((p) => p.number >= item.startPage && p.number <= item.endPage);
      const made = await generator.generate({
        text, restrictions, language, languages, levels, avoid, image: pageImage(material, item), signal,
        knowledge: {
          concept: unit.concept,
          invariants: retriever.invariants(text, { unitId: unit.id }).map((i) => i.statement).concat(unit.invariants.map((i) => i.statement)).filter((s, i, all) => all.indexOf(s) === i).slice(0, 4),
          passages: retriever.passages(text, pages).map(({ page, text: passage }) => ({ page, text: passage.slice(0, 1500) })),
        },
      });
      const out = {};
      const taken = [...avoid];
      // One level at a time, so two levels cannot both keep the same question.
      for (const level of levels) {
        if (!made[level].candidate) { out[level] = made[level]; continue; }
        const checked = await validator.validate(made[level].candidate, { unit, level, language, languages, restrictions, avoid: taken, signal });
        out[level] = checked.ok ? { exercise: checked.exercise } : { note: `This question did not pass its checks. ${checked.note}` };
        if (checked.ok) taken.push(checked.exercise.public.prompt);
      }
      return out;
    });
  }

  /* -------------------------------------------------------------------- sets */

  const variantFrom = (level, exercise) => ({
    level, title: exercise.public.title, prompt: exercise.public.prompt, hint: exercise.hints.hint,
    base: { prompt: exercise.public.prompt, provenance: exercise.public.provenance, exercise }, own: false, failure: null, languages: Object.keys(exercise.public.languages),
  });
  const emptyVariant = (level, unit, failure = null) => ({
    level, title: `${unit.title}, ${level}`, prompt: '', hint: '', base: null, own: false, failure, languages: [...LANGUAGES],
  });
  /** The host's own approved question. Its provenance says whether its text was changed. */
  const originalVariant = (level, unit, item) => ({
    level, title: `${unit.title}, ${level}`, prompt: item.working.trim(), hint: '', own: true, failure: null, languages: item.language ? [item.language] : [...LANGUAGES],
    base: { prompt: item.working.trim(), provenance: item.working.trim() === item.original.trim() ? 'preserved' : 'corrected', exercise: null },
  });

  const unchanged = (v) => v.base !== null && v.prompt === v.base.prompt;
  const verified = (v) => unchanged(v) && v.base.exercise !== null;

  function variantViews(pack) {
    const seen = new Set();
    return pack.variants.map((v) => {
      const key = promptKey(v.prompt);
      let status = 'ready';
      let note = verified(v) ? '' : NOTE.unchecked;
      if (!v.prompt.trim()) {
        status = v.failure ? 'unavailable' : 'needs-review';
        note = v.failure ?? NOTE.write;
      } else if (!unchanged(v) && solutionStart(v.prompt) >= 0) [status, note] = ['needs-review', NOTE.solution];
      else if (seen.has(key)) [status, note] = ['needs-review', NOTE.duplicate];
      else if (!unchanged(v) && v.base?.exercise) note = NOTE.edited;
      if (v.prompt.trim()) seen.add(key);
      return {
        level: v.level, title: v.title, prompt: v.prompt, hint: v.hint, checks: verified(v) ? 'verified' : 'none', status, note,
        provenance: unchanged(v) ? v.base.provenance : v.own ? 'corrected' : 'host-reviewed',
      };
    });
  }
  // One list for the whole set, so a learner keeps the same language at every level.
  const packLanguages = (pack) => LANGUAGES.filter((l) => pack.variants.every((v) => v.languages.includes(l)));
  function packView(pack) {
    const variants = variantViews(pack);
    const languages = packLanguages(pack);
    return {
      id: pack.id, title: pack.title, unitId: pack.unitId, kind: pack.kind, restrictions: pack.restrictions, itemId: pack.itemId, variants, changeNote: pack.changeNote,
      languages, publishable: languages.length > 0 && variants.every((v) => v.status === 'ready'),
    };
  }

  function exerciseFor(pack, variant, view, languages) {
    const unit = content.unit(pack.unitId);
    const rules = lines(pack.restrictions);
    const pick = (record) => Object.fromEntries(languages.map((l) => [l, record[l]]));
    if (verified(variant)) {
      const { exercise } = variant.base;
      return {
        ...exercise,
        public: {
          ...exercise.public, restrictions: [...new Set([...exercise.public.restrictions, ...rules])],
          languages: pick(exercise.public.languages), starters: pick(exercise.public.starters),
        },
        hints: { ...exercise.hints, hint: variant.hint },
      };
    }
    const support = content.exercise(pack.unitId, variant.level).public.languages;
    return {
      public: {
        id: 'custom', version: 1, unitId: unit.id, unitTitle: unit.title, course: unit.course, level: variant.level, title: variant.title, prompt: variant.prompt.trim(),
        inputDescription: '', outputDescription: '', examples: [], restrictions: rules, provenance: view.provenance, checks: 'none',
        languages: pick(support), starters: Object.fromEntries(languages.map((l) => [l, buildStarter(l, [])])),
      },
      unit, checks: 'none', cases: [], commonBugs: [], hints: { hint: variant.hint, concept: '', repair: '' },
      source: { label: pack.title, ...(variant.own ? { page: pack.page } : {}) },
    };
  }

  /* ------------------------------------------------------------------ public */

  return {
    view(roomId) {
      const room = roomOf(roomId);
      return { materials: [...room.materials.values()].map(materialView), packs: [...room.packs.values()].map(packView) };
    },

    /** Refuse an upload before its body is read. */
    checkUpload(roomId, name) {
      if (!uploadsEnabled) throw new RoomError('UPLOADS_DISABLED');
      const room = roomOf(roomId);
      if (!EXTENSIONS.has(path.extname(cleanFileName(name)).toLowerCase())) throw new RoomError('MATERIAL_REJECTED', 'This file type is not supported.');
      if (room.materials.size >= limits.materialsPerRoom) throw new RoomError('RATE_LIMITED', 'This room holds as many sources as it can. Delete one first.');
      if (bytesIn(room) >= maxRoomBytes || totalBytes >= maxTotalBytes) throw new RoomError('PAYLOAD_TOO_LARGE', 'There is no space left for sources. Delete one first.');
    },
    upload(roomId, name, bytes) {
      this.checkUpload(roomId, name);
      if (!bytes.length) throw new RoomError('MATERIAL_REJECTED', 'This file is empty.');
      const room = openRoom(roomId);
      const clean = cleanFileName(name);
      const material = {
        id: randomUUID(), name: clean, extension: path.extname(clean).toLowerCase(), bytes, size: 0, status: 'queued', error: null, pages: [], items: [], stop: new AbortController(),
      };
      setSize(material, bytes.length);
      room.materials.set(material.id, material);
      const view = materialView(material);
      startReading(room, material);
      return view;
    },
    reparse(roomId, id) {
      if (!uploadsEnabled) throw new RoomError('UPLOADS_DISABLED');
      const room = roomOf(roomId);
      const material = materialOf(room, id);
      if (material.status === 'queued' || material.status === 'reading') return materialView(material);
      startReading(room, material);
      return { ...materialView(material), status: 'queued' };
    },
    remove(roomId, id) {
      const room = roomOf(roomId);
      discard(room, materialOf(room, id));
    },
    clear(roomId) {
      const room = roomOf(roomId);
      for (const material of [...room.materials.values()]) discard(room, material);
      room.packs.clear();
    },
    image(roomId, id, number) {
      const image = materialOf(roomOf(roomId), id).pages.find((p) => p.number === number)?.image;
      if (!image) throw new RoomError('NOT_FOUND');
      return image;
    },

    patchItem(roomId, id, patch) {
      const { material, item } = itemOf(roomOf(roomId), id);
      if (patch.unitId !== undefined && !content.unit(patch.unitId)) throw new RoomError('NOT_FOUND', 'That unit does not exist.');
      if (patch.restore) Object.assign(item, { working: item.original, decision: 'pending', reviewed: 'no' });
      if (patch.working !== undefined && patch.working !== item.working) {
        refresh(item, item.working, patch.working);
        // The proposal was made for the earlier text, so it no longer applies.
        Object.assign(item, { working: patch.working, reviewed: 'edited', decision: 'pending', suggestion: null });
      }
      if (patch.decision === 'accepted') {
        if (item.suggestion && item.working !== item.suggestion.text) item.working = item.suggestion.text;
        Object.assign(item, { decision: 'accepted', reviewed: 'confirmed' });
      } else if (patch.decision === 'rejected') {
        if (item.suggestion && item.working === item.suggestion.text) item.working = item.original;
        Object.assign(item, { decision: 'rejected', reviewed: 'confirmed' });
      } else if (patch.decision === 'pending') Object.assign(item, { decision: 'pending', reviewed: item.working === item.original ? 'no' : 'edited' });
      for (const field of ['restrictions', 'unitId', 'level', 'language', 'excluded']) if (patch[field] !== undefined) item[field] = patch[field];
      return itemView(material, item);
    },

    /** Read one question again from its own pages, switching between the two ways of reading a page. */
    async reparseItem(roomId, id) {
      if (!uploadsEnabled) throw new RoomError('UPLOADS_DISABLED');
      const { material, item } = itemOf(roomOf(roomId), id);
      const { signal } = material.stop;
      const plain = !item.plain;
      let result;
      try {
        result = await parser.parse({ extension: material.extension, bytes: material.bytes, first: item.startPage, last: item.endPage, plain }, { signal });
      } catch (error) {
        if (error instanceof ParseError) throw new RoomError('MATERIAL_REJECTED', error.message);
        throw error;
      }
      signal.throwIfAborted();
      // A page can hold several questions, so take the one with the same text or the most words in common.
      const same = result.items.findIndex((raw) => raw.text === item.original);
      const near = retriever.passages(item.original, result.items.map((raw, number) => ({ number, text: raw.text.replace(/\n\s*\n/g, '\n') })), { limit: 1 })[0]?.page;
      const at = same >= 0 ? same : near ?? (item.original.trim() ? -1 : 0);
      if (at < 0) throw new RoomError('MATERIAL_REJECTED', 'This question was not found again on its page. Its text stays as it was.');
      const before = item.original;
      Object.assign(item, reading(result.items[at], material.extension), { plain });
      refresh(item, before, item.original);
      return itemView(material, item);
    },

    async reviewItem(roomId, id, { consent, language }) {
      const room = roomOf(roomId);
      const { material, item } = itemOf(room, id);
      requireAi(consent, generator.configured);
      if (!item.working.trim()) throw new RoomError('REVIEW_REQUIRED', 'Type the question first.');
      const before = item.working;
      const { reason, suggestion } = await withAi(room, material, (signal) => generator.reviewQuestion({ text: before, language: item.language ?? language, image: pageImage(material, item), signal }));
      // Nothing is applied here. The host decides, and a proposal for outdated text is dropped.
      const safe = suggestion && item.working === before && !intentionalDefect(before) ? suggestion : null;
      if (safe) Object.assign(item, { suggestion: { text: safe, reason, origin: 'ai' }, decision: 'pending' });
      item.flags = [...item.flags.filter((f) => !f.startsWith('AI review: ')), `AI review: ${reason}`];
      item.reviewed = 'no';
      return itemView(material, item);
    },

    async preparePack(roomId, itemId, { kind, useAi, consent, language }) {
      const room = roomOf(roomId);
      const { material, item } = itemOf(room, itemId);
      if (item.excluded || statusOf(item) !== 'ready') throw new RoomError('REVIEW_REQUIRED', 'Finish reviewing this question first.');
      const unit = item.unitId && content.unit(item.unitId);
      if (!unit) throw new RoomError('REVIEW_REQUIRED', 'Choose the concept of this question first.');
      if (item.working.trim().length > limits.promptLength) throw new RoomError('REVIEW_REQUIRED', `Shorten this question to ${limits.promptLength.toLocaleString('en')} characters first.`);
      if (room.packs.size >= PACKS_PER_ROOM) throw new RoomError('RATE_LIMITED', 'This room holds as many sets as it can. Clear some sources first.');
      const pack = {
        id: randomUUID(), itemId, materialId: material.id, kind, unitId: unit.id, title: `${unit.title}, custom`, restrictions: item.restrictions, page: item.startPage, changeNote: '', variants: [],
      };
      const curated = (level) => variantFrom(level, content.exercise(unit.id, level));
      if (kind === 'Recreate' && useAi) {
        requireAi(consent, canGenerate());
        const made = await generateLevels(room, material, item, { unit, levels: LEVELS, language: item.language ?? language, text: item.working, restrictions: item.restrictions, avoid: [item.working] });
        pack.variants = LEVELS.map((level) => (made[level].exercise ? variantFrom(level, made[level].exercise) : emptyVariant(level, unit, made[level].note)));
        pack.changeNote = 'All four questions are new and were checked in the sandbox. Read each one before sharing.';
      } else if (kind === 'Recreate') {
        pack.variants = LEVELS.map(curated);
        pack.changeNote = `All four questions come from the ${unit.title} unit. Your own question is not part of the set.`;
      } else {
        const own = originalVariant(item.level, unit, item);
        pack.variants = LEVELS.map((level) => (level === item.level ? own : kind === 'Hybrid' ? curated(level) : emptyVariant(level, unit)));
        pack.changeNote = kind === 'Hybrid'
          ? `Your question is used at ${item.level}. The other three come from the ${unit.title} unit.`
          : `Your question is used at ${item.level}. Write the other three yourself.`;
      }
      room.packs.set(pack.id, pack);
      return packView(pack);
    },

    patchPack(roomId, id, patch) {
      const pack = packOf(roomOf(roomId), id);
      if (patch.title !== undefined) pack.title = patch.title;
      for (const { level, prompt, hint } of patch.variants ?? []) {
        const variant = pack.variants.find((v) => v.level === level);
        // Putting the checked text back brings its checks back too.
        variant.prompt = variant.base && prompt.trim() === variant.base.prompt.trim() ? variant.base.prompt : prompt;
        variant.hint = hint;
      }
      return packView(pack);
    },

    async regenerate(roomId, id, { level, consent, language }) {
      const room = roomOf(roomId);
      const pack = packOf(room, id);
      const at = pack.variants.findIndex((v) => v.level === level);
      if (pack.variants[at].own) throw new RoomError('PAYLOAD_INVALID', 'Your own question is not replaced. Edit it instead.');
      requireAi(consent, canGenerate());
      const { material, item } = itemOf(room, pack.itemId);
      const others = pack.variants.filter((v) => v.prompt.trim()).map((v) => v.prompt);
      const made = await generateLevels(room, material, item, {
        unit: content.unit(pack.unitId), levels: [level], language: item.language ?? language, text: item.working, restrictions: pack.restrictions, avoid: [...new Set([item.working, ...others])],
      });
      // The earlier question stays when no better one passed every check.
      if (!made[level].exercise) throw new RoomError('AI_UNAVAILABLE', made[level].note.slice(0, 300));
      if (room.packs.get(id) !== pack) throw new RoomError('NOT_FOUND');
      pack.variants[at] = variantFrom(level, made[level].exercise);
      return packView(pack);
    },

    /** A copy of an approved set for session.publishSet. Later edits and deletions do not reach it. */
    approvedSet(roomId, packId) {
      const pack = packOf(roomOf(roomId), packId);
      const view = packView(pack);
      if (!view.publishable) throw new RoomError('REVIEW_REQUIRED');
      const variants = Object.fromEntries(pack.variants.map((v, i) => [v.level, {
        status: 'ready', curated: verified(v) && v.base.provenance === 'curated', exercise: structuredClone({ ...exerciseFor(pack, v, view.variants[i], view.languages), unit: null }),
      }]));
      const fingerprint = createHash('sha256').update(JSON.stringify([pack.title, pack.unitId, variants])).digest('hex');
      for (const variant of Object.values(variants)) variant.exercise.unit = content.unit(pack.unitId);
      return { packId, title: pack.title, unitId: pack.unitId, fingerprint, checks: view.variants.every((v) => v.checks === 'verified') ? 'verified' : 'none', variants };
    },

    deleteRoom(roomId) {
      if (!rooms.has(roomId)) return;
      this.clear(roomId);
      rooms.delete(roomId);
    },
    totals: () => ({ rooms: rooms.size, bytes: totalBytes }),
    close() { for (const roomId of [...rooms.keys()]) this.deleteRoom(roomId); },
  };
}
