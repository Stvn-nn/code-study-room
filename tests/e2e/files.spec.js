// Study files on a server that runs as it does online, with nothing set up for uploads.
import { createDocuments } from '../fixtures/documents.js';
import { createRoom, createTest, expect, host, joinRoom, openSettings, question, submit, writeCode } from './harness.js';

const test = createTest({ env: { NODE_ENV: 'production' } });
const READING = { timeout: 30_000 };
let documents;
test.beforeAll(() => { documents = createDocuments(); });

const file = (name, body = documents[name]) => ({ name, mimeType: 'application/octet-stream', buffer: Buffer.from(body) });
const study = (page) => page.getByRole('dialog', { name: 'Custom study' });
const source = (page, name) => study(page).getByRole('list', { name: 'Sources' }).getByRole('listitem').filter({ has: page.getByText(name, { exact: true }) });
const asked = (page) => page.getByRole('dialog', { name: 'Choose a language' });
const add = (page, ...files) => study(page).getByLabel('Add files').setInputFiles(files);
const review = (page) => study(page).getByRole('region', { name: 'Review question' });
async function openStudy(page) {
  await openSettings(page);
  await host(page).getByRole('button', { name: 'Custom study' }).click();
  await expect(study(page)).toBeVisible();
}
const found = (page) => page.evaluate(async () => {
  const address = performance.getEntriesByType('resource').map((e) => e.name).find((n) => /\/api\/rooms\/[^/]+\/materials$/.test(n));
  return Object.fromEntries((await (await fetch(address)).json()).materials.map((m) => [m.name, m.items]));
});

test('every kind of file is read in the host\'s own browser, and nothing leaves for another address', async ({ app, person }) => {
  test.setTimeout(90_000);
  const owner = await person();
  const { page } = owner;
  const outside = [];
  owner.context.on('request', (r) => { if (!r.url().startsWith(app.url) && !/^(?:data|blob):/.test(r.url())) outside.push(r.url()); });
  const maker = await person();
  await maker.page.setContent(`<h1>Homework 4</h1><p>1. What does this print?</p><pre>def f(n):
    return n * 2
print(f(4))</pre><p>2. Fill in the table.</p><table border=1><tr><th>Shop</th><th>Items</th></tr><tr><td>North</td><td>3</td></tr></table>
<p style="color:white;print-color-adjust:exact">SECRETKEY</p><p>3. Print the largest number.</p>`);
  const printed = await maker.page.pdf({ printBackground: true });
  await createRoom(owner);
  await openStudy(page);

  const names = ['exam.pdf', 'scan.pdf', 'picture.png', 'sideways.jpg', 'word.docx', 'slides.pptx', 'hidden.pdf'];
  await add(page, file('printed.pdf', printed), ...names.map((name) => file(name)));
  for (const name of ['printed.pdf', ...names]) await expect(source(page, name)).toContainText('found', READING);
  await add(page, file('notes.md', '1. Print n.\n2. Print m.\n'), file('total.py', '# Print the total.\nprint(0)\n'), file('Main.java', 'class Main { }'), file('main.rs', 'fn main() {}'), file('plain.txt', 'Print k.'));
  for (const name of ['notes.md', 'total.py', 'Main.java', 'main.rs', 'plain.txt']) await expect(source(page, name)).toContainText('found', READING);

  const items = await found(page);
  const text = (name) => items[name].map((i) => i.original).join('\n');
  expect(items['printed.pdf']).toHaveLength(4);
  expect(text('printed.pdf')).toContain('def f(n):\n    return n * 2\nprint(f(4))');
  expect(text('printed.pdf')).toContain('Shop | Items\nNorth | 3');
  expect(text('printed.pdf')).not.toContain('SECRETKEY');
  expect(text('hidden.pdf')).not.toMatch(/WHITEKEY|GHOSTKEY|TINYKEY/);
  expect(text('exam.pdf')).toContain('Do not use the sum function.');
  expect(text('scan.pdf')).toContain('Sum two integers');
  expect(text('picture.png')).toBe('Sum two integers');
  expect(text('sideways.jpg')).toContain('Sum two integers');
  expect(text('word.docx')).toContain('n | square');
  expect(text('slides.pptx')).toContain('Print the larger one.');
  expect(['notes.md', 'total.py', 'Main.java', 'main.rs'].map((n) => [items[n].length, items[n][0].language])).toEqual([[2, null], [1, 'Python'], [1, 'Java'], [1, 'Rust']]);
  expect(outside).toEqual([]);
});

test('a question from a photo reaches the class, without the photo', async ({ person }) => {
  const [owner, ben] = [await person(), await person()];
  const { page } = owner;
  await joinRoom(ben, await createRoom(owner), 'Ben');
  await openStudy(page);
  await add(page, file('picture.png'));
  await expect(review(page)).toBeVisible(READING);
  await expect(review(page).getByRole('img').first()).toHaveJSProperty('complete', true);
  await review(page).getByRole('textbox', { name: 'Question text' }).fill('Sum two integers and print the result.');
  await review(page).getByRole('combobox', { name: 'Concept' }).selectOption({ label: 'Loops' });
  await review(page).getByRole('combobox', { name: 'Source level' }).selectOption('Foundation');
  await review(page).getByRole('button', { name: 'Prepare four levels' }).click();
  await review(page).getByRole('checkbox', { name: 'I reviewed all four questions' }).check();
  await review(page).getByRole('button', { name: 'Share with room' }).click();
  await expect(study(page)).toBeHidden();
  await expect(question(ben.page)).toContainText('Sum two integers and print the result.');
  expect(JSON.stringify(ben.received)).not.toContain('picture.png');
});

test('code nobody can type here asks for a language, and the class answers in the chosen one', async ({ person }) => {
  const [owner, ben] = [await person(), await person()];
  const { page } = owner;
  await joinRoom(ben, await createRoom(owner), 'Ben');
  await openStudy(page);
  await add(page, file('sort.lua', '-- Print the total of a list.\nlocal total = 0\n'), file('q.sql', 'select 1;'));
  await expect(asked(page)).toContainText('sort.lua and q.sql are written in Lua and SQL');
  // Its corners are round like those of the other dialogs.
  const radius = (dialog) => dialog.evaluate((e) => getComputedStyle(e).borderTopLeftRadius);
  expect(await radius(asked(page))).toBe(await radius(study(page)));
  // On a phone only the list scrolls, so the buttons stay in reach.
  await page.setViewportSize({ width: 390, height: 664 });
  for (const name of ['Leave them out', 'Use Python', 'Close']) await expect(asked(page).getByRole('button', { name })).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.keyboard.press('Escape');
  await expect(asked(page)).toBeHidden();
  await expect(study(page).getByRole('alert')).toContainText('sort.lua, q.sql were not added.');
  await expect(study(page).getByText('Nothing added yet.')).toBeVisible();

  await add(page, file('sort.lua', '-- Print the total of a list.\nlocal total = 0\n'));
  await asked(page).getByRole('radio', { name: 'Kotlin' }).check();
  await asked(page).getByRole('button', { name: 'Use Kotlin' }).click();
  await expect(source(page, 'sort.lua')).toContainText('1 question found', READING);
  await expect(review(page)).toContainText('The code in this question is written in Lua. Learners answer in Kotlin');
  await review(page).getByRole('textbox', { name: 'Question text' }).fill('Print the total of a list.');
  await review(page).getByRole('combobox', { name: 'Concept' }).selectOption({ label: 'Loops' });
  await review(page).getByRole('combobox', { name: 'Source level' }).selectOption('Foundation');
  await review(page).getByRole('button', { name: 'Prepare four levels' }).click();
  await review(page).getByRole('checkbox', { name: 'I reviewed all four questions' }).check();
  await review(page).getByRole('button', { name: 'Share with room' }).click();
  await expect(question(ben.page)).toContainText('Print the total of a list.');
  const menu = ben.page.getByRole('combobox', { name: 'Language' });
  await expect(menu).toHaveValue('Kotlin');
  await expect(menu.getByRole('option')).toHaveCount(1);
  await writeCode(ben.page, 'fun main() {\n    println(6)\n}\n');
  await submit(ben.page);
});

test('a file that cannot be read says why, and a question can be read again in the other way', async ({ person }) => {
  const owner = await person();
  const { page } = owner;
  await createRoom(owner);
  await openStudy(page);
  await add(page, file('locked.pdf'), file('broken.docx', 'not a document'), file('table.pdf'));
  await expect(source(page, 'locked.pdf')).toContainText('Remove the password', READING);
  await expect(source(page, 'broken.docx')).toContainText('Not added', READING);
  await expect(source(page, 'table.pdf')).toContainText('2 questions found', READING);
  await study(page).getByRole('button', { name: 'Delete locked.pdf' }).click();
  await expect(source(page, 'locked.pdf')).toBeHidden();
  const original = review(page).getByRole('group', { name: 'Original text' });
  await expect(original).toContainText('North | 3 | 5');
  await review(page).getByRole('button', { name: 'Read again' }).click();
  await expect(original).not.toContainText('North | 3 | 5', READING);
  await expect(original).toContainText('North');
  await review(page).getByRole('button', { name: 'Read again' }).click();
  await expect(original).toContainText('North | 3 | 5', READING);
});
