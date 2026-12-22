// The page side of running a program in the learner's own browser. It owns the two kinds of worker,
// ends one that does not stop, and returns raw facts. It never knows what the right output is.
import { BROWSER_LIMITS, LIMITS } from '@codestudy/shared';
import lockUrl from 'pyodide/pyodide-lock.json?url';
import stdlibUrl from 'pyodide/python_stdlib.zip?url';
import wasmUrl from 'pyodide/pyodide.asm.wasm?url';
import JavaScriptWorker from './javascriptRunner.js?worker';
import PythonWorker from './pythonRunner.js?worker';

const LOAD_MS = 60_000;
// Cases not started this long before the server stops waiting are reported as out of time, so that the
// learner hears "it ran too long" rather than nothing at all.
const REPORT_MARGIN_MS = 10_000;
const CUT = '\n[output cut]';
const CUT_MIDDLE = '\n[... cut ...]\n';
const UNAVAILABLE = Object.freeze({ status: 'unavailable' });

const defaultWorker = (language) => (language === 'Python' ? new PythonWorker() : new JavaScriptWorker());

async function fetchPythonFiles() {
  const load = async (url) => {
    const response = await globalThis.fetch(url);
    if (!response.ok) throw new Error('A Python file did not arrive.');
    return response;
  };
  const [wasm, stdlib, lock] = await Promise.all([load(wasmUrl), load(stdlibUrl), load(lockUrl)]);
  return { wasm: await wasm.arrayBuffer(), stdlib: await stdlib.arrayBuffer(), lock: await lock.text() };
}

/* -------------------------------------------------------------------- size */

const bytes = new TextEncoder();
const encodedLength = (text) => bytes.encode(JSON.stringify(text)).length - 2;

/** The longest start of `text` that takes at most `budget` bytes once encoded, never splitting a character. */
function take(text, budget) {
  let used = 0;
  let end = 0;
  for (const character of text) {
    used += encodedLength(character);
    if (used > budget) break;
    end += character.length;
  }
  return text.slice(0, end);
}
const reverse = (text) => Array.from(text).reverse().join('');

// The marker is not blank space, so output that was cut can never match an expected output.
const cutEnd = (text, budget) => `${take(text, budget - encodedLength(CUT))}${CUT}`;
// An error message matters at both ends: where it happened, and what it was.
function cutMiddle(text, budget) {
  const half = Math.max(0, Math.floor((budget - encodedLength(CUT_MIDDLE)) / 2));
  return `${take(text, half)}${CUT_MIDDLE}${reverse(take(reverse(text), half))}`;
}

const tooLong = (text, max, cut) => (text.length <= max ? text : cut(text, max));
const shortStdout = (text, max) => `${take(text.slice(0, max - CUT.length), Infinity)}${CUT}`;
const shortStderr = (text, max) => {
  const half = Math.floor((max - CUT_MIDDLE.length) / 2);
  return `${text.slice(0, half)}${CUT_MIDDLE}${text.slice(-half)}`;
};

/** Cut long output until the whole report, as encoded JSON, is at most `limit` bytes. */
export function fitReport(cases, limit = BROWSER_LIMITS.reportBytes) {
  const clipped = cases.map(({ exit, stdout, stderr }) => ({
    exit,
    stdout: tooLong(stdout, LIMITS.outputLength, shortStdout),
    stderr: tooLong(stderr, BROWSER_LIMITS.stderrLength, shortStderr),
  }));
  const total = bytes.encode(JSON.stringify({ status: 'ok', cases: clipped })).length;
  if (total <= limit) return clipped;

  const sizes = clipped.flatMap((c) => [encodedLength(c.stdout), encodedLength(c.stderr)]).sort((a, b) => a - b);
  let spare = limit - (total - sizes.reduce((sum, size) => sum + size, 0));
  // Short texts stay whole. What they leave is shared equally between the long ones.
  let share = 0;
  for (let i = 0; i < sizes.length; i += 1) {
    share = Math.floor(spare / (sizes.length - i));
    if (sizes[i] > share) break;
    spare -= sizes[i];
  }
  return clipped.map(({ exit, stdout, stderr }) => ({
    exit,
    stdout: encodedLength(stdout) > share ? cutEnd(stdout, share) : stdout,
    stderr: encodedLength(stderr) > share ? cutMiddle(stderr, share) : stderr,
  }));
}

/* ------------------------------------------------------------------ runner */

export function createBrowserRunner({
  createWorker = defaultWorker, loadPythonFiles = fetchPythonFiles, limits = BROWSER_LIMITS,
  loadMs = LOAD_MS, now = () => Date.now(),
} = {}) {
  const spares = new Map(); // language -> promise of a loaded, idle worker
  const running = new Set(); // workers busy with a case
  let files = null;
  let queue = Promise.resolve();
  let generation = 0; // close() makes everything begun before it stale

  function pythonFiles() {
    files ??= loadPythonFiles().catch((error) => {
      files = null;
      throw error;
    });
    return files;
  }

  async function start(language) {
    const assets = language === 'Python' ? await pythonFiles() : null;
    const worker = createWorker(language);
    return new Promise((resolve, reject) => {
      const fail = () => {
        clearTimeout(timer);
        worker.terminate();
        reject(new Error(`${language} did not start.`));
      };
      const timer = setTimeout(fail, loadMs);
      worker.onerror = (event) => {
        event?.preventDefault?.();
        fail();
      };
      worker.onmessage = ({ data }) => {
        if (data?.type === 'failed') fail();
        if (data?.type !== 'ready') return;
        clearTimeout(timer);
        worker.onmessage = null;
        worker.onerror = null;
        resolve(worker);
      };
      if (assets) worker.postMessage({ type: 'init', ...assets });
    });
  }

  function spare(language) {
    let promise = spares.get(language);
    if (!promise) {
      promise = start(language);
      spares.set(language, promise);
      promise.catch(() => { if (spares.get(language) === promise) spares.delete(language); });
    }
    return promise;
  }

  async function prepare(language) {
    if (language !== 'Python' && language !== 'JavaScript') throw new Error(`${language} cannot run in the browser.`);
    await spare(language);
  }

  /** Resolves with the case's facts, or null when the run was stopped. Rejects when nothing can run. */
  async function runCase(language, message, signal) {
    let onAbort;
    const aborted = new Promise((resolve) => {
      onAbort = () => resolve(null);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
    const since = generation;
    try {
      const worker = await Promise.race([spare(language), aborted]);
      if (!worker || signal?.aborted || since !== generation) return null;
      return await new Promise((resolve) => {
        const printed = { stdout: '', stderr: '' };
        let timer = null;
        const finish = (result, end) => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', stop);
          worker.onmessage = null;
          worker.onerror = null;
          running.delete(entry);
          if (end) {
            worker.terminate();
            spares.delete(language);
            // Ready ahead of the next case. If it fails, that case reports it.
            if (since === generation) spare(language).catch(() => {});
          }
          resolve(result);
        };
        const stop = () => finish(null, true);
        const entry = { stop, worker };
        running.add(entry);
        signal?.addEventListener('abort', stop, { once: true });
        worker.onmessage = ({ data }) => {
          if (data?.type !== 'out' && data?.type !== 'result') return;
          for (const stream of ['stdout', 'stderr']) {
            printed[stream] = (printed[stream] + String(data[stream] ?? '')).slice(0, limits.printedBytes);
          }
          if (data.type !== 'result') return;
          const exit = ['ok', 'error', 'timeout', 'output_limit'].includes(data.exit) ? data.exit : 'error';
          // A JavaScript worker has run its one program. A Python one is kept unless it says otherwise.
          finish({ exit, ...printed }, language !== 'Python' || Boolean(data.recycle));
        };
        worker.onerror = (event) => {
          event?.preventDefault?.();
          finish({ exit: 'error', stdout: printed.stdout, stderr: `${printed.stderr}The program stopped unexpectedly.\n` }, true);
        };
        timer = setTimeout(() => finish({ exit: 'timeout', ...printed }, true), limits.caseMs + limits.graceMs);
        worker.postMessage(message);
      });
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async function runAll({ language, source, inputs, signal }) {
    const since = generation;
    const lastStart = now() + limits.jobMs - REPORT_MARGIN_MS;
    const cases = [];
    for (const input of inputs) {
      if (signal?.aborted || since !== generation) return UNAVAILABLE;
      if (cases.length && now() > lastStart) {
        cases.push({ exit: 'timeout', stdout: '', stderr: '' });
        continue;
      }
      const result = await runCase(language, {
        type: 'case', source, input, caseMs: limits.caseMs, printedBytes: limits.printedBytes,
      }, signal);
      if (!result) return UNAVAILABLE;
      cases.push(result);
    }
    return { status: 'ok', cases: fitReport(cases, limits.reportBytes) };
  }

  return {
    prepare,
    /** Run `source` once per input, one at a time. Always resolves with a BrowserOutcomeSchema value. */
    execute(job) {
      const outcome = queue.then(() => runAll(job)).catch(() => UNAVAILABLE);
      queue = outcome;
      return outcome;
    },
    close() {
      generation += 1;
      for (const entry of [...running]) entry.stop();
      for (const promise of spares.values()) promise.then((worker) => worker.terminate(), () => {});
      spares.clear();
    },
  };
}
