// Runs one beginner program in a worker so that it behaves like `node main.js`. One worker runs one
// program and is then thrown away, so nothing here needs undoing. Evaluation itself happens in
// javascriptRunner.js, which passes it in as `evaluate`.
import { format, formatWithOptions, inspect } from 'node-inspect-extracted';

const HEADER = '(function (exports, require, module, __filename, __dirname) {';
const PROMISIFY = Symbol.for('nodejs.util.promisify.custom');
const LINE_BREAK = /\r\n|[\n\r\u2028\u2029]/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** Thrown to unwind the program once its result has been sent. */
class Stop {}

class NodeBuffer extends Uint8Array {
  static from(value, ...rest) {
    return typeof value === 'string' ? new NodeBuffer(encoder.encode(value)) : super.from(value, ...rest);
  }

  toString() { return decoder.decode(this); }
}

function deepEqual(a, b, seen = new Set()) {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return false;
  if (Object.getPrototypeOf(a) !== Object.getPrototypeOf(b)) return false;
  if (seen.has(a)) return true;
  seen.add(a);
  if (a instanceof Map || a instanceof Set) return a.size === b.size && deepEqual([...a], [...b], seen);
  if (a instanceof Date) return a.getTime() === b.getTime();
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length
    && keys.every((key) => Object.hasOwn(b, key) && deepEqual(a[key], b[key], seen));
}

function createAssert() {
  const failure = (message, fallback) => {
    if (message instanceof Error) return message;
    const error = new Error(message ?? fallback);
    error.name = 'AssertionError [ERR_ASSERTION]';
    error.code = 'ERR_ASSERTION';
    return error;
  };
  const check = (passed, message, fallback) => { if (!passed) throw failure(message, fallback()); };
  const compare = (title, sign, test) => (actual, expected, message) => check(
    test(actual, expected), message, () => `${title}:\n\n${inspect(actual)} ${sign} ${inspect(expected)}\n`,
  );
  const assert = (value, message) => check(Boolean(value), message, () => 'The expression evaluated to a falsy value');
  Object.assign(assert, {
    ok: assert,
    // eslint-disable-next-line eqeqeq -- assert.equal is defined by loose equality
    equal: compare('Expected values to be loosely equal', '==', (a, b) => a == b || Object.is(a, b)),
    strictEqual: compare('Expected values to be strictly equal', '!==', Object.is),
    notStrictEqual: compare('Expected values to be strictly unequal', '===', (a, b) => !Object.is(a, b)),
    deepStrictEqual: compare('Expected values to be strictly deep-equal', '!==', (a, b) => deepEqual(a, b)),
    deepEqual: compare('Expected values to be loosely deep-equal', '!=', (a, b) => deepEqual(a, b)),
    fail: (message) => { throw failure(message, 'Failed'); },
    throws(block, message) {
      try {
        block();
      } catch {
        return;
      }
      throw failure(typeof message === 'string' ? message : undefined, 'Missing expected exception.');
    },
  });
  assert.strict = assert;
  return assert;
}

/** A column on line 1 also counts our header. */
const columnOn = (line, column) => (line === 1 ? Math.max(1, column - HEADER.length) : column);
const frameText = (line, column, name) => (name ? `    at ${name} (main.js:${line}:${column})` : `    at main.js:${line}:${column}`);
const isError = (error) => error instanceof Error
  || (typeof error?.message === 'string' && typeof error?.name === 'string');

/** Where a stack trace points into the learner's file. Every browser writes these lines differently. */
function userFrames(stack) {
  const frames = [];
  for (const text of String(stack ?? '').split('\n')) {
    const at = /\bmain\.js:(\d+):(\d+)/.exec(text);
    if (!at) continue;
    const line = Number(at[1]);
    const name = (/^\s*at (?:async )?([^(]+?) \(/.exec(text) ?? /^([^@]*)@/.exec(text))?.[1];
    const useful = name && !/eval|anonymous|global code|module code/.test(name);
    frames.push({ line, text: frameText(line, columnOn(line, Number(at[2])), useful ? name : '') });
  }
  return frames;
}

// WebKit gives evaluated code no file name, and the others call it main.js. A position in a file with
// any other name is not in the program: it is usually in this runner.
const mayBeProgram = (file) => !file || file === 'undefined' || /(?:^|\/)main\.js$/.test(file);

/**
 * Where a running program threw, for when its stack does not say. The event's position comes from the
 * engine. A program can set an error's own `line`, so that is read second, and only from real errors.
 */
function thrownAt(error, event, lineCount) {
  const places = [[event.filename, event.lineno, event.colno]];
  if (error instanceof Error) {
    places.push([error.sourceURL ?? error.fileName, error.line ?? error.lineNumber, error.column ?? error.columnNumber]);
  }
  const trusted = places.filter(([file, line]) => line >= 1 && line <= lineCount && mayBeProgram(file));
  if (!trusted.length) return null;
  const [, line] = trusted[0];
  return { line, column: trusted.find(([, other, column]) => other === line && column > 0)?.[2] };
}

/**
 * Whether the line an engine reports for a program that does not compile is the program's own. Firefox
 * gives it, Chromium's error carries none and only its event has it, and WebKit gives the line of our
 * own call to eval, which is the same for two programs broken on different lines. Neither runs.
 */
function compileLinesAreTrue(evaluate) {
  const reported = (code) => {
    try {
      evaluate(code);
    } catch (error) {
      return error.lineNumber ?? error.line;
    }
    return null;
  };
  const third = reported('\n\nconst = ;');
  const eighth = reported('\n\n\n\n\n\n\nconst = ;');
  return (third === undefined && eighth === undefined) || (third === 3 && eighth === 8);
}

/** The text Node prints for an uncaught error, starting with the file and the line when it is known. */
function describe(error, { line, frames = [], syntax = false }) {
  let top = '';
  if (line) top = `main.js:${line}\n\n`;
  else if (syntax) top = 'main.js\n\n';
  if (!isError(error)) return `${top}Uncaught ${inspect(error)}\n`;
  const title = error.message ? `${error.name}: ${error.message}` : error.name;
  return `${top}${[title, ...frames].join('\n')}\n`;
}

/**
 * Start `source` with `input` as its standard input. `post` receives { type: 'out' } pieces while the
 * program runs and one { type: 'result' } at the end. `scope` is the worker's global object.
 */
export function startProgram(scope, { source, input, caseMs, printedBytes, evaluate, post }) {
  const realSetTimeout = scope.setTimeout.bind(scope);
  const realClearTimeout = scope.clearTimeout.bind(scope);
  const realQueueMicrotask = scope.queueMicrotask.bind(scope);
  const started = performance.now();
  // A dynamic import settles on its own schedule, so a program that uses one gets a moment at the end.
  const quietMs = /\bimport\s*\(/.test(source) ? 200 : 0;

  let compiled = false;
  let done = false;
  let used = 0;
  let writes = 0;
  let waiting = 0; // characters not yet posted
  let pending = 0; // timers, input deliveries and connections that keep the program alive
  const unsent = { stdout: '', stderr: '' };
  const exitHandlers = [];

  /* ---------------------------------------------------------------- output */

  function flush() {
    if (!waiting) return;
    post({ type: 'out', ...unsent });
    unsent.stdout = '';
    unsent.stderr = '';
    waiting = 0;
  }

  function finish(exit) {
    if (done) return;
    done = true;
    let status = exit;
    if (status !== 'output_limit' && performance.now() - started >= caseMs) status = 'timeout';
    post({ type: 'result', exit: status, ...unsent });
  }

  function write(stream, text) {
    if (done) return;
    const size = encoder.encode(text).length;
    if (used + size > printedBytes) {
      unsent[stream] += text.slice(0, printedBytes - used);
      used = printedBytes;
      finish('output_limit');
      throw new Stop();
    }
    used += size;
    unsent[stream] += text;
    waiting += text.length;
    writes += 1;
    // Early pieces are sent at once, so they survive if the program then stops responding.
    if (writes <= 200 || waiting >= 4096) flush();
  }

  /* ------------------------------------------------------------ the end */

  let check = null;
  const settle = () => {
    realClearTimeout(check);
    // Two turns, so that an unhandled rejection is reported before the program counts as finished.
    check = realSetTimeout(() => {
      check = realSetTimeout(() => { if (!pending) leave(process.exitCode); }, quietMs);
    }, 0);
  };

  function leave(code = 0) {
    if (done) return;
    process.exitCode = code;
    for (const handler of exitHandlers.splice(0)) handler(Number(code) || 0);
    finish(Number(process.exitCode) ? 'error' : 'ok');
  }

  /** Run a callback in its own turn. What it throws reaches the worker's error event. */
  function task(callback) {
    pending += 1;
    realSetTimeout(() => {
      pending -= 1;
      if (done) return;
      settle();
      callback();
    }, 0);
  }

  /* --------------------------------------------------------------- timers */

  const timers = new Map();
  let timerId = 0;
  function timer(callback, ms, args, repeats) {
    if (typeof callback !== 'function') throw new TypeError('The "callback" argument must be of type function');
    const id = ++timerId;
    const arm = () => realSetTimeout(() => {
      if (done) return;
      if (repeats) timers.set(id, arm());
      else {
        timers.delete(id);
        pending -= 1;
      }
      settle();
      callback(...args);
    }, ms);
    pending += 1;
    timers.set(id, arm());
    return id;
  }
  function clearTimer(id) {
    if (!timers.has(id)) return;
    realClearTimeout(timers.get(id));
    timers.delete(id);
    pending -= 1;
    settle();
  }
  const setTimeout = (callback, ms, ...args) => timer(callback, ms, args, false);
  const setInterval = (callback, ms, ...args) => timer(callback, ms, args, true);
  const setImmediate = (callback, ...args) => timer(callback, 0, args, false);
  const later = {
    setTimeout: (ms, value) => new Promise((resolve) => { setTimeout(resolve, ms, value); }),
    setImmediate: (value) => new Promise((resolve) => { setImmediate(resolve, value); }),
  };
  setTimeout[PROMISIFY] = later.setTimeout;
  setImmediate[PROMISIFY] = later.setImmediate;

  /* ---------------------------------------------------------------- stdin */

  function emitter(target) {
    const listeners = {};
    return Object.assign(target, {
      listeners,
      on(event, listener) {
        (listeners[event] ??= []).push(listener);
        target.added?.(event);
        return target;
      },
      addListener: (event, listener) => target.on(event, listener),
      once(event, listener) {
        const wrapper = (...args) => {
          target.off(event, wrapper);
          listener(...args);
        };
        return target.on(event, wrapper);
      },
      off(event, listener) {
        listeners[event] = (listeners[event] ?? []).filter((l) => l !== listener);
        return target;
      },
      removeListener: (event, listener) => target.off(event, listener),
      removeAllListeners(event) {
        delete listeners[event];
        return target;
      },
      emit(event, ...args) {
        for (const listener of [...(listeners[event] ?? [])]) listener.apply(target, args);
        return Boolean(listeners[event]?.length);
      },
    });
  }

  let encoding = null;
  const chunk = () => (encoding ? input : NodeBuffer.from(input));
  let flowing = false;
  let consumed = false;
  const stdin = emitter({
    fd: 0,
    isTTY: false,
    added(event) {
      if (event === 'data') stdin.resume();
      if (event === 'readable') deliver(() => { stdin.emit('readable'); stdin.emit('readable'); });
    },
    setEncoding(name) {
      encoding = name;
      return stdin;
    },
    resume() {
      deliver(() => { if (input) stdin.emit('data', chunk()); });
      return stdin;
    },
    pause: () => stdin,
    read() {
      if (consumed || !input) return null;
      consumed = true;
      return chunk();
    },
    async* [Symbol.asyncIterator]() {
      if (input) yield chunk();
    },
  });
  function deliver(body) {
    if (flowing) return;
    flowing = true;
    task(() => {
      body();
      stdin.emit('end');
      stdin.emit('close');
    });
  }

  /* ------------------------------------------------------------- readline */

  const lines = input.split(/\r?\n/);
  if (lines.at(-1) === '') lines.pop();

  function createInterface(first, second) {
    const output = first?.input ? first.output : second;
    let closed = false;
    let scheduled = false;
    let question = null;
    let asked = false;
    let prompt = '> ';
    const rl = emitter({
      added(event) { if (event === 'line' || event === 'close') schedule(); },
      question(query, options, callback) {
        const answer = typeof options === 'function' ? options : callback;
        output?.write(String(query));
        asked = true;
        question = answer;
        schedule();
      },
      setPrompt(text) { prompt = String(text); },
      getPrompt: () => prompt,
      prompt() { output?.write(prompt); },
      write(text) { output?.write(String(text)); },
      pause: () => rl,
      resume: () => rl,
      close() {
        if (closed) return;
        closed = true;
        question = null;
        rl.emit('close');
      },
      [Symbol.asyncIterator]() {
        const buffered = [];
        const readers = [];
        let ended = closed;
        rl.on('line', (line) => {
          if (readers.length) readers.shift()({ value: line, done: false });
          else buffered.push(line);
        });
        rl.on('close', () => {
          ended = true;
          for (const read of readers.splice(0)) read({ value: undefined, done: true });
        });
        return {
          next() {
            if (buffered.length) return Promise.resolve({ value: buffered.shift(), done: false });
            if (ended) return Promise.resolve({ value: undefined, done: true });
            return new Promise((resolve) => { readers.push(resolve); });
          },
          return() {
            rl.close();
            return Promise.resolve({ value: undefined, done: true });
          },
          [Symbol.asyncIterator]() { return this; },
        };
      },
    });
    // One line per turn, so a program that awaits each question is ready for the next line.
    function schedule() {
      if (scheduled || closed) return;
      scheduled = true;
      task(() => {
        scheduled = false;
        const wanted = question || rl.listeners.line?.length || (!asked && rl.listeners.close?.length);
        if (closed || !wanted) return;
        if (!lines.length) {
          rl.close();
          return;
        }
        const line = lines.shift();
        schedule();
        if (question) {
          const answer = question;
          question = null;
          answer(line);
        } else rl.emit('line', line);
      });
    }
    return rl;
  }

  function createPromiseInterface(...args) {
    const rl = createInterface(...args);
    const ask = rl.question;
    rl.question = (query) => new Promise((resolve) => { ask(query, resolve); });
    return rl;
  }

  /* -------------------------------------------------------- console, process */

  let indent = '';
  const print = (stream, text) => write(stream, `${indent ? text.replace(/^/gm, indent) : text}\n`);
  const counts = new Map();
  const times = new Map();
  const out = (...args) => print('stdout', format(...args));
  const fail = (...args) => print('stderr', format(...args));
  const elapsed = (label) => `${label}: ${(performance.now() - (times.get(label) ?? started)).toFixed(3)}ms`;
  const console = {
    log: out, info: out, debug: out, table: out,
    error: fail, warn: fail,
    trace: (...args) => {
      const frames = userFrames(new Error().stack).map((f) => f.text);
      print('stderr', [`Trace${args.length ? `: ${format(...args)}` : ''}`, ...frames].join('\n'));
    },
    dir: (value, options) => print('stdout', inspect(value, options)),
    group: (...args) => {
      if (args.length) out(...args);
      indent += '  ';
    },
    groupCollapsed: (...args) => console.group(...args),
    groupEnd: () => { indent = indent.slice(2); },
    assert: (condition, ...args) => {
      if (!condition) fail(args.length ? `Assertion failed: ${format(...args)}` : 'Assertion failed');
    },
    count: (label = 'default') => {
      counts.set(label, (counts.get(label) ?? 0) + 1);
      out(`${label}: ${counts.get(label)}`);
    },
    countReset: (label = 'default') => { counts.delete(label); },
    time: (label = 'default') => { times.set(label, performance.now()); },
    timeLog: (label = 'default') => out(elapsed(label)),
    timeEnd: (label = 'default') => {
      out(elapsed(label));
      times.delete(label);
    },
  };

  const writer = (stream, fd) => emitter({
    fd,
    isTTY: false,
    write(value, second, third) {
      write(stream, typeof value === 'string' ? value : decoder.decode(value));
      const callback = typeof second === 'function' ? second : third;
      if (callback) task(callback);
      return true;
    },
    end(value) { if (value !== undefined) this.write(value); },
  });
  const stdout = writer('stdout', 1);
  const stderr = writer('stderr', 2);

  const process = emitter({
    argv: ['/usr/local/bin/node', '/main.js'],
    env: {},
    platform: 'linux',
    version: 'v22.0.0',
    versions: { node: '22.0.0' },
    exitCode: undefined,
    stdin,
    stdout,
    stderr,
    cwd: () => '/',
    uptime: () => (performance.now() - started) / 1000,
    hrtime: Object.assign((since) => {
      const now = performance.now() / 1000;
      const time = [Math.floor(now), Math.floor((now % 1) * 1e9)];
      if (!since) return time;
      const nanos = (time[0] - since[0]) * 1e9 + (time[1] - since[1]);
      return [Math.floor(nanos / 1e9), nanos % 1e9];
    }, { bigint: () => BigInt(Math.floor(performance.now() * 1e6)) }),
    memoryUsage: () => ({ rss: 0, heapTotal: 0, heapUsed: 0, external: 0 }),
    nextTick: (callback, ...args) => { realQueueMicrotask(() => callback(...args)); },
    exit(code = process.exitCode ?? 0) {
      leave(code);
      throw new Stop();
    },
    added(event) {
      if (event === 'exit') exitHandlers.push((code) => process.emit('exit', code));
    },
  });

  /* -------------------------------------------------------------- modules */

  const isInput = (path) => path === 0 || path === '/dev/stdin';
  const missing = (path) => Object.assign(
    new Error(`ENOENT: no such file or directory, open '${path}'`), { code: 'ENOENT', errno: -2, path },
  );
  const writeTo = (target, data) => {
    if (target === 1 || target === '/dev/stdout') stdout.write(data);
    else if (target === 2 || target === '/dev/stderr') stderr.write(data);
    else throw Object.assign(new Error(`EROFS: files cannot be written here, open '${target}'`), { code: 'EROFS' });
  };
  const fs = {
    readFileSync(path, options) {
      if (!isInput(path)) throw missing(path);
      const wanted = typeof options === 'string' ? options : options?.encoding;
      return wanted ? input : NodeBuffer.from(input);
    },
    existsSync: (path) => isInput(path),
    writeFileSync: writeTo,
    writeSync: writeTo,
    appendFileSync: writeTo,
  };
  fs.promises = { readFile: async (path, options) => fs.readFileSync(path, options) };
  fs.readFile = (path, options, callback) => {
    const answer = typeof options === 'function' ? options : callback;
    task(() => {
      let data;
      try {
        data = fs.readFileSync(path, typeof options === 'function' ? undefined : options);
      } catch (error) {
        answer(error);
        return;
      }
      answer(null, data);
    });
  };
  const assert = createAssert();
  const util = {
    format, formatWithOptions, inspect,
    isDeepStrictEqual: (a, b) => deepEqual(a, b),
    promisify(original) {
      if (original[PROMISIFY]) return original[PROMISIFY];
      return function promisified(...args) {
        return new Promise((resolve, reject) => {
          original.call(this, ...args, (error, value) => (error ? reject(error) : resolve(value)));
        });
      };
    },
  };
  const modules = {
    fs, 'fs/promises': fs.promises, util, assert, 'assert/strict': assert, process, console,
    readline: { createInterface, promises: { createInterface: createPromiseInterface } },
    'readline/promises': { createInterface: createPromiseInterface },
    timers: { setTimeout, setInterval, setImmediate, clearTimeout: clearTimer, clearInterval: clearTimer, clearImmediate: clearTimer },
    'timers/promises': later,
  };
  const module = { exports: {}, id: '.', filename: '/main.js' };
  function require(name) {
    const key = String(name).replace(/^node:/, '');
    if (Object.hasOwn(modules, key)) return modules[key];
    throw Object.assign(new Error(`Cannot find module '${name}'`), { code: 'MODULE_NOT_FOUND' });
  }
  require.main = module;

  /* --------------------------------------------------------------- globals */

  const { fetch, WebSocket } = scope;
  const globals = {
    console, process, require, module, exports: module.exports, global: scope, Buffer: NodeBuffer,
    setTimeout, setInterval, setImmediate,
    clearTimeout: clearTimer, clearInterval: clearTimer, clearImmediate: clearTimer,
    // Node has neither of these, and a program calling them would only confuse its own result.
    postMessage: undefined, close: undefined,
    // The server's policy refuses both. They are counted so the refusal is seen before the end.
    fetch: fetch && ((...args) => {
      pending += 1;
      return fetch.apply(scope, args).finally(() => {
        pending -= 1;
        settle();
      });
    }),
    WebSocket: WebSocket && class extends WebSocket {
      constructor(...args) {
        super(...args);
        pending += 1;
        // A connection the policy refuses raises an error and, in some browsers, never closes.
        let ended = false;
        const end = () => {
          if (ended) return;
          ended = true;
          pending -= 1;
          settle();
        };
        this.addEventListener('error', end);
        this.addEventListener('close', end);
      }
    },
  };
  for (const [name, value] of Object.entries(globals)) {
    Object.defineProperty(scope, name, { value, writable: true, configurable: true });
  }

  /* ------------------------------------------------------------------ run */

  /** What is known about where an error happened. A line is given only when it is in the program. */
  function locate(error, event) {
    const lineCount = source.split(LINE_BREAK).length;
    if (!compiled) {
      const line = compileLinesAreTrue(evaluate) ? event.lineno : undefined;
      return { syntax: true, line: line >= 1 && line <= lineCount ? line : undefined };
    }
    const stack = isError(error) ? userFrames(error.stack) : [];
    if (stack.length) return { line: stack[0].line, frames: stack.map((frame) => frame.text) };
    const at = thrownAt(error, event, lineCount);
    // WebKit's stacks never name the file. One frame where it threw reads as other browsers' do, and
    // marks a SyntaxError raised by JSON.parse as raised while running.
    const frames = at && isError(error) && at.column > 0 ? [frameText(at.line, columnOn(at.line, at.column))] : [];
    return { line: at?.line, frames };
  }

  function uncaught(error, event) {
    event.preventDefault();
    if (done || error instanceof Stop) return;
    try {
      write('stderr', describe(error, locate(error, event)));
    } catch {
      // The error text itself passed the output limit, which write() has already reported.
    }
    finish('error');
  }
  scope.addEventListener('error', (event) => uncaught(event.error ?? event.message, event));
  scope.addEventListener('unhandledrejection', (event) => uncaught(event.reason, event));

  realSetTimeout(finish, caseMs, 'timeout');
  // Compiling and running are separate turns, and nothing here catches: the error event carries the
  // position, and `compiled` says whether the program ever started.
  realSetTimeout(() => {
    const main = evaluate(`${HEADER}${source}\n})\n//# sourceURL=main.js`);
    compiled = true;
    realSetTimeout(() => {
      settle();
      main.call(module.exports, module.exports, require, module, '/main.js', '/');
    }, 0);
  }, 0);
}
