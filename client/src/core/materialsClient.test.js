import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { LIMITS } from '@codestudy/shared';
import { material, materialItem, pack } from '../../../tests/fixtures/views.js';
import { createMaterialsClient, POLL_MS } from './materialsClient.js';

const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const refused = (code, status = 400) => reply({ error: { code, message: `${code} message`, retryable: false } }, status);
const flush = () => vi.advanceTimersByTimeAsync(0);
const file = (name, size = 4) => new File([new Uint8Array(size)], name);

let calls;
let routes;
const fetchImpl = vi.fn(async (url, init) => {
  calls.push({ url, ...init });
  const handler = routes[`${init.method} ${url.split('?')[0]}`] ?? routes[init.method];
  if (!handler) throw new Error(`No route for ${init.method} ${url}`);
  return handler(url, init);
});
const view = (materials = [], packs = []) => () => reply({ materials, packs });
const count = (method) => calls.filter((c) => c.method === method).length;

beforeEach(() => {
  vi.useFakeTimers();
  calls = [];
  routes = { GET: view() };
  fetchImpl.mockClear();
});
afterEach(() => vi.useRealTimers());

async function open(materials, packs) {
  routes.GET = view(materials, packs);
  const client = createMaterialsClient({ fetchImpl });
  client.setRoom('room-1');
  await flush();
  return client;
}

test('nothing is requested until a room is set, and the state reference is stable', async () => {
  const client = createMaterialsClient({ fetchImpl });
  expect(client.getState()).toBe(client.getState());
  expect(client.getState().status).toBe('idle');
  expect(client.pageImageUrl('mat-1', 1)).toBe('');
  await client.addFiles([file('a.txt')]);
  expect(client.getState().error).toContain('Open a room');
  await expect(client.patchItem('item-1', {})).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
  expect(fetchImpl).not.toHaveBeenCalled();
});

test('setting a room loads it once, and clearing the room forgets everything', async () => {
  const client = await open([material()], [pack()]);
  client.setRoom('room-1');
  await flush();
  expect(count('GET')).toBe(1);
  expect(calls[0].url).toBe('/api/rooms/room-1/materials');
  expect(client.getState()).toMatchObject({ status: 'ready', materials: [{ id: 'mat-1' }], packs: [{ id: 'pack-1' }] });
  expect(client.pageImageUrl('mat-1', 2)).toBe('/api/rooms/room-1/materials/mat-1/pages/2');
  client.setRoom(null);
  expect(client.getState()).toMatchObject({ status: 'idle', materials: [], packs: [], uploads: [] });
});

test('a failed load reports an error', async () => {
  routes.GET = () => refused('UPLOADS_DISABLED', 403);
  const client = createMaterialsClient({ fetchImpl });
  client.setRoom('room-1');
  await flush();
  expect(client.getState()).toMatchObject({ status: 'error', error: 'UPLOADS_DISABLED message' });
});

test('files upload one at a time as raw bytes, with errors kept per file and retry', async () => {
  const client = await open();
  const gates = [];
  routes.POST = () => new Promise((resolve) => gates.push(resolve));
  const done = client.addFiles([file('first notes.pdf'), file('second.txt')]);
  await flush();
  expect(client.getState().uploads.map((u) => u.status)).toEqual(['sending', 'waiting']);
  expect(count('POST')).toBe(1);
  const sent = calls.at(-1);
  expect(sent.url).toBe('/api/rooms/room-1/materials?name=first%20notes.pdf');
  expect(sent.headers['Content-Type']).toBe('application/octet-stream');
  expect(sent.body).toBeInstanceOf(File);
  gates[0](refused('MATERIAL_REJECTED'));
  await flush();
  expect(count('POST')).toBe(2);
  gates[1](reply(material({ id: 'mat-2', name: 'second.txt' }), 202));
  await done;
  expect(client.getState().materials.map((m) => m.id)).toEqual(['mat-2']);
  expect(client.getState().uploads).toEqual([expect.objectContaining({ name: 'first notes.pdf', status: 'failed', error: 'MATERIAL_REJECTED message' })]);

  const again = client.retry(client.getState().uploads[0].id);
  await flush();
  gates[2](reply(material({ id: 'mat-3' }), 202));
  await again;
  expect(client.getState().uploads).toEqual([]);
  expect(client.getState().materials.map((m) => m.id)).toEqual(['mat-2', 'mat-3']);
});

test('retrying a source the server could not read asks it to read again, then polls', async () => {
  const failed = material({ status: 'failed', error: 'Could not read.', items: [] });
  const client = await open([failed, material({ id: 'mat-ok' })]);
  routes.POST = () => refused('MATERIAL_REJECTED');
  await expect(client.retry('mat-1')).resolves.toBeUndefined();
  expect(client.getState()).toMatchObject({ error: 'MATERIAL_REJECTED message', materials: [{ status: 'failed' }, { id: 'mat-ok' }] });

  let finish;
  routes.POST = () => new Promise((resolve) => { finish = resolve; });
  const done = client.retry('mat-1');
  await client.retry('mat-1'); // a second click while the request is on its way
  expect(count('POST')).toBe(2);
  expect(calls.at(-1)).toMatchObject({ url: '/api/rooms/room-1/materials/mat-1/reparse', body: undefined });
  finish(reply(material({ status: 'queued', items: [] }), 202));
  await done;
  expect(client.getState()).toMatchObject({ error: null, materials: [{ status: 'queued' }, { id: 'mat-ok' }] });

  routes.GET = view([material({ status: 'done' })]);
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(client.getState().materials[0].status).toBe('done');

  // Only failed sources are read again, and unknown IDs do nothing.
  await client.retry('mat-1');
  await client.retry('nothing');
  expect(count('POST')).toBe(2);
});

test('limits are enforced before anything is sent', async () => {
  const client = await open();
  await client.addFiles(Array.from({ length: LIMITS.materialsPerBatch + 1 }, (_, i) => file(`${i}.txt`)));
  expect(client.getState().error).toContain(`up to ${LIMITS.materialsPerBatch} files`);
  await client.addFiles([file('big.pdf', LIMITS.materialBytes + 1), file('empty.txt', 0)]);
  expect(client.getState().uploads.map((u) => u.error)).toEqual(['This file is larger than 8 MiB.', 'This file is empty.']);
  await client.retry(client.getState().uploads[0].id);
  expect(client.getState().uploads[0].status).toBe('failed');
  expect(count('POST')).toBe(0);
  await client.remove(client.getState().uploads[0].id);
  expect(client.getState().uploads).toHaveLength(1);
});

test('a batch with nothing to send does not block later uploads', async () => {
  const client = await open();
  await client.addFiles([file('empty.txt', 0)]);
  await client.addFiles([]);
  routes.POST = () => reply(material({ id: 'mat-2' }), 202);
  await client.addFiles([file('good.txt')]);
  expect(count('POST')).toBe(1);
  expect(client.getState().materials.map((m) => m.id)).toEqual(['mat-2']);
});

test('a full room refuses another source', async () => {
  const client = await open(Array.from({ length: LIMITS.materialsPerRoom }, (_, i) => material({ id: `mat-${i}`, items: [] })));
  await client.addFiles([file('one-more.txt')]);
  expect(client.getState().uploads[0].error).toContain(`up to ${LIMITS.materialsPerRoom} sources`);
  expect(count('POST')).toBe(0);
});

test('pasted text becomes a named text file', async () => {
  const client = await open();
  routes.POST = (url) => reply(material({ id: url, name: decodeURIComponent(url.split('=')[1]) }), 202);
  await client.paste('   ');
  expect(client.getState().error).toContain('Paste some text');
  await client.paste('def f(): pass');
  await client.paste('second');
  expect(client.getState().materials.map((m) => m.name)).toEqual(['Pasted text.txt', 'Pasted text 2.txt']);
});

test('polling runs only while something is queued or being read', async () => {
  const client = await open([material({ status: 'queued' })]);
  routes.GET = view([material({ status: 'reading' })]);
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(count('GET')).toBe(2);
  routes.GET = view([material({ status: 'done' })]);
  await vi.advanceTimersByTimeAsync(POLL_MS);
  expect(count('GET')).toBe(3);
  await vi.advanceTimersByTimeAsync(POLL_MS * 5);
  expect(count('GET')).toBe(3);
  expect(client.getState().materials[0].status).toBe('done');
});

describe('item and pack actions', () => {
  test('each uses its own endpoint and updates the list', async () => {
    const client = await open([material()]);
    routes.PATCH = (url) => (url.includes('/items/') ? reply(materialItem({ working: 'edited' })) : reply(pack({ title: 'Renamed' })));
    routes.POST = (url) => {
      if (url.endsWith('/reparse')) return reply(materialItem({ working: 'reread' }));
      if (url.endsWith('/review')) return reply(materialItem({ reasons: ['AI note'] }));
      return reply(pack());
    };
    await client.patchItem('item-1', { working: 'edited' });
    expect(client.getState().materials[0].items[0].working).toBe('edited');
    expect(calls.at(-1)).toMatchObject({ url: '/api/rooms/room-1/items/item-1', body: '{"working":"edited"}' });
    await client.reparseItem('item-1');
    expect(client.getState().materials[0].items[0].working).toBe('reread');
    await client.reviewItem('item-1', { consent: true, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/items/item-1/review');
    await client.preparePack('item-1', { kind: 'Hybrid', useAi: false, consent: false, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/items/item-1/packs');
    await client.patchPack('pack-1', { title: 'Renamed' });
    expect(client.getState().packs.map((p) => p.title)).toEqual(['Renamed']);
    await client.regenerateVariant('pack-1', { level: 'Practice', consent: true, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/packs/pack-1/regenerate');
  });

  test('a refusal rejects with the server code, and an unreadable reply is refused', async () => {
    const client = await open([material()]);
    routes.PATCH = () => refused('REVIEW_REQUIRED', 409);
    await expect(client.patchItem('item-1', {})).rejects.toMatchObject({ code: 'REVIEW_REQUIRED', message: 'REVIEW_REQUIRED message' });
    routes.PATCH = () => ({ ok: false, status: 413, json: async () => { throw new Error('html'); } });
    await expect(client.patchItem('item-1', {})).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    routes.PATCH = () => reply({ nonsense: true });
    await expect(client.patchItem('item-1', {})).rejects.toMatchObject({ code: 'INTERNAL' });
    routes.PATCH = () => { throw new Error('offline'); };
    await expect(client.patchItem('item-1', {})).rejects.toMatchObject({ code: 'INTERNAL', retryable: true });
  });

  test('deleting a source removes it and its draft packs, and a failed delete is reported', async () => {
    const client = await open([material()], [pack()]);
    routes.DELETE = () => refused('NOT_FOUND', 404);
    await client.remove('mat-1');
    expect(client.getState()).toMatchObject({ error: 'NOT_FOUND message', materials: [{ id: 'mat-1' }] });
    routes.DELETE = () => reply({ ok: true });
    await client.remove('mat-1');
    expect(client.getState()).toMatchObject({ error: null, materials: [], packs: [] });
  });
});

test('clearing aborts the upload in flight and ignores its late answer', async () => {
  const client = await open([material()], [pack()]);
  let finish;
  routes.POST = () => new Promise((resolve) => { finish = resolve; });
  routes.DELETE = () => reply({ ok: true });
  const done = client.addFiles([file('slow.pdf'), file('next.pdf')]);
  await flush();
  const { signal } = calls.at(-1);
  await client.clear();
  expect(signal.aborted).toBe(true);
  expect(calls.at(-1)).toMatchObject({ method: 'DELETE', url: '/api/rooms/room-1/materials' });
  finish(reply(material({ id: 'late' }), 202));
  await done;
  expect(client.getState()).toMatchObject({ uploads: [], materials: [], packs: [] });
  expect(count('POST')).toBe(1);
});

test('leaving the room mid-upload drops the upload and its answer', async () => {
  const client = await open();
  let finish;
  routes.POST = () => new Promise((resolve) => { finish = resolve; });
  const done = client.addFiles([file('slow.pdf')]);
  await flush();
  client.setRoom(null);
  finish(reply(material({ id: 'late' }), 202));
  await done;
  expect(client.getState()).toMatchObject({ status: 'idle', materials: [], uploads: [] });
});

test('subscribers are told about changes until they leave', async () => {
  const client = createMaterialsClient({ fetchImpl });
  const listener = vi.fn();
  const unsubscribe = client.subscribe(listener);
  client.setRoom('room-1');
  await flush();
  expect(listener).toHaveBeenCalled();
  unsubscribe();
  listener.mockClear();
  client.setRoom(null);
  expect(listener).not.toHaveBeenCalled();
});
