import AxeBuilder from '@axe-core/playwright';
import {
  SHOTS, bugOf, authored, compare, createRoom, createTest, expect, feedback, host, joinRoom, people, question, run, submit, writeCode,
} from './harness.js';

const test = createTest();
const LONG = 'Maximiliana Alexandrovna Featherstonehaug';
const SIZES = [
  { label: '390', viewport: { width: 390, height: 844 } },
  { label: '768', viewport: { width: 768, height: 1024 } },
  { label: '1440', viewport: { width: 1440, height: 900 } },
  { label: '200-percent', viewport: { width: 720, height: 450 }, deviceScaleFactor: 2 },
];

/** Accessibility, no sideways scrolling, nothing cut off, and full-size targets. */
async function inspect(page, label) {
  await page.screenshot({ path: `${SHOTS}/${label}.png`, fullPage: true });
  const layout = await page.evaluate(() => {
    const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility(); };
    const root = document.querySelector('dialog[open]') ?? document;
    const buttons = [...root.querySelectorAll('button, select, input:not([type=checkbox]):not([type=file])')].filter(visible).filter((e) => !e.closest('.monaco-editor'));
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: buttons.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.name),
      cut: buttons.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > window.innerWidth + 1; }).map((e) => e.textContent),
    };
  });
  expect(layout, label).toEqual({ sideways: 0, small: [], cut: [] });
  // Monaco's own markup is third-party. Everything around it is ours.
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).exclude('.monaco-editor').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`), label).toEqual([]);
}

for (const { label, ...context } of SIZES) {
  test(`lobby, workspace, help, comparison, dialogs and offline state at ${label}`, async ({ person }) => {
    test.setTimeout(90_000);
    const owner = await person({ ...context, cable: true });
    const { page } = owner;
    await expect(page.getByRole('button', { name: 'Practice solo' })).toBeEnabled();
    await inspect(page, `lobby-${label}`);
    const code = await createRoom(owner, { name: LONG });
    const ben = await person();
    await joinRoom(ben, code, 'Ben');
    await writeCode(ben.page, '# another approach\nprint(input())\n');
    await submit(ben.page);
    await expect(people(page).getByText('2 active')).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toBeAttached();
    await inspect(page, `workspace-${label}`);
    // Presence is at the top of the page: in the side rail on wide screens, in the header on narrow ones.
    await page.evaluate(() => window.scrollTo(0, 0)); // the accessibility scan scrolls
    const count = page.getByRole('link', { name: '2 active, go to participants' });
    if (context.viewport.width >= 1152) await expect(count).toBeHidden();
    else {
      await expect(count).toBeInViewport();
      await count.click();
      await expect(people(page).getByText('2 active')).toBeInViewport();
    }

    await writeCode(page, bugOf(authored('u4.foundation'), 'stops-early').source);
    await run(page);
    for (const name of ['Show a hint', 'Explain the concept', 'Show a targeted repair']) {
      await feedback(page).getByRole('button', { name }).click();
      await expect(feedback(page).getByRole('button', { name })).toHaveCount(0);
    }
    await inspect(page, `feedback-${label}`);

    await submit(page);
    await compare(page).getByRole('button', { name: 'Compare with Ben' }).click();
    await expect(compare(page)).toContainText('another approach');
    await inspect(page, `compare-${label}`);

    for (const [button, dialog] of [['Invite', 'Join this room'], ['Session options', 'Session options'], ['Custom study', 'Custom study']]) {
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
      await inspect(page, `${dialog.toLowerCase().replaceAll(' ', '-')}-${label}`);
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: button })).toBeFocused();
    }

    owner.cable.cut();
    await expect(people(page)).toContainText('Last updated before the connection dropped');
    await inspect(page, `offline-${label}`);
  });
}

test('the whole path works from the keyboard, and the editor can be left', async ({ person }) => {
  const { page } = await person();
  const reach = async (locator) => {
    for (let i = 0; i < 80; i += 1) {
      if (await locator.evaluate((e) => e === document.activeElement || e.contains(document.activeElement))) return;
      await page.keyboard.press('Tab');
    }
    throw new Error('not reachable with Tab');
  };
  await expect(page.getByRole('button', { name: 'Practice solo' })).toBeEnabled();
  await reach(page.getByRole('textbox', { name: 'Your name' }));
  await page.keyboard.type('Ana');
  const solo = page.getByRole('button', { name: 'Practice solo' });
  await reach(solo);
  const ring = await solo.evaluate((e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth]; });
  expect(ring).toEqual(['solid', '2px']);
  await page.keyboard.press('Enter');
  await expect(question(page)).toBeVisible();
  const code = page.getByRole('textbox', { name: 'Code', exact: true });
  await expect(code).toBeAttached();
  await reach(code);
  await page.keyboard.press('Control+M');
  await page.keyboard.press('Tab');
  await expect(code).not.toBeFocused();
  const submitButton = page.getByRole('button', { name: 'Submit', exact: true });
  await reach(submitButton);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status', { name: 'Submission status' })).toContainText('Submitted');
});

test('buttons respond to hover and press, and stay still with reduced motion', async ({ person }) => {
  const style = (locator) => locator.evaluate((e) => { const s = getComputedStyle(e); return { background: s.backgroundColor, transform: s.transform, shadow: s.boxShadow, seconds: parseFloat(s.transitionDuration) }; });
  const { page } = await person();
  const solo = page.getByRole('button', { name: 'Practice solo' });
  await expect(solo).toBeEnabled();
  // Enabling the button fades its color in, so wait for the settled value.
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 191, 255)');
  await solo.hover();
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 177, 237)');
  expect((await style(solo)).shadow).not.toBe('none');
  await page.mouse.down();
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 164, 220)');
  expect((await style(solo)).transform).toContain('0.98');

  const calm = await person({ reducedMotion: 'reduce' });
  const button = calm.page.getByRole('button', { name: 'Practice solo' });
  await expect(button).toBeEnabled();
  await button.hover();
  await calm.page.mouse.down();
  const still = await style(button);
  expect(still.transform).toBe('none');
  expect(still.seconds).toBeLessThan(0.01);
});

test('the host sees loading, empty and error states in words', async ({ person }) => {
  const owner = await person();
  const { page } = owner;
  await createRoom(owner);
  await expect(feedback(page)).toContainText('Run your code to see what happens');
  await host(page).getByRole('button', { name: 'Custom study' }).click();
  await expect(page.getByRole('dialog', { name: 'Custom study' })).toContainText('Nothing added yet');
  const broken = await person();
  await broken.page.route('**/api/catalog', (route) => route.abort());
  await broken.page.reload();
  await expect(broken.page.getByRole('alert')).toContainText('The study material did not load');
  await broken.page.unroute('**/api/catalog');
  await broken.page.getByRole('button', { name: 'Try again' }).click();
  await expect(broken.page.getByRole('button', { name: 'Practice solo' })).toBeEnabled();
});
