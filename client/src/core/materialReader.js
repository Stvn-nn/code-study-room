// The page side of reading study files in the host's own browser. It owns the worker, hands it the library
// files it asks for, and ends it when a file takes too long.
import { RoomError } from '@codestudy/shared';
import englishUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url';
import lockUrl from 'pyodide/pyodide-lock.json?url';
import stdlibUrl from 'pyodide/python_stdlib.zip?url';
import pythonUrl from 'pyodide/pyodide.asm.wasm?url';
import recognizerUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm?url';
import DocumentWorker from './documentWorker.js?worker';

const READ_MS = 180_000;
const IDLE_MS = 60_000;
const TOO_LONG = 'Reading this file took too long. Try fewer pages, or paste the text.';
const NOT_LOADED = 'The parts that read files did not load. Check your connection and try again.';
const CRASHED = 'This file could not be read safely. Check its format, or paste the text.';

// Letter shapes and character tables that some PDFs expect the reader to have.
const pdfFiles = import.meta.glob([
  '../../../node_modules/pdfjs-dist/cmaps/*.bcmap', '../../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
  '../../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg,qcms_bg}.wasm',
], { query: '?url&no-inline', import: 'default', eager: true });
const FILES = {
  'python/wasm': pythonUrl, 'python/stdlib': stdlibUrl, 'python/lock': lockUrl, 'recognizer/wasm': recognizerUrl, 'recognizer/english': englishUrl,
};

async function fetchFile(name) {
  const url = Object.hasOwn(FILES, name) ? FILES[name] : pdfFiles[`../../../node_modules/pdfjs-dist/${name}`];
  if (!url) return null;
  const response = await globalThis.fetch(url);
  if (!response.ok) throw new Error('A library file did not arrive.');
  return response.arrayBuffer();
}

export function createMaterialReader({
  createWorker = () => new DocumentWorker(), loadFile = fetchFile, readMs = READ_MS, idleMs = IDLE_MS,
} = {}) {
  let worker = null;
  let idle = null;
  let queue = Promise.resolve();

  function end() {
    clearTimeout(idle);
    worker?.terminate();
    worker = null;
  }

  async function run(file, { first, last, plain, signal }) {
    signal?.throwIfAborted();
    const bytes = await file.arrayBuffer();
    signal?.throwIfAborted();
    clearTimeout(idle);
    worker ??= createWorker();
    const mine = worker;
    let missing = false;
    return new Promise((resolve, reject) => {
      const finish = (settle, value, stop = false) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        mine.onmessage = null;
        mine.onerror = null;
        // It holds a lot of memory, so it does not stay for long.
        if (stop) end(); else idle = setTimeout(end, idleMs);
        settle(value);
      };
      const refuse = (message, stop) => finish(reject, new RoomError('MATERIAL_REJECTED', message), stop);
      const cancel = () => finish(reject, signal.reason, true);
      const timer = setTimeout(() => refuse(TOO_LONG, true), readMs);
      signal?.addEventListener('abort', cancel, { once: true });
      mine.onerror = (event) => { event?.preventDefault?.(); refuse(missing ? NOT_LOADED : CRASHED, true); };
      mine.onmessage = ({ data }) => {
        if (data?.type === 'need') {
          loadFile(data.name).catch(() => { missing = true; return null; })
            .then((found) => mine.postMessage({ type: 'file', name: data.name, bytes: found }, found ? [found] : []));
        } else if (data?.type === 'done') finish(resolve, data.result);
        else if (data?.type === 'refused') refuse(missing ? NOT_LOADED : data.message, missing);
      };
      mine.postMessage({ type: 'read', name: file.name, bytes, first, last, plain }, [bytes]);
    });
  }

  return {
    /**
     * Reads one file at a time. Resolves to { pages: [{ number, text, notes, image }], items }, or rejects
     * with a RoomError whose message can be shown, or with the signal's reason.
     */
    read(file, { first = 1, last = 12, plain = false, signal } = {}) {
      const result = queue.then(() => run(file, { first, last, plain, signal }));
      queue = result.catch(() => {});
      return result;
    },
    close: end,
  };
}
