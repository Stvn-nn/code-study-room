// Host-only upload and review requests. These are plain HTTP calls: no room state arrives this way.
import {
  ERRORS, LIMITS, MaterialItemSchema, MaterialSchema, MaterialsViewSchema, PackSchema, RoomError,
} from '@codestudy/shared';

export const POLL_MS = 1500;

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

export function createMaterialsClient({ fetchImpl = (input, init) => globalThis.fetch(input, init) } = {}) {
  let state = idle;
  const listeners = new Set();
  let roomId = null;
  let epoch = 0; // changes when the room changes or everything is cleared
  let version = 0; // changes with every local update, so an older poll cannot undo it
  let pollTimer = null;
  let draining = null;
  let counter = 0;
  const queue = [];
  const files = new Map(); // upload id -> { name, body, controller }
  const rereading = new Set(); // failed materials with a reparse request on its way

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

  const sendJson = (path, method, value, schema) => request(path, {
    method, schema, type: 'application/json', body: JSON.stringify(value),
  });

  const unfinished = () => state.materials.some((m) => m.status === 'queued' || m.status === 'reading');

  function schedulePoll() {
    clearTimeout(pollTimer);
    pollTimer = null;
    if (roomId && unfinished()) pollTimer = setTimeout(refresh, POLL_MS);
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
    schedulePoll();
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
    clearTimeout(pollTimer);
    pollTimer = null;
  }

  async function sendOne(id) {
    const item = files.get(id);
    if (!item) return;
    const started = epoch;
    item.controller = new AbortController();
    setUpload(id, { status: 'sending', error: null });
    try {
      const material = await request(`/materials?name=${encodeURIComponent(item.name)}`, {
        method: 'POST', body: item.body, type: 'application/octet-stream', signal: item.controller.signal, schema: MaterialSchema,
      });
      if (started !== epoch || !files.has(id)) return;
      files.delete(id);
      version += 1;
      set({ status: 'ready', uploads: state.uploads.filter((u) => u.id !== id), materials: upsert(state.materials, material) });
      schedulePoll();
    } catch (error) {
      if (started !== epoch || !files.has(id)) return;
      setUpload(id, { status: 'failed', error: error.message });
    }
  }

  // One upload at a time.
  function drain() {
    draining ??= (async () => {
      // Yield first, so `draining` is assigned before an empty queue could clear it.
      await null;
      while (queue.length) await sendOne(queue.shift());
      draining = null;
    })();
    return draining;
  }

  function refusal(body) {
    const held = state.materials.length + state.uploads.filter((u) => u.status !== 'failed').length;
    if (body.size === 0) return 'This file is empty.';
    if (body.size > LIMITS.materialBytes) return `This file is larger than ${MEGABYTES} MiB.`;
    if (held >= LIMITS.materialsPerRoom) return `A room holds up to ${LIMITS.materialsPerRoom} sources. Delete one first.`;
    return null;
  }

  function add(name, body) {
    counter += 1;
    const id = `upload-${counter}`;
    const error = refusal(body);
    files.set(id, { name, body, controller: null });
    set({ uploads: [...state.uploads, { id, name, status: error ? 'failed' : 'waiting', error }] });
    if (!error) queue.push(id);
  }

  // The upload actions never reject: the upload view calls them directly and reads errors from state.
  function addFiles(list) {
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
    for (const file of chosen) add(file.name, file);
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

  // The server still has the file, so a source that failed to read is read again rather than resent.
  async function reparseMaterial(id) {
    if (rereading.has(id) || !state.materials.some((m) => m.id === id && m.status === 'failed')) return;
    rereading.add(id);
    const started = epoch;
    set({ error: null });
    try {
      const material = await request(`/materials/${encodeURIComponent(id)}/reparse`, { method: 'POST', schema: MaterialSchema });
      if (started === epoch) {
        version += 1;
        set({ materials: upsert(state.materials, material) });
        schedulePoll();
      }
    } catch (error) {
      if (started === epoch) set({ error: error.message });
    } finally {
      rereading.delete(id);
    }
  }

  const itemPath = (id) => `/items/${encodeURIComponent(id)}`;
  const packPath = (id) => `/packs/${encodeURIComponent(id)}`;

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

    /** A failed upload is sent again. A source the server could not read is read again. */
    retry(id) {
      const item = files.get(id);
      if (!item) return reparseMaterial(id);
      const uploadId = id;
      const upload = state.uploads.find((u) => u.id === uploadId);
      if (upload?.status !== 'failed') return Promise.resolve();
      const error = refusal(item.body);
      if (error) {
        setUpload(uploadId, { error });
        return Promise.resolve();
      }
      setUpload(uploadId, { status: 'waiting', error: null });
      queue.push(uploadId);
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
      const gone = new Set(state.materials.find((m) => m.id === id)?.items.map((i) => i.id));
      set({
        error: null,
        materials: state.materials.filter((m) => m.id !== id),
        packs: state.packs.filter((p) => !gone.has(p.itemId)),
      });
      schedulePoll();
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
          schedulePoll();
        }
        return;
      }
      if (started !== epoch) return;
      version += 1;
      set({ status: 'ready', materials: [], packs: [] });
    },

    patchItem: (itemId, patch) => changeItem(sendJson(itemPath(itemId), 'PATCH', patch, MaterialItemSchema)),
    reparseItem: (itemId) => changeItem(request(`${itemPath(itemId)}/reparse`, { method: 'POST', schema: MaterialItemSchema })),
    reviewItem: (itemId, options) => changeItem(sendJson(`${itemPath(itemId)}/review`, 'POST', options, MaterialItemSchema)),
    preparePack: (itemId, options) => changePack(sendJson(`${itemPath(itemId)}/packs`, 'POST', options, PackSchema)),
    patchPack: (packId, patch) => changePack(sendJson(packPath(packId), 'PATCH', patch, PackSchema)),
    regenerateVariant: (packId, options) => changePack(sendJson(`${packPath(packId)}/regenerate`, 'POST', options, PackSchema)),

    pageImageUrl: (materialId, number) => (roomId
      ? `/api/rooms/${encodeURIComponent(roomId)}/materials/${encodeURIComponent(materialId)}/pages/${Number(number)}`
      : ''),
  };
}
