// The real engines read real files: pdf.js, Tesseract and CPython from the installed packages.
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { MaterialUploadSchema } from '@codestudy/shared';
import { createDocuments } from '../../../../tests/fixtures/documents.js';
import { nodeReader } from '../testing/nodeReader.js';
import { Refused } from './refused.js';
import { textFromWords, withoutRules } from './textRecognizer.js';

let documents;
let folder;
let readFile;
beforeAll(async () => {
  documents = createDocuments();
  folder = await mkdtemp(path.join(os.tmpdir(), 'csr-reader-'));
  readFile = nodeReader();
  await readFile({ name: 'warm-up.txt', bytes: new TextEncoder().encode('Print n.') });
}, 60_000);
afterAll(() => rm(folder, { recursive: true }));

async function read(name, options) {
  const result = await readFile({ name, bytes: new Uint8Array(documents[name]), ...options });
  // Whatever is read must be something the server accepts.
  const pages = result.pages.map((p) => ({ ...p, image: p.image && Buffer.from(p.image).toString('base64') }));
  expect(MaterialUploadSchema.safeParse({ name, bytes: documents[name].length, language: null, pages, items: result.items }).error).toBeUndefined();
  return result;
}
const readText = (text, name = 'notes.md') => readFile({ name, bytes: new Uint8Array(Buffer.from(text)) });
const texts = (result) => result.items.map((i) => i.text);

describe('PDF files', () => {
  test('a question that continues on the next page stays one question without headers and page numbers', async () => {
    const result = await read('exam.pdf');
    expect(texts(result)).toEqual([
      '1. Read two integers a and b, one per line.\nPrint their sum on one line.\n\nDo not use the sum function.', '2. Read a list of integers.\nPrint the largest one.',
    ]);
    expect(result.items.map((i) => [i.startPage, i.endPage, i.method])).toEqual([[1, 2, 'pdf-text'], [2, 2, 'pdf-text']]);
    for (const page of result.pages) expect([...page.image.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
  });
  test('two columns are read one after the other and say so', async () => {
    const { items } = await read('columns.pdf');
    expect(items.map((i) => i.text.split('\n').at(-1))).toEqual([expect.stringContaining('Review sheet'), '1 through n.', 'in upper case.', 'are negative.', 'on one line.']);
    expect(items[0].heading).toBe(true);
    expect(items[1].notes.join()).toContain('Two columns');
  });
  test('the second way of reading looks at the picture and ignores columns', async () => {
    const { items } = await read('columns.pdf', { plain: true });
    expect(items[0].method).toBe('ocr');
    expect(items[1].text).toMatch(/1\. Read n and print {2,}3\. Read a list and/);
  });
  test('the second way of reading keeps the words of a ruled table', async () => {
    const { items } = await read('table.pdf', { plain: true });
    expect(items).toHaveLength(2);
    expect(items[0].text).toMatch(/Shop +Items +Price\nNorth +3 +5\nSouth +2 +9$/);
  });
  test('only the asked pages are read', async () => {
    const { pages, items } = await read('exam.pdf', { first: 2, last: 2 });
    expect(pages.map((p) => p.number)).toEqual([2]);
    expect(items.at(-1)).toMatchObject({ text: expect.stringContaining('2. Read a list'), startPage: 2 });
  });
  test('a table keeps its rows and flags only the question that holds it', async () => {
    const { items } = await read('table.pdf');
    expect(items[0].text).toBe('1. Print the total for each shop.\nShop | Items | Price\nNorth | 3 | 5\nSouth | 2 | 9');
    expect(items.map((i) => i.notes.some((n) => n.includes('table')))).toEqual([true, false]);
  });
  test('words in neighboring cells stay apart, however close they stand', async () => {
    const { items } = await read('cells.pdf');
    expect(items[0].text).toBe('1. Fill in the table.\nShop | Items\nWest | three');
  });
  test('invisible, white and tiny text never reaches the host unnoticed', async () => {
    const result = await read('hidden.pdf');
    expect(JSON.stringify([result.items, result.pages.map((p) => p.text)])).not.toMatch(/WHITEKEY|GHOSTKEY|TINYKEY/);
    expect(result.items).toHaveLength(2);
    for (const item of result.items) expect(item.notes).toContain('Hidden text was left out.');
  });
  test('the invisible words of a scanner are used, and say where they come from', async () => {
    const { items } = await read('layered.pdf');
    expect(items).toMatchObject([{ text: '1. Sum two integers from the scanner', method: 'ocr', notes: [expect.stringContaining('recognized')] }]);
  });
  test('code keeps the indentation that the page only shows by position', async () => {
    const { items } = await read('code.pdf');
    expect(items[0].text).toContain('def total(values):\n    result = 0\n    for value in values:\n        result += value\n    return result');
  });
  test('entries of an answer key are marked, also when numbering starts again', async () => {
    const { items } = await read('key.pdf');
    expect(items.map((i) => i.answers)).toEqual([false, false, true, true]);
    expect(items[1].text).not.toContain('Answer');
  });
  test('a picture flags the question next to it', async () => {
    const { items } = await read('diagram.pdf');
    expect(items.map((i) => i.notes.some((n) => n.includes('picture')))).toEqual([false, true]);
  });
  test('a scanned page is recognized, and its neighbors stay readable', async () => {
    const { items } = await read('scan.pdf');
    expect(items[0].text).toBe('1. Read a word and print it twice.');
    expect(items.at(-1).text).toBe('3. Read n and print its square.');
    expect(items[1]).toMatchObject({ text: '2. Sum two integers\nand print the result.', method: 'ocr', startPage: 2, endPage: 3 });
  });
  test('a scanned page that nothing can recognize is left for the host', async () => {
    const without = nodeReader({ loadRecognizer: async () => { throw new Error('no engine'); } });
    const { items } = await without({ name: 'scan.pdf', bytes: new Uint8Array(documents['scan.pdf']) });
    const scanned = items.filter((i) => i.method === 'ocr');
    expect(scanned[0]).toMatchObject({ text: '', startPage: 2, notes: [expect.stringContaining('Type the question')] });
    expect(items[0].notes).toEqual([expect.stringContaining('may continue')]);
    expect(items.at(-1).text).toBe('3. Read n and print its square.');
  });
});

describe('other files', () => {
  test('Word keeps automatic numbers and tables, and leaves out hidden and deleted text', async () => {
    const result = await read('word.docx');
    expect(texts(result)).toEqual([
      'Loops homework', '1. Count the vowels in a word.\nYou must read the word from the input.', '2. Print a table like this one.\nn | square\n2 | 4', '3. Draw the list shown here.',
    ]);
    expect(result.items.at(-1)).toMatchObject({ startPage: 2, method: 'document', notes: expect.arrayContaining([expect.stringContaining('picture')]) });
    expect(JSON.stringify(result)).not.toMatch(/VANISHKEY|WHITEKEY|DELETEDKEY/);
  });
  test('Word repeats a merged cell in its rows, and a bullet is not a number', async () => {
    expect(texts(await read('merged.docx'))).toEqual(['shop | day\nNorth | Mon\nNorth | Tue\n- Pick one.']);
  });
  test('slides keep tables and leave out speaker notes and hidden slides', async () => {
    const result = await read('slides.pptx');
    expect(texts(result)).toEqual(['Question 1\n\nRead two numbers.\nPrint the larger one.', 'Question 2\n\nday | sales\nMon | 7']);
    expect(result.items[0].notes).toContain('Speaker notes were left out.');
    expect(JSON.stringify(result)).not.toMatch(/NOTESKEY|HIDDENSLIDE/);
  });
  test('a photo keeps its picture and its text is recognized', async () => {
    const result = await read('picture.png');
    expect(result.pages[0].image.length).toBeGreaterThan(1000);
    expect(result.items).toMatchObject([{ text: 'Sum two integers', method: 'ocr', notes: [expect.stringContaining('recognized')] }]);
  });
  test('a photo of code keeps its indentation', async () => {
    const [item] = (await read('code.png')).items;
    expect(item.text.split('\n').map((l) => /^ */.exec(l)[0].length > 0)).toEqual([false, true, true, true, true]);
    const [, one, two, three] = item.text.split('\n').map((l) => /^ */.exec(l)[0].length);
    expect(two).toBe(one);
    expect(three).toBeGreaterThan(two);
  });
  test('a photo keeps its picture even when its text cannot be read', async () => {
    const without = nodeReader({ loadRecognizer: async () => { throw new Error('no engine'); } });
    const result = await without({ name: 'picture.png', bytes: new Uint8Array(documents['picture.png']) });
    expect(result.pages[0].image.length).toBeGreaterThan(1000);
    expect(result.items).toMatchObject([{ text: '', method: 'ocr' }]);
  });
  test('Markdown never splits inside a code block and proposes a colon only when the block then parses', async () => {
    const { items } = await readText('1. Finish this.\n```python\ndef f(x)\n    return x\n# 2. not a question\n```\n2. Next one.');
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({ broken: true, fix: expect.stringContaining('def f(x):\n    return x') });
    expect(items[0].text).toContain('def f(x)\n');
    const [unsure] = (await readText('1. Finish.\n```python\ndef f(x)\n    return (x\n```')).items;
    expect(unsure).toMatchObject({ broken: true, fix: null });
  });
  test('numbered steps inside a question do not split it', async () => {
    const steps = await readText('1. Write a program that\n   1. reads n\n   2. prints n\n2. Second question.\n');
    expect(texts(steps)).toEqual(['1. Write a program that\n   1. reads n\n   2. prints n', '2. Second question.']);
    const named = await readText('Question 1\nDo this:\n1. one\n2. two\nQuestion 2\nMore.');
    expect(named.items).toHaveLength(2);
  });
  test('a source file is one question and its code is read, never run', async () => {
    const marker = path.join(folder, 'ran.txt').replaceAll('\\', '/');
    const { items } = await readText(`open(${JSON.stringify(marker)}, "w").write("x")\nvalues = (1,\n`, 'a.py');
    expect(items).toMatchObject([{ broken: true, method: 'text' }]);
    const clean = await readText(`open(${JSON.stringify(marker)}, "w").write("x")\n`, 'a.py');
    expect(clean.items).toMatchObject([{ broken: false }]);
    expect(existsSync(marker)).toBe(false);
  });
  test.each(['Main.java', 'a.kt', 'a.rs', 'a.go', 'a.ts', 'A.SQL', 'a.r', 'a.lua', 'a.html', 'a.h', 'a.sh'])('%s is read as one question, numbered comments included', async (name) => {
    const code = '1. first\n  indented { }\n2. second <b>';
    expect(await readText(code, name)).toMatchObject({ items: [{ text: code, method: 'text', heading: false }] });
  });
  test.each([
    ['locked.pdf', 'password'], ['long.pdf', '1 to 12 pages'], ['many.pdf', '60 questions'], ['macro.docx', 'macros'], ['bomb.docx', 'too large'], ['entities.docx', 'not a valid document'],
  ])('%s is refused with a clear reason', async (name, reason) => {
    const error = await readFile({ name, bytes: new Uint8Array(documents[name]) }).catch((e) => e);
    expect(error).toBeInstanceOf(Refused);
    expect(error.message).toContain(reason);
  });
  test.each([
    ['a.pdf', 'not a pdf'], ['a.docx', 'PK broken'], ['a.pptx', 'PK broken'], ['a.png', 'broken'], ['a.txt', 'a\0b'], ['a.txt', 'x'.repeat(18_001)], ['a.txt', '   '], ['a.exe', 'MZ'],
  ])('a malformed %s is refused without details (%#)', async (name, body) => {
    const error = await readText(body, name).catch((e) => e);
    expect(error).toBeInstanceOf(Refused);
    expect(error.message).not.toMatch(/Traceback|File "|Error:|\\/);
  });
  test('a PDF that breaks pdf.js fails, and the next file is still read', async () => {
    await expect(readText('%PDF-1.7 broken', 'a.pdf')).rejects.toThrow();
    expect((await read('exam.pdf')).items).toHaveLength(2);
  });
});

describe('text from recognized words', () => {
  const row = (block, line, left, text, sure = 90, width = text.length * 10) => ['5', '1', block, '1', line, '1', left, line * 20, width, 15, sure, text].join('\t');
  test('indents follow the page, a slight tilt does not count, and paragraphs stay apart', () => {
    expect(textFromWords([row(1, 1, 100, 'for'), row(1, 1, 140, 'values:'), row(1, 2, 140, 'total'), row(1, 3, 108, 'done'), row(2, 1, 100, 'next')].join('\n')))
      .toBe('for values:\n    total\ndone\n\nnext');
  });
  test('long thin lines go away, and letters and dark areas stay', () => {
    const [width, height] = [200, 120];
    const gray = new Uint8Array(width * height).fill(255);
    const paint = (x0, y0, x1, y1) => { for (let y = y0; y < y1; y += 1) gray.fill(0, y * width + x0, y * width + x1); };
    paint(10, 10, 150, 13); // a line across
    paint(10, 10, 12, 115); // a line down
    paint(40, 30, 43, 60); // the stem of a letter
    paint(80, 40, 190, 80); // a dark area
    const clean = withoutRules(gray, width, height);
    const at = (x, y) => clean[y * width + x];
    expect([at(100, 11), at(11, 100), at(41, 45), at(130, 60)]).toEqual([255, 255, 0, 0]);
    expect(gray[11 * width + 100]).toBe(0);
  });
  test('an indent that is one letter off becomes a step of four, and steps of two stay', () => {
    const lines = [[0, 'while'], [5, 'again'], [7, 'break'], [2, 'other'], [6, 'sixth']].map(([indent, word], i) => row(1, i + 1, 100 + indent * 10, word));
    expect(textFromWords(lines.join('\n')).split('\n').map((l) => /^ */.exec(l)[0].length)).toEqual([0, 4, 8, 2, 6]);
  });
  test('guesses at a drawing are dropped', () => {
    expect(textFromWords([row(1, 1, 100, 'EN', 12), row(1, 2, 100, 'Print', 88)].join('\n'))).toBe('Print');
    expect(textFromWords('')).toBe('');
  });
});
