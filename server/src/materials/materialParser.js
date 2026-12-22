// Runs extract.py in a separate, short-lived process with an almost empty environment. Requests wait
// in a bounded queue, and a deleted source stops its process at once.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomError } from '@codestudy/shared';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../../..');
export const EXTENSIONS = new Set([
  '.pdf', '.png', '.jpg', '.jpeg', '.webp', '.docx', '.pptx', '.txt', '.md', '.json', '.csv',
  '.py', '.java', '.c', '.cc', '.cpp', '.h', '.cs', '.js', '.ts',
]);
const KEPT_VARIABLES = ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'TMPDIR', 'LANG', 'TESSDATA_PREFIX'];
const FAILED = 'This file could not be read safely. Check its format, or paste the text.';
const MISSING = 'Document reading is not set up on this server.';
const TOO_LONG = 'Reading this file took too long. Try fewer pages, or paste the text.';

/** A failure whose message can be shown to the host. */
export class ParseError extends Error {}

export function pythonPath(env) {
  return [env.STUDY_PYTHON, path.join(root, '.venv', 'Scripts', 'python.exe'), path.join(root, '.venv', 'bin', 'python')]
    .find((p) => p && existsSync(p)) ?? null;
}

/**
 * Only what Python and the text recognizer need to start. No keys, tokens or addresses. System paths
 * that a caller's own settings leave out come from this process.
 */
export function cleanEnvironment(env, system = process.env) {
  return Object.fromEntries(KEPT_VARIABLES.map((name) => [name, env[name] ?? system[name]]).filter(([, value]) => value));
}

function stop(child) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  // On POSIX the child leads its own group, so a recognizer it started stops too.
  try { if (process.platform !== 'win32') { process.kill(-child.pid, 'SIGKILL'); return; } } catch { /* already gone */ }
  child.kill('SIGKILL');
}

export function createMaterialParser({
  env = process.env, wallMs = 55_000, maxOutputBytes = 13_500_000, concurrency = 2, queueLimit = 50,
  script = path.join(here, 'extract.py'), logger = { warn() {} }, spawnProcess = spawn,
} = {}) {
  const python = pythonPath(env);
  const waiting = [];
  const running = new Set();
  let closed = false;

  function read({ extension, bytes, first, last, plain }, signal, started) {
    return new Promise((resolve, reject) => {
      const options = JSON.stringify({ ext: extension, first, last, plain });
      // -I ignores the environment and the current folder. -B writes no cache files.
      const child = spawnProcess(python, ['-I', '-B', script, options], {
        cwd: os.tmpdir(), env: cleanEnvironment(env), stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true, detached: process.platform !== 'win32',
      });
      started(child);
      const chunks = [];
      let size = 0;
      let failure = null;
      const abandon = (error) => { failure ??= error; stop(child); };
      const timer = setTimeout(() => abandon(new ParseError(TOO_LONG)), wallMs);
      const cancel = () => abandon(signal.reason);
      signal?.addEventListener('abort', cancel, { once: true });
      child.stdout.on('data', (chunk) => {
        size += chunk.length;
        if (size > maxOutputBytes) abandon(new ParseError('This file has too much content. Try fewer pages.'));
        else chunks.push(chunk);
      });
      child.on('error', () => { failure ??= new ParseError(MISSING); });
      child.stdin.on('error', () => {}); // the process may stop before it has read everything
      child.stdin.end(bytes);
      child.on('close', (code, by) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        if (failure) { reject(failure); return; }
        let result = null;
        try { result = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { /* reported below */ }
        if (code !== 0 || !result) {
          logger.warn('material.parser_failed', { code: code ?? String(by), extension });
          reject(new ParseError(FAILED));
        } else if (typeof result.error === 'string') reject(new ParseError(result.error.slice(0, 200)));
        else resolve(result);
      });
    });
  }

  function next() {
    while (!closed && running.size < concurrency && waiting.length) {
      const job = waiting.shift();
      if (job.signal?.aborted) { job.reject(job.signal.reason); continue; }
      const entry = { child: null };
      running.add(entry);
      job.onStart?.();
      read(job.request, job.signal, (child) => { entry.child = child; })
        .then(job.resolve, job.reject)
        .finally(() => { running.delete(entry); next(); });
    }
  }

  return {
    available: Boolean(python),
    /** Resolves to { pages, items }. Rejects with ParseError, or with the signal's reason. */
    parse(request, { signal, onStart } = {}) {
      if (!python) return Promise.reject(new ParseError(MISSING));
      if (closed || waiting.length >= queueLimit) return Promise.reject(new RoomError('RATE_LIMITED'));
      return new Promise((resolve, reject) => {
        waiting.push({ request: { first: 1, last: 12, plain: false, ...request }, signal, onStart, resolve, reject });
        next();
      });
    },
    /** Child processes that are still running, for tests and shutdown. */
    active: () => [...running].map((r) => r.child).filter(Boolean),
    close() {
      closed = true;
      for (const job of waiting.splice(0)) job.reject(new ParseError(FAILED));
      for (const { child } of running) if (child) stop(child);
    },
  };
}
