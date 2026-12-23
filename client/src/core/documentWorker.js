// The worker that reads a study file. The server gives it a policy that refuses every network request, so
// a file can neither send anything nor load anything. The page hands over the few library files it asks for.
import { loadPyodide } from 'pyodide';
import createPyodideModule from 'pyodide/pyodide.asm.mjs';
import { createDocumentReader, UNREADABLE_FILE } from './reader/documentReader.js';
import { Refused } from './reader/refused.js';
import program from './reader/document.py?raw';

const waiting = new Map(); // library file -> { promise, resolve, reject }

/** A library file from the page. Each is asked for once. */
function need(name) {
  let entry = waiting.get(name);
  if (!entry) {
    entry = Promise.withResolvers ? Promise.withResolvers() : {};
    if (!entry.promise) entry.promise = new Promise((resolve, reject) => { Object.assign(entry, { resolve, reject }); });
    waiting.set(name, entry);
    self.postMessage({ type: 'need', name });
  }
  return entry.promise;
}
const once = (load) => { let promise; return () => (promise ??= load().catch((error) => { promise = null; throw error; })); };

async function loadPython() {
  const [wasm, stdlib, lock] = await Promise.all(['python/wasm', 'python/stdlib', 'python/lock'].map(need));
  const files = [['pyodide.asm.wasm', wasm, 'application/wasm'], ['python_stdlib.zip', stdlib, 'application/zip']];
  const realFetch = self.fetch;
  self.fetch = async (request) => {
    const url = String(request?.url ?? request);
    const found = files.find(([name]) => url.includes(name));
    if (!found) throw new TypeError('This worker has no network.');
    return new Response(found[1], { headers: { 'Content-Type': found[2] } });
  };
  try {
    const python = await loadPyodide({ createPyodideModule, lockFileContents: new TextDecoder().decode(lock), indexURL: '/assets/runner/' });
    python.runPython(program);
    return python;
  } finally { self.fetch = realFetch; }
}

async function loadPdf() {
  // The second file makes pdf.js do its work right here instead of in a worker of its own.
  const [pdfjs] = await Promise.all([import('pdfjs-dist/legacy/build/pdf.min.mjs'), import('pdfjs-dist/legacy/build/pdf.worker.min.mjs')]);
  return pdfjs;
}

async function loadRecognizer() {
  const [{ default: createModule }, { createTextRecognizer }, wasmBinary, packed] = await Promise.all([
    import('tesseract.js-core/tesseract-core-simd-lstm.js'), import('./reader/textRecognizer.js'), need('recognizer/wasm'), need('recognizer/english'),
  ]);
  const data = new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip')));
  return createTextRecognizer(createModule, new Uint8Array(await data.arrayBuffer()), { wasmBinary });
}

const createCanvas = (width, height) => new OffscreenCanvas(width, height);
class CanvasFactory {
  create(width, height) {
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext('2d', { willReadFrequently: true }) };
  }

  reset({ canvas }, width, height) { Object.assign(canvas, { width, height }); }

  destroy(entry) {
    Object.assign(entry.canvas, { width: 0, height: 0 });
    Object.assign(entry, { canvas: null, context: null });
  }
}
class BinaryDataFactory {
  fetch({ kind, filename }) {
    return need(`${{ cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }[kind]}/${filename}`).then((bytes) => new Uint8Array(bytes.slice(0)));
  }
}
// Page filters need a document, which a worker does not have. They only change how a few pictures look.
const none = () => 'none';
class FilterFactory {
  addFilter = none;
  addHCMFilter = none;
  addAlphaFilter = none;
  addLuminosityFilter = none;
  addKnockoutFilter = none;
  addHighlightHCMFilter = none;
  addSelectionHCMFilter = none;
  addSelectionFilter = none;
  createSelectionStyle() { return null; }
  destroy() {}
}

const read = createDocumentReader({
  platform: {
    createCanvas,
    toJpeg: async (canvas) => new Uint8Array(await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.68 })).arrayBuffer()),
    // The picture is turned the way the camera was held.
    decodeImage: (bytes, type) => createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' }),
    pdfOptions: { CanvasFactory, BinaryDataFactory, FilterFactory },
  },
  loadPython: once(loadPython), loadPdf: once(loadPdf), loadRecognizer: once(loadRecognizer),
});

self.onmessage = async ({ data }) => {
  if (data?.type === 'file') {
    const entry = waiting.get(data.name);
    if (data.bytes) entry?.resolve(data.bytes);
    else {
      waiting.delete(data.name);
      entry?.reject(new Error('A library file did not arrive.'));
    }
  } else if (data?.type === 'read') {
    try {
      const { name, bytes, first, last, plain } = data;
      const result = await read({ name, bytes: new Uint8Array(bytes), first, last, plain });
      self.postMessage({ type: 'done', result }, result.pages.flatMap((page) => (page.image ? [page.image.buffer] : [])));
    } catch (error) {
      self.postMessage({ type: 'refused', message: error instanceof Refused ? error.message : UNREADABLE_FILE });
    }
  }
};
