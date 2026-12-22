// Test support: a Node worker thread that looks like a browser Worker to browserRunner.js.
import path from 'node:path';
import { Worker } from 'node:worker_threads';

// From the repository root, where the tests run. A URL built from import.meta.url would be rewritten.
const HOST = path.resolve('client/src/core/testing/nodeWorkerHost.js');

export function createNodeWorker() {
  const thread = new Worker(HOST, { stdout: true, stderr: true });
  const worker = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => thread.postMessage(message),
    terminate: () => { thread.terminate(); },
  };
  thread.on('message', (data) => worker.onmessage?.({ data }));
  thread.on('error', () => worker.onerror?.({}));
  return worker;
}
