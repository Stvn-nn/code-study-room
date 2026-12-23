// Host-only study material. Files are read here, in the host's browser, and only their pages and questions are
// sent. These are plain HTTP calls: no room state arrives this way.
import {
  ERRORS, LIMITS, MATERIAL_EXTENSIONS, MaterialItemSchema, MaterialSchema, MaterialsViewSchema, otherLanguage, PackSchema, RoomError,
  extensionOf,
} from '@codestudy/shared';

const idle = Object.freeze({ status: 'idle', uploads: [], materials: [], packs: [], error: null });
const STATUS_CODES = {
  401: 'UNAUTHENTICATED', 403: 'FORBIDDEN_ROLE', 404: 'NOT_FOUND', 413: 'PAYLOAD_TOO_LARGE', 429: 'RATE_LIMITED',
};
const MEGABYTES = LIMITS.materialBytes / (1024 * 1024);

async function failureFrom(response) {
  let error = null;
  try {
    error = (await response.json()).error;
  } catch {
    // Not every failure has a JSON body, for example one from a proxy.
  }
  if (error && Object.hasOwn(ERRORS, error.code)) return new RoomError(error.code, error.message);
  return new RoomError(STATUS_CODES[response.status] ?? 'INTERNAL');
}

/** Bytes as base64. In pieces, because one call cannot take a whole picture. */
function encode(bytes) {
  let text = '';
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}

// The reader is large, so it loads with the first file.
async function loadReader() {
  const { createMaterialReader } = await import('./materialReader.js');
  return createMaterialReader();
}

export function createMaterialsClient({ fetchImpl = (input, init) => globalThis.fetch(input, init), openReader = loadReader } = {}) {
  let state = idle;
  const listeners = new Set();
  let roomId = null;
  let epoch = 0; // changes when the room changes or everything is cleared
  let version = 0; // changes with every local update, so an older answer cannot undo it
  let opening = null;
  let draining = null;
  let counter = 0;
  const queue = [];
  const files = new Map(); // upload id -> { file, language, controller }
  const originals = new Map(); // material id -> its file, for reading a question again

  function set(patch) {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  const noRoom = () => new RoomError('ROOM_NOT_FOUND', 'Open a room before adding study material.');

  async function request(path, { method = 'GET', body, type, signal, schema } = {}) {
    if (!roomId) throw noRoom();
    let response;
    try {
      response = await fetchImpl(`/api/rooms/${encodeURIComponent(roomId)}${path}`, {
        method, body, signal, credentials: 'same-origin', ...(type ? { headers: { 'Content-Type': type } } : {}),
      });
    } catch {
      throw new RoomError('INTERNAL', 'The request did not reach the server. Check your connection and try again.');
    }
    if (!response.ok) throw await failureFrom(response);
    if (!schema) return null;
    try {
      return schema.parse(await response.json());
    } catch {
      throw new RoomError('INTERNAL', 'The server sent an answer this page cannot read. Reload the page.');
    }
  }

  const sendJson = (path, method, value, schema, signal) => request(path, {
    method, schema, signal, type: 'application/json', body: JSON.stringify(value),
  });

  function reader() {
    opening ??= openReader().catch(() => {
      opening = null;
      throw new RoomError('INTERNAL', 'The parts that read files did not load. Check your connection and try again.');
    });
    return opening;
  }

  async function refresh() {
    const started = { epoch, version };
    try {
      const view = await request('/materials', { schema: MaterialsViewSchema });
      if (started.epoch !== epoch) return;
      if (started.version === version) set({ status: 'ready', materials: view.materials, packs: view.packs, error: null });
      else if (state.status === 'loading') set({ status: 'ready' });
    } catch (error) {
      if (started.epoch !== epoch) return;
      set({ status: state.status === 'loading' ? 'error' : state.status, error: error.message });
    }
  }

  function upsert(list, value) {
    return list.some((x) => x.id === value.id) ? list.map((x) => (x.id === value.id ? value : x)) : [...list, value];
  }

  const setUpload = (id, patch) => set({ uploads: state.uploads.map((u) => (u.id === id ? { ...u, ...patch } : u)) });

  function dropUpload(id) {
    files.get(id)?.controller?.abort();
    files.delete(id);
    const at = queue.indexOf(id);
    if (at >= 0) queue.splice(at, 1);
    set({ uploads: state.uploads.filter((u) => u.id !== id) });
  }

  function abortUploads() {
    epoch += 1;
    for (const item of files.values()) item.controller?.abort();
    files.clear();
    queue.length = 0;
    originals.clear();
  }

  async function sendOne(id) {
    const item = files.get(id);
    if (!item) return;
    const started = epoch;
    item.controller = new AbortController();
    setUpload(id, { status: 'reading', error: null });
    try {
      const { signal } = item.controller;
      const { pages, items } = await (await reader()).read(item.file, { signal });
      if (started !== epoch || !files.has(id)) return;
      setUpload(id, { status: 'sending' });
      const material = await sendJson('/materials', 'POST', {
        name: item.file.name, bytes: item.file.size, language: item.language, items,
        pages: pages.map((page) => ({ ...page, image: page.image && encode(page.image) })),
      }, MaterialSchema, signal);
      if (started !== epoch || !files.has(id)) return;
      files.delete(id);
      originals.set(material.id, item.file);
      version += 1;
      set({ status: 'ready', uploads: state.uploads.filter((u) => u.id !== id), materials: upsert(state.materials, material) });
    } catch (error) {
      if (started !== epoch || !files.has(id)) return;
      setUpload(id, { status: 'failed', error: error.message });
    }
  }

  // One file at a time.
  function drain() {
    draining ??= (async () => {
      // Yield first, so `draining` is assigned before an empty queue could clear it.
      await null;
      while (queue.length) await sendOne(queue.shift());
      draining = null;
    })();
    return draining;
  }

  function refusal(file) {
    const held = state.materials.length + state.uploads.filter((u) => u.status !== 'failed').length;
    if (!MATERIAL_EXTENSIONS.includes(extensionOf(file.name))) return 'This file type is not supported.';
    if (file.size === 0) return 'This file is empty.';
    if (file.size > LIMITS.materialBytes) return `This file is larger than ${MEGABYTES} MiB.`;
    if (held >= LIMITS.materialsPerRoom) return `A room holds up to ${LIMITS.materialsPerRoom} sources. Delete one first.`;
    return null;
  }

  function add(file, language) {
    counter += 1;
    const id = `upload-${counter}`;
    const error = refusal(file);
    files.set(id, { file, language, controller: null });
    set({ uploads: [...state.uploads, { id, name: file.name, status: error ? 'failed' : 'waiting', error }] });
    if (!error) queue.push(id);
  }

  // The upload actions never reject: the upload view calls them directly and reads errors from state.
  // `language` is the one to answer in, for code in a language that cannot be typed here.
  function addFiles(list, { language = null } = {}) {
    const chosen = Array.from(list ?? []);
    if (!roomId) {
      set({ error: noRoom().message });
      return Promise.resolve();
    }
    if (chosen.length > LIMITS.materialsPerBatch) {
      set({ error: `Add up to ${LIMITS.materialsPerBatch} files at a time.` });
      return Promise.resolve();
    }
    set({ error: null });
    for (const file of chosen) add(file, otherLanguage(file.name) ? language : null);
    return drain();
  }

  async function changeItem(promise) {
    const started = epoch;
    const item = await promise;
    if (started === epoch) {
      version += 1;
      set({
        error: null,
        materials: state.materials.map((m) => (
          m.id === item.materialId ? { ...m, items: m.items.map((i) => (i.id === item.id ? item : i)) } : m
        )),
      });
    }
    return item;
  }

  async function changePack(promise) {
    const started = epoch;
    const pack = await promise;
    if (started === epoch) {
      version += 1;
      set({ error: null, packs: upsert(state.packs, pack) });
    }
    return pack;
  }

  const itemPath = (id) => `/items/${encodeURIComponent(id)}`;
  const packPath = (id) => `/packs/${encodeURIComponent(id)}`;

  /** Read one question again from its own pages, switching between the two ways of reading a page. */
  async function readAgain(itemId) {
    const item = state.materials.flatMap((m) => m.items).find((i) => i.id === itemId);
    const file = item && originals.get(item.materialId);
    if (!file) throw new RoomError('MATERIAL_REJECTED', 'This page was reloaded, so it no longer has the file. Add the file again to read it again.');
    const plain = !item.plain;
    const { items } = await (await reader()).read(file, { first: item.startPage, last: item.endPage, plain });
    return sendJson(`${itemPath(itemId)}/reparse`, 'POST', { plain, items }, MaterialItemSchema);
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    /** The room whose material to show, or null to forget everything. */
    setRoom(next) {
      const id = next ?? null;
      if (id === roomId) return;
      abortUploads();
      roomId = id;
      if (!id) {
        set({ ...idle });
        return;
      }
      set({ ...idle, status: 'loading' });
      refresh();
    },

    addFiles,

    paste(text) {
      if (!text?.trim()) {
        set({ error: 'Paste some text or code first.' });
        return Promise.resolve();
      }
      const taken = new Set([...state.uploads, ...state.materials].map((x) => x.name));
      let name = 'Pasted text.txt';
      for (let n = 2; taken.has(name); n += 1) name = `Pasted text ${n}.txt`;
      return addFiles([new File([text], name, { type: 'text/plain' })]);
    },

    /** Read and send a failed upload again. */
    retry(id) {
      const upload = state.uploads.find((u) => u.id === id);
      if (upload?.status !== 'failed') return Promise.resolve();
      const error = refusal(files.get(id).file);
      if (error) {
        setUpload(id, { error });
        return Promise.resolve();
      }
      setUpload(id, { status: 'waiting', error: null });
      queue.push(id);
      return drain();
    },

    async remove(id) {
      if (files.has(id)) {
        dropUpload(id);
        return;
      }
      const started = epoch;
      try {
        await request(`/materials/${encodeURIComponent(id)}`, { method: 'DELETE' });
      } catch (error) {
        if (started === epoch) set({ error: error.message });
        return;
      }
      if (started !== epoch) return;
      version += 1;
      originals.delete(id);
      const gone = new Set(state.materials.find((m) => m.id === id)?.items.map((i) => i.id));
      set({
        error: null,
        materials: state.materials.filter((m) => m.id !== id),
        packs: state.packs.filter((p) => !gone.has(p.itemId)),
      });
    },

    async clear() {
      abortUploads();
      const started = epoch;
      set({ uploads: [], error: null });
      try {
        await request('/materials', { method: 'DELETE' });
      } catch (error) {
        if (started === epoch) {
          set({ error: error.message });
        }
        return;
      }
      if (started !== epoch) return;
      version += 1;
      set({ status: 'ready', materials: [], packs: [] });
    },

    patchItem: (itemId, patch) => changeItem(sendJson(itemPath(itemId), 'PATCH', patch, MaterialItemSchema)),
    reparseItem: (itemId) => changeItem(readAgain(itemId)),
    reviewItem: (itemId, options) => changeItem(sendJson(`${itemPath(itemId)}/review`, 'POST', options, MaterialItemSchema)),
    preparePack: (itemId, options) => changePack(sendJson(`${itemPath(itemId)}/packs`, 'POST', options, PackSchema)),
    patchPack: (packId, patch) => changePack(sendJson(packPath(packId), 'PATCH', patch, PackSchema)),
    regenerateVariant: (packId, options) => changePack(sendJson(`${packPath(packId)}/regenerate`, 'POST', options, PackSchema)),

    pageImageUrl: (materialId, number) => (roomId
      ? `/api/rooms/${encodeURIComponent(roomId)}/materials/${encodeURIComponent(materialId)}/pages/${Number(number)}`
      : ''),
  };
}
