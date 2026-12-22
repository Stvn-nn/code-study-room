// The Python worker's messages and its loading, with the runtime replaced.
import { beforeEach, describe, expect, test, vi } from 'vitest';

const runtime = vi.hoisted(() => ({ load: null, run: null }));
vi.mock('pyodide', () => ({ loadPyodide: (options) => runtime.load(options) }));
vi.mock('pyodide/pyodide.asm.mjs', () => ({ default: 'module factory' }));
vi.mock('./pythonCase.js', () => ({ createPythonCases: () => ({ run: (...args) => runtime.run(...args) }) }));

let scope;
let refused;
beforeEach(async () => {
  vi.resetModules();
  refused = vi.fn();
  scope = { fetch: refused, posted: [], postMessage: (message) => scope.posted.push(message) };
  vi.stubGlobal('self', scope);
  await import('./pythonRunner.js');
  return () => vi.unstubAllGlobals();
});

const init = { type: 'init', wasm: new Uint8Array([1]).buffer, stdlib: new Uint8Array([2, 3]).buffer, lock: '{"l":1}' };
const send = (data) => scope.onmessage({ data });

describe('the Python worker', () => {
  test('serves the files it was handed, and nothing else, while loading', async () => {
    const served = [];
    runtime.load = vi.fn(async () => {
      for (const name of ['pyodide.asm.wasm', 'python_stdlib.zip']) {
        const response = await scope.fetch(`/assets/runner/${name}`);
        served.push([response.headers.get('content-type'), (await response.arrayBuffer()).byteLength]);
      }
      await expect(scope.fetch('https://example.invalid/x')).rejects.toThrow('no network');
      return {};
    });
    await send(init);
    expect(served).toEqual([['application/wasm', 1], ['application/zip', 2]]);
    expect(runtime.load).toHaveBeenCalledWith(expect.objectContaining({ createPyodideModule: 'module factory', lockFileContents: '{"l":1}' }));
    expect(scope.fetch).toBe(refused);
    expect(scope.posted).toEqual([{ type: 'ready' }]);
  });

  test('says so when the runtime cannot start', async () => {
    runtime.load = async () => { throw new Error('no WebAssembly'); };
    await send(init);
    expect(scope.posted).toEqual([{ type: 'failed' }]);
    expect(scope.fetch).toBe(refused);
  });

  test('runs a case and answers with its facts', async () => {
    runtime.load = async () => ({});
    runtime.run = vi.fn(() => ({ exit: 'ok', stdout: 'hi\n', stderr: '', recycle: false }));
    await send({ type: 'case', source: 'early', input: '', caseMs: 1, printedBytes: 1 });
    await send(init);
    await send({ type: 'case', source: 'print("hi")', input: '1', caseMs: 3000, printedBytes: 100 });
    expect(runtime.run).toHaveBeenCalledExactlyOnceWith('print("hi")', '1', { caseMs: 3000, printedBytes: 100 });
    expect(scope.posted.at(-1)).toEqual({ type: 'result', exit: 'ok', stdout: 'hi\n', stderr: '', recycle: false });
  });
});
