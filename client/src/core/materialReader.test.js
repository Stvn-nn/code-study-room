import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { createMaterialReader } from './materialReader.js';

// Stands in for the worker. documentReader.test.js proves what the real one finds in a file.
function fakeWorker() {
  const worker = { sent: [], onmessage: null, onerror: null, terminate: vi.fn() };
  worker.postMessage = (message, transfer) => worker.sent.push({ ...message, transfer });
  worker.answer = (data) => worker.onmessage({ data });
  return worker;
}
const file = (name = 'a.pdf') => ({ name, arrayBuffer: async () => new ArrayBuffer(4) });
const result = { pages: [], items: [] };
const flush = () => vi.advanceTimersByTimeAsync(0);
let workers;
let loadFile;
let reader;
beforeEach(() => {
  vi.useFakeTimers();
  workers = [];
  loadFile = vi.fn(async () => new ArrayBuffer(8));
  reader = createMaterialReader({ createWorker: () => { workers.push(fakeWorker()); return workers.at(-1); }, loadFile, readMs: 1000, idleMs: 500 });
});
afterEach(() => vi.useRealTimers());

/** Starts reading and catches a refusal at once, so no test leaves one unhandled. */
async function begin(...args) {
  const done = reader.read(...args).then((value) => ({ value }), (error) => ({ error }));
  await flush();
  return { done };
}

test('no worker starts before the first file, and files are read one at a time by the same one', async () => {
  expect(workers).toHaveLength(0);
  const one = await begin(file('a.pdf'), { first: 2, last: 3, plain: true });
  const two = await begin(file('b.pdf'));
  const [worker] = workers;
  expect(worker.sent).toEqual([{ type: 'read', name: 'a.pdf', bytes: expect.any(ArrayBuffer), first: 2, last: 3, plain: true, transfer: [expect.any(ArrayBuffer)] }]);
  worker.answer({ type: 'done', result });
  expect(await one.done).toEqual({ value: result });
  await flush();
  expect(worker.sent.at(-1)).toMatchObject({ name: 'b.pdf', first: 1, last: 12, plain: false });
  worker.answer({ type: 'done', result });
  expect(await two.done).toEqual({ value: result });
  expect(workers).toHaveLength(1);
});

test('the worker gets the library files it asks for', async () => {
  const work = await begin(file());
  workers[0].answer({ type: 'need', name: 'python/wasm' });
  await flush();
  expect(loadFile).toHaveBeenCalledWith('python/wasm');
  expect(workers[0].sent.at(-1)).toMatchObject({ type: 'file', name: 'python/wasm', bytes: expect.any(ArrayBuffer) });
  workers[0].answer({ type: 'done', result });
  expect((await work.done).value).toBe(result);
});

test('a refusal shows its reason and keeps the worker for the next file', async () => {
  const work = await begin(file());
  workers[0].answer({ type: 'refused', message: 'Remove the password from the PDF first.' });
  expect((await work.done).error).toMatchObject({ code: 'MATERIAL_REJECTED', message: 'Remove the password from the PDF first.' });
  expect(workers[0].terminate).not.toHaveBeenCalled();
});

test('a library file that does not arrive is a connection problem, and the next file starts afresh', async () => {
  loadFile.mockRejectedValueOnce(new Error('offline'));
  const work = await begin(file());
  workers[0].answer({ type: 'need', name: 'python/wasm' });
  await flush();
  expect(workers[0].sent.at(-1)).toMatchObject({ type: 'file', bytes: null });
  workers[0].answer({ type: 'refused', message: 'This file could not be read safely.' });
  expect((await work.done).error.message).toContain('Check your connection');
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  await begin(file());
  expect(workers).toHaveLength(2);
});

test('a file that takes too long or crashes the worker ends it, and the next file is read by a new one', async () => {
  const slow = await begin(file());
  await vi.advanceTimersByTimeAsync(1000);
  expect((await slow.done).error).toMatchObject({ code: 'MATERIAL_REJECTED', message: expect.stringContaining('took too long') });
  expect(workers[0].terminate).toHaveBeenCalledOnce();
  const crash = await begin(file());
  workers[1].onerror({ preventDefault() {} });
  expect((await crash.done).error.message).toContain('could not be read safely');
  expect(workers[1].terminate).toHaveBeenCalledOnce();
  const good = await begin(file());
  workers[2].answer({ type: 'done', result });
  expect((await good.done).value).toBe(result);
});

test('stopping ends the worker, and a file that was stopped while it waited is never read', async () => {
  const [one, two] = [new AbortController(), new AbortController()];
  const first = await begin(file('a.pdf'), { signal: one.signal });
  const second = await begin(file('b.pdf'), { signal: two.signal });
  two.abort();
  one.abort();
  expect((await first.done).error).toBe(one.signal.reason);
  expect((await second.done).error).toBe(two.signal.reason);
  expect(workers).toHaveLength(1);
  expect(workers[0].terminate).toHaveBeenCalledOnce();
});

test('an idle worker gives its memory back', async () => {
  const work = await begin(file());
  workers[0].answer({ type: 'done', result });
  await work.done;
  await vi.advanceTimersByTimeAsync(499);
  expect(workers[0].terminate).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(workers[0].terminate).toHaveBeenCalledOnce();
});
