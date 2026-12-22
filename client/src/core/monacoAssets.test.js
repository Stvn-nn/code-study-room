import { afterEach, describe, expect, test, vi } from 'vitest';
import { atMost, loadIconFont, prepareWorker, WORKER_LOADED } from './monacoAssets.js';

class FakeWorker extends EventTarget {
  terminate = vi.fn();
  say(data) { this.dispatchEvent(new MessageEvent('message', { data })); }
  fail() {
    const event = new Event('error', { cancelable: true });
    this.dispatchEvent(event);
    return event;
  }
}

function prepared() {
  const made = [];
  const worker = prepareWorker(() => { made.push(new FakeWorker()); return made.at(-1); });
  const settled = vi.fn();
  worker.ready.then(settled);
  return { ...worker, made, settled };
}
const tick = () => new Promise((resolve) => { setTimeout(resolve); });

afterEach(() => vi.useRealTimers());

describe('the editor worker', () => {
  test('is fetched at once and ready only when its script has run', async () => {
    const { made, settled, getWorker } = prepared();
    expect(made).toHaveLength(1);
    made[0].say({ vsWorker: 1 });
    await tick();
    expect(settled).not.toHaveBeenCalled();
    made[0].say(WORKER_LOADED);
    await tick();
    expect(settled).toHaveBeenCalled();
    expect(getWorker()).toBe(made[0]);
    expect(getWorker()).toBe(made[1]);
  });

  test('a script that does not arrive raises nothing, and the editor works on the page instead', async () => {
    const { made, settled, getWorker } = prepared();
    expect(made[0].fail().defaultPrevented).toBe(true);
    await tick();
    expect(settled).toHaveBeenCalled();
    expect(made[0].terminate).toHaveBeenCalled();
    // Throwing is what tells Monaco to do the work itself. Nothing new is fetched.
    expect(getWorker).toThrow('did not load');
    expect(made).toHaveLength(1);
  });

  test('is not handed out while still on its way, and is once it arrives', () => {
    const { made, getWorker } = prepared();
    expect(getWorker).toThrow('did not load');
    made[0].say(WORKER_LOADED);
    expect(getWorker()).toBe(made[0]);
  });

  test('an error from a running worker is left to Monaco', () => {
    const { made, getWorker } = prepared();
    made[0].say(WORKER_LOADED);
    getWorker();
    expect(made[0].fail().defaultPrevented).toBe(false);
    expect(made[0].terminate).not.toHaveBeenCalled();
  });

  test('a browser that refuses to start one still gets an editor', async () => {
    const worker = prepareWorker(() => { throw new Error('blocked'); });
    await worker.ready;
    expect(worker.getWorker).toThrow('did not load');
  });
});

describe('the icon font', () => {
  test('loads the icon faces only, and a failure is not an error', async () => {
    const face = (family, load) => ({ family, load: vi.fn(load) });
    const icons = face('"codicon"', () => Promise.reject(new Error('offline')));
    const other = face('serif', () => Promise.resolve());
    await expect(loadIconFont(new Set([icons, other]))).resolves.toBeDefined();
    expect(icons.load).toHaveBeenCalled();
    expect(other.load).not.toHaveBeenCalled();
    await expect(loadIconFont(undefined)).resolves.toBeDefined();
  });
});

describe('waiting', () => {
  test('gives up on a request that never ends, so the editor still opens', async () => {
    vi.useFakeTimers();
    const done = vi.fn();
    atMost(new Promise(() => {}), 5000).then(done);
    await vi.advanceTimersByTimeAsync(4999);
    expect(done).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(done).toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
