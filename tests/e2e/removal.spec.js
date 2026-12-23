// The host removes people while everyone is connected through real browsers and one real server.
import {
  closeSettings, compare, createRoom, createTest, crowd, editor, expect, forceSubmit, host, joinRoom, mySubmission, names, openCompare,
  openRemoval, openSettings, people, question, questionTitle, rawCommands, removal, submit, whereabouts, writeCode,
} from './harness.js';

const test = createTest();
const box = (page, name) => removal(page).getByRole('checkbox', { name, exact: true });
const confirm = (page, count) => removal(page).getByRole('button', { name: `Remove (${count})` });
const rosterOf = ({ received }) => received.flatMap((m) => {
  if (m.type === 'presence.roster') return [m.payload];
  return m.result?.snapshot ? [m.result.snapshot.roster] : m.result?.roster ? [m.result.roster] : [];
}).at(-1);
const idOf = (someone, name) => rosterOf(someone).participants.find((p) => p.displayName === name)?.id;
// Monaco leaves its own empty alert elements behind, so the notice is found by its text.
const notice = (page) => page.getByRole('alert').filter({ hasText: 'The host removed you from this room' });
const outOfRoom = async ({ page }) => {
  await expect(notice(page)).toBeVisible();
  await expect(page.getByRole('heading', { name: 'CodeStudy Room' })).toBeVisible();
  await expect(question(page)).toHaveCount(0);
};

test('one dialog removes people round after round and never closes by itself', async ({ app, person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Stephen' });
  await expect(people(owner.page).getByRole('button', { name: 'Remove', exact: true })).toBeDisabled();
  const maya = await person();
  await joinRoom(maya, code, 'Maya');
  const [jordan, alex] = await crowd(app, code, ['Jordan', 'Alex']);
  const taylor = await person();
  await joinRoom(taylor, code, 'Taylor');

  // Five people: three names, and the rest behind a disclosure.
  const { page } = owner;
  await expect(people(page).getByText('5 active')).toBeVisible();
  await expect(names(page)).toHaveCount(3);
  const more = people(page).getByRole('button', { name: 'More (2)' });
  await expect(more).toHaveAttribute('aria-expanded', 'false');
  await more.click();
  await expect(names(page)).toHaveCount(5);
  await people(page).getByRole('button', { name: 'Show less' }).click();
  await expect(names(page)).toHaveCount(3);

  // Someone outside the first three, while the list is collapsed.
  await openRemoval(page);
  const dialog = removal(page);
  await expect(dialog.getByRole('checkbox')).toHaveCount(4);
  await expect(confirm(page, 0)).toBeDisabled();
  await box(page, 'Taylor').check();
  await expect(people(maya.page).getByText('5 active')).toBeVisible(); // selecting alone does nothing
  await confirm(page, 1).click();
  await outOfRoom(taylor);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('status', { name: 'Removal status' })).toContainText('Taylor');
  await expect(dialog.getByRole('checkbox')).toHaveCount(3);
  await expect(dialog.locator(':focus')).toHaveCount(1);
  await expect(people(maya.page).getByText('4 active')).toBeVisible();
  await expect(people(maya.page).getByRole('button', { name: 'More (1)' })).toBeVisible();

  // Two more at once, through the point where More disappears.
  await box(page, 'Jordan').check();
  await box(page, 'Alex').check();
  await confirm(page, 2).click();
  await expect(dialog.getByRole('checkbox')).toHaveCount(1);
  await expect(dialog).toBeVisible();
  await expect(people(maya.page).getByText('2 active')).toBeVisible();
  await expect(people(maya.page).getByRole('button', { name: /^More/ })).toHaveCount(0);
  for (const { socket, received } of [jordan, alex]) {
    await expect.poll(() => socket.readyState).toBe(3);
    expect(received.filter((m) => m.type === 'room.closed').map((m) => m.payload)).toEqual([{ reason: 'removed' }]);
  }

  // The last guest, then a newcomer while the dialog is still open.
  await box(page, 'Maya').check();
  await confirm(page, 1).click();
  await outOfRoom(maya);
  await expect(dialog).toContainText('No other participants in this room');
  await expect(dialog.getByRole('button', { name: 'Done' })).toBeFocused();
  const [noor] = await crowd(app, code, ['Noor']);
  await expect(box(page, 'Noor')).not.toBeChecked();
  await box(page, 'Noor').check();
  await confirm(page, 1).click();
  await expect.poll(() => noor.socket.readyState).toBe(3);
  await expect(dialog).toBeVisible();

  // A click beside the dialog does nothing. Escape closes it, and focus has somewhere to go.
  await page.mouse.click(5, 5);
  await expect(dialog).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(people(page).getByText('1 active')).toBeVisible();
  await expect(people(page).getByRole('heading', { name: 'Participants' })).toBeFocused();
});

test('only the host of this room can remove, and never the host', async ({ app, person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const [ben, cy] = [await person(), await person()];
  await joinRoom(ben, code, 'Ben');
  await joinRoom(cy, code, 'Cy');
  await expect(people(ben.page).getByText('3 active')).toBeVisible();
  await expect(ben.page.getByRole('button', { name: /^Remove/ })).toHaveCount(0);
  await expect(removal(ben.page)).toHaveCount(0);
  const { roomId } = whereabouts(owner);
  const [hostId, benId, cyId] = ['Noor', 'Ben', 'Cy'].map((name) => idOf(ben, name));
  const ask = (participantIds, more = {}) => ({ type: 'room.removeParticipants', roomId, payload: { participantIds }, ...more });

  const fromBen = await rawCommands(ben.page, [{ type: 'room.resume', roomId }, ask([cyId]), ask([cyId], { payload: { participantIds: [cyId], isOwner: true } })]);
  expect(fromBen.slice(1).map((r) => r.error.code)).toEqual(['FORBIDDEN_ROLE', 'PAYLOAD_INVALID']);
  const other = await person();
  await createRoom(other, { name: 'Other host' });
  const elsewhere = whereabouts(other).roomId;
  const fromOther = await rawCommands(other.page, [ask([cyId]), { type: 'room.resume', roomId: elsewhere }, ask([cyId]), ask([cyId], { roomId: elsewhere })]);
  expect(fromOther[0].error.code).toBe('UNAUTHENTICATED');
  expect(fromOther[2].error.code).toBe('UNAUTHENTICATED');
  expect(fromOther[3].result).toMatchObject({ removed: [], unavailable: [cyId] });

  // The host, alone or among others, stops the whole request. A repeated request counts once.
  const again = ask([benId, benId], { requestId: 'same-request' });
  const fromHost = await rawCommands(owner.page, [
    { type: 'room.resume', roomId }, ask([hostId]), ask([cyId, hostId]), again, again, ask([benId]),
  ]);
  expect(fromHost.slice(1, 3).map((r) => r.error.code)).toEqual(['PAYLOAD_INVALID', 'PAYLOAD_INVALID']);
  expect(fromHost[3].result).toMatchObject({ removed: [benId], unavailable: [] });
  expect(fromHost[4].result).toEqual(fromHost[3].result);
  expect(fromHost[5].result).toMatchObject({ removed: [], unavailable: [benId] });
  await outOfRoom(ben);
  await expect(question(cy.page)).toBeVisible();
  const log = app.logs.join('\n');
  for (const cookie of [...await owner.context.cookies(), ...await ben.context.cookies()]) {
    expect(JSON.stringify([owner.received, cy.received])).not.toContain(cookie.value);
    expect(log).not.toContain(cookie.value);
  }
});

test('a removed person is out in every tab and after an outage, and may join again as someone new', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const ben = await person({ cable: true });
  await joinRoom(ben, code, 'Ben');
  await writeCode(ben.page, '# bens-kept-draft\n');
  const tab = await ben.context.newPage();
  await tab.goto(ben.base);
  await expect(question(tab)).toBeVisible();
  const { roomId, roundId } = whereabouts(ben);
  const oldId = idOf(owner, 'Ben');

  await openRemoval(owner.page);
  await box(owner.page, 'Ben').check();
  await confirm(owner.page, 1).click();
  await outOfRoom(ben);
  await outOfRoom({ page: tab });
  await expect(ben.page.getByRole('status', { name: 'Connection' })).toHaveText('Live');
  const join = ben.sent.find((m) => m.type === 'room.join');
  const refused = await rawCommands(ben.page, [
    { type: 'room.resume', roomId }, join, { type: 'peers.list', roomId, roundId },
    { type: 'submission.submit', roomId, roundId, payload: { submissionId: 's', language: 'Python', source: 'x' } },
  ]);
  expect(refused.slice(0, 2).map((r) => r.error?.code)).toEqual(['REMOVED', 'REMOVED']);
  for (const reply of refused) expect(reply.type).toBe('nack');
  await tab.reload();
  await expect(tab.getByRole('button', { name: 'Start practice' })).toBeEnabled();
  await expect(question(tab)).toHaveCount(0);
  await tab.close();

  // Joining again is a new membership, and the draft is still in this page.
  await joinRoom(ben, code, 'Ben');
  await expect(box(owner.page, 'Ben')).not.toBeChecked();
  expect(idOf(owner, 'Ben')).not.toBe(oldId);
  await ben.page.getByRole('button', { name: 'Drafts and keys' }).click();
  await ben.page.getByRole('button', { name: 'Copy into editor' }).click();
  await expect(editor(ben.page)).toContainText('bens-kept-draft');

  // Removed while the connection is down: the way back is closed.
  ben.cable.cut();
  await expect(names(owner.page).filter({ hasText: 'Reconnecting…' })).toHaveCount(1);
  await box(owner.page, 'Ben').check();
  await confirm(owner.page, 1).click();
  await expect(names(owner.page)).toHaveCount(1);
  ben.cable.restore();
  await expect(notice(ben.page)).toBeVisible({ timeout: 20_000 });
  await expect(names(owner.page)).toHaveCount(1);
});

test('the round, code and submissions of everyone else are untouched, and nobody waits for a removed person', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const [ana, ben, cy] = [await person(), await person(), await person({ cable: true })];
  await joinRoom(ana, code, 'Ana');
  await joinRoom(ben, code, 'Ben');
  await joinRoom(cy, code, 'Cy');
  const title = await questionTitle(ana.page).innerText();
  await ana.page.getByRole('combobox', { name: 'Language', exact: true }).selectOption('JavaScript');
  await writeCode(ana.page, '// anas-work\n');
  await writeCode(ben.page, '# bens-submitted-work\n');
  await submit(ben.page);
  await writeCode(owner.page, '# noors-work\n');

  // Ben already submitted. Cy is offline and would keep the class waiting.
  cy.cable.cut();
  await expect(names(owner.page).filter({ hasText: 'Reconnecting…' })).toHaveCount(1);
  await openRemoval(owner.page);
  await box(owner.page, 'Ben').check();
  await removal(owner.page).getByRole('checkbox', { name: /^Cy/ }).check();
  await confirm(owner.page, 2).click();
  await outOfRoom(ben);
  await removal(owner.page).getByRole('button', { name: 'Done' }).click();
  await expect(editor(owner.page)).toContainText('noors-work');
  await expect(questionTitle(ana.page)).toHaveText(title);
  await expect(editor(ana.page)).toContainText('anas-work');
  await expect(ana.page.getByRole('combobox', { name: 'Language', exact: true })).toHaveValue('JavaScript');

  await forceSubmit(owner.page);
  for (const { page } of [owner, ana]) await expect(mySubmission(page)).toContainText('when the host collected the class');
  await openSettings(owner.page);
  await expect(host(owner.page).getByRole('status', { name: 'Class submission' })).toContainText('Class submission finished');
  await expect(host(owner.page).getByRole('status', { name: 'Class submission' })).not.toContainText('Not received');
  await closeSettings(owner.page);
  await openCompare(ana.page);
  await compare(ana.page).getByRole('button', { name: 'Compare with Ben' }).click();
  await expect(compare(ana.page)).toContainText('bens-submitted-work');
});

test('a lost connection during a removal ends in the true list, with the dialog still open', async ({ app, person }) => {
  const owner = await person({ cable: true });
  const code = await createRoom(owner, { name: 'Noor' });
  await crowd(app, code, ['Ana', 'Ben']);
  await openRemoval(owner.page);
  await box(owner.page, 'Ana').check();
  await confirm(owner.page, 1).click();
  owner.cable.cut();
  await expect(owner.page.getByRole('status', { name: 'Connection', includeHidden: true })).not.toHaveText('Live');
  await expect(removal(owner.page)).toBeVisible();
  await expect(removal(owner.page).getByRole('button', { name: /^Remov/ })).toBeDisabled();
  owner.cable.restore();
  await expect(removal(owner.page).getByRole('checkbox')).toHaveCount(1, { timeout: 20_000 });
  await box(owner.page, 'Ben').check();
  await confirm(owner.page, 1).click();
  await expect(removal(owner.page)).toContainText('No other participants in this room');
});

test('a large room stays usable: the names scroll alone and same names stay apart', async ({ app, person }) => {
  const owner = await person({ viewport: { width: 1280, height: 720 } });
  const code = await createRoom(owner, { name: 'Noor' });
  const members = await crowd(app, code, ['Sam', 'Sam', ...Array.from({ length: 22 }, (_, i) => `Student ${i + 1}`)].map((n, i) => (i === 1 ? 'sam' : n)));
  const { page } = owner;
  await expect(people(page).getByText('25 active')).toBeVisible();
  await expect(names(page)).toHaveCount(3);
  await people(page).getByRole('button', { name: 'More (22)' }).click();
  await expect(names(page)).toHaveCount(25);
  const list = people(page).getByRole('list', { name: 'Participant names' });
  expect(await list.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  await expect(page.getByRole('button', { name: 'Difficulty & room settings' })).toBeInViewport();
  await expect(questionTitle(page)).toBeInViewport();
  await expect(page.getByRole('button', { name: 'Submit', exact: true })).toBeInViewport();

  await openRemoval(page);
  await expect(removal(page).getByRole('heading', { name: 'Remove participants' })).toBeInViewport();
  await expect(removal(page).getByRole('button', { name: 'Done' })).toBeInViewport();
  await box(page, 'sam (2)').check();
  await confirm(page, 1).click();
  await expect(box(page, 'sam (2)')).toHaveCount(0);
  await expect(box(page, 'Sam')).toHaveCount(1);
  expect(members[0].socket.readyState).toBe(1);
  await expect.poll(() => members[1].socket.readyState).toBe(3);
});
