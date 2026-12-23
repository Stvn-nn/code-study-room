// Measures a PDF for document.py: where each piece of visible text stands, the lines and pictures around
// it, and a picture of the page for the host. It decides nothing about questions.
import { Refused } from './refused.js';

export const MAX_PAGES = 12;
const LONGEST_SIDE = 2050;
const PREVIEW = { width: 1050, height: 1350 };
const CONTRAST = 24; // the least difference in gray, of 255, between ink and paper that a reader can see
const TINY = 3; // points

const area = ([x0, y0, x1, y1]) => Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
const packed = (text) => text.replace(/\s+/g, '');

/** The gray value of every pixel. */
export function grayOf(canvas) {
  const { data, width, height } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < gray.length; i += 1) gray[i] = (data[i * 4] * 299 + data[i * 4 + 1] * 587 + data[i * 4 + 2] * 114) / 1000;
  return { gray, width, height };
}

/** Whether anything can be seen in a box of the page. */
function hasInk({ gray, width, height }, [x0, y0, x1, y1]) {
  const [left, top] = [Math.max(0, Math.floor(x0)), Math.max(0, Math.floor(y0))];
  const [right, bottom] = [Math.min(width, Math.floor(x1) + 1), Math.min(height, Math.floor(y1) + 1)];
  let low = 255;
  let high = 0;
  for (let y = top; y < bottom; y += 1) {
    for (let x = left; x < right; x += 1) {
      const value = gray[y * width + x];
      if (value < low) low = value;
      if (value > high) high = value;
    }
    if (high - low >= CONTRAST) return true;
  }
  return false;
}

/** A JPEG small enough to show beside the question. */
export async function previewOf(platform, canvas) {
  const shrink = Math.min(1, PREVIEW.width / canvas.width, PREVIEW.height / canvas.height);
  const small = platform.createCanvas(Math.max(1, Math.round(canvas.width * shrink)), Math.max(1, Math.round(canvas.height * shrink)));
  const context = small.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, small.width, small.height);
  return platform.toJpeg(small);
}

/**
 * Follow the page's drawing instructions. Returns boxes in page coordinates from the top left:
 * pictures, painted shapes, the straight lines tables are made of, and the text that is never painted.
 */
function drawingsOf(pdfjs, { fnArray, argsArray }, viewport) {
  const { OPS, Util } = pdfjs;
  const pictures = [];
  const shapes = [];
  const rules = [];
  const text = { shown: '', unseen: '' };
  const fresh = { matrix: viewport.transform, mode: 0, alpha: 1, white: false };
  let state = fresh;
  const stack = [];
  const place = (box) => {
    const [x0, y0] = move(box[0], box[1]);
    const [x1, y1] = move(box[2], box[3]);
    return [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)];
  };
  function move(x, y) {
    const [a, b, c, d, e, f] = state.matrix;
    return [a * x + c * y + e, b * x + d * y + f];
  }
  /** Straight pieces of a path. A thin filled box is how many programs draw a line. */
  function addRules(path, stroked) {
    const corners = [];
    const flush = () => {
      if (stroked) for (let i = 1; i < corners.length; i += 1) rules.push(place([...corners[i - 1], ...corners[i]]));
      else if (corners.length) {
        const xs = corners.map(([x]) => x);
        const ys = corners.map(([, y]) => y);
        const box = place([Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]);
        if (box[2] - box[0] < TINY || box[3] - box[1] < TINY) rules.push(box);
      }
      corners.length = 0;
    };
    for (let i = 0; i < path.length;) {
      const kind = path[i];
      if (kind === 0) { flush(); corners.push([path[i + 1], path[i + 2]]); i += 3; }
      else if (kind === 1) { corners.push([path[i + 1], path[i + 2]]); i += 3; }
      else if (kind === 4) { if (corners.length) corners.push(corners[0]); i += 1; }
      else { corners.length = 0; i += kind === 2 ? 7 : 5; }
    }
    flush();
  }

  const strokes = new Set([OPS.stroke, OPS.closeStroke, OPS.fillStroke, OPS.eoFillStroke, OPS.closeFillStroke, OPS.closeEOFillStroke]);
  const fills = new Set([OPS.fill, OPS.eoFill]);
  const images = new Set([
    OPS.paintImageXObject, OPS.paintInlineImageXObject, OPS.paintImageMaskXObject, OPS.paintInlineImageXObjectGroup,
    OPS.paintImageMaskXObjectGroup, OPS.paintImageXObjectRepeat, OPS.paintImageMaskXObjectRepeat,
  ]);
  fnArray.forEach((op, at) => {
    const args = argsArray[at];
    if (op === OPS.save) stack.push(state);
    else if (op === OPS.restore) state = stack.pop() ?? fresh;
    else if (op === OPS.transform) state = { ...state, matrix: Util.transform(state.matrix, args) };
    else if (op === OPS.paintFormXObjectBegin) {
      stack.push(state);
      if (args[0]) state = { ...state, matrix: Util.transform(state.matrix, args[0]) };
    } else if (op === OPS.paintFormXObjectEnd) state = stack.pop() ?? fresh;
    else if (op === OPS.setTextRenderingMode) state = { ...state, mode: args[0] };
    else if (op === OPS.setFillRGBColor) state = { ...state, white: /^#f{6}$/.test(args[0]) };
    else if (op === OPS.setGState) {
      for (const [key, value] of args[0]) if (key === 'ca') state = { ...state, alpha: value };
    } else if (op === OPS.showText) {
      const said = packed(args[0].map((glyph) => glyph?.unicode ?? '').join(''));
      text[state.mode === 3 || state.mode === 7 || state.alpha === 0 ? 'unseen' : 'shown'] += said;
    } else if (images.has(op)) pictures.push(place([0, 0, 1, 1]));
    else if (op === OPS.constructPath) {
      const [paint, [path], bounds] = args;
      const stroked = strokes.has(paint);
      if (!path || !bounds || !(stroked || (fills.has(paint) && !state.white))) return;
      shapes.push(place(bounds));
      addRules(path, stroked);
    }
  });
  const page = viewport.width * viewport.height;
  return { pictures, rules, text, shapes: shapes.filter((box) => area(box) < page * 0.9) };
}

/** Text runs with their boxes, in the order the document stores them. */
function runsOf(pdfjs, { items, styles }, viewport) {
  const runs = [];
  let line = 0;
  let before = null;
  for (const item of items) {
    if (item.str === undefined) continue;
    if (item.str.trim()) {
      const [a, b, c, d, x, y] = pdfjs.Util.transform(viewport.transform, item.transform);
      const size = Math.hypot(c, d);
      const style = styles[item.fontName] ?? {};
      const flat = Math.abs(a) >= 0.9 * Math.hypot(a, b) && a > 0;
      const [up, down] = [style.ascent || 0.9, style.descent || -0.2];
      const run = { text: item.str, size, flat, x0: x, y0: y - up * size, x1: x + item.width, y1: y - down * size, font: item.fontName, family: style.fontFamily ?? '' };
      if (before) {
        // Columns and table cells can share a baseline, so a wide gap starts another line.
        const gap = run.x0 - before.x1;
        if (gap > size || gap < -size || Math.abs(y - before.base) > size * 0.5) line += 1;
        else if (gap > size * 0.12 && !/\s$/.test(before.text)) before.text += ' ';
      }
      runs.push({ ...run, line });
      before = runs.at(-1);
      before.base = y;
    }
    if (item.hasEOL) { line += 1; before = null; }
  }
  return runs;
}

/**
 * pdf.js joins words that stand close together, also when the wall of a table runs between them. Letters
 * are not all equally wide, so the cut goes to the space nearest to where the wall should be.
 */
function cutAtWalls(run, rules) {
  const middle = (run.y0 + run.y1) / 2;
  const letter = (run.x1 - run.x0) / run.text.length;
  const cuts = new Map(); // place of a space in the text -> x of the wall
  for (const [x0, y0, x1, y1] of rules) {
    if (x1 - x0 >= TINY || y1 - y0 <= TINY || y0 > middle || y1 < middle || x0 <= run.x0 + 1 || x1 >= run.x1 - 1) continue;
    const wanted = (x0 - run.x0) / letter;
    const near = [...run.text.matchAll(/\s+/g)].map((m) => m.index).filter((i) => i > 0).sort((a, b) => Math.abs(a - wanted) - Math.abs(b - wanted))[0];
    if (near !== undefined && Math.abs(near - wanted) <= 3 + run.text.length * 0.1 && !cuts.has(near)) cuts.set(near, x0);
  }
  const parts = [];
  let [from, left] = [0, run.x0];
  for (const [at, wall] of [...cuts].sort(([a], [b]) => a - b)) {
    parts.push({ ...run, text: run.text.slice(from, at), x0: left, x1: wall - 2 });
    [from, left] = [at + 1, wall + 2];
  }
  parts.push({ ...run, text: run.text.slice(from).trimStart(), x0: left });
  // Pieces of one line are joined again without a space, so every part becomes a line of its own.
  return parts.map((part, i) => ({ ...part, line: `${run.line}${i ? `.${i}` : ''}` }));
}

const MONO = /cour|mono|consol|menlo|fixed|typewriter|code/i;
/** Fonts with one width for every letter. The name often says so. The widths always do. */
function monoFonts(page, runs) {
  const widths = new Map();
  for (const { font, text, x0, x1, size } of runs) {
    if (text.length < 4) continue;
    const seen = widths.get(font) ?? [];
    seen.push((x1 - x0) / text.length / size);
    widths.set(font, seen);
  }
  const out = new Set();
  for (const run of runs) {
    if (out.has(run.font)) continue;
    let name = run.family;
    try { name += ` ${page.commonObjs.get(run.font).name}`; } catch { /* the font never loaded */ }
    const seen = widths.get(run.font) ?? [];
    const even = seen.length >= 3 && Math.max(...seen) - Math.min(...seen) < 0.01;
    if (MONO.test(name) || even) out.add(run.font);
  }
  return out;
}

async function measure(pdfjs, page, { platform, recognize, plain }) {
  const viewport = page.getViewport({ scale: 1 });
  const scale = Math.min(2.8, LONGEST_SIDE / Math.max(1, viewport.width, viewport.height));
  // Read before drawing, which changes the stored paths.
  const { pictures, shapes, rules, text } = drawingsOf(pdfjs, await page.getOperatorList(), viewport);
  const runs = runsOf(pdfjs, await page.getTextContent(), viewport).flatMap((run) => cutAtWalls(run, rules));
  const large = page.getViewport({ scale });
  const canvas = platform.createCanvas(Math.max(1, Math.floor(large.width)), Math.max(1, Math.floor(large.height)));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  await page.render({ canvas: null, canvasContext: context, viewport: large }).promise;

  const pixels = grayOf(canvas);
  const mono = monoFonts(page, runs);
  const scan = pictures.some((box) => area(box) >= viewport.width * viewport.height * 0.6);
  const found = { number: page.pageNumber, width: viewport.width, hidden: false, rotated: false, layered: false, pieces: [] };
  for (const run of runs) {
    if (!run.flat) { found.rotated = true; continue; }
    const words = packed(run.text);
    const unseen = text.unseen.includes(words) && !text.shown.includes(words);
    // A transparent layer over a full-page picture is the scan's own recognized text.
    if (unseen && scan) found.layered = true;
    const box = [run.x0, run.y0, run.x1, run.y1];
    if ((unseen && !scan) || run.size < TINY || !hasInk(pixels, box.map((v) => v * scale))) { found.hidden = true; continue; }
    found.pieces.push({ box, text: run.text, line: run.line, mono: mono.has(run.font) });
  }
  const letters = found.pieces.map((p) => p.text).join('').trim().length;
  // Too little text beside a picture: the words are probably in the picture.
  const picture = (letters < 32 && pictures.length > 0) || (letters === 0 && shapes.length > 0) || plain;
  return {
    ...found, pictures, shapes, rules, picture, recognized: picture ? await recognize(canvas) : null, image: await previewOf(platform, canvas),
  };
}

/** Every page from `first` to `last`. */
export async function readPdfPages(pdfjs, bytes, { first, last, plain, platform, recognize }) {
  const start = new TextDecoder('latin1').decode(bytes.subarray(0, 1024));
  if (!start.includes('%PDF-')) throw new Refused('This is not a PDF file.');
  const task = pdfjs.getDocument({
    data: bytes, verbosity: 0, disableFontFace: true, useSystemFonts: false, enableXfa: false, useWorkerFetch: false, disableWorkerRendering: true,
    cMapUrl: 'cmaps/', cMapPacked: true, standardFontDataUrl: 'standard_fonts/', wasmUrl: 'wasm/', maxImageSize: 60_000_000, ...platform.pdfOptions,
  });
  try {
    const doc = await task.promise.catch((error) => {
      throw error?.name === 'PasswordException' ? new Refused('Remove the password from the PDF first.') : error;
    });
    if (!doc.numPages || doc.numPages > MAX_PAGES) throw new Refused(`Choose a PDF with 1 to ${MAX_PAGES} pages.`);
    const pages = [];
    for (let number = first; number <= Math.min(last, doc.numPages); number += 1) {
      const page = await doc.getPage(number);
      pages.push(await measure(pdfjs, page, { platform, recognize, plain }));
      page.cleanup();
    }
    return pages;
  } finally { await task.destroy(); }
}
