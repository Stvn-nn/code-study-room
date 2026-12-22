import { existsSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { commandOnPath } from '../config.js';
import { createDocuments } from '../testing/documents.js';
import { PROGRAM_TEST_MS, until } from '../testing/harness.js';
import { cleanEnvironment, createMaterialParser, ParseError, pythonPath } from './materialParser.js';

vi.setConfig({ testTimeout: PROGRAM_TEST_MS });
let documents;
let folder;
let parser;
const open = [];
const make = (options) => { const p = createMaterialParser(options); open.push(p); return p; };
beforeAll(async () => {
  documents = createDocuments();
  folder = await mkdtemp(path.join(os.tmpdir(), 'csr-parser-'));
  parser = make({});
}, 60_000);
afterAll(async () => {
  for (const p of open) p.close();
  await rm(folder, { recursive: true });
});

const read = (name, options) => parser.parse({ extension: path.extname(name), bytes: documents[name], ...options });
const readText = (text, extension = '.md') => parser.parse({ extension, bytes: Buffer.from(text) });
const texts = (result) => result.items.map((i) => i.text);
const script = async (name, body) => { const file = path.join(folder, name); await writeFile(file, body); return file; };
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };

describe('PDF files', () => {
  test('a question that continues on the next page stays one question without headers and page numbers', async () => {
    const result = await read('exam.pdf');
    expect(texts(result)).toEqual([
      '1. Read two integers a and b, one per line.\nPrint their sum on one line.\n\nDo not use the sum function.', '2. Read a list of integers.\nPrint the largest one.',
    ]);
    expect(result.items.map((i) => [i.startPage, i.endPage, i.method])).toEqual([[1, 2, 'pdf-text'], [2, 2, 'pdf-text']]);
    for (const page of result.pages) expect(Buffer.from(page.image, 'base64').subarray(0, 3)).toEqual(Buffer.from([0xff, 0xd8, 0xff]));
  });
  test('two columns are read one after the other and say so', async () => {
    const { items } = await read('columns.pdf');
    expect(items.map((i) => i.text.split('\n').at(-1))).toEqual([expect.stringContaining('Review sheet'), '1 through n.', 'in upper case.', 'are negative.', 'on one line.']);
    expect(items[0].heading).toBe(true);
    expect(items[1].notes.join()).toContain('Two columns');
  });
  test('the second way of reading ignores columns', async () => {
    const { items } = await read('columns.pdf', { plain: true });
    if (commandOnPath('tesseract', process.env)) expect(items[0].method).toBe('ocr');
    else expect(items[1].text).toContain('1. Read n and print  3. Read a list and');
  });
  test('a table keeps its rows and flags only the question that holds it', async () => {
    const { items } = await read('table.pdf');
    expect(items[0].text).toBe('1. Print the total for each shop.\nShop | Items | Price\nNorth | 3 | 5\nSouth | 2 | 9');
    expect(items.map((i) => i.notes.some((n) => n.includes('table')))).toEqual([true, false]);
  });
  test('invisible, white and tiny text never reaches the host unnoticed', async () => {
    const result = await read('hidden.pdf');
    expect(JSON.stringify([result.items, result.pages.map((p) => p.text)])).not.toMatch(/WHITEKEY|GHOSTKEY|TINYKEY/);
    expect(result.items).toHaveLength(2);
    for (const item of result.items) expect(item.notes).toContain('Hidden text was left out.');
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
  test('a scanned page is recognized or left for the host, and its neighbors stay readable', async () => {
    const { items } = await read('scan.pdf');
    expect(items[0].text).toBe('1. Read a word and print it twice.');
    expect(items.at(-1).text).toBe('3. Read n and print its square.');
    const scanned = items.filter((i) => i.method === 'ocr');
    expect(scanned.length).toBeGreaterThan(0);
    if (!commandOnPath('tesseract', process.env)) {
      expect(scanned[0]).toMatchObject({ text: '', startPage: 2, notes: [expect.stringContaining('not installed')] });
      expect(items[0].notes).toEqual([expect.stringContaining('may continue')]);
    }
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
  test('slides keep tables and leave out speaker notes and hidden slides', async () => {
    const result = await read('slides.pptx');
    expect(texts(result)).toEqual(['Question 1\n\nRead two numbers.\nPrint the larger one.', 'Question 2\n\nday | sales\nMon | 7']);
    expect(result.items[0].notes).toContain('Speaker notes were left out.');
    expect(JSON.stringify(result)).not.toMatch(/NOTESKEY|HIDDENSLIDE/);
  });
  test('a photo keeps its picture even when its text cannot be read', async () => {
    const result = await read('picture.png');
    expect(result.pages[0].image.length).toBeGreaterThan(1000);
    expect(result.items[0].method).toBe('ocr');
    if (commandOnPath('tesseract', process.env)) expect(result.items[0].text.toLowerCase()).toContain('integers');
    else expect(result.items[0].text).toBe('');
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
    const { items } = await readText(`open(${JSON.stringify(marker)}, "w").write("x")\nvalues = (1,\n`, '.py');
    expect(items).toMatchObject([{ broken: true, method: 'text' }]);
    const clean = await readText(`open(${JSON.stringify(marker)}, "w").write("x")\n`, '.py');
    expect(clean.items).toMatchObject([{ broken: false }]);
    expect(existsSync(marker)).toBe(false);
  });
  test.each([
    ['locked.pdf', 'password'], ['long.pdf', '1 to 12 pages'], ['many.pdf', '60 questions'], ['macro.docx', 'macros'], ['bomb.docx', 'too large'],
  ])('%s is refused with a clear reason', async (name, reason) => {
    const error = await read(name).catch((e) => e);
    expect(error).toBeInstanceOf(ParseError);
    expect(error.message).toContain(reason);
  });
  test.each([
    ['.pdf', 'not a pdf'], ['.pdf', '%PDF-1.7 broken'], ['.docx', 'PK broken'], ['.png', 'broken'], ['.txt', 'a\0b'], ['.txt', 'x'.repeat(18_001)], ['.txt', '   '], ['.exe', 'MZ'],
  ])('a malformed %s file is refused without details (%#)', async (extension, body) => {
    const error = await parser.parse({ extension, bytes: Buffer.from(body) }).catch((e) => e);
    expect(error).toBeInstanceOf(ParseError);
    expect(error.message).not.toMatch(/Traceback|File "|Error:|\\/);
  });
});

describe('isolation', () => {
  const describeSelf = 'import sys,os,json\nsys.stdin.buffer.read()\nprint(json.dumps({"pages":[],"items":[{"env":sorted(os.environ),"isolated":sys.flags.isolated,"cwd":os.getcwd()}]}))';
  test('the process gets no secrets, no project folder and Python\'s isolated mode', async () => {
    const env = { ...process.env, ANTHROPIC_API_KEY: 'sk-x', JUDGE0_AUTH_TOKEN: 'token', PYTHONPATH: folder, STUDY_PYTHON: pythonPath(process.env) };
    const probe = make({ env, script: await script('probe.py', describeSelf) });
    const [seen] = (await probe.parse({ extension: '.txt', bytes: Buffer.from('x') })).items;
    expect(seen.isolated).toBe(1);
    expect(seen.env.join()).not.toMatch(/ANTHROPIC|JUDGE0|PYTHONPATH|STUDY/);
    expect(path.resolve(seen.cwd)).toBe(path.resolve(os.tmpdir()));
    expect(cleanEnvironment({ SECRET: '1', PATH: 'x' }, { PATH: 'y', TEMP: 't', TOKEN: '2' })).toEqual({ PATH: 'x', TEMP: 't' });
  });
  test('a process that takes too long, prints too much or fails is stopped with a safe message', async () => {
    const slow = make({ wallMs: 300, script: await script('slow.py', 'import time\ntime.sleep(60)') });
    const work = slow.parse({ extension: '.txt', bytes: Buffer.from('x') });
    await until(() => slow.active().length);
    const [{ pid }] = slow.active();
    await expect(work).rejects.toThrow('took too long');
    await until(() => !alive(pid));
    const loud = make({ maxOutputBytes: 1000, script: await script('loud.py', 'print("x" * 100000)') });
    await expect(loud.parse({ extension: '.txt', bytes: Buffer.from('x') })).rejects.toThrow('too much content');
    const crash = make({ script: await script('crash.py', 'raise SystemExit("private path")') });
    await expect(crash.parse({ extension: '.txt', bytes: Buffer.from('x') })).rejects.toThrow('could not be read safely');
  });
  test('deleting a source stops its process, or keeps it from starting', async () => {
    const slow = make({ concurrency: 1, script: await script('slow2.py', 'import time\ntime.sleep(60)') });
    const [one, two] = [new AbortController(), new AbortController()];
    const first = slow.parse({ extension: '.txt', bytes: Buffer.from('x') }, { signal: one.signal });
    const second = slow.parse({ extension: '.txt', bytes: Buffer.from('x') }, { signal: two.signal });
    await until(() => slow.active().length);
    const [{ pid }] = slow.active();
    two.abort(new Error('second deleted'));
    one.abort(new Error('first deleted'));
    await expect(first).rejects.toThrow('first deleted');
    await expect(second).rejects.toThrow('second deleted');
    await until(() => !alive(pid));
    expect(slow.active()).toEqual([]);
  });
  test('only a few files are read at once, and the queue is bounded', async () => {
    const busy = make({ concurrency: 2, queueLimit: 1, script: await script('wait.py', 'import time\ntime.sleep(60)') });
    const jobs = [1, 2, 3].map(() => busy.parse({ extension: '.txt', bytes: Buffer.from('x') }).catch((e) => e.message));
    expect(busy.active()).toHaveLength(2);
    await expect(busy.parse({ extension: '.txt', bytes: Buffer.from('x') })).rejects.toMatchObject({ code: 'RATE_LIMITED' });
    busy.close();
    expect(await Promise.all(jobs)).toEqual([expect.any(String), expect.any(String), expect.any(String)]);
  });
  test('a server without Python says so', async () => {
    const env = { STUDY_PYTHON: path.join(folder, 'missing.exe') };
    const none = make({ env });
    // A project environment in this checkout may still be found, which is the documented order.
    if (pythonPath(env)) expect(none.available).toBe(true);
    else await expect(none.parse({ extension: '.txt', bytes: Buffer.from('x') })).rejects.toThrow('not set up');
  });
});
