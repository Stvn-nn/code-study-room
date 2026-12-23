import jsQR from 'jsqr';
import { PNG } from 'pngjs';
import { createRoom, createTest, editor, expect, joinRoom, names, openJoining, people, question, writeCode } from './harness.js';

const test = createTest();

test('a scanned QR code and a typed code both lead into the same room', async ({ app, person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  await owner.page.getByRole('button', { name: 'Invite' }).click();
  const dialog = owner.page.getByRole('dialog', { name: 'Join this room' });
  const link = await dialog.getByRole('textbox', { name: 'Join link' }).inputValue();
  const image = PNG.sync.read(await dialog.getByRole('img', { name: `QR code for ${link}` }).screenshot());
  const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height)?.data;
  expect(decoded).toBe(link);
  const url = new URL(decoded);
  expect(url.origin).toBe(app.url);
  expect([...url.searchParams.keys()]).toEqual(['join']);
  expect(url.searchParams.get('join')).toBe(code);
  const cookies = await owner.context.cookies();
  for (const cookie of cookies) expect(decoded).not.toContain(cookie.value);

  // Focus goes back to where it was.
  await owner.page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(owner.page.getByRole('button', { name: 'Invite' })).toBeFocused();

  const scanner = await person({ path: decoded });
  await scanner.page.getByRole('textbox', { name: 'Your name' }).fill('Ben');
  await scanner.page.getByRole('button', { name: 'Join room' }).click();
  await expect(question(scanner.page)).toBeVisible();
  expect(new URL(scanner.page.url()).search).toBe('');
  const typist = await person();
  await joinRoom(typist, code.toLowerCase(), 'Cy');
  for (const { page } of [owner, scanner, typist]) {
    await expect(people(page).getByText('3 active')).toBeVisible();
    await expect(names(page)).toHaveCount(3);
    for (const name of ['Noor', 'Ben', 'Cy']) await expect(names(page).filter({ hasText: name })).toHaveCount(1);
  }
});

test('an unknown code is explained and a replaced code stops working', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner);
  await owner.page.getByRole('button', { name: 'Invite' }).click();
  await owner.page.getByRole('button', { name: 'New code' }).click();
  await expect(owner.page.getByTestId('room-code')).not.toHaveText(code);
  const late = await person();
  await openJoining(late.page);
  await late.page.getByRole('textbox', { name: 'Your name' }).fill('Ben');
  await late.page.getByRole('textbox', { name: 'Room code' }).fill(code);
  await late.page.getByRole('button', { name: 'Join room' }).click();
  await expect(late.page.getByRole('alert')).toContainText('No open room uses that code');
});

test('the green dot sits directly left of the labeled count', async ({ person }) => {
  const { page } = await person();
  await createRoom({ page });
  const count = people(page).getByText('1 active');
  const dot = people(page).locator('.csr-dot');
  const [d, c] = [await dot.boundingBox(), await count.boundingBox()];
  expect(d.x + d.width).toBeLessThanOrEqual(c.x);
  expect(c.x - (d.x + d.width)).toBeLessThan(16);
  expect(Math.abs(d.y + d.height / 2 - (c.y + c.height / 2))).toBeLessThan(4);
  expect(await dot.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgb(0, 122, 75)');
});

test('presence follows a dropped connection, a return, repeated names, extra tabs and leaving', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Sam' });
  const guest = await person({ cable: true });
  await joinRoom(guest, code, 'Sam');
  await expect(people(owner.page).getByText('2 active')).toBeVisible();
  await expect(names(owner.page).filter({ hasText: 'Sam (2)' })).toHaveCount(1);
  await writeCode(guest.page, 'print("kept while offline")\n');

  guest.cable.cut();
  await expect(people(owner.page).getByText('1 active')).toBeVisible();
  await expect(names(owner.page).filter({ hasText: 'Reconnecting…' })).toHaveCount(1);
  await expect(people(guest.page)).toContainText('Last updated before the connection dropped');
  await expect(guest.page.getByRole('button', { name: 'Submit', exact: true })).toBeDisabled();
  guest.cable.restore();
  for (const { page } of [owner, guest]) {
    await expect(people(page).getByText('2 active')).toBeVisible({ timeout: 20_000 });
    await expect(names(page)).toHaveCount(2);
  }
  await expect(people(guest.page)).not.toContainText('Last updated before');
  await expect(editor(guest.page)).toContainText('kept while offline');

  // A second tab is the same person, and only one tab edits.
  const tab = await guest.context.newPage();
  await tab.goto(guest.base);
  await expect(question(tab)).toBeVisible();
  await expect(people(owner.page).getByText('2 active')).toBeVisible();
  await expect(names(owner.page)).toHaveCount(2);
  await expect(tab.getByRole('button', { name: 'Submit', exact: true })).toBeDisabled();
  await tab.getByRole('button', { name: 'Edit in this tab' }).click();
  await expect(tab.getByRole('button', { name: 'Submit', exact: true })).toBeEnabled();
  await expect(guest.page.getByRole('button', { name: 'Edit in this tab' })).toBeVisible();
  await tab.close();
  await expect(people(owner.page).getByText('2 active')).toBeVisible();

  await guest.page.getByRole('button', { name: 'Leave' }).click();
  await expect(names(owner.page)).toHaveCount(1);
  await expect(people(owner.page).getByText('1 active')).toBeVisible();
});

test('someone who does not come back leaves the list, and can still return as the same person', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner);
  const guest = await person({ cable: true });
  await joinRoom(guest, code, 'Ben');
  await expect(names(owner.page)).toHaveCount(2);
  guest.cable.cut();
  await expect(names(owner.page)).toHaveCount(1, { timeout: 15_000 });
  guest.cable.restore();
  await expect(names(owner.page)).toHaveCount(2, { timeout: 20_000 });
  await expect(names(owner.page).filter({ hasText: 'Ben' })).toHaveCount(1);
});
