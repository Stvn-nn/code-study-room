// The page side of browser runs, with workers the test controls.
import { BrowserOutcomeSchema, BROWSER_LIMITS, clientMessage, LIMITS, parseClientMessage } from '@codestudy/shared';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { createBrowserRunner, fitReport } from './browserRunner.js';

const limits = { caseMs: 1000, graceMs: 500, jobMs: 30_000, printedBytes: 100, reportBytes: 60_000 };
const files = () => ({ wasm: new ArrayBuffer(1), stdlib: new ArrayBuffer(2), lock: '{}' });
const tick = async () => { await vi.advanceTimersByTimeAsync(0); };

/** Workers that load when told to, and answer cases through `answer`, or stay silent without it. */
function setup({ answer, autoReady = true, ...options } = {}) {
  const workers = [];
  const createWorker = vi.fn((language) => {
    const worker = {
      language, sent: [], terminated: false, onmessage: null, onerror: null,
      say(data) { worker.onmessage?.({ data }); },
      ready() { worker.say({ type: 'ready' }); },
      terminate() { worker.terminated = true; },
      postMessage(message) {
        worker.sent.push(message);
        if (message.type === 'init' && autoReady) queueMicrotask(worker.ready);
        if (message.type === 'case' && answer) queueMicrotask(() => answer(message, worker));
      },
    };
    workers.push(worker);
    if (language === 'JavaScript' && autoReady) queueMicrotask(worker.ready);
    return worker;
  });
  const loadPythonFiles = vi.fn(async () => files());
  const runner = createBrowserRunner({ createWorker, loadPythonFiles, limits, ...options });
  return { runner, workers, createWorker, loadPythonFiles };
}
const echo = (message, worker) => worker.say({ type: 'result', exit: 'ok', stdout: `${message.input}!`, stderr: '' });
const run = (runner, inputs, extra = {}) => runner.execute({ language: 'Python', source: 'x', inputs, ...extra });
const okCase = (stdout) => ({ exit: 'ok', stdout, stderr: '' });

afterEach(() => vi.useRealTimers());

describe('loading', () => {
  test('nothing is loaded until it is asked for', () => {
    const { createWorker, loadPythonFiles } = setup();
    expect(createWorker).not.toHaveBeenCalled();
    expect(loadPythonFiles).not.toHaveBeenCalled();
  });

  test('Python is fetched once and handed to the worker', async () => {
    const { runner, workers, loadPythonFiles } = setup();
    await Promise.all([runner.prepare('Python'), runner.prepare('Python')]);
    expect(loadPythonFiles).toHaveBeenCalledTimes(1);
    expect(workers).toHaveLength(1);
    expect(workers[0].sent).toEqual([{ type: 'init', ...files() }]);
  });

  test('JavaScript needs no files', async () => {
    const { runner, loadPythonFiles, workers } = setup();
    await runner.prepare('JavaScript');
    expect(loadPythonFiles).not.toHaveBeenCalled();
    expect(workers[0].sent).toEqual([]);
  });

  test('a language the browser cannot run is refused', async () => {
    const { runner, createWorker } = setup();
    await expect(runner.prepare('Java')).rejects.toThrow('cannot run');
    expect(createWorker).not.toHaveBeenCalled();
  });

  test.each([
    ['says it failed', (worker) => worker.say({ type: 'failed' })],
    ['raises an error', (worker) => worker.onerror({ preventDefault() {} })],
    ['never answers', () => vi.advanceTimersByTimeAsync(5000)],
  ])('a worker that %s leaves nothing behind, and the next try starts afresh', async (_name, fail) => {
    vi.useFakeTimers();
    const { runner, workers } = setup({ autoReady: false, loadMs: 5000 });
    const first = expect(runner.prepare('Python')).rejects.toThrow('did not start');
    await tick();
    await fail(workers[0]);
    await first;
    expect(workers[0].terminated).toBe(true);
    const second = runner.prepare('Python');
    await tick();
    workers[1].ready();
    await second;
  });

  test('files that did not arrive are fetched again next time', async () => {
    const { runner, loadPythonFiles } = setup();
    loadPythonFiles.mockRejectedValueOnce(new Error('offline'));
    await expect(runner.prepare('Python')).rejects.toThrow('offline');
    await runner.prepare('Python');
    expect(loadPythonFiles).toHaveBeenCalledTimes(2);
  });

  test('the files come from this site, and a missing one fails the load', async () => {
    const fetched = vi.fn(async (url) => new Response(String(url).includes('lock') ? '{"a":1}' : new Uint8Array([1, 2])));
    vi.stubGlobal('fetch', fetched);
    const { createWorker, workers } = setup();
    await createBrowserRunner({ createWorker, limits }).prepare('Python');
    expect(fetched.mock.calls.map(([url]) => String(url).split('?')[0].split('/').at(-1)).sort())
      .toEqual(['pyodide-lock.json', 'pyodide.asm.wasm', 'python_stdlib.zip']);
    expect(workers[0].sent[0]).toMatchObject({ type: 'init', lock: '{"a":1}' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(createBrowserRunner({ createWorker, limits }).prepare('Python')).rejects.toThrow('did not arrive');
    vi.unstubAllGlobals();
  });
});

describe('running', () => {
  test('one case per input, in order, with the limits', async () => {
    const { runner, workers } = setup({ answer: echo });
    const outcome = await run(runner, ['a', 'b']);
    expect(outcome).toEqual({ status: 'ok', cases: [okCase('a!'), okCase('b!')] });
    expect(BrowserOutcomeSchema.safeParse(outcome).success).toBe(true);
    expect(workers).toHaveLength(1);
    expect(workers[0].sent[1]).toEqual({ type: 'case', source: 'x', input: 'a', caseMs: 1000, printedBytes: 100 });
  });

  test('every JavaScript case gets a fresh worker, with the next one ready ahead', async () => {
    const { runner, workers } = setup({ answer: echo });
    await runner.execute({ language: 'JavaScript', source: 'x', inputs: ['a', 'b'] });
    expect(workers.map((w) => w.terminated)).toEqual([true, true, false]);
    expect(workers.map((w) => w.sent.length)).toEqual([1, 1, 0]);
  });

  test('a Python worker that asks to be replaced is replaced', async () => {
    const { runner, workers } = setup({
      answer: (message, worker) => worker.say({ type: 'result', ...okCase(message.input), recycle: message.input === 'a' }),
    });
    await run(runner, ['a', 'b', 'c']);
    expect(workers.map((w) => w.terminated)).toEqual([true, false]);
    expect(workers[1].sent.filter((m) => m.type === 'case').map((m) => m.input)).toEqual(['b', 'c']);
  });

  test('output sent along the way is joined and capped', async () => {
    const { runner } = setup({
      answer: (_message, worker) => {
        worker.say({ type: 'out', stdout: 'a'.repeat(90), stderr: 'e' });
        worker.say({ type: 'result', exit: 'output_limit', stdout: 'b'.repeat(90), stderr: 'f' });
      },
    });
    const outcome = await run(runner, ['']);
    expect(outcome.cases[0]).toEqual({ exit: 'output_limit', stdout: `${'a'.repeat(90)}${'b'.repeat(10)}`, stderr: 'ef' });
  });

  test('a worker that ignores the time limit is ended, and the next case gets another', async () => {
    vi.useFakeTimers();
    const { runner, workers } = setup({
      answer: (message, worker) => {
        if (message.input === 'loop') worker.say({ type: 'out', stdout: 'so far', stderr: '' });
        else echo(message, worker);
      },
    });
    const outcome = run(runner, ['loop', 'next']);
    await vi.advanceTimersByTimeAsync(1499);
    expect(workers[0].terminated).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(await outcome).toEqual({ status: 'ok', cases: [{ exit: 'timeout', stdout: 'so far', stderr: '' }, okCase('next!')] });
    expect(workers[0].terminated).toBe(true);
    expect(workers).toHaveLength(2);
  });

  test('a worker that dies is an error in that case only', async () => {
    const { runner } = setup({
      answer: (message, worker) => (message.input === 'die' ? worker.onerror({}) : echo(message, worker)),
    });
    const outcome = await run(runner, ['die', 'b']);
    expect(outcome.cases).toEqual([{ exit: 'error', stdout: '', stderr: 'The program stopped unexpectedly.\n' }, okCase('b!')]);
  });

  test('a language that cannot start is unavailable, never a failed program', async () => {
    const { runner, loadPythonFiles } = setup();
    loadPythonFiles.mockRejectedValue(new Error('offline'));
    expect(await run(runner, ['a'])).toEqual({ status: 'unavailable' });
  });

  test('cases that could not finish before the server stops waiting are out of time', async () => {
    let time = 0;
    const { runner, workers } = setup({
      now: () => time,
      answer: (message, worker) => {
        time += 11_000;
        echo(message, worker);
      },
    });
    const outcome = await run(runner, ['a', 'b', 'c', 'd']);
    expect(outcome.cases.map((c) => c.exit)).toEqual(['ok', 'ok', 'timeout', 'timeout']);
    expect(workers[0].sent.filter((m) => m.type === 'case')).toHaveLength(2);
  });

  test('stopping a run ends its worker and reports unavailable', async () => {
    const { runner, workers } = setup();
    const controller = new AbortController();
    const outcome = run(runner, ['a'], { signal: controller.signal });
    await vi.waitFor(() => expect(workers[0]?.sent.some((m) => m.type === 'case')).toBe(true));
    controller.abort();
    expect(await outcome).toEqual({ status: 'unavailable' });
    expect(workers[0].terminated).toBe(true);
  });

  test('a run stopped while loading does not wait for the load', async () => {
    const { runner, workers } = setup({ autoReady: false });
    const controller = new AbortController();
    const outcome = run(runner, ['a'], { signal: controller.signal });
    await vi.waitFor(() => expect(workers).toHaveLength(1));
    controller.abort();
    expect(await outcome).toEqual({ status: 'unavailable' });
    expect(workers[0].sent.some((m) => m.type === 'case')).toBe(false);
  });

  test('a run already stopped starts nothing', async () => {
    const { runner } = setup({ answer: echo });
    const controller = new AbortController();
    controller.abort();
    expect(await run(runner, ['a'], { signal: controller.signal })).toEqual({ status: 'unavailable' });
  });

  test('close ends everything, and the runner can be used again', async () => {
    let silent = true;
    const { runner, workers } = setup({ answer: (message, worker) => { if (!silent) echo(message, worker); } });
    await runner.prepare('JavaScript');
    const outcome = run(runner, ['a']);
    await vi.waitFor(() => expect(workers.at(-1).sent.some((m) => m.type === 'case')).toBe(true));
    runner.close();
    expect(await outcome).toEqual({ status: 'unavailable' });
    await vi.waitFor(() => expect(workers.every((w) => w.terminated)).toBe(true));
    silent = false;
    expect(await run(runner, ['b'])).toEqual({ status: 'ok', cases: [okCase('b!')] });
  });
});

describe('the size of a report', () => {
  const encoded = (cases) => new TextEncoder().encode(JSON.stringify({ status: 'ok', cases })).length;
  const lone = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

  test('short output is left exactly as it was', () => {
    const cases = [okCase('6\n'), { exit: 'error', stdout: '', stderr: 'boom\n' }];
    expect(fitReport(cases)).toEqual(cases);
  });

  test.each([
    ['plain text', 'a'],
    ['control characters', '\u0001'],
    ['quotes and line breaks', '"\n'],
    ['wide characters', '✓'],
    ['surrogate pairs', '😀'],
  ])('twenty cases of %s fit in one message', (_name, unit) => {
    const flood = unit.repeat(30_000);
    const cases = Array.from({ length: 20 }, () => ({ exit: 'error', stdout: flood, stderr: `main.js:1\n${flood}\nLAST LINE` }));
    cases[3] = okCase('6\n');
    const fitted = fitReport(cases);
    expect(encoded(fitted)).toBeLessThanOrEqual(BROWSER_LIMITS.reportBytes);
    expect(fitted[3]).toEqual(okCase('6\n'));
    const message = clientMessage('execution.report', { requestId: 'r', roomId: 'room', roundId: 'round', payload: { runId: 'run', outcome: { status: 'ok', cases: fitted } } });
    expect(parseClientMessage(message).ok).toBe(true);
    expect(JSON.stringify(message).length).toBeLessThan(LIMITS.messageBytes);
    for (const { stdout, stderr } of [fitted[0], fitted[19]]) {
      expect(stdout.endsWith('\n[output cut]')).toBe(true);
      expect(stderr.startsWith('main.js:1\n')).toBe(true);
      expect(stderr.endsWith('LAST LINE')).toBe(true);
      expect(lone.test(stdout + stderr)).toBe(false);
    }
  });

  test('cut output can never match what was expected', () => {
    const [{ stdout }] = fitReport([okCase(`6${' '.repeat(100_000)}7`)]);
    expect(stdout.trim()).not.toBe('6');
    expect(stdout.length).toBeLessThanOrEqual(LIMITS.outputLength);
  });
});
