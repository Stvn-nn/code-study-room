import {
  closeSettings, compare, createRoom, createTest, expect, forceSubmit, host, joinRoom, mySubmission, names, openCompare, openSettings, rawCommands, submit, whereabouts, writeCode,
} from './harness.js';

const test = createTest();

test('approaches are shared only among people who submitted, and never before', async ({ app, person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const [ana, ben, outsider] = [await person(), await person(), await person()];
  await joinRoom(ana, code, 'Ana');
  await joinRoom(ben, code, 'Ben');

  await writeCode(ana.page, '# anas-private-marker\nn = int(input())\nprint(n)\n');
  await submit(ana.page);
  await expect(names(owner.page).filter({ hasText: 'Ana' })).toContainText('Submitted');

  // Ben has not submitted: no source on the wire, and asking for it directly is refused.
  const { roomId, roundId } = whereabouts(ana);
  const sent = ana.received.find((m) => m.type === 'ack' && m.result?.submission).result.submission;
  const attempt = [
    { type: 'room.resume', roomId },
    { type: 'peers.list', roomId, roundId },
    { type: 'peers.open', roomId, roundId, payload: { submissionId: sent.id } },
  ];
  const refused = await rawCommands(ben.page, attempt);
  expect(refused.slice(1).map((r) => r.error?.code)).toEqual(['NOT_SUBMITTED', 'NOT_SUBMITTED']);
  expect(JSON.stringify(ben.received)).not.toContain('anas-private-marker');
  expect(JSON.stringify(owner.received)).not.toContain('anas-private-marker');

  // An outsider with a valid session of their own gets nothing at all.
  const denied = await rawCommands(outsider.page, attempt);
  for (const reply of denied) expect(reply.type).toBe('nack');
  expect(JSON.stringify(denied)).not.toContain('anas-private-marker');

  await writeCode(ben.page, '# bens-marker\nprint(input())\n');
  await submit(ben.page);
  await openCompare(ben.page);
  await compare(ben.page).getByRole('button', { name: 'Compare with Ana' }).click();
  await expect(compare(ben.page)).toContainText('anas-private-marker');
  await expect(compare(ben.page)).toContainText('bens-marker');
  // Ana already submitted, so Ben's work appears for Ana without a reload.
  await openCompare(ana.page);
  await expect(compare(ana.page).getByRole('button', { name: 'Compare with Ben' })).toBeVisible();

  const log = app.logs.join('\n');
  expect(log).not.toContain('anas-private-marker');
  for (const cookie of await ana.context.cookies()) expect(log).not.toContain(cookie.value);
});

test('only the host can collect, even with a hand-written request', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner);
  const ben = await person();
  await joinRoom(ben, code, 'Ben');
  await expect(ben.page.getByRole('button', { name: 'Difficulty & room settings' })).toHaveCount(0);
  await expect(host(ben.page)).toHaveCount(0);
  const { roomId, roundId } = whereabouts(ben);
  const replies = await rawCommands(ben.page, [
    { type: 'room.resume', roomId },
    { type: 'owner.forceSubmit', roomId, roundId },
    { type: 'session.setDifficulty', roomId, baseRevision: 1, payload: { level: 'Challenge' } },
    { type: 'room.rotateCode', roomId },
  ]);
  expect(replies.slice(1).map((r) => r.error?.code)).toEqual(['FORBIDDEN_ROLE', 'FORBIDDEN_ROLE', 'FORBIDDEN_ROLE']);
  await expect(mySubmission(ben.page)).toHaveText('Not submitted yet.');
});

test('a class submission takes current code, survives duplicates and says who is missing', async ({ person }) => {
  const owner = await person();
  const code = await createRoom(owner, { name: 'Noor' });
  const ana = await person();
  const ben = await person({ cable: true });
  const cy = await person();
  await joinRoom(ana, code, 'Ana');
  await joinRoom(ben, code, 'Ben');
  await joinRoom(cy, code, 'Cy');
  await writeCode(cy.page, '# cy-went-first\n');
  await submit(cy.page);
  await writeCode(owner.page, '# noor-unsaved\n');
  await writeCode(ana.page, '# ana-unsaved\n');
  await writeCode(ben.page, '# ben-was-offline\n');
  ben.cable.cut();
  await expect(names(owner.page).filter({ hasText: 'Ben' })).toContainText('Reconnecting…');

  // The host's button, and the same request again on another socket at the same moment.
  const place = whereabouts(owner);
  const [, copies] = await Promise.all([
    forceSubmit(owner.page),
    rawCommands(owner.page, [
      { type: 'room.resume', roomId: place.roomId },
      { type: 'owner.forceSubmit', ...place }, { type: 'owner.forceSubmit', ...place },
    ]),
  ]);
  expect(new Set(copies.slice(1).map((r) => r.result.collection.id)).size).toBe(1);
  await expect(mySubmission(ana.page)).toContainText('when the host collected the class');
  await expect(mySubmission(owner.page)).toContainText('when the host collected the class');

  // Ana's answer is delivered a second time.
  const reply = ana.sent.find((m) => m.type === 'collect.reply');
  expect(reply.payload.source).toBe('# ana-unsaved\n');
  const again = await rawCommands(ana.page, [{ type: 'room.resume', roomId: place.roomId }, reply]);
  expect(again[1].type).toBe('ack');

  await openSettings(owner.page);
  await expect(host(owner.page).getByRole('status', { name: 'Class submission' }))
    .toHaveText('Class submission finished: 3 of 4 received. Not received from Ben. They can still submit.');
  await closeSettings(owner.page);
  await expect(names(owner.page).filter({ hasText: 'Ben' })).toContainText('Unavailable');
  await expect(mySubmission(cy.page)).toHaveText('Submitted in Python.');
  await openCompare(owner.page);
  const list = compare(owner.page).getByRole('list', { name: 'Submitted classmates' });
  await expect(list.getByRole('button', { name: 'Compare with Ana' })).toHaveCount(1);
  await expect(list.getByRole('button', { name: 'Compare with Cy' })).toHaveCount(1);
  await expect(list.getByRole('button', { name: 'Compare with Ben' })).toHaveCount(0);

  // Ben returns with the draft intact and submits late.
  ben.cable.restore();
  await expect(mySubmission(ben.page)).toContainText('You can still submit', { timeout: 20_000 });
  await submit(ben.page);
  await expect(mySubmission(ben.page)).toContainText('Submitted late');
  await list.getByRole('button', { name: 'Compare with Ben' }).click();
  await expect(compare(owner.page)).toContainText('ben-was-offline');
});
