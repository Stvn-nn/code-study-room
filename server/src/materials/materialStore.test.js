import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { ConfigSchema, LANGUAGES, LEVELS, MaterialItemSchema, MaterialSchema, MaterialsViewSchema, PackSchema, TIMINGS } from '@codestudy/shared';
import { startFakeJudge0 } from '../../../tests/fakes/judge0.mjs';
import { AI_ENV, approval, candidate, scriptedAi } from '../testing/ai.js';
import { units } from '../testing/content.js';
import { createDocuments } from '../testing/documents.js';
import { PROGRAM_MS, PROGRAM_TEST_MS, startServer, until, wait } from '../testing/harness.js';

vi.setConfig({ testTimeout: PROGRAM_TEST_MS });
const [unit] = units;
const open = [];
const start = async (options) => { const s = await startServer(options); open.push(s); return s; };
let documents;
let fake;
let server;
beforeAll(async () => {
  documents = createDocuments();
  fake = await startFakeJudge0();
  server = await startServer({ env: fake.env });
}, 60_000);
afterEach(async () => { fake.behavior.mode = 'ok'; await Promise.all(open.splice(0).map((s) => s.close())); });
afterAll(async () => { await server.close(); await fake.close(); });

/** The host's view of the material endpoints, with every reply checked against the contract. */
function hostOf(owner) {
  const call = async (method, path, body, schema) => {
    const raw = Buffer.isBuffer(body);
    const response = await owner.server.fetch(`/api/rooms/${owner.room.id}/${path}`, {
      method, cookie: owner.cookie, ...(body === undefined ? {} : { body: raw ? body : JSON.stringify(body) }),
    });
    const value = await response.json();
    if (!response.ok) return { status: response.status, code: value.error.code, message: value.error.message };
    return schema ? schema.parse(value) : value;
  };
  const host = {
    call, cookie: owner.cookie,
    view: () => call('GET', 'materials', undefined, MaterialsViewSchema),
    /** Looks until the check holds. The limit is 300 requests a minute, so the clock pays 200 ms for each look, however many a slow reader needs. */
    watch: (check, what) => until(async () => { owner.server.clock.advance(200); return check(await host.view()); }, what, PROGRAM_MS),
    upload: (name, bytes) => call('POST', `materials?name=${encodeURIComponent(name)}`, Buffer.from(bytes), MaterialSchema),
    async read(name, bytes) {
      const { id } = await host.upload(name, bytes);
      return host.watch(({ materials }) => materials.find((m) => m.id === id && ['done', 'failed'].includes(m.status)), 'the file');
    },
    patch: (id, patch) => call('PATCH', `items/${id}`, patch, MaterialItemSchema),
    prepare: (id, options = {}) => call('POST', `items/${id}/packs`, { kind: 'Hybrid', useAi: false, consent: false, language: 'Python', ...options }, PackSchema),
    edit: (id, patch) => call('PATCH', `packs/${id}`, patch, PackSchema),
    /** One reviewed question on the first unit's topic. */
    async question(text = 'Read three numbers and print the smallest one.', patch = {}) {
      const { items: [item] } = await host.read('note.txt', text);
      return host.patch(item.id, { unitId: unit.id, level: 'Practice', language: null, decision: 'accepted', ...patch });
    },
  };
  return host;
}
const room = async (names = [], on = server) => { const people = await on.room(names); return [hostOf(people[0]), ...people]; };
const publish = (owner, packId) => owner.send('session.publishSet', { packId, reviewed: true }, { baseRevision: owner.session().revision });

describe('access', () => {
  test('every endpoint is for the host of that room only', async () => {
    const [host, owner, ada] = await room(['Ada']);
    const { id, items: [item] } = await host.read('exam.pdf', documents['exam.pdf']);
    await host.patch(item.id, { unitId: unit.id, decision: 'accepted' });
    const pack = await host.prepare(item.id);
    const [, stranger] = await room();
    const consent = { consent: true, language: 'Python' };
    const endpoints = [
      ['GET', 'materials'], ['POST', 'materials?name=a.txt', 'x'], ['DELETE', 'materials'], ['DELETE', `materials/${id}`], ['POST', `materials/${id}/reparse`], ['GET', `materials/${id}/pages/1`],
      ['PATCH', `items/${item.id}`, { excluded: true }], ['POST', `items/${item.id}/reparse`], ['POST', `items/${item.id}/review`, consent],
      ['POST', `items/${item.id}/packs`, { kind: 'Hybrid', useAi: false, ...consent }], ['PATCH', `packs/${pack.id}`, { title: 'Mine' }], ['POST', `packs/${pack.id}/regenerate`, { level: 'Practice', ...consent }],
    ];
    for (const [method, path, body] of endpoints) {
      for (const [who, cookie, status] of [['nobody', undefined, 401], ['participant', ada.cookie, 403], ['stranger', stranger.cookie, 403]]) {
        const response = await server.fetch(`/api/rooms/${owner.room.id}/${path}`, { method, cookie, ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }) });
        expect(response.status, `${who} ${method} ${path}`).toBe(status);
        expect(await response.text()).not.toMatch(/integers|exam\.pdf/);
      }
    }
    const after = await host.view();
    expect(after.materials).toHaveLength(1);
    expect(after.packs).toEqual([pack]);
    // IDs from another room do not work in the caller's own room either.
    expect(await hostOf(stranger).patch(item.id, { excluded: true })).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(await hostOf(stranger).call('GET', `materials/${id}/pages/1`)).toMatchObject({ status: 404 });
  });
  test('a host who left, an ended room and a foreign origin are refused', async () => {
    const [host, owner] = await room(['Ada']);
    const url = `/api/rooms/${owner.room.id}/materials`;
    expect((await server.fetch(`${url}?name=a.txt`, { method: 'POST', cookie: owner.cookie, body: 'x', headers: { origin: 'https://evil.example' } })).status).toBe(403);
    await owner.ok('room.leave');
    expect(await host.view()).toMatchObject({ status: 403 });
    expect((await server.fetch('/api/rooms/unknown/materials', { cookie: owner.cookie })).status).toBe(403);
    expect((await server.fetch('/api/rooms/%E0%A4%A/materials', { cookie: owner.cookie })).status).toBe(400);
  });
  test('unknown paths, methods and bodies are refused', async () => {
    const [host] = await room();
    for (const [method, path] of [['GET', 'other'], ['PUT', 'materials'], ['GET', 'materials/x/pages/one'], ['GET', 'materials/x/pages/1/2'], ['DELETE', 'packs/x'], ['DELETE', 'materials/__proto__']]) {
      expect(await host.call(method, path), `${method} ${path}`).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
    const item = await host.question();
    for (const patch of [{ unitId: 'nope' }, { status: 'ready' }, { working: 5 }, { working: 'x'.repeat(12_001) }, { materialId: 'x' }]) {
      expect((await host.patch(item.id, patch)).status, JSON.stringify(patch).slice(0, 40)).toBeGreaterThanOrEqual(400);
    }
    expect((await host.view()).materials[0].items[0]).toEqual(item);
  });
});

describe('uploads', () => {
  test('a file is queued, read, shown with its pages and never announced to the room', async () => {
    const [host, , ada] = await room(['Ada']);
    const seen = ada.log.length;
    expect(await host.upload('exam.pdf', documents['exam.pdf'])).toMatchObject({ name: 'exam.pdf', status: 'queued', items: [], error: null });
    const material = await host.watch(({ materials }) => materials.find((m) => m.status === 'done'));
    expect(material.pages).toEqual([{ number: 1, hasImage: true, warning: '' }, { number: 2, hasImage: true, warning: '' }]);
    expect(material.items[0]).toMatchObject({ status: 'ready', startPage: 1, endPage: 2, restrictions: 'Do not use the sum function.', decision: 'pending', excluded: false });
    const image = await server.fetch(`/api/rooms/${ada.room.id}/materials/${material.id}/pages/2`, { cookie: host.cookie });
    expect([image.headers.get('content-type'), image.headers.get('cache-control')]).toEqual(['image/jpeg', 'no-store']);
    expect(ada.log).toHaveLength(seen);
  });
  test('names are cleaned and types, sizes and counts are limited', async () => {
    const small = await start({ env: fake.env, limits: { materialsPerRoom: 2, materialBytes: 1000 } });
    const [host] = await room([], small);
    expect((await host.upload('..\\..\\etc/\u202enotes.txt', 'Print n.')).name).toBe('notes.txt');
    expect(await host.upload('run.exe', 'x')).toMatchObject({ status: 400, code: 'MATERIAL_REJECTED' });
    expect(await host.upload('a.txt', '')).toMatchObject({ status: 400, code: 'MATERIAL_REJECTED' });
    expect(await host.upload('a.txt', 'x'.repeat(1001))).toMatchObject({ status: 413, code: 'PAYLOAD_TOO_LARGE' });
    await host.upload('b.txt', 'Print m.');
    expect(await host.upload('c.txt', 'Print k.')).toMatchObject({ status: 429 });
  });
  test('a file that cannot be read says why, and can be tried again', async () => {
    const [host] = await room();
    const failed = await host.read('broken.pdf', 'not a pdf');
    expect(failed).toMatchObject({ status: 'failed', error: 'This is not a PDF file.', items: [] });
    expect(await host.call('POST', `materials/${failed.id}/reparse`, undefined, MaterialSchema)).toMatchObject({ status: 'queued', error: null });
    await host.watch(({ materials }) => materials[0].status === 'failed');
  });
  test('uploads can be off while the rest keeps working', async () => {
    const off = await start({ env: { UPLOADS_ENABLED: 'false' } });
    const [host] = await room([], off);
    expect(ConfigSchema.parse(await (await off.fetch('/api/config')).json()).uploads.enabled).toBe(false);
    expect(await host.view()).toEqual({ materials: [], packs: [] });
    expect(await host.upload('a.txt', 'Print n.')).toMatchObject({ status: 403, code: 'UPLOADS_DISABLED' });
  });
  test('deleting a source while it is read leaves nothing behind', async () => {
    const [host] = await room();
    const one = await host.upload('exam.pdf', documents['exam.pdf']);
    await host.upload('columns.pdf', documents['columns.pdf']);
    expect(await host.call('DELETE', `materials/${one.id}`)).toEqual({ ok: true });
    expect(await host.call('DELETE', 'materials')).toEqual({ ok: true });
    await wait(900);
    expect(await host.view()).toEqual({ materials: [], packs: [] });
  });
});

describe('reviewing a question', () => {
  test('a solution in the text is flagged, and only the host\'s decision removes it', async () => {
    const [host] = await room();
    const { items: [item] } = await host.read('a.txt', '1. Count the vowels in a word.\nSolution: SECRETANSWER with a loop');
    expect(item).toMatchObject({ status: 'needs-review', reasons: [expect.stringContaining('Possible solution')], suggestion: { text: '1. Count the vowels in a word.', origin: 'local' } });
    expect(item.working).toContain('SECRETANSWER');
    expect(await host.prepare(item.id)).toMatchObject({ status: 409, code: 'REVIEW_REQUIRED' });
    const accepted = await host.patch(item.id, { decision: 'accepted' });
    expect(accepted).toMatchObject({ status: 'ready', working: '1. Count the vowels in a word.', reasons: [], decision: 'accepted' });
    expect(accepted.original).toContain('SECRETANSWER');
    expect(await host.patch(item.id, { restore: true })).toMatchObject({ status: 'needs-review', decision: 'pending', working: item.original });
    expect(await host.patch(item.id, { decision: 'rejected' })).toMatchObject({ status: 'ready', working: item.original, decision: 'rejected' });
  });
  test('answer keys and titles are left out unless the host includes them', async () => {
    const [host] = await room();
    const { items } = await host.read('key.pdf', documents['key.pdf']);
    expect(items.map((i) => i.excluded)).toEqual([false, false, true, true]);
    expect(items[2].reasons[0]).toContain('answer key');
    expect(await host.prepare(items[2].id)).toMatchObject({ code: 'REVIEW_REQUIRED' });
    const columns = await host.read('columns.pdf', documents['columns.pdf']);
    expect(columns.items.map((i) => i.excluded)).toEqual([true, false, false, false, false]);
  });
  test('an intentional defect is kept and never "fixed"', async () => {
    const [host] = await room();
    const { items } = await host.read('debug.md', '1. Find the error in this program.\n```python\ndef f(x)\n    return x\n```\n2. Finish this function.\n```python\ndef g(x)\n    return x\n```');
    expect(items[0]).toMatchObject({ suggestion: null, status: 'needs-review', reasons: [expect.stringContaining('debugging exercise')] });
    expect(items[1].suggestion).toMatchObject({ text: expect.stringContaining('def g(x):'), reason: expect.stringContaining('colon') });
    expect(items[1].working).toContain('def g(x)\n');
    const typed = await host.patch(items[1].id, { working: '2. Finish g.' });
    expect(typed).toMatchObject({ suggestion: null, status: 'ready', original: items[1].original });
  });
  test('an edit is judged again, and an unreadable page can be typed in', async () => {
    const [host] = await room();
    const item = await host.question();
    expect(await host.patch(item.id, { working: 'Print n.\nAnswer: print(n)' })).toMatchObject({ status: 'needs-review' });
    expect(await host.patch(item.id, { working: '' })).toMatchObject({ status: 'unavailable' });
    const scan = await host.read('scan.pdf', documents['scan.pdf']);
    const blank = scan.items.find((i) => i.status === 'unavailable');
    if (!blank) { expect(scan.items.some((i) => i.method === 'ocr')).toBe(true); return; }
    expect(await host.patch(blank.id, { working: 'Sum two integers. You must read one line.' })).toMatchObject({ status: 'ready', restrictions: 'You must read one line.', startPage: 2 });
  });
  test('a rule of the source stays when the host rewrites the question without it', async () => {
    const [host] = await room();
    const item = await host.question('Print the total of a list. Do not use sum().', { working: 'Read numbers and print their total.', decision: undefined });
    expect(item).toMatchObject({ status: 'ready', restrictions: 'Do not use sum().' });
    expect((await host.prepare(item.id)).restrictions).toBe('Do not use sum().');
    expect((await host.patch(item.id, { restrictions: '' })).restrictions).toBe('');
  });
  test('one question can be read again from its page, both ways', async () => {
    const [host] = await room();
    const { items } = await host.read('table.pdf', documents['table.pdf']);
    const again = await host.call('POST', `items/${items[0].id}/reparse`, undefined, MaterialItemSchema);
    expect(again).toMatchObject({ id: items[0].id, startPage: 1 });
    expect(again.original).not.toBe('');
    const back = await host.call('POST', `items/${items[0].id}/reparse`, undefined, MaterialItemSchema);
    expect(back).toMatchObject({ original: items[0].original, reasons: items[0].reasons });
    expect((await host.view()).materials[0].items[1]).toEqual(items[1]);
  });
});

describe('preparing four levels', () => {
  test('Hybrid keeps the host\'s question at its level beside checked questions from the unit', async () => {
    const [host] = await room();
    const item = await host.question('Read three numbers. You must not use min(). Print the smallest one.');
    const pack = await host.prepare(item.id);
    expect(pack).toMatchObject({ kind: 'Hybrid', publishable: true, restrictions: 'You must not use min().', languages: LANGUAGES });
    expect(pack.variants.map((v) => [v.level, v.provenance, v.checks])).toEqual(LEVELS.map((l) => (l === 'Practice' ? [l, 'preserved', 'none'] : [l, 'curated', 'verified'])));
    expect(pack.variants[1].prompt).toBe(item.working);
  });
  test('Preserve waits for the host\'s own siblings, and a corrected question says so', async () => {
    const [host] = await room();
    const item = await host.question('Read three numbers and print the smallest one,.', { working: 'Read three numbers and print the smallest one.', decision: undefined });
    const pack = await host.prepare(item.id, { kind: 'Preserve' });
    expect(pack.publishable).toBe(false);
    expect(pack.variants.map((v) => v.status)).toEqual(['needs-review', 'ready', 'needs-review', 'needs-review']);
    expect(pack.variants[1].provenance).toBe('corrected');
    const write = (prompts) => host.edit(pack.id, { variants: Object.entries(prompts).map(([level, prompt]) => ({ level, prompt, hint: '' })) });
    expect((await write({ Foundation: 'Print the smaller of two numbers.', Application: 'Find the cheapest shop.', Challenge: 'find the CHEAPEST shop!' })).publishable).toBe(false);
    expect((await write({ Challenge: 'Find the cheapest shop.\nSolution: use a loop' })).variants[3]).toMatchObject({ status: 'needs-review', note: expect.stringContaining('Possible solution') });
    const done = await write({ Challenge: 'Find the two cheapest shops.' });
    expect(done).toMatchObject({ publishable: true });
    expect(done.variants[3]).toMatchObject({ provenance: 'host-reviewed', checks: 'none', status: 'ready' });
  });
  test('editing a checked question drops its checks, and its own text brings them back', async () => {
    const [host] = await room();
    const pack = await host.prepare((await host.question()).id, { kind: 'Recreate' });
    expect(pack.variants.every((v) => v.checks === 'verified' && v.provenance === 'curated')).toBe(true);
    const change = async (prompt, hint = 'Think.') => (await host.edit(pack.id, { variants: [{ level: 'Challenge', prompt, hint }] })).variants[3];
    expect(await change(`${pack.variants[3].prompt} Use one loop.`)).toMatchObject({ checks: 'none', provenance: 'host-reviewed', status: 'ready' });
    expect(await change(pack.variants[3].prompt)).toMatchObject({ checks: 'verified', provenance: 'curated', hint: 'Think.' });
  });
  test('a concept and a finished review are required', async () => {
    const [host] = await room();
    const { items: [item] } = await host.read('a.txt', 'Bake bread with flour.');
    expect(item.unitId).toBeNull();
    expect(await host.prepare(item.id)).toMatchObject({ status: 409, message: expect.stringContaining('concept') });
  });
});

describe('sharing with the room', () => {
  test('publishes a copy of the approved text only, at once and for everyone', async () => {
    const [host, owner, ada] = await room(['Ada']);
    const item = await host.question('PRIVATEDRAFT Read three numbers and print the smallest one.\nSolution: SECRETANSWER', { working: 'Read three numbers and print the smallest one.' });
    const pack = await host.prepare(item.id);
    await host.edit(pack.id, { title: 'Week 3' });
    expect((await ada.send('session.publishSet', { packId: pack.id, reviewed: true }, { baseRevision: ada.session().revision })).error.code).toBe('FORBIDDEN_ROLE');
    const { result: { session } } = await publish(owner, pack.id);
    expect(session.setId).toBeTruthy();
    await until(() => ada.session().revision === session.revision);
    const next = await owner.change('session.setDifficulty', { level: 'Practice' });
    await until(() => ada.session().revision === next.revision);
    expect(ada.round().exercise).toMatchObject({ prompt: 'Read three numbers and print the smallest one.', provenance: 'corrected', checks: 'none', examples: [] });

    const result = await ada.result('print(41 + 1)');
    expect(result).toMatchObject({ kind: 'unchecked', status: 'completed', evidence: { cases: [], stdout: expect.stringContaining('42') } });

    // Later edits and deletions stay private until the host shares again.
    await host.edit(pack.id, { variants: [{ level: 'Practice', prompt: 'LATEREDIT Print the largest one.', hint: '' }] });
    await host.call('DELETE', 'materials');
    expect((await ada.ok('room.resume')).snapshot.session.round.exercise.prompt).toBe('Read three numbers and print the smallest one.');
    const sent = JSON.stringify(ada.log);
    expect(sent).not.toMatch(/PRIVATEDRAFT|SECRETANSWER|LATEREDIT|note\.txt/);
    expect(sent).not.toContain(pack.id);
    expect(JSON.stringify(server.lines)).not.toMatch(/PRIVATEDRAFT|SECRETANSWER|LATEREDIT|note\.txt/);
  });
  test('a rule from the source is shared without the text around it', async () => {
    const [host, owner, ada] = await room(['Ada']);
    const item = await host.question(
      '1. Complete this function so that it returns the total. [HOSTNOTE]\ndef total(values)\n    return 0\nDo not use sum().\nFor week 3, ask Dana\n',
      { working: 'Read numbers and print their total.', level: 'Foundation' },
    );
    expect(item.restrictions).toBe('Do not use sum().');
    const { result: { session } } = await publish(owner, (await host.prepare(item.id)).id);
    await until(() => ada.session().revision === session.revision);
    for (const level of LEVELS) {
      if (owner.session().level !== level) await owner.change('session.setDifficulty', { level });
      await until(() => ada.session().revision === owner.session().revision);
      expect(ada.round().exercise.restrictions).toContain('Do not use sum().');
    }
    expect(JSON.stringify(ada.log)).not.toMatch(/HOSTNOTE|def total|week 3|Dana/);
  });
  test('sharing again replaces the set for everyone, and sharing the same text changes nothing', async () => {
    const [host, owner, ada] = await room(['Ada']);
    const pack = await host.prepare((await host.question('Print the smallest of three numbers.', { level: 'Foundation' })).id);
    const first = (await publish(owner, pack.id)).result.session;
    await until(() => ada.session().revision === first.revision);
    expect((await publish(owner, pack.id)).result.session.round.id).toBe(first.round.id);
    await host.edit(pack.id, { variants: [{ level: 'Foundation', prompt: 'Print the smallest of four numbers.', hint: '' }] });
    const second = (await publish(owner, pack.id)).result.session;
    expect(second.setId).toBe(first.setId);
    expect(second.round.id).not.toBe(first.round.id);
    expect(second.round.exercise.version).toBe(first.round.exercise.version + 1);
  });
  test('an unfinished or unknown set is refused', async () => {
    const [host, owner] = await room();
    const pack = await host.prepare((await host.question()).id, { kind: 'Preserve' });
    expect((await publish(owner, pack.id)).error.code).toBe('REVIEW_REQUIRED');
    expect((await publish(owner, 'nope')).error.code).toBe('NOT_FOUND');
    const [, other] = await room();
    expect((await publish(other, pack.id)).error.code).toBe('NOT_FOUND');
  });
  test('the language and the rules of the original hold at every level', async () => {
    const [host, owner] = await room();
    const pack = await host.prepare((await host.question('Print the smallest number. Do not use min().', { language: 'Java' })).id);
    expect(pack.languages).toEqual(['Java']);
    await publish(owner, pack.id);
    for (const level of LEVELS) {
      if (owner.session().level !== level) await owner.change('session.setDifficulty', { level });
      else await until(() => owner.session().setId);
      const { exercise } = owner.round();
      expect(Object.keys(exercise.languages)).toEqual(['Java']);
      expect(Object.keys(exercise.starters)).toEqual(['Java']);
      expect(exercise.restrictions).toContain('Do not use min().');
    }
  });
});

describe('AI help (scripted replies, not the live service)', () => {
  const all = { possible: true, variants: LEVELS.map((l) => candidate(l)) };
  async function withAi(replies, options = {}) {
    const ai = scriptedAi(replies);
    const app = await start({ env: { ...fake.env, ...AI_ENV }, fetchImpl: ai.fetchImpl, ...options });
    const [host, owner, ada] = await room(['Ada'], app);
    return { ai, app, host, owner, ada, item: await host.question() };
  }
  const generate = { kind: 'Recreate', useAi: true, consent: true };

  test('is announced only when it can really work', async () => {
    const ai = async (env) => (await (await (await start({ env })).fetch('/api/config')).json()).ai;
    expect(await ai({})).toEqual({ review: false, generate: false });
    expect(await ai(AI_ENV)).toEqual({ review: true, generate: false });
    expect(await ai({ ...AI_ENV, ...fake.env })).toEqual({ review: true, generate: true });
  });
  test('nothing leaves the server without consent or without a configured service', async () => {
    const { ai, host, item } = await withAi([]);
    expect(await host.prepare(item.id, { ...generate, consent: false })).toMatchObject({ status: 409, code: 'CONSENT_REQUIRED' });
    expect(await host.call('POST', `items/${item.id}/review`, { consent: false, language: 'Python' })).toMatchObject({ code: 'CONSENT_REQUIRED' });
    expect(ai.requests).toEqual([]);
    const [plain] = await room();
    expect(await plain.prepare((await plain.question()).id, generate)).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
  });
  test('prepares four checked questions, which run as checked exercises after sharing', async () => {
    const { ai, host, owner, ada, item } = await withAi([all, approval(LEVELS)]);
    const pack = await host.prepare(item.id, generate);
    expect(pack).toMatchObject({ publishable: true, languages: ['Python', 'JavaScript'] });
    expect(pack.variants.every((v) => v.provenance === 'generated' && v.checks === 'verified')).toBe(true);
    expect(ai.requests[0].data).toMatchObject({ language: 'Python', knowledge: { concept: unit.concept, passages: expect.any(Array) }, avoid: [item.working] });
    await publish(owner, pack.id);
    await until(() => ada.session().setId);
    expect(ada.round().exercise).toMatchObject({ provenance: 'generated', checks: 'verified', title: 'Doubled reading' });
    expect(await ada.result('n = int(input())\nprint(n * 2)')).toMatchObject({ kind: 'checked', status: 'passed' });
    expect(await ada.result('n = int(input())\nprint(n * 3)')).toMatchObject({ kind: 'checked', status: 'different', nextFeedback: 'hint' });
    expect(JSON.stringify(ada.log)).not.toMatch(/result = n \* 2|"references"|"tests"/);
  });
  test('a question that fails any check is marked unavailable and blocks sharing until the host acts', async () => {
    const bad = { ...all, variants: LEVELS.map((l) => candidate(l, l === 'Application' ? { references: [{ language: 'Python', source: 'print(1)' }] } : {})) };
    const reviews = { reviews: LEVELS.map((level) => ({ level, approved: level !== 'Challenge', issues: level === 'Challenge' ? ['Ambiguous.'] : [] })) };
    const { host, owner, item, ai } = await withAi([bad, reviews]);
    const pack = await host.prepare(item.id, generate);
    expect(pack.variants.map((v) => v.status)).toEqual(['ready', 'ready', 'unavailable', 'unavailable']);
    expect(pack.variants[2].note).toContain('did not pass its checks');
    expect(pack.variants[3].note).toContain('Ambiguous.');
    expect((await publish(owner, pack.id)).error.code).toBe('REVIEW_REQUIRED');
    ai.push({ possible: true, variants: [candidate('Application')] }, approval(['Application']));
    const fixed = await host.call('POST', `packs/${pack.id}/regenerate`, { level: 'Application', consent: true, language: 'Python' }, PackSchema);
    expect(fixed.variants[2]).toMatchObject({ status: 'ready', checks: 'verified' });
    expect(ai.requests[2].data.levels).toEqual(['Application']);
    expect(ai.requests[2].data.avoid).toContain(pack.variants[0].prompt);
    // A failed attempt keeps what is there.
    ai.push({ possible: false, variants: [] });
    expect(await host.call('POST', `packs/${pack.id}/regenerate`, { level: 'Application', consent: true, language: 'Python' })).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
    expect((await host.view()).packs[0].variants[2]).toEqual(fixed.variants[2]);
    const typed = await host.edit(pack.id, { variants: [{ level: 'Challenge', prompt: 'Print the square root of a number.', hint: '' }] });
    expect(typed.publishable).toBe(true);
  });
  test('a sandbox outage never lets an unchecked question through', async () => {
    const { host, item } = await withAi([all, () => { fake.behavior.mode = 'down'; return approval(LEVELS); }]);
    const pack = await host.prepare(item.id, generate);
    expect(pack.variants.every((v) => v.status === 'unavailable' && v.note.includes('sandbox was not available'))).toBe(true);
  });
  test('the host\'s own question is never replaced', async () => {
    const { ai, host, item } = await withAi([]);
    const pack = await host.prepare(item.id);
    expect(await host.call('POST', `packs/${pack.id}/regenerate`, { level: 'Practice', consent: true, language: 'Python' })).toMatchObject({ status: 400 });
    expect(ai.requests).toEqual([]);
  });
  test('a proposal waits for the host, and a debugging exercise gets none', async () => {
    const proposal = (suggestion) => ({ reason: 'A comma is missing.', suggestion, intentional: false, uncertain: false });
    const { host, item } = await withAi([proposal('Read three numbers, and print the smallest one.'), { approved: true, issue: '' }, proposal('Find the bug: x = 1;'), { approved: true, issue: '' }]);
    const review = (id) => host.call('POST', `items/${id}/review`, { consent: true, language: 'Python' }, MaterialItemSchema);
    const reviewed = await review(item.id);
    expect(reviewed).toMatchObject({ status: 'needs-review', working: item.working, suggestion: { origin: 'ai', text: 'Read three numbers, and print the smallest one.' }, reasons: ['AI review: A comma is missing.'] });
    expect(await host.patch(item.id, { decision: 'accepted' })).toMatchObject({ working: 'Read three numbers, and print the smallest one.', status: 'ready' });
    const debug = await host.question('Find the bug: x = 1');
    expect((await review(debug.id)).suggestion).toBeNull();
  });
  test('clearing the sources stops a request and drops its result', async () => {
    let release;
    const waiting = new Promise((resolve) => { release = resolve; });
    const { ai, host, item } = await withAi([async () => { await waiting; return all; }]);
    const work = host.prepare(item.id, generate);
    await until(() => ai.requests.length === 1);
    expect(await host.prepare(item.id, generate)).toMatchObject({ status: 429, message: expect.stringContaining('still running') });
    await host.call('DELETE', 'materials');
    release();
    expect(await work).toMatchObject({ status: 404, message: 'That source was deleted.' });
    expect(ai.requests).toHaveLength(1);
    expect(await host.view()).toEqual({ materials: [], packs: [] });
  });
  test('each room has a fixed number of requests', async () => {
    const { host, item } = await withAi([{ status: 500 }], { limits: { aiRequestsPerRoom: 1 } });
    expect(await host.prepare(item.id, generate)).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
    expect(await host.prepare(item.id, generate)).toMatchObject({ status: 429, message: expect.stringContaining('all of its AI requests') });
  });
});

test('sources disappear with their room', async () => {
  const short = await start({ env: fake.env });
  const [host, owner] = await room([], short);
  await host.question();
  short.clock.advance(TIMINGS.roomLifetimeMs);
  await owner.next('room.closed');
  expect(await host.view()).toMatchObject({ status: 403 });
});
