// Text recognition with Tesseract. It works on a gray picture in memory. Lines are put back together from
// where each word stands, so indented code in a photo stays indented.
const LEAST_INK = 0.0005; // a page with less than this share of dark pixels is blank
const LEAST_SURE = 30; // of 100. Below this the engine is guessing at a drawing
const RULE = { length: 90, thickness: 8 }; // pixels. Longer than any stroke of a letter, and thin
const WORD = '5'; // the level of a word in the engine's table

const middleOf = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

/** Text from the engine's table of words: level, page, block, paragraph, line, word, left, top, width, height, sureness, text. */
export function textFromWords(table) {
  const lines = [];
  let last = null;
  for (const row of table.split('\n')) {
    const cells = row.split('\t');
    const text = cells.slice(11).join('\t').trim();
    if (cells[0] !== WORD || !text) continue;
    const paragraph = cells.slice(1, 4).join();
    const key = `${paragraph},${cells[4]}`;
    if (last?.key !== key) lines.push(last = { key, paragraph, words: [] });
    last.words.push({ text, left: Number(cells[6]), width: Number(cells[8]), height: Number(cells[9]), top: Number(cells[7]), sure: Number(cells[10]) });
  }
  const kept = lines.filter(({ words }) => words.reduce((sum, w) => sum + w.sure, 0) / words.length >= LEAST_SURE);
  if (!kept.length) return '';
  const letter = middleOf(kept.flatMap(({ words }) => words.filter((w) => w.text.length > 2).map((w) => w.width / w.text.length))) || 1;
  const margin = Math.min(...kept.map(({ words }) => words[0].left));
  return kept.map(({ paragraph, words }, at) => {
    let indent = Math.round((words[0].left - margin) / letter);
    if (Math.abs(indent - 4 * Math.round(indent / 4)) === 1) indent = 4 * Math.round(indent / 4); // letters in a photo are not all equally wide
    let line = ' '.repeat(indent);
    // Small differences from the margin are a tilted photo, not an indent.
    if (line.length < 2) line = '';
    words.forEach((word, i) => {
      const gap = i ? (word.left - words[i - 1].left - words[i - 1].width) / letter : 0;
      line += `${i ? ' '.repeat(gap > 3 ? 4 : 1) : ''}${word.text}`;
    });
    return at && kept[at - 1].paragraph !== paragraph ? `\n${line}` : line;
  }).join('\n');
}

/**
 * A copy of the picture without the long thin lines of tables and boxes. With them the engine takes a
 * whole table for a drawing and leaves its words out.
 */
export function withoutRules(gray, width, height) {
  const clean = gray.slice();
  const dark = (x, y) => x >= 0 && y >= 0 && x < width && y < height && gray[y * width + x] < 128;
  // `along` steps through a line and `across` leaves it.
  const sweep = (outer, inner, at) => {
    for (let o = 0; o < outer; o += 1) {
      for (let from = 0; from < inner; from += 1) {
        if (!dark(...at(o, from))) continue;
        let to = from;
        while (to < inner && dark(...at(o, to))) to += 1;
        if (to - from >= RULE.length) {
          for (let i = from; i < to; i += 1) {
            let [low, high] = [o, o];
            while (o - low < RULE.thickness && dark(...at(low - 1, i))) low -= 1;
            while (high - low < RULE.thickness && dark(...at(high + 1, i))) high += 1;
            const [x, y] = at(o, i);
            if (high - low < RULE.thickness) clean[y * width + x] = 255;
          }
        }
        from = to;
      }
    }
  };
  sweep(height, width, (o, i) => [i, o]);
  sweep(width, height, (o, i) => [o, i]);
  return clean;
}

/** `createModule` starts the engine, `data` is its model of English and `options` are for the module. */
export async function createTextRecognizer(createModule, data, options = {}) {
  const engine = await createModule({ TesseractProgress() {}, print() {}, printErr() {}, ...options });
  engine.FS.writeFile('eng.traineddata', data);
  const api = new engine.TessBaseAPI();
  if (api.Init(null, 'eng', engine.OEM_LSTM_ONLY)) throw new Error('The text recognizer did not start.');

  /** The text in a picture given as gray values, or an empty string. */
  return ({ gray, width, height }) => {
    let dark = 0;
    for (const value of gray) if (value < 128) dark += 1;
    if (dark < gray.length * LEAST_INK) return '';
    const head = new TextEncoder().encode(`P5\n${width} ${height}\n255\n`);
    const image = new Uint8Array(head.length + gray.length);
    image.set(head);
    image.set(withoutRules(gray, width, height), head.length);
    engine.FS.writeFile('/input', image);
    try {
      if (api.SetImageFile(1, 0) === 1) return '';
      api.Recognize(null);
      return textFromWords(api.GetTSVText(0));
    } finally { api.Clear(); }
  };
}
