// Programs that run in the learner's own browser, with no sandbox configured at all: the free setup.
import {
  authored, bugOf, compare, createRoom, createTest, editor, expect, feedback, joinRoom, names, openCompare, run, runStatus, startSolo, submit, writeCode,
} from './harness.js';

const test = createTest({ env: { JUDGE0_URL: '', JUDGE0_LANGUAGE_IDS: '{}' } });
const loops = authored('u4.foundation');
const matched = (page) => feedback(page).getByRole('heading', { name: 'Every checked case matched' });
const chooseLanguage = (page, name) => page.getByRole('combobox', { name: 'Language', exact: true }).selectOption(name);
async function customRun(page, input) {
  const box = page.getByRole('textbox', { name: 'Input for your program' });
  if (!await box.isVisible()) await page.getByRole('button', { name: 'Custom input' }).click();
  await box.fill(input);
  await page.getByRole('button', { name: 'Run with this input' }).click();
  await expect(runStatus(page)).not.toHaveText(/Running your code|Getting .* ready|Not run yet/);
}

test('Python and JavaScript run without any outside service, and the server still does the checking', async ({ app, person }) => {
  const ana = await person();
  const { page } = ana;
  await startSolo(ana, { unit: 'Loops' });
  await writeCode(page, loops.reference.source);
  await run(page);
  await expect(matched(page)).toBeVisible();

  await writeCode(page, bugOf(loops, 'stops-early').source);
  await run(page);
  await expect(feedback(page).getByRole('group', { name: 'Your output' }).first()).toHaveText('1\n2');
  await feedback(page).getByRole('button', { name: 'Show a hint' }).click();
  await expect(feedback(page).getByRole('heading', { name: /^Hint/ })).toBeVisible();

  await chooseLanguage(page, 'JavaScript');
  await expect(editor(page)).toContainText('Write your solution');
  await writeCode(page, "const n = Number(require('fs').readFileSync(0, 'utf8'));\nfor (let i = 1; i <= n; i += 1) console.log(i);\n");
  await run(page);
  await expect(matched(page)).toBeVisible();

  expect(app.judge.requests).toEqual([]);
  // The browser gets the inputs to run and nothing else about the private cases.
  const acks = ana.received.filter((m) => m.type === 'ack' && m.result?.inputs).map((m) => m.result);
  expect(acks).toHaveLength(3);
  for (const ack of acks) {
    expect(Object.keys(ack).sort()).toEqual(['inputs', 'runId', 'status']);
    expect(ack.inputs).toEqual([...loops.examples, ...loops.tests].map((c) => c.input));
  }
  for (const m of ana.sent.filter((s) => s.type === 'execution.report')) expect(JSON.stringify(m)).not.toContain('matched');
  const cases = ana.received.filter((m) => m.type === 'execution.result').flatMap((m) => m.payload.evidence.cases);
  for (const c of cases.filter((x) => x.visibility === 'private')) expect(Object.keys(c).sort()).toEqual(['label', 'matched', 'visibility']);
});

test('errors and endless loops are explained, and the page stays usable', async ({ person }) => {
  const ana = await person();
  const { page } = ana;
  await startSolo(ana);
  await writeCode(page, 'n = int(input())\nfor i in range(n)\n    print(i)\n');
  await run(page);
  await expect(feedback(page)).toContainText("expected ':'");
  await expect(feedback(page)).toContainText('Look around line 2');

  await writeCode(page, 'n = int(input())\nprint([1, 2][n + 5])\n');
  await run(page);
  await expect(feedback(page)).toContainText('IndexError');
  await expect(feedback(page)).toContainText('Look around line 2');

  // Even a loop that swallows every error is stopped, and the next program runs normally.
  await writeCode(page, 'while True:\n    try:\n        while True:\n            pass\n    except:\n        pass\n');
  await customRun(page, '1');
  await expect(runStatus(page)).toContainText('still running');
  await writeCode(page, 'print(int(input()) * 2)\n');
  await customRun(page, '21');
  await expect(feedback(page).getByRole('group', { name: 'Printed output' })).toHaveText('42');

  await chooseLanguage(page, 'JavaScript');
  await expect(editor(page)).toContainText('Write your solution');
  await writeCode(page, 'let n = 0;\nwhile (true) n += 1;\n');
  await customRun(page, '1');
  await expect(runStatus(page)).toContainText('still running');
  await writeCode(page, 'const list = [1, 2];\nconsole.log(list, { a: "b" });\nnull.size;\n');
  await customRun(page, '1');
  await expect(feedback(page)).toContainText("[ 1, 2 ] { a: 'b' }");
  await expect(feedback(page)).toContainText('TypeError');
  await expect(feedback(page)).toContainText('Look around line 3');
});

test('a program cannot reach the network or act for the learner', async ({ app, person }) => {
  const ana = await person();
  const { page } = ana;
  await startSolo(ana, { language: 'JavaScript' });
  const live = `${app.url.replace('http', 'ws')}/live`;
  await writeCode(page, `(async () => {
  const tries = {
    api: () => fetch('${app.url}/api/config'),
    away: () => fetch('https://example.invalid/'),
    socket: () => new Promise((ok, no) => { const s = new WebSocket('${live}'); s.onopen = ok; s.onerror = no; }),
    script: () => import('data:text/javascript,1'),
    page: () => { if (typeof document === 'undefined' && typeof localStorage === 'undefined') throw new Error('none'); },
  };
  for (const [name, attempt] of Object.entries(tries)) {
    try { await attempt(); console.log(name, 'reached'); } catch { console.log(name, 'refused'); }
  }
})();
`);
  await page.getByRole('button', { name: 'Custom input' }).click();
  await page.getByRole('textbox', { name: 'Input for your program' }).fill('1');
  await page.getByRole('button', { name: 'Run with this input' }).click();
  await expect(feedback(page).getByRole('group', { name: 'Printed output' })).toHaveText(
    'api refused\naway refused\nsocket refused\nscript refused\npage refused',
  );

  // The policy that allows evaluation covers the two runner files and nothing else.
  const scripts = await page.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\.m?js$/.test(n)));
  const policies = await Promise.all([app.url, ...scripts].map(async (url) => [url, (await fetch(url)).headers.get('content-security-policy')]));
  const relaxed = policies.filter(([, policy]) => policy.includes("'unsafe-eval'"));
  expect(relaxed.length).toBeGreaterThan(0);
  for (const [url, policy] of relaxed) {
    expect(url).toContain('/assets/runner/');
    expect(policy).toContain("connect-src 'none'");
  }
});

test('in a room everyone runs their own code, and other languages can still be written and compared', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const ben = await person();
  await joinRoom(ben, code, 'Ben');
  await writeCode(owner.page, loops.reference.source);
  await writeCode(ben.page, bugOf(loops, 'stops-early').source);
  await Promise.all([run(owner.page), run(ben.page)]);
  await expect(matched(owner.page)).toBeVisible();
  await expect(feedback(ben.page).getByRole('group', { name: 'Your output' }).first()).toHaveText('1\n2');

  await chooseLanguage(ben.page, 'Java');
  await expect(ben.page.getByRole('button', { name: 'Run', exact: true })).toBeDisabled();
  await writeCode(ben.page, '// bens-java-marker\npublic class Main { public static void main(String[] a) {} }\n');
  await submit(ben.page);
  await submit(owner.page);
  await expect(names(owner.page).filter({ hasText: 'Ben' })).toContainText('Submitted');
  await openCompare(owner.page);
  await compare(owner.page).getByRole('button', { name: 'Compare with Ben' }).click();
  await expect(compare(owner.page)).toContainText('bens-java-marker');
});

test('a result still arrives when the connection drops during a run', async ({ person }) => {
  const ana = await person({ cable: true });
  const { page } = ana;
  await startSolo(ana);
  await writeCode(page, loops.reference.source);
  await run(page);
  await expect(matched(page)).toBeVisible();

  await writeCode(page, 'import time\nstart = time.time()\nwhile time.time() - start < 1.5:\n    pass\nprint("finished", input())\n');
  await page.getByRole('button', { name: 'Custom input' }).click();
  await page.getByRole('textbox', { name: 'Input for your program' }).fill('offline');
  const before = ana.sent.length;
  await page.getByRole('button', { name: 'Run with this input' }).click();
  await expect.poll(() => ana.received.some((m) => m.type === 'ack' && m.result?.inputs?.[0] === 'offline')).toBe(true);
  expect(ana.sent.slice(before).some((m) => m.type === 'execution.report')).toBe(false);
  ana.cable.cut();
  await expect(page.getByRole('status', { name: 'Connection' })).not.toHaveText('Live');
  ana.cable.restore();
  await expect(feedback(page).getByRole('group', { name: 'Printed output' })).toHaveText('finished offline');
});
