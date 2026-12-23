// The document reader with the real engines from the installed packages, for tests in Node. Only the
// canvas differs from the browser, where documentWorker.js supplies it.
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { loadPyodide } from 'pyodide';
import { createDocumentReader } from '../reader/documentReader.js';
import { createTextRecognizer } from '../reader/textRecognizer.js';

const require = createRequire(import.meta.url);
const pdfFolder = path.dirname(require.resolve('pdfjs-dist/package.json'));

class CanvasFactory {
  create(width, height) { const canvas = createCanvas(width, height); return { canvas, context: canvas.getContext('2d') }; }
  reset(entry, width, height) { Object.assign(entry.canvas, { width, height }); }
  destroy(entry) { Object.assign(entry, { canvas: null, context: null }); }
}
class BinaryDataFactory {
  async fetch({ kind, filename }) {
    const folder = { cMapUrl: 'cmaps', standardFontDataUrl: 'standard_fonts', wasmUrl: 'wasm' }[kind];
    return new Uint8Array(await readFile(path.join(pdfFolder, folder, filename)));
  }
}
const once = (load) => { let promise; return () => (promise ??= load()); };

export const nodeReader = (overrides = {}) => createDocumentReader({
  platform: {
    createCanvas,
    toJpeg: async (canvas) => new Uint8Array(await canvas.encode('jpeg', 68)),
    decodeImage: (bytes) => loadImage(Buffer.from(bytes)),
    pdfOptions: { CanvasFactory, BinaryDataFactory },
  },
  loadPython: once(async () => {
    const python = await loadPyodide();
    python.runPython(await readFile(path.resolve('client/src/core/reader/document.py'), 'utf8'));
    return python;
  }),
  loadPdf: once(async () => {
    await import('pdfjs-dist/legacy/build/pdf.worker.mjs');
    return import('pdfjs-dist/legacy/build/pdf.mjs');
  }),
  loadRecognizer: once(async () => {
    const data = gunzipSync(await readFile(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz')));
    return createTextRecognizer(require('tesseract.js-core/tesseract-core-simd-lstm.js'), data);
  }),
  ...overrides,
});
