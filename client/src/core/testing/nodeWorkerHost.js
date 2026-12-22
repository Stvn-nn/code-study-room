// Test support: gives the real JavaScript worker a browser-like global scope inside a Node worker
// thread, so the tests run exactly the code a browser would.
import process from 'node:process';
import vm from 'node:vm';
import { parentPort } from 'node:worker_threads';

const listeners = {};
function add(type, listener, options) {
  (listeners[type] ??= []).push({ listener, once: Boolean(options?.once) });
}
function dispatch(type, event) {
  const current = listeners[type] ?? [];
  listeners[type] = current.filter((entry) => !entry.once);
  for (const { listener } of current) listener(event);
}
const post = (message) => parentPort.postMessage(message);
Object.assign(globalThis, { self: globalThis, addEventListener: add, postMessage: post });

// A browser's error event carries the line number. Node only offers it for a syntax error, by
// compiling the program again.
let source = '';
function lineOf(error) {
  if (error?.name === 'SyntaxError') {
    try {
      new vm.Script(source, { filename: 'main.js' });
    } catch (compileError) {
      return Number(/main\.js:(\d+)/.exec(compileError.stack)?.[1]) || undefined;
    }
  }
  return undefined;
}

// Refuses connections the way Chromium does under the runner's policy: fetch rejects, and a socket
// raises an error event with no close event. Node's own versions would also need Node's Buffer.
const soon = setImmediate;
globalThis.fetch = () => new Promise((_, reject) => { soon(() => reject(new TypeError('Failed to fetch'))); });
globalThis.WebSocket = class extends EventTarget {
  constructor() {
    super();
    soon(() => this.dispatchEvent(new Event('error')));
  }
};

const event = (fields) => ({ ...fields, preventDefault() {} });
process.on('uncaughtException', (error) => dispatch('error', event({ error, lineno: lineOf(error) })));
process.on('unhandledRejection', (reason) => dispatch('unhandledrejection', event({ reason })));
parentPort.on('message', (data) => {
  source = data.source ?? '';
  dispatch('message', { data });
});

await import('../javascriptRunner.js');
