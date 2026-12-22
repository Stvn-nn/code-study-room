import { authored, bugOf, createTest, editor, expect, feedback, question, run, runStatus, startSolo, writeCode } from './harness.js';

const test = createTest();
const loops = authored('u4.foundation');

test('solo practice works in two languages, each with its own draft', async ({ app, person }) => {
  const ana = await person();
  await startSolo(ana, { unit: 'Loops' });
  const { page } = ana;
  await expect(question(page)).toContainText(loops.prompt);
  await writeCode(page, loops.reference.source);
  await run(page);
  await expect(feedback(page).getByRole('heading', { name: 'Every checked case matched' })).toBeVisible();

  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('JavaScript');
  await expect(editor(page)).toContainText('Write your solution');
  const script = "const n = Number(require('fs').readFileSync(0, 'utf8'));\nfor (let i = 1; i <= n; i += 1) console.log(i);\n";
  await writeCode(page, script);
  await run(page);
  await expect(feedback(page).getByRole('heading', { name: 'Every checked case matched' })).toBeVisible();
  const languages = app.judge.requests.flatMap((r) => r.body?.submissions ?? (r.body ? [r.body] : [])).map((s) => s.language_id);
  expect(new Set(languages)).toEqual(new Set([71, 63]));

  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('Python');
  await expect(editor(page)).toContainText('range(1, n + 1)');
});

test('help comes from the evidence and opens one level at a time', async ({ person }) => {
  const ana = await person();
  const { page } = ana;
  await startSolo(ana);
  const bug = bugOf(loops, 'stops-early');
  await writeCode(page, bug.source);
  await run(page);
  const panel = feedback(page);
  await expect(panel.getByRole('group', { name: 'Your output' }).first()).toHaveText('1\n2');
  await expect(panel.getByRole('button', { name: 'Explain the concept' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Show a hint' }).click();
  await expect(panel.getByRole('heading', { name: /^Hint/ })).toBeVisible();
  await expect(panel.getByRole('heading', { name: /^Concept/ })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Explain the concept' }).click();
  await expect(panel.getByText('Rule to keep in mind:')).toBeVisible();
  await panel.getByRole('button', { name: 'Show a targeted repair' }).click();
  await expect(panel.getByText(bug.repair)).toBeVisible();

  // Coaching never judges, never gives the program, and private cases never carry their data.
  await expect(page.locator('main')).not.toContainText(/\bwrong\b/i);
  await expect(panel).not.toContainText('range(1, n + 1)');
  const wire = JSON.stringify(ana.received);
  expect(wire).not.toContain('commonBugs');
  const cases = ana.received.filter((m) => m.type === 'execution.result').flatMap((m) => m.payload.evidence.cases);
  expect(cases.filter((c) => c.visibility === 'private').length).toBeGreaterThan(0);
  for (const c of cases.filter((x) => x.visibility === 'private')) expect(Object.keys(c).sort()).toEqual(['label', 'matched', 'visibility']);
});

test('a compiler message, custom input and a sandbox outage each stay what they are', async ({ app, person }) => {
  const ana = await person();
  const { page } = ana;
  await startSolo(ana, { language: 'C++' });
  await writeCode(page, '// fake:compile-error\nint main() {\n    return 0;\n}\n');
  await run(page);
  await expect(feedback(page).getByRole('heading', { name: 'The code did not compile' })).toBeVisible();
  await expect(feedback(page)).toContainText("expected ';' before 'return'");
  await expect(feedback(page)).toContainText('Look around line 3');

  await page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('Python');
  await writeCode(page, 'print(int(input()) * 2)\n');
  await page.getByRole('button', { name: 'Custom input' }).click();
  await page.getByRole('textbox', { name: 'Input for your program' }).fill('21');
  await page.getByRole('button', { name: 'Run with this input' }).click();
  await expect(feedback(page).getByRole('group', { name: 'Printed output' })).toHaveText('42');
  await expect(page.locator('main').getByText('42', { exact: true })).toHaveCount(1);

  app.judge.behavior.mode = 'down';
  try {
    await run(page);
    await expect(feedback(page)).toContainText('not with your code');
    await expect(feedback(page).getByRole('button', { name: 'Show a hint' })).toHaveCount(0);
    await expect(runStatus(page)).toContainText('not available right now');
  } finally { app.judge.behavior.mode = 'ok'; }
  await run(page);
  await expect(feedback(page).getByRole('button', { name: 'Show a hint' })).toBeVisible();
});
