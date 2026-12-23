import AxeBuilder from '@axe-core/playwright';
import {
  SHOTS, bugOf, authored, closeSettings, compare, createRoom, createTest, crowd, expect, feedback, forceSubmit, host, joinRoom, names,
  openCompare, openJoining, openOutput, openSettings, outputButton, people, question, removal, run, settings, submit, writeCode,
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
    // A check box or radio button is as large as the label around it.
    const target = (e) => (['checkbox', 'radio'].includes(e.type) ? e.closest('label') ?? e.labels[0] ?? e : e);
    const buttons = [...new Set([...root.querySelectorAll('button, select, summary, input:not([type=file])')].map(target))]
      .filter(visible).filter((e) => !e.closest('.monaco-editor'));
    return {
      sideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      small: buttons.filter((e) => e.getBoundingClientRect().height < 43.5).map((e) => e.textContent || e.name),
      // From 48rem on, the workspace fills the window and only its panes scroll.
      scrolls: Boolean(document.querySelector('.csr-room')) && window.innerWidth >= 768
        && document.documentElement.scrollHeight > document.documentElement.clientHeight,
      cut: buttons.filter((e) => { const r = e.getBoundingClientRect(); return r.left < -1 || r.right > window.innerWidth + 1; }).map((e) => e.textContent),
    };
  });
  expect(layout, label).toEqual({ sideways: 0, small: [], scrolls: false, cut: [] });
  // Monaco's own markup is third-party. Everything around it is ours.
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).exclude('.monaco-editor').analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target).join(', ')}`), label).toEqual([]);
}

for (const { label, ...context } of SIZES) {
  test(`lobby, workspace, help, comparison, dialogs and offline state at ${label}`, async ({ app, person }) => {
    test.setTimeout(120_000);
    const owner = await person({ ...context, cable: true });
    const { page } = owner;
    await expect(page.getByRole('button', { name: 'Start practice' })).toBeEnabled();
    await inspect(page, `lobby-${label}`);
    await openJoining(page);
    await expect(page.getByRole('heading', { name: 'Join a room' })).toBeVisible();
    await inspect(page, `join-${label}`);
    await page.getByRole('button', { name: 'Back' }).click();
    const code = await createRoom(owner, { name: LONG });
    const ben = await person();
    await joinRoom(ben, code, 'Ben');
    await writeCode(ben.page, '# another approach\nprint(input())\n');
    await submit(ben.page);
    await expect(page.getByRole('textbox', { name: 'Code', exact: true })).toBeAttached();
    await inspect(page, `workspace-${label}`);
    // Presence is always at the top of the page: in the sidebar from 48rem, in the header below that.
    await page.evaluate(() => window.scrollTo(0, 0)); // the accessibility scan scrolls
    const count = page.getByRole('button', { name: /^\d+ active, show participants$/ });
    if (context.viewport.width >= 768) await expect(count).toBeHidden();
    else {
      await expect(count).toBeInViewport();
      await expect(count).toHaveText('2 active');
      await expect(people(page)).toBeHidden();
      await count.click();
    }
    await expect(people(page).getByText('2 active')).toBeInViewport();
    // At most two rows of controls, so a phone still shows the question.
    expect((await page.getByRole('banner').boundingBox()).height).toBeLessThanOrEqual(110);
    await crowd(app, code, ['Jordan', 'Alex']);
    await expect(names(page)).toHaveCount(3);
    await people(page).getByRole('button', { name: 'More (1)' }).click();
    await expect(names(page)).toHaveCount(4);
    await inspect(page, `people-${label}`);
    await people(page).getByRole('button', { name: 'Show less' }).click();

    await writeCode(page, bugOf(authored('u4.foundation'), 'stops-early').source);
    await run(page);
    for (const name of ['Show a hint', 'Explain the concept', 'Show a targeted repair']) {
      await feedback(page).getByRole('button', { name }).click();
      await expect(feedback(page).getByRole('button', { name })).toHaveCount(0);
    }
    await inspect(page, `feedback-${label}`);

    await submit(page);
    await openCompare(page);
    await compare(page).getByRole('button', { name: 'Compare with Ben' }).click();
    await expect(compare(page)).toContainText('another approach');
    await inspect(page, `compare-${label}`);

    for (const [button, dialog] of [['Invite', 'Join this room'], ['Difficulty & room settings', 'Room settings'], ['Remove', 'Remove participants']]) {
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
      if (dialog === 'Remove participants') await removal(page).getByRole('checkbox', { name: 'Ben' }).check();
      await inspect(page, `${dialog.toLowerCase().replaceAll(' ', '-')}-${label}`);
      if (dialog === 'Room settings') {
        await settings(page).getByText('More session options').click();
        await inspect(page, `more-options-${label}`);
      }
      await page.keyboard.press('Escape');
      await expect(page.getByRole('button', { name: button, exact: true })).toBeFocused();
    }
    await openSettings(page);
    await host(page).getByRole('button', { name: 'Custom study' }).click();
    await expect(page.getByRole('dialog', { name: 'Custom study' })).toBeVisible();
    await expect(settings(page)).toBeHidden();
    await inspect(page, `custom-study-${label}`);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: 'Difficulty & room settings' })).toBeFocused();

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
  const start = page.getByRole('button', { name: 'Start practice' });
  await expect(start).toBeEnabled();
  await reach(page.getByRole('textbox', { name: 'Your name' }));
  await page.keyboard.type('Ana');
  await reach(start);
  const ring = await start.evaluate((e) => { const s = getComputedStyle(e); return [s.outlineStyle, s.outlineWidth]; });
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
  const solo = page.getByRole('button', { name: 'Start practice' });
  await expect(solo).toBeEnabled();
  // Enabling the button fades its color in, so wait for the settled value.
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 113, 227)');
  await solo.hover();
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 102, 204)');
  expect((await style(solo)).shadow).not.toBe('none');
  await page.mouse.down();
  await expect.poll(async () => (await style(solo)).background).toBe('rgb(0, 91, 184)');
  // The color changes at once and the press takes a moment to settle.
  await expect.poll(async () => (await style(solo)).transform).toBe('matrix(0.98, 0, 0, 0.98, 0, 0)');

  const calm = await person({ reducedMotion: 'reduce' });
  const button = calm.page.getByRole('button', { name: 'Start practice' });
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
  // Nothing empty stays on screen: the drawer is closed until it is wanted.
  await expect(outputButton(page)).toHaveAttribute('aria-expanded', 'false');
  await expect(feedback(page)).toBeHidden();
  await openOutput(page);
  await expect(feedback(page)).toContainText('Run your code to see what happens');
  await openSettings(page);
  await host(page).getByRole('button', { name: 'Custom study' }).click();
  await expect(page.getByRole('dialog', { name: 'Custom study' })).toContainText('Nothing added yet');
  const broken = await person();
  await broken.page.route('**/api/catalog', (route) => route.abort());
  await broken.page.reload();
  await expect(broken.page.getByRole('alert')).toContainText('The study material did not load');
  await broken.page.unroute('**/api/catalog');
  await broken.page.getByRole('button', { name: 'Try again' }).click();
  await expect(broken.page.getByRole('button', { name: 'Start practice' })).toBeEnabled();
});

test('the editor keeps its text, undo history and place while everything around it changes', async ({ person }) => {
  const owner = await person({ viewport: { width: 1280, height: 720 } });
  const { page } = owner;
  await createRoom(owner);
  await writeCode(page, `${Array.from({ length: 80 }, (_, i) => `x${i + 1} = ${i + 1}`).join('\n')}\n`);
  const code = page.getByRole('textbox', { name: 'Code', exact: true });
  await code.focus();
  await page.keyboard.press('ControlOrMeta+Home');
  await page.keyboard.type('# undo me');
  const host1 = page.getByTestId('editor-host');
  await expect(host1).toContainText('# undo me');
  await host1.locator('.monaco-editor').first().evaluate((e) => { e.dataset.same = 'yes'; });
  const height = async () => (await host1.boundingBox()).height;
  const before = await height();

  await openOutput(page);
  await expect.poll(height).toBeLessThan(before);
  await openCompare(page);
  await expect(code).toBeHidden();
  await page.getByRole('tab', { name: 'main.py' }).click();
  await page.getByRole('button', { name: 'Wide editor' }).click();
  await expect(question(page)).toBeHidden();
  await expect(page.getByRole('button', { name: '1 active, show participants' })).toBeVisible();
  await page.getByRole('button', { name: 'Wide editor' }).click();
  await expect(question(page)).toBeVisible();
  await openSettings(page);
  await closeSettings(page);
  await outputButton(page).click();
  await expect.poll(height).toBe(before);
  await expect(host1.locator('.monaco-editor[data-same=yes]')).toHaveCount(1);
  await expect(host1).toContainText('# undo me');
  await code.focus();
  await page.keyboard.press('ControlOrMeta+Z');
  await expect(host1).not.toContainText('# undo me');
  await expect(host1).toContainText('x1 = 1');

  // Force-submit reads this same editor, now with the settings dialog in front of it.
  await forceSubmit(page);
  await expect(page.getByRole('status', { name: 'Submission status' })).toContainText('when the host collected the class');
  const sent = owner.sent.filter((m) => m.payload?.source).at(-1);
  expect(sent.payload.source).toContain('x80 = 80');
});

test('menus open under their box with logos, fit on a phone and work from the keyboard', async ({ person }) => {
  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
    const { page } = await person({ viewport });
    const language = page.getByRole('combobox', { name: 'Language', exact: true });
    await language.focus();
    await page.keyboard.press('Enter');
    const option = language.getByRole('option', { name: /^Java\b(?!Script)/ });
    await expect(option).toBeVisible();
    const logo = await option.evaluate((e) => getComputedStyle(e, '::before').backgroundImage);
    expect(logo).toMatch(/java\.svg/);
    const [box, first, last] = await Promise.all([language, language.getByRole('option').first(), option].map((l) => l.boundingBox()));
    expect(first.y >= box.y + box.height || last.y + last.height <= box.y, 'the menu does not cover its box').toBe(true);
    expect(first.x).toBeGreaterThanOrEqual(0);
    expect(first.x + first.width).toBeLessThanOrEqual(viewport.width);
    await page.keyboard.type('Rust');
    await page.keyboard.press('Enter');
    await expect(language).toHaveValue('Rust');
    await expect(language).toBeFocused();
  }
});
