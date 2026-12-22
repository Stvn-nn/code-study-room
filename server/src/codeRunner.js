// Adapter for a hosted sandbox with a Judge0-compatible API. Learner code never runs on this computer.
// Expected outputs are compared here and are never sent to the sandbox.
import { setTimeout as delay } from 'node:timers/promises';
import { LANGUAGES, LIMITS, RoomError, SANDBOX_LIMITS } from '@codestudy/shared';
import { readJson, serviceUrl } from './http.js';

const MAX_REPLY_BYTES = 8 * 1024 * 1024;
const MAX_FILE_KB = 256;
const HEADER_NAME = /^[A-Za-z0-9-]{1,64}$/;
const DEFAULTS = Object.freeze({
  concurrency: 8, queueLimit: 80, batchSize: 20,
  pollMs: 400, pollMaxMs: 1500, requestTimeoutMs: 10_000, jobTimeoutMs: 60_000,
});

const encode = (value) => Buffer.from(value, 'utf8').toString('base64');
const decode = (value) => {
  if (value === null || value === undefined) return '';
  if (typeof value !== 'string') throw new Error('Malformed output field.');
  return Buffer.from(value, 'base64').toString('utf8');
};

function parseObject(text, name) {
  let value;
  try { value = JSON.parse(text || '{}'); } catch { throw new Error(`${name} is not valid JSON.`); }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`${name} must be a JSON object.`);
  return value;
}

/** Returns null when no sandbox is configured. Throws when the configuration cannot be used safely. */
export function readRunnerConfig(env) {
  if (!env.JUDGE0_URL) return null;
  const url = serviceUrl(env.JUDGE0_URL, 'JUDGE0_URL');
  const headers = {};
  for (const [name, value] of Object.entries(parseObject(env.JUDGE0_EXTRA_HEADERS, 'JUDGE0_EXTRA_HEADERS'))) {
    if (!HEADER_NAME.test(name) || typeof value !== 'string' || /[\r\n]/.test(value)) throw new Error('JUDGE0_EXTRA_HEADERS has an unusable header.');
    headers[name] = value;
  }
  if (env.JUDGE0_AUTH_TOKEN) {
    const name = env.JUDGE0_AUTH_HEADER || 'X-Auth-Token';
    if (!HEADER_NAME.test(name) || /[\r\n]/.test(env.JUDGE0_AUTH_TOKEN)) throw new Error('JUDGE0_AUTH_HEADER is not usable.');
    headers[name] = env.JUDGE0_AUTH_TOKEN;
  }
  const languageIds = new Map();
  for (const [language, id] of Object.entries(parseObject(env.JUDGE0_LANGUAGE_IDS, 'JUDGE0_LANGUAGE_IDS'))) {
    if (!LANGUAGES.includes(language)) throw new Error('JUDGE0_LANGUAGE_IDS names a language this app does not offer.');
    if (!Number.isInteger(id) || id < 1) throw new Error('JUDGE0_LANGUAGE_IDS needs a positive whole number for each language.');
    languageIds.set(language, id);
  }
  return languageIds.size ? { url, headers, languageIds } : null;
}

/* ------------------------------------------------------------ reading output */

/** Remove sandbox folders and terminal codes. Line numbers and file names stay. */
export function cleanMessage(text) {
  return text.replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/\u001b\[[0-9;]*[A-Za-z]/g, '')
    .replace(/(?<![\w:/.])\/(?:[\w.@+-]+\/)+/g, '')
    .replace(/\b[A-Za-z]:\\(?:[^\\\n"':]+\\)+/g, '')
    .trimEnd();
}

export function shorten(text, max = LIMITS.outputLength) {
  const note = '\n… output shortened';
  return text.length <= max ? text : `${text.slice(0, max - note.length)}${note}`;
}

const LINE_PATTERNS = {
  // The last frame in the learner's own file is where Python stopped.
  Python: { pattern: /File "(?![^"]*(?:\/lib\/|\\lib\\|site-packages|<frozen))[^"]*", line (\d+)/gi, last: true },
  Java: { pattern: /\bMain\.java:(\d+)/g },
  'C++': { pattern: /^[^\n]*?\.(?:cpp|cc|cxx):(\d+):\d+: (?:fatal )?error/gm },
  C: { pattern: /^[^\n]*?\.c:(\d+):\d+: (?:fatal )?error/gm },
  'C#': { pattern: /\.cs(?:\((\d+),\d+\): error|:(?:line )?(\d+))/g },
  JavaScript: { pattern: /(?<![\w-])(?<!internal\/[\w/]*)(?:\[eval\]|[\w-]+\.js):(\d+)/g },
};
// Patterns only ever see a bounded piece, so a program cannot slow the server with huge error text.
const CLIP = 4000;
export const clip = (text) => (text.length <= CLIP * 2 ? text : `${text.slice(0, CLIP)}\n${text.slice(-CLIP)}`);

/** The first line of the learner's program that the message points to, or null. */
export function relevantLine(language, text, source) {
  const { pattern, last } = LINE_PATTERNS[language];
  const found = [...text.matchAll(pattern)].map((m) => Number(m[1] ?? m[2]));
  const line = last ? found.at(-1) : found[0];
  return line >= 1 && line <= source.split('\n').length ? line : null;
}

// Interpreted languages report syntax problems when the program starts, so the sandbox calls them runtime errors.
function isSyntaxFailure(language, stderr) {
  const lines = stderr.trimEnd().split(/\r?\n/);
  if (language === 'Python') {
    return !/^Traceback \(most recent call last\)/m.test(stderr) && /^\s*(?:SyntaxError|IndentationError|TabError): /.test(lines.at(-1) ?? '');
  }
  if (language === 'JavaScript') {
    return /^SyntaxError: /m.test(stderr) && !/^\s+at (?:JSON\.parse|new RegExp|eval\b)/m.test(stderr) && !/^\s+at .*\(?(?:script|main|\[eval\])[\w.]*:\d+:\d+\)?/m.test(stderr);
  }
  return false;
}

const RUNTIME_SIGNALS = { 7: 'SIGSEGV', 9: 'SIGFPE', 10: 'SIGABRT' };

/** Turn one sandbox reply into { status, stdout, stderr, compilerOutput, line, signal }. Throws on provider trouble. */
export function normalizeOutcome(language, source, reply) {
  const id = reply?.status?.id;
  if (!Number.isInteger(id)) throw new Error('Malformed status.');
  const stdout = decode(reply.stdout);
  const rawError = clip(decode(reply.stderr));
  const compile = clip(decode(reply.compile_output));
  const outcome = { status: 'completed', stdout, stderr: cleanMessage(rawError), compilerOutput: '', line: null, signal: null };
  if (id === 3 || id === 4) return outcome;
  if (id === 5) return { ...outcome, status: 'timeout' };
  if (id === 6) {
    const raw = compile || rawError;
    return { ...outcome, status: 'compile_error', stderr: '', compilerOutput: cleanMessage(raw), line: relevantLine(language, raw, source) };
  }
  if (id === 8 || (id >= 7 && id <= 12 && /File too large|EFBIG/i.test(rawError))) return { ...outcome, status: 'output_limit' };
  if (id >= 7 && id <= 12) {
    const line = relevantLine(language, rawError, source);
    if (isSyntaxFailure(language, rawError)) {
      return { ...outcome, status: 'compile_error', stderr: '', compilerOutput: cleanMessage(rawError), line };
    }
    return { ...outcome, status: 'runtime_error', line, signal: RUNTIME_SIGNALS[id] ?? null };
  }
  throw new Error('The sandbox could not run the program.');
}

/* ------------------------------------------------------------------- adapter */

export function createCodeRunner({ env = {}, fetchImpl = fetch, logger = { warn() {} }, options = {} } = {}) {
  const config = readRunnerConfig(env);
  const settings = { ...DEFAULTS, ...options };
  const closing = new AbortController();
  const waiting = [];
  let active = 0;

  async function call(path, init, signal) {
    const response = await fetchImpl(`${config.url}${path}`, {
      ...init,
      headers: { accept: 'application/json', ...(init.body ? { 'content-type': 'application/json' } : {}), ...config.headers },
      redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(settings.requestTimeoutMs)]),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return readJson(response, MAX_REPLY_BYTES);
  }

  async function submit({ language, source, inputs }, signal) {
    const limits = Object.hasOwn(SANDBOX_LIMITS, language) ? SANDBOX_LIMITS[language] : SANDBOX_LIMITS.default;
    const submissions = inputs.map((stdin) => ({
      language_id: config.languageIds.get(language), source_code: encode(source), stdin: encode(stdin),
      cpu_time_limit: limits.cpu, wall_time_limit: limits.wall, memory_limit: limits.memory,
      max_file_size: MAX_FILE_KB, enable_network: false,
    }));
    const receipts = await call('/submissions/batch?base64_encoded=true', { method: 'POST', body: JSON.stringify({ submissions }) }, signal);
    if (!Array.isArray(receipts) || receipts.length !== inputs.length
      || !receipts.every((r) => typeof r?.token === 'string' && /^[\w-]{1,100}$/.test(r.token))) throw new Error('Malformed receipt.');
    return receipts.map((r) => r.token);
  }

  /** Poll until every program finished, or until one shows that nothing can start. */
  async function collect({ language, source }, tokens, signal) {
    const outcomes = new Array(tokens.length).fill(null);
    let wait = settings.pollMs;
    for (;;) {
      await delay(wait, undefined, { signal });
      wait = Math.min(settings.pollMaxMs, wait * 1.4);
      const open = tokens.filter((_, i) => !outcomes[i]);
      const query = `tokens=${open.join(',')}&base64_encoded=true&fields=token,status,stdout,stderr,compile_output,message`;
      const reply = await call(`/submissions/batch?${query}`, { method: 'GET' }, signal);
      if (!Array.isArray(reply?.submissions) || reply.submissions.length !== open.length) throw new Error('Malformed batch.');
      reply.submissions.forEach((entry, i) => {
        if (entry?.status?.id === 1 || entry?.status?.id === 2) return;
        const index = tokens.indexOf(typeof entry?.token === 'string' ? entry.token : open[i]);
        if (index < 0) throw new Error('Unknown receipt.');
        outcomes[index] = normalizeOutcome(language, source, entry);
      });
      const compileError = outcomes.find((o) => o?.status === 'compile_error');
      if (compileError) return { status: 'compile_error', compilerOutput: compileError.compilerOutput, line: compileError.line };
      if (outcomes.every(Boolean)) return { status: 'ok', cases: outcomes };
    }
  }

  async function execute(job) {
    const signal = AbortSignal.any([closing.signal, job.signal, AbortSignal.timeout(settings.jobTimeoutMs)].filter(Boolean));
    const cases = [];
    for (let i = 0; i < job.inputs.length; i += settings.batchSize) {
      const chunk = { ...job, inputs: job.inputs.slice(i, i + settings.batchSize) };
      const result = await collect(chunk, await submit(chunk, signal), signal);
      if (result.status !== 'ok') return result;
      cases.push(...result.cases);
    }
    return { status: 'ok', cases };
  }

  function pump() {
    while (active < settings.concurrency && waiting.length) {
      const { job, resolve } = waiting.shift();
      active += 1;
      execute(job).catch((error) => {
        // The reason stays on the server. It never includes the program or its input.
        logger.warn('runner.unavailable', { reason: error.name === 'Error' ? error.message : error.name });
        return { status: 'provider_error' };
      }).then((result) => { active -= 1; resolve(result); pump(); });
    }
  }

  return {
    configured: Boolean(config),
    languages: config ? LANGUAGES.filter((l) => config.languageIds.has(l)) : [],
    /**
     * Run one program once per input. Throws a RoomError at once when the job cannot be accepted.
     * The promise never rejects. It gives { status: 'ok', cases }, 'compile_error' or 'provider_error'.
     */
    run({ language, source, inputs, signal }) {
      if (!config || closing.signal.aborted) throw new RoomError('RUNNER_UNAVAILABLE');
      if (!config.languageIds.has(language)) throw new RoomError('LANGUAGE_UNAVAILABLE');
      if (waiting.length >= settings.queueLimit) throw new RoomError('RUNNER_UNAVAILABLE', 'Many programs are waiting to run. Your code is safe. Try again in a moment.');
      return new Promise((resolve) => { waiting.push({ job: { language, source, inputs, signal }, resolve }); pump(); });
    },
    close() {
      closing.abort();
      for (const { resolve } of waiting.splice(0)) resolve({ status: 'provider_error' });
    },
  };
}
