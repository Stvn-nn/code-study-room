import {
  authored, compare, createRoom, createTest, editor, expect, feedback, forceSubmit, host, joinRoom, mySubmission, question, questionTitle,
  run, setLevel, startSolo, submit, writeCode,
} from './harness.js';

const test = createTest();
const title = (level) => authored(`u4.${level.toLowerCase()}`).title;

test('a level change gives everyone a new exercise at once and keeps drafts and languages', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner);
  const ben = await person();
  await joinRoom(ben, code, 'Ben');
  await ben.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('JavaScript');
  await writeCode(ben.page, '// bens first draft\n');
  await expect(questionTitle(ben.page)).toHaveText(title('Foundation'));

  await setLevel(owner.page, 'Challenge');
  for (const { page } of [owner, ben]) {
    await expect(questionTitle(page)).toHaveText(title('Challenge'));
    await expect(question(page)).not.toContainText(authored('u4.foundation').prompt);
  }
  await expect(ben.page.getByRole('status', { name: 'Session updates' })).toContainText('Challenge');
  await expect(ben.page.getByRole('combobox', { name: 'Language', exact: true })).toHaveValue('JavaScript');
  await expect(editor(ben.page)).not.toContainText('bens first draft');
  await ben.page.getByRole('button', { name: 'Copy into editor' }).click();
  await expect(editor(ben.page)).toContainText('bens first draft');
  expect(JSON.stringify(owner.received)).not.toContain('bens first draft');

  // Someone who arrives now sees the current exercise, and a reload keeps place and draft.
  const cy = await person();
  await joinRoom(cy, code, 'Cy');
  await expect(questionTitle(cy.page)).toHaveText(title('Challenge'));
  await ben.page.reload();
  await expect(questionTitle(ben.page)).toHaveText(title('Challenge'));
  await expect(editor(ben.page)).toContainText('bens first draft');
});

test('rapid level changes settle on the last choice everywhere', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner);
  const ben = await person();
  await joinRoom(ben, code, 'Ben');
  const levels = host(owner.page).getByRole('group', { name: 'Difficulty' });
  await levels.evaluate((group) => {
    const press = (name) => [...group.querySelectorAll('button')].find((b) => b.textContent.includes(name)).click();
    for (const name of ['Practice', 'Challenge', 'Practice', 'Application']) press(name);
  });
  for (const { page } of [owner, ben]) await expect(questionTitle(page)).toHaveText(title('Application'));
  await expect(levels.getByRole('button', { name: 'Application' })).toHaveAttribute('aria-pressed', 'true');
  await owner.page.waitForTimeout(500);
  for (const { page } of [owner, ben]) await expect(questionTitle(page)).toHaveText(title('Application'));
});

test('collecting and changing level at once still saves the first question', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const ben = await person();
  await joinRoom(ben, code, 'Ben');
  await writeCode(owner.page, '# noor on the first question\n');
  await writeCode(ben.page, '# ben on the first question\n');
  await forceSubmit(owner.page);
  await setLevel(owner.page, 'Practice');
  for (const { page } of [owner, ben]) {
    await expect(questionTitle(page)).toHaveText(title('Practice'));
    await expect(mySubmission(page)).toHaveText('Not submitted yet.');
  }
  await compare(owner.page).getByRole('button', { name: 'Compare with Ben' }).click();
  await expect(compare(owner.page)).toContainText('ben on the first question');
  await submit(ben.page);
});

test('tracing, debugging and exam sessions change the task for the room', async ({ person }) => {
  const owner = await person();
  const { page } = owner;
  await startSolo(owner);
  const configure = async (values) => {
    await host(page).getByRole('button', { name: 'Session options' }).click();
    const dialog = page.getByRole('dialog', { name: 'Session options' });
    for (const [name, value] of Object.entries(values)) {
      if (name === 'Minutes') await dialog.getByRole('spinbutton', { name }).fill(value);
      else await dialog.getByRole('combobox', { name }).selectOption(value);
    }
    await dialog.getByRole('button', { name: 'Apply' }).click();
    await expect(dialog).toBeHidden();
  };

  await configure({ Activity: 'Code tracing' });
  await expect(question(page).getByRole('heading', { name: /Code to read/ })).toBeVisible();
  await writeCode(page, 'not the output');
  await run(page);
  await expect(feedback(page).getByRole('button', { name: 'Show a hint' })).toBeVisible();

  await configure({ Activity: 'Debugging' });
  await expect(question(page).getByRole('heading', { name: /Code to fix/ })).toBeVisible();
  await expect(editor(page)).toContainText('int(input())');

  await configure({ Activity: 'Mock exam', Mode: 'Exam simulation', Minutes: '20' });
  await expect(page.getByRole('timer', { name: 'Session time' })).toContainText(/(19|20):\d\d left/);
  await writeCode(page, 'print(0)\n');
  await run(page);
  await expect(feedback(page)).toContainText('Hints are off for this session.');
  await expect(feedback(page).getByRole('button', { name: 'Show a hint' })).toHaveCount(0);
});
