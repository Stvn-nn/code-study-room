import { authored, createRoom, createTest, expect, host, joinRoom, openSettings, question, questionTitle, setLevel, whereabouts } from './harness.js';

const test = createTest();
const NOTES = `1. Complete this function so that it returns the total. [host-only-marker]
def total(values)
    return 0
Do not use sum().
`;

test('a private question becomes four reviewed levels, and only the approved text is shared', async ({ person }) => {
  const owner = await person();
  const { page } = owner;
  const code = await createRoom(owner);
  const ben = await person();
  await joinRoom(ben, code, 'Ben');

  await openSettings(page);
  await host(page).getByRole('button', { name: 'Custom study' }).click();
  const dialog = page.getByRole('dialog', { name: 'Custom study' });
  await dialog.getByLabel('Add files').setInputFiles({ name: 'week-3.txt', mimeType: 'text/plain', buffer: Buffer.from(NOTES) });
  const review = dialog.getByRole('region', { name: 'Review question' });
  await expect(review).toBeVisible({ timeout: 20_000 });
  await expect(review.getByRole('group', { name: 'Original text' })).toContainText('def total(values)');
  await expect(review.getByRole('group', { name: 'Suggested change' })).toContainText('def total(values):');
  await review.getByRole('button', { name: 'Accept suggestion' }).click();
  await expect(review.getByRole('textbox', { name: 'Question text' })).toHaveValue(/def total\(values\):/);

  await review.getByRole('textbox', { name: 'Question text' }).fill('Read numbers and print their total. (approved-marker)');
  await review.getByRole('combobox', { name: 'Concept' }).selectOption({ label: 'Loops' });
  await review.getByRole('combobox', { name: 'Source level' }).selectOption('Foundation');
  await review.getByRole('combobox', { name: 'Practice type' }).selectOption('Hybrid');
  await review.getByRole('button', { name: 'Prepare four levels' }).click();
  await expect(review.getByRole('heading', { name: 'Four levels' })).toBeVisible({ timeout: 20_000 });
  await expect(review.getByRole('textbox', { name: 'Question for Foundation' })).toHaveValue(/approved-marker/);
  const share = review.getByRole('button', { name: 'Share with room' });
  await expect(share).toBeDisabled();
  await review.getByRole('checkbox', { name: 'I reviewed all four questions' }).check();
  // An edit after the review needs another review.
  await review.getByRole('textbox', { name: 'Hint for Foundation' }).fill('What is the total before the first number?');
  await expect(share).toBeDisabled();
  await review.getByRole('checkbox', { name: 'I reviewed all four questions' }).check();

  // Until now nothing about it reached Ben.
  expect(JSON.stringify(ben.received)).not.toMatch(/host-only-marker|approved-marker|week-3/);
  await share.click();
  await expect(dialog).toBeHidden();
  for (const p of [page, ben.page]) await expect(question(p)).toContainText('approved-marker');
  await setLevel(page, 'Challenge');
  await expect(question(ben.page)).not.toContainText('approved-marker');
  await setLevel(page, 'Foundation');
  await expect(question(ben.page)).toContainText('approved-marker');
  expect(JSON.stringify(ben.received)).not.toMatch(/host-only-marker|week-3/);

  // Private sources answer only to the host.
  const { roomId } = whereabouts(ben);
  const status = (p, method = 'GET') => p.evaluate(async ([id, m]) => (await fetch(`/api/rooms/${id}/materials`, { method: m })).status, [roomId, method]);
  expect(await status(page)).toBe(200);
  expect(await status(ben.page)).toBe(403);
  expect(await status(ben.page, 'DELETE')).toBe(403);

  await openSettings(page);
  await host(page).getByRole('button', { name: 'Use the built-in questions' }).click();
  await expect(questionTitle(ben.page)).toHaveText(authored('u4.foundation').title);
});
