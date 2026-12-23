import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { LIMITS, MaterialUploadSchema, RereadSchema, RoomError } from '@codestudy/shared';
import { material, materialItem, pack, readItem, reading } from '../../../tests/fixtures/views.js';
import { createMaterialsClient } from './materialsClient.js';

const reply = (body, status = 200) => ({ ok: status < 300, status, json: async () => body });
const refused = (code, status = 400) => reply({ error: { code, message: `${code} message`, retryable: false } }, status);
const flush = () => vi.advanceTimersByTimeAsync(0);
const file = (name, size = 4) => new File([new Uint8Array(size)], name);

// The real reader has its own tests. This one answers at once unless a test takes over.
const reader = { read: vi.fn() };
const openReader = vi.fn();
const sentBody = (at = -1) => JSON.parse(calls.filter((c) => c.method === 'POST').at(at).body);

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
  reader.read.mockReset().mockImplementation(async () => reading());
  openReader.mockReset().mockImplementation(async () => reader);
});
afterEach(() => vi.useRealTimers());

async function open(materials, packs) {
  routes.GET = view(materials, packs);
  const client = createMaterialsClient({ fetchImpl, openReader });
  client.setRoom('room-1');
  await flush();
  return client;
}

test('nothing is requested until a room is set, and the state reference is stable', async () => {
  const client = createMaterialsClient({ fetchImpl, openReader });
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
  const client = createMaterialsClient({ fetchImpl, openReader });
  client.setRoom('room-1');
  await flush();
  expect(client.getState()).toMatchObject({ status: 'error', error: 'UPLOADS_DISABLED message' });
});

test('files are read and sent one at a time, with errors kept per file and retry', async () => {
  const client = await open();
  const gates = [];
  routes.POST = () => new Promise((resolve) => gates.push(resolve));
  let finishReading;
  reader.read.mockImplementationOnce(() => new Promise((resolve) => { finishReading = resolve; }));
  const statuses = () => client.getState().uploads.map((u) => u.status);
  const done = client.addFiles([file('first notes.pdf'), file('second.txt')]);
  await flush();
  expect(statuses()).toEqual(['reading', 'waiting']);
  expect(count('POST')).toBe(0);
  const picture = new Uint8Array(100_000).fill(0xff);
  finishReading(reading({ pages: [{ number: 1, text: 'Print n.', notes: ['A note.'], image: picture }] }));
  await flush();
  expect(statuses()).toEqual(['sending', 'waiting']);
  expect(count('POST')).toBe(1);
  expect(reader.read).toHaveBeenCalledOnce();
  expect(calls.at(-1)).toMatchObject({ url: '/api/rooms/room-1/materials', headers: { 'Content-Type': 'application/json' } });
  const sent = MaterialUploadSchema.parse(sentBody());
  expect(sent).toMatchObject({ name: 'first notes.pdf', bytes: 4, language: null, items: [readItem()] });
  expect(sent.pages[0].image).toBe(Buffer.from(picture).toString('base64'));
  gates[0](refused('MATERIAL_REJECTED'));
  await flush();
  expect(count('POST')).toBe(2);
  gates[1](reply(material({ id: 'mat-2', name: 'second.txt' }), 201));
  await done;
  expect(client.getState().materials.map((m) => m.id)).toEqual(['mat-2']);
  expect(client.getState().uploads).toEqual([expect.objectContaining({ name: 'first notes.pdf', status: 'failed', error: 'MATERIAL_REJECTED message' })]);

  const again = client.retry(client.getState().uploads[0].id);
  await flush();
  gates[2](reply(material({ id: 'mat-3' }), 201));
  await again;
  expect(client.getState().uploads).toEqual([]);
  expect(client.getState().materials.map((m) => m.id)).toEqual(['mat-2', 'mat-3']);
});

test('a file that cannot be read says why, sends nothing, and can be tried again once per click', async () => {
  const client = await open();
  reader.read.mockRejectedValueOnce(new RoomError('MATERIAL_REJECTED', 'This is not a PDF file.'));
  await client.addFiles([file('broken.pdf')]);
  const [upload] = client.getState().uploads;
  expect(upload).toMatchObject({ status: 'failed', error: 'This is not a PDF file.' });
  expect(count('POST')).toBe(0);

  routes.POST = () => reply(material(), 201);
  let finish;
  reader.read.mockImplementationOnce(() => new Promise((resolve) => { finish = resolve; }));
  const done = client.retry(upload.id);
  client.retry(upload.id); // a second click while the file is being read
  await flush();
  expect(client.getState().uploads).toEqual([expect.objectContaining({ status: 'reading', error: null })]);
  finish(reading());
  await done;
  expect(reader.read).toHaveBeenCalledTimes(2);
  expect(client.getState()).toMatchObject({ uploads: [], materials: [{ id: 'mat-1' }] });

  // Finished sources and unknown IDs do nothing.
  await client.retry('mat-1');
  await client.retry('nothing');
  expect(count('POST')).toBe(1);
});

test('the reader loads with the first file, and a failed load is tried again', async () => {
  const client = await open();
  expect(openReader).not.toHaveBeenCalled();
  openReader.mockRejectedValueOnce(new Error('offline'));
  await client.addFiles([file('a.txt')]);
  expect(client.getState().uploads[0].error).toContain('did not load');
  routes.POST = () => reply(material(), 201);
  await client.retry(client.getState().uploads[0].id);
  await client.addFiles([file('b.txt')]);
  expect(openReader).toHaveBeenCalledTimes(2);
  expect(count('POST')).toBe(2);
});

test('the chosen language goes only with code that nobody can type here', async () => {
  const client = await open();
  routes.POST = () => reply(material({ id: `mat-${count('POST')}` }), 201);
  await client.addFiles([file('sort.lua'), file('notes.txt'), file('Main.java')], { language: 'Go' });
  expect([0, 1, 2].map((at) => sentBody(at).language)).toEqual(['Go', null, null]);
});

test('a file type that cannot be read is refused before it is opened', async () => {
  const client = await open();
  await client.addFiles([file('run.exe'), file('noextension')]);
  expect(client.getState().uploads.map((u) => u.error)).toEqual(Array(2).fill('This file type is not supported.'));
  expect(reader.read).not.toHaveBeenCalled();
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
  routes.POST = () => reply(material({ id: 'mat-2' }), 201);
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
  routes.POST = (url, { body }) => reply(material({ id: JSON.parse(body).name, name: JSON.parse(body).name }), 201);
  await client.paste('   ');
  expect(client.getState().error).toContain('Paste some text');
  await client.paste('def f(): pass');
  await client.paste('second');
  expect(client.getState().materials.map((m) => m.name)).toEqual(['Pasted text.txt', 'Pasted text 2.txt']);
});

test('nothing is asked for again on its own', async () => {
  const client = await open([material()]);
  await vi.advanceTimersByTimeAsync(600_000);
  expect(count('GET')).toBe(1);
  expect(client.getState().materials).toHaveLength(1);
});

describe('item and pack actions', () => {
  test('each uses its own endpoint and updates the list', async () => {
    const client = await open([material()]);
    routes.PATCH = (url) => (url.includes('/items/') ? reply(materialItem({ working: 'edited' })) : reply(pack({ title: 'Renamed' })));
    routes.POST = (url) => {
      if (url.endsWith('/review')) return reply(materialItem({ reasons: ['AI note'] }));
      return reply(pack());
    };
    await client.patchItem('item-1', { working: 'edited' });
    expect(client.getState().materials[0].items[0].working).toBe('edited');
    expect(calls.at(-1)).toMatchObject({ url: '/api/rooms/room-1/items/item-1', body: '{"working":"edited"}' });
    await client.reviewItem('item-1', { consent: true, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/items/item-1/review');
    await client.preparePack('item-1', { kind: 'Hybrid', useAi: false, consent: false, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/items/item-1/packs');
    await client.patchPack('pack-1', { title: 'Renamed' });
    expect(client.getState().packs.map((p) => p.title)).toEqual(['Renamed']);
    await client.regenerateVariant('pack-1', { level: 'Practice', consent: true, language: 'Python' });
    expect(calls.at(-1).url).toBe('/api/rooms/room-1/packs/pack-1/regenerate');
  });

  test('a question is read again from its own pages, in the other way each time', async () => {
    const client = await open();
    const items = [materialItem({ startPage: 2, endPage: 3 })];
    routes.POST = () => reply(material({ items }), 201);
    const exam = file('exam.pdf');
    await client.addFiles([exam]);
    for (const plain of [true, false]) {
      routes.POST = () => reply(materialItem({ startPage: 2, endPage: 3, plain, working: `reread ${plain}` }));
      await client.reparseItem('item-1');
      expect(reader.read).toHaveBeenLastCalledWith(exam, { first: 2, last: 3, plain });
      expect(calls.at(-1).url).toBe('/api/rooms/room-1/items/item-1/reparse');
      expect(RereadSchema.parse(sentBody())).toEqual({ plain, items: [readItem()] });
      expect(client.getState().materials[0].items[0].working).toBe(`reread ${plain}`);
    }
  });

  test('after a reload the file is gone, and reading again says so', async () => {
    const client = await open([material()]);
    await expect(client.reparseItem('item-1')).rejects.toMatchObject({ code: 'MATERIAL_REJECTED', message: expect.stringContaining('Add the file again') });
    expect(count('POST')).toBe(0);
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
  finish(reply(material({ id: 'late' }), 201));
  await done;
  expect(client.getState()).toMatchObject({ uploads: [], materials: [], packs: [] });
  expect(count('POST')).toBe(1);
});

test('deleting a file stops its reading, and the next one follows', async () => {
  const client = await open();
  routes.POST = () => reply(material({ id: 'mat-2' }), 201);
  reader.read.mockImplementationOnce((_, { signal }) => new Promise((_resolve, reject) => { signal.addEventListener('abort', () => reject(signal.reason)); }));
  const done = client.addFiles([file('slow.pdf'), file('next.txt')]);
  await flush();
  await client.remove(client.getState().uploads[0].id);
  await done;
  expect(reader.read.mock.calls[0][1].signal.aborted).toBe(true);
  expect(count('POST')).toBe(1);
  expect(client.getState()).toMatchObject({ uploads: [], materials: [{ id: 'mat-2' }] });
});

test('leaving the room mid-upload drops the upload and its answer', async () => {
  const client = await open();
  let finish;
  routes.POST = () => new Promise((resolve) => { finish = resolve; });
  const done = client.addFiles([file('slow.pdf')]);
  await flush();
  client.setRoom(null);
  finish(reply(material({ id: 'late' }), 201));
  await done;
  expect(client.getState()).toMatchObject({ status: 'idle', materials: [], uploads: [] });
});

test('subscribers are told about changes until they leave', async () => {
  const client = createMaterialsClient({ fetchImpl, openReader });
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
