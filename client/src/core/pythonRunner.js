// The Python worker: real CPython compiled to WebAssembly. The server serves this folder with a policy
// that refuses every network request, so the page fetches the runtime's files and hands them over.
import { loadPyodide } from 'pyodide';
import createPyodideModule from 'pyodide/pyodide.asm.mjs';
import { createPythonCases } from './pythonCase.js';

let cases = null;

async function start({ wasm, stdlib, lock }) {
  const files = [['pyodide.asm.wasm', wasm, 'application/wasm'], ['python_stdlib.zip', stdlib, 'application/zip']];
  const realFetch = self.fetch;
  self.fetch = async (request) => {
    const url = String(request?.url ?? request);
    const found = files.find(([name]) => url.includes(name));
    if (!found) throw new TypeError('This worker has no network.');
    return new Response(found[1], { headers: { 'Content-Type': found[2] } });
  };
  try {
    const pyodide = await loadPyodide({ createPyodideModule, lockFileContents: lock, indexURL: '/assets/runner/' });
    return createPythonCases(pyodide);
  } finally {
    self.fetch = realFetch;
  }
}

self.onmessage = async ({ data }) => {
  if (data?.type === 'init') {
    try {
      cases = await start(data);
      self.postMessage({ type: 'ready' });
    } catch {
      self.postMessage({ type: 'failed' });
    }
  } else if (data?.type === 'case' && cases) {
    const { source, input, caseMs, printedBytes } = data;
    self.postMessage({ type: 'result', ...cases.run(source, input, { caseMs, printedBytes }) });
  }
};
