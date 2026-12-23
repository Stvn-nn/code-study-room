// Reads one file into pages and questions. It has no network and no page to touch: `platform` gives it
// canvases, and each engine is started only when a file needs it.
import { CODE_EXTENSIONS, extensionOf, fileLanguage, IMAGE_EXTENSIONS, MATERIAL_EXTENSIONS } from '@codestudy/shared';
import { grayOf, MAX_PAGES, previewOf, readPdfPages } from './pdfPages.js';
import { Refused } from './refused.js';

const MAX_PIXELS = 50_000_000; // more than any phone camera makes by default
const LONGEST_SIDE = 2100;
const KINDS = { '.pdf': 'pdf', '.docx': 'word', '.pptx': 'slides' };
const SIGNATURES = [
  ['image/jpeg', (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff],
  ['image/png', (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47],
  ['image/webp', (b) => String.fromCharCode(...b.subarray(0, 4), ...b.subarray(8, 12)) === 'RIFFWEBP'],
];
export const UNREADABLE_FILE = 'This file could not be read safely. Check its format, or paste the text.';

function kindOf(extension) {
  if (IMAGE_EXTENSIONS.includes(extension)) return 'image';
  if (CODE_EXTENSIONS.includes(extension)) return 'code';
  return KINDS[extension] ?? 'text';
}

/**
 * `loadPython` resolves to a started Pyodide with document.py in it. `loadPdf` resolves to pdf.js.
 * `loadRecognizer` resolves to the function made by createTextRecognizer.
 */
export function createDocumentReader({ platform, loadPython, loadPdf, loadRecognizer }) {
  // Without the recognizer a picture is still shown, and the host types its text.
  const recognize = async (canvas) => {
    try { return (await loadRecognizer())(grayOf(canvas)); } catch { return ''; }
  };

  async function readImage(bytes) {
    const type = SIGNATURES.find(([, matches]) => matches(bytes))?.[0];
    if (!type) throw new Refused('This is not a JPEG, PNG or WebP picture.');
    const picture = await platform.decodeImage(bytes, type);
    if (picture.width * picture.height > MAX_PIXELS) throw new Refused('Use a picture under 50 megapixels.');
    const shrink = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
    const canvas = platform.createCanvas(Math.max(1, Math.round(picture.width * shrink)), Math.max(1, Math.round(picture.height * shrink)));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.fillStyle = 'white';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(picture, 0, 0, canvas.width, canvas.height);
    return { given: await recognize(canvas), images: new Map([[1, await previewOf(platform, canvas)]]) };
  }

  async function open(kind, bytes, options) {
    if (kind === 'image') return readImage(bytes);
    if (kind !== 'pdf') return { given: null, images: new Map() };
    const found = await readPdfPages(await loadPdf(), bytes, { ...options, platform, recognize });
    return { given: found.map(({ image: _image, ...page }) => page), images: new Map(found.map((p) => [p.number, p.image])) };
  }

  /**
   * Resolves to { pages: [{ number, text, notes, image }], items }. An image is JPEG bytes or null.
   * `plain` reads a PDF again from its picture instead of its text. Rejects with Refused, or with
   * an ordinary error for a file that breaks a reader.
   */
  return async function read({ name, bytes, first = 1, last = MAX_PAGES, plain = false }) {
    const extension = extensionOf(name);
    if (!MATERIAL_EXTENSIONS.includes(extension)) throw new Refused('This file type is not supported.');
    const kind = kindOf(extension);
    const { given, images } = await open(kind, bytes, { first, last, plain });
    const python = await loadPython();
    const describe = python.globals.get('describe');
    const passed = given === null ? python.toPy(bytes) : JSON.stringify(given);
    try {
      const result = JSON.parse(describe(kind, passed, JSON.stringify({ first, last, plain, python: fileLanguage(name) === 'Python' })));
      if (result.error) throw new Refused(result.error);
      return { pages: result.pages.map((page) => ({ ...page, image: images.get(page.number) ?? null })), items: result.items };
    } finally {
      passed?.destroy?.();
      describe.destroy();
    }
  };
}
