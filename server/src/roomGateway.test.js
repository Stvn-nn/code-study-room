import { createHash, randomUUID } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { afterAll, afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { clientMessage, CLOSE_CODES, LIMITS, normalizeOutput, TIMINGS } from '@codestudy/shared';
import { startFakeJudge0 } from '../../tests/fakes/judge0.mjs';
import { createFeedbackEngine } from './feedbackEngine.js';
import { createContent } from './content.js';
import { createRetriever } from './materials/knowledgeRetriever.js';
import { createRoomGateway } from './roomGateway.js';
import { createSubmissionStore } from './submissionStore.js';
import { content, units } from './testing/content.js';
import { FAST, passTime, PROGRAM_MS, PROGRAM_TEST_MS, startServer, stopTimers, until, wait } from './testing/harness.js';

vi.setConfig({ testTimeout: PROGRAM_TEST_MS });
const [first, second] = units;
const settings = (overrides = {}) => ({ mode: 'Practice', activity: 'Implementation', source: 'Mixed', count: 10, minutes: 0, shuffle: false, hints: true, ...overrides });
const names = (client) => client.roster().participants.map((p) => p.displayName);
const stateOf = (client, who) => client.last('submission.status')?.participants.find((p) => p.participantId === who.self.participantId)?.state;

const idOf = (target) => target.self?.participantId ?? target;
/** The host's request to remove clients or plain IDs. */
const askRemoval = (owner, targets, fields) => owner.send('room.removeParticipants', { participantIds: targets.map(idOf) }, fields);
const remove = async (owner, targets, fields) => { const reply = await askRemoval(owner, targets, fields); expect(reply.type).toBe('ack'); return reply.result; };

/** What a client was told since an earlier length of its log, without the heartbeat. */
const news = (client, from) => client.log.slice(from).map((m) => m.type).filter((type) => type !== 'presence.ping');

const open = [];
const start = async (options) => { const server = await startServer(options); open.push(server); return server; };
let fake;
let shared; // for tests that need no special limits or timings
beforeAll(async () => { fake = await startFakeJudge0(); shared = await startServer({ env: fake.env }); });
afterEach(async () => { vi.useRealTimers(); fake.behavior.mode = 'ok'; await Promise.all(open.splice(0).map((s) => s.close())); });
afterAll(async () => { await shared.close(); await fake.close(); });

describe('entering a room', () => {
  test('a new room has an unambiguous code and a link without credentials', async () => {
    const [owner] = await shared.room();
    expect(owner.room.code).toMatch(new RegExp(`^[${LIMITS.codeAlphabet}]{${LIMITS.codeLength}}$`));
    expect(owner.room.joinUrl).toBe(`${shared.url}/?join=${owner.room.code}`);
    expect(JSON.stringify(owner.snapshot)).not.toContain(owner.cookie.split('=')[1]);
    expect(owner.self).toMatchObject({ isOwner: true, holdsEditor: true, reviewRequested: false });
    expect(owner.snapshot.roster).toMatchObject({ activeCount: 1, participants: [{ name: 'Host', isOwner: true }] });
    expect(owner.snapshot.session.round.exercise.unitId).toBe(first.id);
  });
  test('a code is accepted in any case and with spaces, and an unknown one is not found', async () => {
    const [owner] = await shared.room();
    const guest = await shared.client();
    const { code } = owner.room;
    await guest.enter('room.join', { name: 'Ada', code: ` ${code.slice(0, 3).toLowerCase()} ${code.slice(3)}` });
    expect(guest.self.isOwner).toBe(false);
    expect(guest.snapshot.session.host ?? null).toBeNull();
    const lost = await shared.client();
    expect(await lost.refused('room.join', { name: 'Bo', code: 'AAAAAA' })).toBe('ROOM_NOT_FOUND');
    expect(await lost.refused('room.join', { name: 'Bo', code: '__proto__' })).toBe('ROOM_NOT_FOUND');
  });
  test('a repeated create gives the same room, at the same time or after a lost reply', async () => {
    const owner = await shared.client();
    const requestId = randomUUID();
    const payload = { name: 'Host', solo: false };
    void owner.send('room.create', payload, { requestId });
    void owner.send('room.create', payload, { requestId });
    await until(() => owner.replies(requestId).length === 2);
    const again = await shared.client(owner.cookie);
    const { snapshot } = await again.ok('room.create', payload, { requestId });
    const seen = [...owner.replies(requestId).map((m) => m.result.snapshot), snapshot];
    expect(new Set(seen.map((s) => s.room.id)).size).toBe(1);
    expect(new Set(seen.map((s) => s.self.participantId)).size).toBe(1);
    expect(snapshot.roster.activeCount).toBe(1);
  });
  test('a solo room cannot be joined, has no code and ends when its owner leaves', async () => {
    const [owner] = await shared.room([], { solo: true });
    expect(owner.room).toMatchObject({ solo: true, code: '', joinUrl: `${shared.url}/` });
    const guest = await shared.client();
    expect(await guest.refused('room.join', { name: 'Ada', code: '-' })).toBe('ROOM_NOT_FOUND');
    expect(await owner.refused('room.rotateCode')).toBe('NOT_FOUND');
    await owner.ok('room.leave');
    expect(await owner.refused('room.resume')).toBe('ROOM_EXPIRED');
  });
  test('a new code replaces the old one at once for everyone', async () => {
    const [owner, guest] = await shared.room(['Ada']);
    const old = owner.room.code;
    const fresh = await owner.ok('room.rotateCode');
    expect(await guest.next('room.code')).toEqual(fresh);
    const late = await shared.client();
    expect(await late.refused('room.join', { name: 'Bo', code: old })).toBe('ROOM_NOT_FOUND');
    await late.enter('room.join', { name: 'Bo', code: fresh.code });
  });
  test('names that cannot be read are refused and hidden characters are removed', async () => {
    const client = await shared.client();
    expect(await client.refused('room.create', { name: '\u202e\u200b', solo: false })).toBe('PAYLOAD_INVALID');
    expect((await client.enter('room.create', { name: 'A\u202eda\n B', solo: false })).self.name).toBe('A da B');
  });
  test('a full room says so, and a member can still come back', async () => {
    const server = await start({ limits: { roomParticipants: 2 } });
    const [owner, ada] = await server.room(['Ada']);
    const bo = await server.client();
    expect(await bo.refused('room.join', { name: 'Bo', code: owner.room.code })).toBe('ROOM_FULL');
    await ada.drop();
    const back = await server.client(ada.cookie);
    expect((await back.enter('room.resume', {}, { roomId: owner.room.id })).self.participantId).toBe(ada.self.participantId);
  });
  test('guessing codes is limited', async () => {
    const server = await start({ limits: { joinAttemptsPerMinute: 3 } });
    const guesser = await server.client();
    for (let i = 0; i < 3; i += 1) expect(await guesser.refused('room.join', { name: 'Eve', code: `AAAAA${i + 2}` })).toBe('ROOM_NOT_FOUND');
    expect(await guesser.refused('room.join', { name: 'Eve', code: 'AAAAA9' })).toBe('RATE_LIMITED');
    server.clock.advance(20_000);
    expect(await guesser.refused('room.join', { name: 'Eve', code: 'AAAAA9' })).toBe('ROOM_NOT_FOUND');
    expect(await guesser.refused('room.join', { name: 'Eve', code: 'AAAAAA' })).toBe('RATE_LIMITED');
  });
  test('codes and rooms expire, everyone is told, and nothing is reachable afterwards', async () => {
    const server = await start({ timings: { codeLifetimeMs: 1000, roomLifetimeMs: 60_000 } });
    const [owner, ada] = await server.room(['Ada']);
    await ada.submit('print(1)');
    server.clock.advance(1000);
    const late = await server.client();
    expect(await late.refused('room.join', { name: 'Bo', code: owner.room.code })).toBe('ROOM_NOT_FOUND');
    server.clock.advance(59_000);
    expect(await ada.next('room.closed')).toEqual({ reason: 'expired' });
    await owner.next('room.closed');
    expect(await ada.refused('room.resume')).toBe('ROOM_EXPIRED');
    expect(await late.refused('room.join', { name: 'Bo', code: owner.room.code })).toBe('ROOM_EXPIRED');
    expect(await ada.refused('peers.list', {}, { roundId: ada.round().id })).toBe('UNAUTHENTICATED');
  });
});

describe('presence', () => {
  test('the count and names come from one list that follows joins and departures', async () => {
    const [owner, ada] = await shared.room(['Ada', 'Bo']);
    expect(owner.roster()).toMatchObject({ activeCount: 3 });
    expect(names(owner)).toEqual(['Host', 'Ada', 'Bo']);
    await ada.ok('room.leave');
    await until(() => owner.roster().activeCount === 2);
    expect(names(owner)).toEqual(['Host', 'Bo']);
    for (const view of owner.events('presence.roster')) expect(view.participants.filter((p) => p.connection === 'active')).toHaveLength(view.activeCount);
    const revisions = owner.events('presence.roster').map((r) => r.revision);
    expect(revisions).toEqual([...new Set(revisions)].sort((a, b) => a - b));
  });
  test('people with the same name are told apart', async () => {
    const [owner] = await shared.room(['Sam', 'Sam', 'sam', 'Sam (2)']);
    expect(names(owner)).toEqual(['Host', 'Sam', 'Sam (2)', 'sam (3)', 'Sam (2) (2)']);
    expect(owner.roster().participants[2].name).toBe('Sam');
  });
  test('two tabs of one browser are one person with one editor', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const tab = await shared.client(ada.cookie);
    await tab.enter('room.resume', {}, { roomId: owner.room.id });
    expect(tab.self).toMatchObject({ participantId: ada.self.participantId, holdsEditor: false });
    expect(owner.roster().activeCount).toBe(2);
    expect((await tab.submit('print(1)')).error.code).toBe('EDITOR_ELSEWHERE');
    expect((await tab.run('print(1)')).error.code).toBe('EDITOR_ELSEWHERE');
    await tab.ok('editor.claim');
    expect(await ada.next('editor.lease')).toEqual({ holdsEditor: false });
    expect((await ada.submit('print(1)')).error.code).toBe('EDITOR_ELSEWHERE');
    expect((await tab.submit('print(2)')).type).toBe('ack');
    await tab.drop();
    await ada.next('editor.lease', (l) => l.holdsEditor);
    expect(owner.roster().activeCount).toBe(2);
  });
  test('joining again from another tab keeps the same person', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const tab = await shared.client(ada.cookie);
    await tab.enter('room.join', { name: 'Ada L', code: owner.room.code });
    expect(tab.self.participantId).toBe(ada.self.participantId);
    await until(() => names(owner).includes('Ada L'));
    expect(owner.roster().participants).toHaveLength(2);
  });
  test('too many tabs replace the quietest one, never the editor', async () => {
    const server = await start({ limits: { connectionsPerParticipant: 2 } });
    const [owner, ada] = await server.room(['Ada']);
    const two = await server.client(ada.cookie);
    await two.enter('room.resume', {}, { roomId: owner.room.id });
    const three = await server.client(ada.cookie);
    await three.enter('room.resume', {}, { roomId: owner.room.id });
    expect(await two.next('room.closed')).toEqual({ reason: 'replaced' });
    expect((await ada.submit('print(1)')).type).toBe('ack');
    expect(owner.roster().activeCount).toBe(2);
  });
  test('a dropped person is shown as reconnecting, then leaves the list, and keeps their identity', async () => {
    const server = await start({ timings: { reconnectGraceMs: 150 } });
    const [owner, ada] = await server.room(['Ada']);
    await ada.submit('print("kept")');
    stopTimers();
    await ada.drop();
    await until(() => owner.roster().activeCount === 1);
    passTime(149);
    await owner.settle();
    expect(owner.roster().participants.find((p) => p.name === 'Ada').connection).toBe('reconnecting');
    passTime(1);
    await owner.settle();
    expect(names(owner)).toEqual(['Host']);
    const back = await server.client(ada.cookie);
    const snapshot = await back.enter('room.resume', {}, { roomId: owner.room.id });
    expect(snapshot.self.participantId).toBe(ada.self.participantId);
    expect(snapshot.submission.mine).toMatchObject({ origin: 'individual' });
    await until(() => owner.roster().activeCount === 2);
  });
  test('coming back in time never removes the person from the list', async () => {
    const server = await start({ timings: { reconnectGraceMs: 200 } });
    const [owner, ada] = await server.room(['Ada']);
    const from = owner.log.length;
    stopTimers();
    await ada.drop();
    await until(() => owner.roster().activeCount === 1);
    passTime(199);
    const back = await server.client(ada.cookie);
    await back.enter('room.resume', {}, { roomId: owner.room.id });
    passTime(1000);
    await owner.settle();
    const views = owner.log.slice(from).filter((m) => m.type === 'presence.roster').map((m) => m.payload);
    expect(views.length).toBeGreaterThan(0);
    expect(views.every((v) => v.participants.length === 2)).toBe(true);
    expect(owner.roster().activeCount).toBe(2);
  });
  test('a silent connection is closed and an answering one stays', async () => {
    const server = await start({ timings: { heartbeatIntervalMs: 40, heartbeatTimeoutMs: 200 } });
    const cookies = [await server.cookie(), await server.cookie()];
    stopTimers();
    const owner = await server.client(cookies[0]);
    await owner.enter('room.create', { name: 'Host', solo: false });
    const mute = await server.client(cookies[1], { answerPings: false });
    await mute.enter('room.join', { name: 'Mute', code: owner.room.code });
    const beat = async (...clients) => { passTime(40); for (const client of clients) await client.settle(); };
    for (let i = 0; i < 4; i += 1) await beat(owner, mute);
    expect(owner.roster().activeCount).toBe(2);
    await beat(owner);
    await mute.closed;
    await until(() => owner.roster().activeCount === 1);
    for (let i = 0; i < 6; i += 1) await beat(owner);
    expect(owner.events('presence.ping')).toHaveLength(11);
    expect(owner.ws.readyState).toBe(1);
  });
  test('a pong must answer a real ping', async () => {
    const server = await start({ timings: { heartbeatIntervalMs: 40, heartbeatTimeoutMs: 200 } });
    const cookie = await server.cookie();
    stopTimers();
    const cheat = await server.client(cookie, { answerPings: false });
    for (let i = 0; i < 4; i += 1) {
      passTime(40);
      cheat.raw({ v: 1, type: 'presence.pong', nonce: 'made-up' });
      await cheat.settle();
    }
    expect(cheat.events('presence.ping')).toHaveLength(4);
    passTime(40);
    await cheat.closed;
  });
  test('the room stays open without its host, who returns as host', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    await owner.ok('room.leave');
    await until(() => ada.roster().activeCount === 1);
    expect((await ada.submit('print(1)')).type).toBe('ack');
    expect(await owner.refused('room.resume')).toBe('UNAUTHENTICATED');
    expect((await owner.enter('room.join', { name: 'Host', code: ada.room.code })).self.isOwner).toBe(true);
    await owner.drop();
    const back = await shared.client(owner.cookie);
    expect((await back.enter('room.resume', {}, { roomId: ada.room.id })).session.host).toBeTruthy();
  });
  test('leaving in one tab closes the others, and a repeated leave is accepted', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const tab = await shared.client(ada.cookie);
    await tab.enter('room.resume', {}, { roomId: owner.room.id });
    const requestId = randomUUID();
    await ada.ok('room.leave', {}, { requestId });
    expect(await tab.next('room.closed')).toEqual({ reason: 'left' });
    expect((await ada.send('room.leave', {}, { requestId })).type).toBe('ack');
  });
  test('leaving ends a membership: whoever joins again has a new ID, their own work and their name', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const roundId = ada.round().id;
    const old = ada.self.participantId;
    const { submission } = (await ada.submit('print("ada")')).result;
    await bo.submit('print("bo")');
    await ada.ok('room.leave');
    const snapshot = await ada.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect(snapshot.self.participantId).not.toBe(old);
    expect(snapshot.submission.mine).toEqual({ ...submission, participantId: snapshot.self.participantId });
    expect(snapshot.submittedRounds.map((r) => r.roundId)).toEqual([roundId]);
    await until(() => owner.roster().activeCount === 3);
    expect(names(owner)).toEqual(['Host', 'Bo', 'Ada']);
    expect(stateOf(owner, ada)).toBe('submitted');
    expect(JSON.stringify(owner.last('submission.status'))).not.toContain(old);
    expect((await ada.submit('print("again")')).error.code).toBe('ALREADY_SUBMITTED');
    expect((await bo.ok('peers.open', { submissionId: submission.id }, { roundId })).submission).toMatchObject({ participantId: snapshot.self.participantId, source: 'print("ada")' });
    expect((await ada.ok('peers.list', {}, { roundId })).submissions).toHaveLength(2);
    // The host is one person for as long as the room is open.
    const { participantId } = owner.self;
    await owner.ok('room.leave');
    expect((await owner.enter('room.join', { name: 'Host', code: ada.room.code })).self.participantId).toBe(participantId);
  });
});

describe('authorization', () => {
  test.each([
    ['room.rotateCode', {}], ['session.setDifficulty', { level: 'Practice' }], ['session.select', { unitId: second.id }], ['session.next', {}],
    ['session.configure', settings()], ['session.adjust', { minutes: 5, hints: false }], ['room.removeParticipants', { participantIds: ['x'] }], ['session.publishSet', { packId: 'p', reviewed: true }], ['session.removeSet', { setId: 's' }], ['owner.forceSubmit', {}],
  ])('%s is refused for a participant and an outsider, and changes nothing', async (type, payload) => {
    const [owner, ada] = await shared.room(['Ada']);
    const before = owner.session();
    const fields = { roomId: owner.room.id, baseRevision: before.revision, roundId: before.round.id };
    expect(await ada.refused(type, payload, fields)).toBe('FORBIDDEN_ROLE');
    const outsider = await shared.client();
    await outsider.enter('room.create', { name: 'Eve', solo: false });
    expect(await outsider.refused(type, payload, fields)).toBe('UNAUTHENTICATED');
    const { snapshot } = await owner.ok('room.resume');
    expect(snapshot.session).toEqual(before);
    expect(snapshot.room).toEqual(owner.room);
    expect(snapshot.submission.collection).toBeNull();
  });
  test('an outsider cannot use any room command, even with the room and round IDs', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const { submission } = (await ada.submit('print("private")')).result;
    const outsider = await shared.client();
    const fields = { roomId: owner.room.id, roundId: owner.round().id };
    for (const [type, payload] of [
      ['peers.list', {}], ['peers.open', { submissionId: submission.id }], ['execution.run', { runId: 'r', language: 'Python', source: '' }],
      ['submission.submit', { submissionId: 's', language: 'Python', source: '' }], ['feedback.reveal', { attemptId: 'a', level: 'hint' }],
      ['review.request', { needed: true }], ['editor.claim', {}], ['room.resume', {}],
      ['collect.reply', { collectionId: 'c', submissionId: 's', language: 'Python', source: '' }],
    ]) expect(await outsider.refused(type, payload, fields), type).toBe('UNAUTHENTICATED');
    expect(JSON.stringify(outsider.log)).not.toContain('private');
  });
  test('a member of one room cannot act in another through its IDs', async () => {
    const [, ada] = await shared.room(['Ada']);
    const [host, bo] = await shared.room(['Bo']);
    const theirs = (await bo.submit('print("bo")')).result.submission;
    await ada.submit('print("ada")');
    const roundId = host.round().id;
    expect(await ada.refused('peers.open', { submissionId: theirs.id }, { roundId: ada.round().id })).toBe('NOT_FOUND');
    expect(await ada.refused('peers.list', {}, { roundId })).toBe('STALE_ROUND');
    expect(await ada.refused('peers.list', {}, { roomId: host.room.id, roundId })).toBe('UNAUTHENTICATED');
  });
  test('extra fields that claim a role are refused', async () => {
    const [, ada] = await shared.room(['Ada']);
    expect(await ada.refused('review.request', { needed: true, isOwner: true }, { roundId: ada.round().id })).toBe('PAYLOAD_INVALID');
    ada.raw({ v: 1, type: 'session.next', requestId: 'forged', roomId: ada.room.id, baseRevision: 1, isOwner: true, payload: {} });
    await until(() => ada.replies('forged').length);
    expect(ada.replies('forged')[0].error.code).toBe('PAYLOAD_INVALID');
  });
});

describe('session changes', () => {
  test('a new level reaches everyone at once with a new round and the same revision', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const before = ada.round();
    const session = await owner.change('session.setDifficulty', { level: 'Challenge' });
    for (const client of [ada, bo]) {
      const seen = (await client.next('round.changed', (e) => e.session.revision === session.revision)).session;
      expect(seen.round).toEqual(session.round);
      expect(seen.round.exercise.prompt).not.toBe(before.exercise.prompt);
      expect(seen.host ?? null).toBeNull();
    }
    const late = await shared.client();
    expect((await late.enter('room.join', { name: 'Cy', code: owner.room.code })).session.round.id).toBe(session.round.id);
  });
  test('a stale revision is refused and answered with the current session', async () => {
    const [owner] = await shared.room();
    const old = owner.session().revision;
    await owner.change('session.setDifficulty', { level: 'Practice' });
    const seen = owner.events('round.changed').length;
    expect(await owner.refused('session.setDifficulty', { level: 'Challenge' }, { baseRevision: old })).toBe('STALE_REVISION');
    expect(owner.events('round.changed')).toHaveLength(seen + 1);
    expect(owner.last('round.changed').session.level).toBe('Practice');
  });
  test('two changes on the same revision apply once', async () => {
    const [owner] = await shared.room();
    const { revision } = owner.session();
    const replies = await Promise.all(['Practice', 'Challenge'].map((level) => owner.send('session.setDifficulty', { level }, { baseRevision: revision })));
    expect(replies.map((r) => r.type)).toEqual(['ack', 'nack']);
    expect(replies[0].result.session.level).toBe('Practice');
  });
  test('a repeated request returns the first reply, one after another or at the same time', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const requestId = randomUUID();
    const fields = { requestId, baseRevision: owner.session().revision };
    void owner.send('session.next', {}, fields);
    void owner.send('session.next', {}, fields);
    await until(() => owner.replies(requestId).length === 2);
    const third = await owner.send('session.next', {}, fields);
    expect(owner.replies(requestId)).toHaveLength(3);
    for (const reply of owner.replies(requestId)) expect(reply).toEqual(third);
    expect(third.result.session.position).toBe(2);
    await until(() => ada.session().position === 2);
    expect(ada.events('round.changed')).toHaveLength(1);
  });
  test('an adjusted timer or hints reach everyone at once, and the question and its count stay', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    await owner.change('session.next');
    const before = owner.session();
    const timed = await owner.change('session.adjust', { minutes: 15 });
    expect(timed).toEqual({ ...before, revision: before.revision + 1, minutes: 15, timerEndsAt: shared.clock.now() + 900_000 });
    const quiet = await owner.change('session.adjust', { hints: false });
    expect(quiet).toEqual({ ...timed, revision: timed.revision + 1, hintsAllowed: false });
    const { host: _host, ...seen } = quiet;
    expect((await ada.next('round.changed', (e) => e.session.revision === quiet.revision)).session).toEqual(seen);

    // The same values are accepted without a change, and an old revision is refused as for any host command.
    const events = ada.events('round.changed').length;
    expect((await owner.ok('session.adjust', { minutes: 15, hints: false }, { baseRevision: quiet.revision })).session).toEqual(quiet);
    expect(await owner.refused('session.adjust', { minutes: 30 }, { baseRevision: timed.revision })).toBe('STALE_REVISION');
    expect(await owner.refused('session.adjust', {}, { baseRevision: quiet.revision })).toBe('PAYLOAD_INVALID');
    await ada.settle();
    expect(ada.events('round.changed')).toHaveLength(events);
    expect((await ada.ok('room.resume')).snapshot.session).toEqual(seen);
  });
  test('people joining never invalidate a host command', async () => {
    const [owner] = await shared.room();
    const { revision } = owner.session();
    const ada = await shared.client();
    await ada.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect((await owner.send('session.next', {}, { baseRevision: revision })).type).toBe('ack');
  });
  test('the topic signal is a yes or no for the host only', async () => {
    const [owner, ...guests] = await shared.room(['A', 'B', 'C', 'D']);
    const ask = (guest, needed) => guest.ok('review.request', { needed }, { roundId: guest.round().id });
    await ask(guests[0], true);
    await ask(guests[1], true);
    expect(owner.session().host.reviewSuggested).toBe(false);
    await ask(guests[2], true);
    await until(() => owner.session().host.reviewSuggested === true);
    await ask(guests[0], false);
    await until(() => owner.session().host.reviewSuggested === false);
    expect(JSON.stringify(owner.log)).not.toMatch(/reviewRequested":true|"needs"/);
    for (const guest of guests) expect(JSON.stringify(guest.log)).not.toContain('reviewSuggested');
    expect((await guests[2].ok('room.resume')).snapshot.self.reviewRequested).toBe(true);
  });
  test('a room below the size limit never gives a signal', async () => {
    const [owner, ...guests] = await shared.room(['A']);
    for (const client of [owner, ...guests]) await client.ok('review.request', { needed: true }, { roundId: client.round().id });
    expect((await owner.ok('room.resume')).snapshot.session.host.reviewSuggested).toBe(false);
  });
});

describe('individual submission', () => {
  test('is frozen, idempotent and visible as a status to everyone', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const submissionId = randomUUID();
    const { submission } = (await ada.submit('print("one")', { submissionId })).result;
    expect(submission).toMatchObject({ id: submissionId, origin: 'individual', authorName: 'Ada' });
    expect((await ada.submit('print("two")', { submissionId })).result.submission).toEqual(submission);
    expect((await ada.submit('print("three")')).error.code).toBe('ALREADY_SUBMITTED');
    await until(() => stateOf(owner, ada) === 'submitted');
    expect(owner.last('submission.status').mine).toBeNull();
    expect((await ada.ok('peers.open', { submissionId }, { roundId: ada.round().id })).submission.source).toBe('print("one")');
  });
  test('an ended round still accepts it, marked late, and stays reachable', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const old = ada.round();
    await owner.change('session.setDifficulty', { level: 'Practice' });
    expect((await ada.submit('late', { roundId: old.id })).result.submission).toMatchObject({ origin: 'late', roundId: old.id });
    await ada.next('round.changed');
    expect((await ada.submit('current')).result.submission.origin).toBe('individual');
    expect((await ada.ok('room.resume')).snapshot.submittedRounds.map((r) => r.level)).toEqual(['Practice', 'Foundation']);
  });
  test('an unknown round or language is refused', async () => {
    const [, ada] = await shared.room(['Ada']);
    expect((await ada.submit('x', { roundId: 'nope' })).error.code).toBe('STALE_ROUND');
    expect((await ada.submit('x', { language: 'Plain text' })).error.code).toBe('LANGUAGE_UNAVAILABLE');
  });
  test('another person\'s submission ID never returns or replaces their work', async () => {
    const [, ada, bo] = await shared.room(['Ada', 'Bo']);
    const submissionId = randomUUID();
    await ada.submit('print("ada")', { submissionId });
    const reply = await bo.submit('print("bo")', { submissionId });
    expect(reply.type).toBe('nack');
    expect((await bo.submit('print("bo")')).type).toBe('ack');
    expect((await bo.ok('peers.open', { submissionId }, { roundId: bo.round().id })).submission).toMatchObject({ authorName: 'Ada', source: 'print("ada")' });
  });
});

describe('peer comparison', () => {
  test('opens only after submitting in that round, and new submissions arrive', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const roundId = ada.round().id;
    const sent = (await ada.submit('print("ada secret")')).result.submission;
    expect(await bo.refused('peers.list', {}, { roundId })).toBe('NOT_SUBMITTED');
    expect(await bo.refused('peers.open', { submissionId: sent.id }, { roundId })).toBe('NOT_SUBMITTED');
    expect(await owner.refused('peers.open', { submissionId: sent.id }, { roundId })).toBe('NOT_SUBMITTED');
    await bo.settle();
    expect(bo.events('peers.available')).toEqual([]);
    for (const other of [owner, bo]) expect(JSON.stringify(other.log)).not.toContain('ada secret');
    await bo.submit('print("from bo")');
    await until(() => ada.last('peers.available')?.submissions.length === 2);
    expect(JSON.stringify(ada.log)).not.toContain('from bo');
    expect((await bo.ok('peers.open', { submissionId: sent.id }, { roundId })).submission.source).toBe('print("ada secret")');
    await owner.change('session.setDifficulty', { level: 'Practice' });
    await bo.next('round.changed');
    expect(await bo.refused('peers.open', { submissionId: sent.id }, { roundId: bo.round().id })).toBe('NOT_SUBMITTED');
    expect((await bo.ok('peers.list', {}, { roundId })).submissions).toHaveLength(2);
  });
});

describe('submit for everyone', () => {
  const answer = (client, request, source, fields = {}) => client.send('collect.reply', {
    collectionId: request.collectionId, submissionId: request.submissionId, language: 'Python', source,
  }, { roundId: request.roundId, ...fields });
  const force = (owner, fields = {}) => owner.ok('owner.forceSubmit', {}, { roundId: owner.round().id, ...fields });
  // Its deadline and retries never come during a test, so only answers and returns can move a collection.
  let patient;
  beforeAll(async () => { patient = await startServer({ timings: { collectDeadlineMs: 600_000, collectRetryAtMs: [] } }); });
  afterAll(async () => { await patient.close(); });

  test('asks every connected editor, accepts each once and finishes when all answered', async () => {
    const [owner, ada, bo] = await patient.room(['Ada', 'Bo']);
    await bo.submit('bo was first');
    const { collection } = await force(owner);
    expect(collection.status).toBe('collecting');
    expect((await force(owner)).collection.id).toBe(collection.id);
    const request = await ada.next('submission.collect');
    expect(request).toMatchObject({ collectionId: collection.id, roundId: owner.round().id, attempt: 1 });
    const requestId = randomUUID();
    const one = await answer(ada, request, 'unsaved buffer', { requestId });
    const same = await answer(ada, request, 'unsaved buffer', { requestId });
    const repeat = await answer(ada, request, 'another buffer');
    expect(one.result.submission).toMatchObject({ origin: 'collected', id: request.submissionId });
    expect(same).toEqual(one);
    expect(repeat.result).toEqual(one.result);
    await answer(owner, await owner.next('submission.collect'), 'host buffer');
    await until(() => owner.last('submission.status').collection?.status === 'complete');
    expect([owner, ada, bo].map((c) => stateOf(owner, c))).toEqual(['submitted', 'submitted', 'submitted']);
    expect(bo.events('submission.collect')).toEqual([]);
    const { submissions } = await bo.ok('peers.list', {}, { roundId: bo.round().id });
    expect(submissions.map((s) => s.origin).sort()).toEqual(['collected', 'collected', 'individual']);
  });
  test('asks again at the retry times, then marks who is missing and accepts them late', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    await owner.submit('host');
    stopTimers();
    await force(owner);
    const attempts = async () => { await ada.settle(); return ada.events('submission.collect').map((r) => r.attempt); };
    const [first, second] = FAST.collectRetryAtMs;
    passTime(first - 1);
    expect(await attempts()).toEqual([1]);
    passTime(1);
    expect(await attempts()).toEqual([1, 2]);
    passTime(second - first);
    expect(await attempts()).toEqual([1, 2, 3]);
    expect(new Set(ada.events('submission.collect').map((r) => r.submissionId)).size).toBe(1);
    expect(ada.last('submission.collect').deadlineAt).toBe(shared.clock.now() + FAST.collectDeadlineMs);
    passTime(FAST.collectDeadlineMs - second - 1);
    await owner.settle();
    expect(stateOf(owner, ada)).toBe('pending');
    passTime(1);
    await owner.settle();
    expect(stateOf(owner, ada)).toBe('unavailable');
    expect(owner.last('submission.status').collection.status).toBe('complete');
    expect((await answer(ada, ada.last('submission.collect'), 'too late')).error.code).toBe('COLLECTION_CLOSED');
    expect((await ada.submit('my own')).result.submission.origin).toBe('late');
    await until(() => stateOf(owner, ada) === 'submitted');
  });
  test('a dropped client is unavailable, and nothing is presented as its current text', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    await owner.submit('host');
    await ada.drop();
    await force(owner);
    await until(() => stateOf(owner, ada) === 'unavailable');
    expect((await owner.ok('peers.list', {}, { roundId: owner.round().id })).submissions).toHaveLength(1);
    // Nobody who could answer is missing, so pressing the button again starts nothing.
    expect((await force(owner)).collection.status).toBe('complete');
  });
  test('a client that returns before the deadline is asked again', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    await ada.drop();
    await force(owner);
    const back = await patient.client(ada.cookie);
    await back.enter('room.resume', {}, { roomId: owner.room.id });
    expect((await answer(back, await back.next('submission.collect'), 'back in time')).result.submission.origin).toBe('collected');
  });
  test('someone who left and joined again is asked again under the new ID', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    await force(owner);
    const { submissionId } = await ada.next('submission.collect');
    await ada.ok('room.leave');
    await ada.enter('room.join', { name: 'Ada', code: owner.room.code });
    const request = await ada.next('submission.collect', (r) => r.attempt === 2);
    expect(request.submissionId).toBe(submissionId);
    expect((await answer(ada, request, 'back again')).result.submission).toMatchObject({ participantId: ada.self.participantId, origin: 'collected' });
    await until(() => stateOf(owner, ada) === 'submitted');
    expect(owner.last('submission.status').participants).toHaveLength(2);
  });
  test('removing the last person who is waited for completes it at once, without their name', async () => {
    const [owner, ada, bo] = await patient.room(['Ada', 'Bo']);
    await force(owner);
    await answer(owner, await owner.next('submission.collect'), 'host');
    const request = await ada.next('submission.collect');
    await answer(bo, await bo.next('submission.collect'), 'bo');
    const from = bo.log.length;
    ada.ws.pause();
    await remove(owner, [ada]);
    // Sent before the removal reached her, and refused all the same.
    ada.raw(clientMessage('collect.reply', { requestId: 'late', roomId: ada.room.id, roundId: request.roundId, payload: { collectionId: request.collectionId, submissionId: request.submissionId, language: 'Python', source: 'late' } }));
    ada.ws.resume();
    expect(await ada.closed).toBe(CLOSE_CODES.removed);
    await until(() => owner.last('submission.status').collection?.status === 'complete');
    await bo.settle();
    for (const client of [owner, bo]) {
      const { participants } = client.last('submission.status');
      expect(participants.map((p) => [p.displayName, p.state])).toEqual([['Host', 'submitted'], ['Bo', 'submitted']]);
    }
    expect(news(bo, from)).toEqual(['presence.roster', 'submission.status']);
    expect((await bo.ok('peers.list', {}, { roundId: bo.round().id })).submissions.map((s) => s.authorName).sort()).toEqual(['Bo', 'Host']);
  });
  test('it goes on for the others, and its retries and deadline leave the removed person out', async () => {
    const server = await start();
    const [owner, ada, bo] = await server.room(['Ada', 'Bo']);
    await owner.submit('host');
    stopTimers();
    await force(owner);
    await bo.next('submission.collect');
    await remove(owner, [ada]);
    await owner.settle();
    expect(owner.last('submission.status').collection.status).toBe('collecting');
    const asked = ada.events('submission.collect').length;
    passTime(FAST.collectRetryAtMs[1]);
    await bo.settle();
    expect(bo.events('submission.collect').map((r) => r.attempt)).toEqual([1, 2, 3]);
    expect(ada.events('submission.collect')).toHaveLength(asked);
    passTime(FAST.collectDeadlineMs);
    await owner.settle();
    expect(owner.last('submission.status')).toMatchObject({ collection: { status: 'complete' }, participants: [{ displayName: 'Host', state: 'submitted' }, { displayName: 'Bo', state: 'unavailable' }] });
    // Bo could still answer, so pressing again starts another one, for Bo only.
    const { collection } = await force(owner);
    expect(collection.status).toBe('collecting');
    expect((await answer(bo, await bo.next('submission.collect', (r) => r.collectionId === collection.id), 'bo')).type).toBe('ack');
    await until(() => owner.last('submission.status').collection.status === 'complete');
    expect(server.lines.filter((l) => l.level === 'error')).toEqual([]);
  });
  test('a finished one stops reporting a removed person as missing', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    await owner.submit('host');
    await ada.drop();
    await force(owner);
    await until(() => stateOf(owner, ada) === 'unavailable');
    await remove(owner, [ada]);
    await until(() => stateOf(owner, ada) === undefined);
    expect(owner.last('submission.status')).toMatchObject({ collection: { status: 'complete' }, participants: [{ displayName: 'Host', state: 'submitted' }] });
    expect((await owner.ok('room.resume')).snapshot.submission).toEqual(owner.last('submission.status'));
  });
  test('one that still runs for an earlier question completes there too', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    const old = owner.round();
    await owner.submit('host');
    await force(owner);
    await owner.change('session.setDifficulty', { level: 'Practice' });
    await remove(owner, [ada]);
    const done = await owner.next('submission.status', (s) => s.roundId === old.id && s.collection?.status === 'complete');
    expect(done.participants.map((p) => [p.displayName, p.state])).toEqual([['Host', 'submitted']]);
    expect(owner.events('submission.status').some((s) => s.roundId === owner.round().id && s.participants.length === 1)).toBe(true);
  });
  test('moving the editor moves the request', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    const tab = await patient.client(ada.cookie);
    await tab.enter('room.resume', {}, { roomId: owner.room.id });
    await force(owner);
    const request = await ada.next('submission.collect');
    expect(tab.events('submission.collect')).toEqual([]);
    expect((await answer(tab, request, 'reader tab')).error.code).toBe('EDITOR_ELSEWHERE');
    await tab.ok('editor.claim');
    expect((await answer(tab, await tab.next('submission.collect'), 'editor tab')).type).toBe('ack');
  });
  test('people who join after the start are not included', async () => {
    const [owner] = await patient.room();
    await force(owner);
    const late = await patient.client();
    await late.enter('room.join', { name: 'Late', code: owner.room.code });
    const request = await owner.next('submission.collect');
    expect((await answer(late, request, 'x')).error.code).toBe('COLLECTION_CLOSED');
    await answer(owner, request, 'host');
    await until(() => owner.last('submission.status').collection?.status === 'complete');
    expect(late.events('submission.collect')).toEqual([]);
    expect(stateOf(owner, late)).toBe('pending');
    expect((await late.submit('mine')).result.submission.origin).toBe('individual');
  });
  test('an individual submission and a collected reply at the same time freeze one of them', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    await force(owner);
    const request = await ada.next('submission.collect');
    const replies = await Promise.all([ada.submit('individual'), answer(ada, request, 'collected')]);
    expect(replies.map((r) => r.type)).toEqual(['ack', 'nack']);
    expect(replies[1].error.code).toBe('ALREADY_SUBMITTED');
    const { submissions } = await ada.ok('peers.list', {}, { roundId: ada.round().id });
    expect(submissions.filter((s) => s.authorName === 'Ada')).toHaveLength(1);
  });
  test('a level change during a collection opens the new question and keeps collecting the old one', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    const old = owner.round();
    const [collected, changed] = await Promise.all([
      owner.send('owner.forceSubmit', {}, { roundId: old.id }),
      owner.send('session.setDifficulty', { level: 'Challenge' }, { baseRevision: owner.session().revision }),
    ]);
    expect([collected.type, changed.type]).toEqual(['ack', 'ack']);
    const fresh = changed.result.session.round;
    expect((await ada.next('round.changed')).session.round.id).toBe(fresh.id);
    const request = await ada.next('submission.collect');
    expect(request.roundId).toBe(old.id);
    expect((await answer(ada, request, 'old round buffer')).result.submission).toMatchObject({ roundId: old.id, origin: 'collected' });
    expect((await answer(owner, await owner.next('submission.collect'), 'host old')).result.submission.roundId).toBe(old.id);
    await until(() => owner.events('submission.status').some((s) => s.roundId === old.id && s.collection?.status === 'complete'));
    const { snapshot } = await ada.ok('room.resume');
    expect(snapshot.submission).toMatchObject({ roundId: fresh.id, mine: null, collection: null });
    expect(snapshot.submission.participants.every((p) => p.state === 'pending')).toBe(true);
  });
  test('a request that arrives after the level changed never collects the new question', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const old = owner.round();
    await owner.change('session.setDifficulty', { level: 'Challenge' });
    expect(await owner.refused('owner.forceSubmit', {}, { roundId: old.id })).toBe('STALE_ROUND');
    await ada.settle();
    expect(ada.events('submission.collect')).toEqual([]);
  });
  test('replies with made-up or borrowed IDs are refused', async () => {
    const [owner, ada] = await patient.room(['Ada']);
    const roundId = owner.round().id;
    expect(await ada.refused('collect.reply', { collectionId: 'c', submissionId: 's', language: 'Python', source: '' }, { roundId })).toBe('NOT_FOUND');
    await force(owner);
    expect((await answer(ada, await owner.next('submission.collect'), 'as the host')).error.code).toBe('COLLECTION_CLOSED');
  });
});

describe('running code', () => {
  const [exercise] = first.exercises;
  const reference = exercise.reference.source;
  // Answered by the fake sandbox at once, without starting a program.
  const instant = ['fake:prints 1', { language: 'C' }];
  /** A server whose sandbox answers nothing before release(). */
  async function onHold() {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const sandbox = { release, finished: false };
    const server = await start({
      env: fake.env,
      fetchImpl: async (...request) => {
        await held;
        const response = await fetch(...request);
        const { submissions } = await response.clone().json();
        if (submissions?.every((s) => s.status.id > 2)) sandbox.finished = true;
        return response;
      },
    });
    return { server, sandbox };
  }

  test('checks every case and keeps the private ones private', async () => {
    const [, ada] = await shared.room(['Ada']);
    expect(await ada.result(reference)).toMatchObject({ kind: 'checked', status: 'passed', nextFeedback: null });
    const result = await ada.result(exercise.commonBugs[0].source);
    expect(result).toMatchObject({ kind: 'checked', status: 'different', nextFeedback: 'hint' });
    expect(result.evidence.cases.filter((c) => c.visibility === 'private').every((c) => !('input' in c))).toBe(true);
    expect(await ada.refused('feedback.reveal', { attemptId: result.attemptId, level: 'repair' })).toBe('PAYLOAD_INVALID');
    expect(await ada.ok('feedback.reveal', { attemptId: result.attemptId, level: 'hint' })).toMatchObject({ confident: true, next: 'concept' });
  });
  test('nobody else can open the help, and it stops when the host turns hints off', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const { attemptId } = await ada.result('print("x")');
    expect(await owner.refused('feedback.reveal', { attemptId, level: 'hint' })).toBe('NOT_FOUND');
    await owner.change('session.configure', settings({ hints: false }));
    expect(await ada.refused('feedback.reveal', { attemptId, level: 'hint' })).toBe('HINTS_DISABLED');
  });
  test('custom input is shown and never judged', async () => {
    const [, ada] = await shared.room(['Ada']);
    const result = await ada.result('print(input()[::-1])', { stdin: 'abc\n' });
    expect(result).toMatchObject({ kind: 'custom', status: 'completed', attemptId: null, nextFeedback: null, evidence: { cases: [] } });
    expect(normalizeOutput(result.evidence.stdout)).toBe('cba');
  });
  test('a result that finishes after the question changed stays with its own round', async () => {
    const { server, sandbox } = await onHold();
    const [owner, ada] = await server.room(['Ada']);
    const old = ada.round();
    const runId = randomUUID();
    await ada.run(reference, { runId });
    await owner.change('session.setDifficulty', { level: 'Practice' });
    expect(ada.events('execution.result')).toEqual([]);
    sandbox.release();
    expect(await ada.next('execution.result', (r) => r.runId === runId, PROGRAM_MS)).toMatchObject({ roundId: old.id, status: 'passed' });
    expect((await ada.run('print(1)', { roundId: old.id })).error.code).toBe('STALE_ROUND');
    expect(owner.events('execution.result')).toEqual([]);
  });
  test('an outage is not an attempt and says that the code is safe', async () => {
    const [, ada] = await shared.room(['Ada']);
    fake.behavior.mode = 'down';
    expect(await ada.result('print(1)')).toMatchObject({ status: 'provider_error', attemptId: null, nextFeedback: null, message: expect.stringContaining('Your code is safe') });
  });
  test('a result that finished while someone was offline is delivered on return', async () => {
    const { server, sandbox } = await onHold();
    const [owner, ada] = await server.room(['Ada']);
    const runId = randomUUID();
    await ada.run(reference, { runId });
    await ada.drop();
    await until(() => owner.roster().activeCount === 1);
    sandbox.release();
    await until(() => sandbox.finished, 'the sandbox', PROGRAM_MS);
    const back = await server.client(ada.cookie);
    await back.enter('room.resume', {}, { roomId: owner.room.id });
    expect(await back.next('execution.result')).toMatchObject({ runId, status: 'passed' });
  });
  test('a repeated run request does not run twice and repeats its result', async () => {
    const [, ada] = await shared.room(['Ada']);
    const [runId, requestId] = [randomUUID(), randomUUID()];
    const sent = () => fake.requests.filter((r) => r.method === 'POST').length;
    const before = sent();
    const [source, options] = instant;
    await ada.result(source, { ...options, runId, requestId });
    const after = sent();
    expect(after).toBeGreaterThan(before);
    await ada.run(source, { ...options, runId, requestId });
    await until(() => ada.events('execution.result').length === 2);
    await ada.run(source, { ...options, runId });
    await until(() => ada.events('execution.result').length === 3);
    expect(sent()).toBe(after);
    expect(new Set(ada.events('execution.result').map((r) => JSON.stringify(r))).size).toBe(1);
  });
  test('runs are limited per person', async () => {
    const server = await start({ env: fake.env, limits: { runsPerMinute: 2 } });
    const [, ada, bo] = await server.room(['Ada', 'Bo']);
    await ada.result(...instant);
    await ada.result(...instant);
    expect((await ada.run(...instant)).error.code).toBe('RATE_LIMITED');
    expect((await bo.run(...instant)).type).toBe('ack');
    server.clock.advance(30_000);
    expect((await ada.run(...instant)).type).toBe('ack');
    expect((await ada.run(...instant)).error.code).toBe('RATE_LIMITED');
    await ada.ok('room.leave');
    await ada.enter('room.join', { name: 'Ada', code: ada.room.code });
    expect((await ada.run(...instant)).error.code).toBe('RATE_LIMITED');
    const capped = await start({ env: fake.env, limits: { runsPerRoomLifetime: 1 } });
    const [host] = await capped.room();
    await host.result(...instant);
    expect((await host.run(...instant)).error).toMatchObject({ code: 'RATE_LIMITED', message: expect.stringContaining('every run') });
  });
  test('without a sandbox running is unavailable, and submitting and tracing still work', async () => {
    const server = await start({ env: { BROWSER_RUN: 'off' } });
    const [owner] = await server.room();
    expect((await owner.run('print(1)')).error.code).toBe('RUNNER_UNAVAILABLE');
    expect((await owner.submit('print(1)')).type).toBe('ack');
    await owner.change('session.configure', settings({ activity: 'Code tracing' }));
    const { task } = owner.round();
    expect(task).toMatchObject({ kind: 'trace', snippet: { language: 'Python' } });
    const bug = exercise.commonBugs.find((b) => b.source === task.snippet.source);
    const caseIds = Object.keys(bug.outputs);
    expect((await owner.run('print(1)')).error.code).toBe('LANGUAGE_UNAVAILABLE');
    expect((await owner.run('1', { language: 'Plain text', stdin: '1' })).error.code).toBe('PAYLOAD_INVALID');
    expect(await owner.result('certainly not this', { language: 'Plain text' })).toMatchObject({ kind: 'trace', status: 'different', nextFeedback: 'hint' });
    const results = [];
    for (const id of caseIds.filter((c) => bug.outputs[c] !== null)) results.push((await owner.result(bug.outputs[id], { language: 'Plain text' })).status);
    expect(results).toContain('passed');
    expect((await owner.submit('my answer', { language: 'Plain text' })).type).toBe('ack');
  });
});

describe('running in the learner\'s own browser', () => {
  const [exercise] = first.exercises;
  const cases = [...exercise.examples, ...exercise.tests];
  const inputs = cases.map((c) => c.input);
  const ended = (exit, stdout = '', stderr = '') => ({ exit, stdout, stderr });
  /** What a browser reports when the cases print these outputs. A null means that the program stopped. */
  const printed = (outputs) => ({ status: 'ok', cases: outputs.map((o) => (o === null ? ended('error') : ended('ok', o))) });
  const solved = printed(cases.map((c) => c.output));
  const report = (client, runId, outcome, fields = {}) => client.send('execution.report', { runId, outcome }, { roundId: client.round().id, ...fields });
  const results = (client) => client.events('execution.result');
  /** Start a run and resolve with its ID after checking the acknowledgment. */
  async function begin(client, { expected = inputs, ...options } = {}) {
    const runId = randomUUID();
    const { type, result } = await client.run('SOURCEMARK', { runId, ...options });
    expect(type).toBe('ack');
    expect(result).toEqual({ runId, status: 'queued', inputs: expected });
    return runId;
  }
  let home; // no sandbox at all
  beforeAll(async () => { home = await startServer({ timings: { browserJobMs: 1000 } }); });
  afterAll(async () => { await home.close(); });

  test('the server gives out inputs only, compares the outputs itself and answers as for the sandbox', async () => {
    const [owner, ada] = await home.room(['Ada']);
    const runId = await begin(ada);
    expect(results(ada)).toEqual([]);
    expect(await report(ada, runId, solved)).toMatchObject({ type: 'ack', result: {} });
    expect(await ada.next('execution.result')).toMatchObject({ runId, roundId: ada.round().id, kind: 'checked', status: 'passed', nextFeedback: null, attemptId: expect.any(String) });

    const again = await begin(ada);
    await report(ada, again, printed(cases.map((c, i) => (i === cases.length - 1 ? 'OUTPUTMARK' : c.output))));
    const { evidence, ...result } = await ada.next('execution.result', (r) => r.runId === again);
    expect(result).toMatchObject({ status: 'different', nextFeedback: 'hint', message: expect.stringContaining('not shown') });
    expect(evidence.cases.map((c) => c.matched)).toEqual(cases.map((_, i) => i < cases.length - 1));
    for (const c of evidence.cases.filter((x) => x.visibility === 'private')) expect(Object.keys(c).sort()).toEqual(['label', 'matched', 'visibility']);
    expect(results(owner)).toEqual([]);
    expect(JSON.stringify(owner.log)).not.toContain('"inputs"');
    // Everything the browser of this learner ever received.
    const sent = JSON.stringify(ada.log);
    const inside = (text) => JSON.stringify(text).slice(1, -1);
    expect(sent).not.toMatch(/OUTPUTMARK|SOURCEMARK/);
    for (const { reference, commonBugs } of first.exercises) for (const text of [reference.source, ...commonBugs.flatMap((b) => [b.source, b.misconception, b.repair])]) expect(sent).not.toContain(inside(text));
    expect(JSON.stringify(home.lines)).not.toMatch(/OUTPUTMARK|SOURCEMARK/);
  });
  test('expected outputs of private cases stay on the server at every level', async () => {
    const [owner, ada] = await home.room(['Ada']);
    let compared = 0;
    for (const level of ['Practice', 'Application', 'Challenge', 'Foundation']) {
      const { revision } = await owner.change('session.setDifficulty', { level });
      await ada.next('round.changed', (e) => e.session.revision === revision);
      const own = first.exercises.find((e) => e.level === level);
      const all = [...own.examples, ...own.tests];
      const from = ada.log.length;
      const runId = await begin(ada, { expected: all.map((c) => c.input) });
      await report(ada, runId, printed(all.map(() => 'something else')));
      await ada.next('execution.result', (r) => r.runId === runId);
      const sent = JSON.stringify(ada.log.slice(from));
      const known = JSON.stringify([own.examples, own.tests.map((t) => [t.input, t.label])]);
      for (const { output } of own.tests) {
        const text = JSON.stringify(output.trimEnd()).slice(1, -1);
        if (text.length < 3 || known.includes(text)) continue; // it can be seen or typed anyway
        compared += 1;
        expect(sent).not.toContain(text);
      }
    }
    expect(compared).toBeGreaterThan(0);
  });
  test('the outputs of a known bug lead to the same help as in the sandbox', async () => {
    const [, ada] = await home.room(['Ada']);
    const [, bo] = await shared.room(['Bo']);
    const help = async (client, { attemptId }) => {
      const texts = [];
      for (const level of ['hint', 'concept', 'repair']) texts.push({ ...await client.ok('feedback.reveal', { attemptId, level }), attemptId: null });
      return texts;
    };
    const [bug] = exercise.commonBugs;
    const runId = await begin(ada);
    await report(ada, runId, printed([...exercise.examples.map((_, i) => `e${i + 1}`), ...exercise.tests.map((t) => t.id)].map((id) => bug.outputs[id])));
    const mine = await help(ada, await ada.next('execution.result'));
    expect(mine[0].confident).toBe(true);
    expect(mine[1].text).toContain(bug.misconception);
    expect(mine).toEqual(await help(bo, await bo.result(bug.source)));
  });
  test('custom input is the only input of its run and is never judged', async () => {
    const [, ada] = await home.room(['Ada']);
    const runId = await begin(ada, { stdin: 'abc\n', expected: ['abc\n'], language: 'JavaScript' });
    await report(ada, runId, printed(['cba\n']));
    expect(await ada.next('execution.result')).toMatchObject({ kind: 'custom', status: 'completed', attemptId: null, nextFeedback: null, evidence: { cases: [], stdout: 'cba\n' } });
    const silent = await begin(ada, { stdin: '', expected: [''] });
    await report(ada, silent, { status: 'ok', cases: [ended('error', 'one\n', 'Traceback (most recent call last):\n  File "main.py", line 1, in <module>\nValueError: x\n')] });
    expect(await ada.next('execution.result', (r) => r.runId === silent)).toMatchObject({ kind: 'custom', status: 'runtime_error', evidence: { stdout: 'one\n', line: 1, stderr: expect.stringContaining('ValueError: x') } });
  });
  test('a program that cannot start decides the whole run, and other endings keep their meaning', async () => {
    const [, ada] = await home.room(['Ada']);
    const all = (ending) => ({ status: 'ok', cases: cases.map(() => ending) });
    const outcomes = [
      [all(ended('error', '', '  File "main.py", line 1\n    if x\n        ^\nSyntaxError: expected \':\'\n')), { status: 'compile_error', message: expect.stringContaining('Python'), evidence: { line: 1, cases: [] } }],
      [all(ended('timeout')), { status: 'timeout' }], [all(ended('output_limit', 'xxx')), { status: 'output_limit' }],
      [all(ended('error', '', 'Traceback (most recent call last):\n  File "main.py", line 1, in <module>\nNameError: name \'x\' is not defined\n')), { status: 'runtime_error', evidence: { line: 1 } }],
    ];
    for (const [outcome, expected] of outcomes) {
      const runId = await begin(ada);
      await report(ada, runId, outcome);
      expect(await ada.next('execution.result', (r) => r.runId === runId)).toMatchObject({ ...expected, nextFeedback: 'hint' });
    }
  });
  test('every repeat gets the same inputs until the run is finished, and its result afterwards', async () => {
    const [, ada] = await home.room(['Ada']);
    const [runId, requestId] = [randomUUID(), randomUUID()];
    const open = { runId, status: 'queued', inputs };
    for (const id of [requestId, requestId, randomUUID()]) expect((await ada.run('x', { runId, requestId: id })).result).toEqual(open);
    await report(ada, runId, solved);
    await until(() => results(ada).length === 1);
    for (const id of [requestId, randomUUID()]) expect((await ada.run('x', { runId, requestId: id })).result).toEqual({ runId, status: 'queued' });
    await until(() => results(ada).length === 3);
    expect(new Set(results(ada).map((r) => JSON.stringify(r))).size).toBe(1);
  });
  test('a finished run that is no longer remembered does not give its inputs out again', async () => {
    const server = await start({ limits: { runsPerMinute: 60 } });
    const [, ada] = await server.room(['Ada']);
    const [runId, requestId] = [randomUUID(), randomUUID()];
    for (let i = 0; i < 40; i += 1) {
      const id = i ? randomUUID() : runId;
      expect((await ada.run('x', { runId: id, ...(i ? {} : { requestId }) })).result.inputs).toEqual(inputs);
      await report(ada, id, { status: 'unavailable' });
    }
    expect((await ada.run('x', { runId, requestId })).result).toEqual({ runId, status: 'queued' });
  });
  test('a report needs one entry for each input, and a bad one leaves the run open', async () => {
    const [, ada] = await home.room(['Ada']);
    const runId = await begin(ada);
    const bad = [
      { status: 'ok', cases: solved.cases.slice(1) }, { status: 'ok', cases: [...solved.cases, ended('ok')] }, { status: 'ok', cases: [] }, { status: 'ok' }, { status: 'passed' },
      { ...solved, passed: true }, { status: 'ok', cases: solved.cases.map((c) => ({ ...c, matched: true })) }, { status: 'ok', cases: solved.cases.map((c) => ({ ...c, exit: 'compile_error' })) },
      { status: 'ok', cases: solved.cases.map((c, i) => (i ? c : ended('ok', 'x'.repeat(LIMITS.outputLength + 1)))) },
    ];
    for (const outcome of bad) expect((await report(ada, runId, outcome)).error?.code, JSON.stringify(outcome).slice(0, 80)).toBe('PAYLOAD_INVALID');
    expect(results(ada)).toEqual([]);
    expect((await report(ada, runId, solved)).type).toBe('ack');
    expect((await ada.next('execution.result')).status).toBe('passed');
  });
  test('only the person who started a run can report it, and only for its own round', async () => {
    const [owner, ada, bo] = await home.room(['Ada', 'Bo']);
    const stranger = await home.client();
    await stranger.enter('room.create', { name: 'Eve', solo: false });
    const runId = await begin(ada);
    for (const other of [owner, bo]) expect((await report(other, runId, solved)).error.code).toBe('NOT_FOUND');
    expect((await report(stranger, runId, solved, { roomId: ada.room.id, roundId: ada.round().id })).error.code).toBe('UNAUTHENTICATED');
    expect((await report(ada, randomUUID(), solved)).error.code).toBe('NOT_FOUND');
    expect((await report(ada, '__proto__', solved)).error.code).toBe('NOT_FOUND');
    expect((await report(ada, runId, solved, { roundId: 'nope' })).error.code).toBe('STALE_ROUND');
    const old = ada.round().id;
    await owner.change('session.setDifficulty', { level: 'Practice' });
    await until(() => ada.round().id !== old);
    expect((await report(ada, runId, solved)).error.code).toBe('NOT_FOUND');
    for (const c of [owner, ada, bo]) expect(results(c)).toEqual([]);
    // The report for the ended round still counts, and belongs to that round.
    expect((await report(ada, runId, solved, { roundId: old })).type).toBe('ack');
    expect(await ada.next('execution.result')).toMatchObject({ runId, roundId: old, status: 'passed' });
  });
  test('a report counts once, whatever comes later or in another order', async () => {
    const [, ada] = await home.room(['Ada']);
    const [one, two] = [await begin(ada), await begin(ada)];
    const requestId = randomUUID();
    const late = printed(cases.map(() => 'late'));
    const replies = await Promise.all([report(ada, two, late), report(ada, one, solved, { requestId }), report(ada, one, late), report(ada, two, solved)]);
    expect(replies.map((r) => [r.type, r.result])).toEqual(Array.from({ length: 4 }, () => ['ack', {}]));
    expect((await report(ada, one, late, { requestId })).result).toEqual({});
    expect((await report(ada, one, { status: 'unavailable' })).result).toEqual({});
    expect(results(ada).map((r) => [r.runId, r.status])).toEqual([[two, 'different'], [one, 'passed']]);
  });
  test('a report needs no editor, because the run was accepted with it', async () => {
    const [owner, ada] = await home.room(['Ada']);
    const runId = await begin(ada);
    const tab = await home.client(ada.cookie);
    await tab.enter('room.resume', {}, { roomId: owner.room.id });
    expect((await tab.run('x')).error.code).toBe('EDITOR_ELSEWHERE');
    await tab.ok('editor.claim');
    expect((await ada.run('x')).error.code).toBe('EDITOR_ELSEWHERE');
    expect((await report(ada, runId, solved)).type).toBe('ack');
    for (const client of [ada, tab]) expect((await client.next('execution.result')).runId).toBe(runId);
  });
  test('without a report in time the run is an outage and not an attempt', async () => {
    const [, ada] = await home.room(['Ada']);
    stopTimers();
    const runId = await begin(ada);
    passTime(999);
    await ada.settle();
    expect(results(ada)).toEqual([]);
    passTime(1);
    const outage = { status: 'provider_error', attemptId: null, nextFeedback: null, evidence: { cases: [] }, message: expect.stringContaining('Your code is safe') };
    expect(await ada.next('execution.result')).toMatchObject({ runId, ...outage });
    expect((await report(ada, runId, solved)).result).toEqual({});
    const second = await begin(ada);
    await report(ada, second, { status: 'unavailable' });
    expect(await ada.next('execution.result', (r) => r.runId === second)).toMatchObject(outage);
    passTime(5000);
    await ada.settle();
    expect(results(ada)).toHaveLength(2);
  });
  test('a lost connection can still report after coming back', async () => {
    const [owner, ada] = await home.room(['Ada']);
    const runId = await begin(ada);
    await ada.drop();
    const back = await home.client(ada.cookie);
    await back.enter('room.resume', {}, { roomId: owner.room.id });
    expect((await back.run('x', { runId })).result.inputs).toEqual(inputs);
    await report(back, runId, solved);
    expect(await back.next('execution.result')).toMatchObject({ runId, status: 'passed' });
  });
  test('leaving, the end of the room and stopping the server leave no timer behind', async () => {
    const server = await startServer({ timings: { roomLifetimeMs: 60_000 } });
    const [owner, ada] = await server.room(['Ada']);
    const other = await server.client();
    stopTimers();
    for (let i = 0; i < 3; i += 1) await begin(ada);
    expect(vi.getTimerCount()).toBe(3);
    const roundId = ada.round().id;
    const [{ runId }] = ada.log.filter((m) => m.result?.inputs).map((m) => m.result);
    await ada.ok('room.leave');
    expect(vi.getTimerCount()).toBe(0);
    await ada.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect((await report(ada, runId, solved, { roundId })).error.code).toBe('NOT_FOUND');
    // The forgotten runs do not block new ones.
    await begin(ada);
    await begin(owner);
    expect(vi.getTimerCount()).toBe(2);
    server.clock.advance(60_000);
    await ada.next('room.closed');
    expect(vi.getTimerCount()).toBe(0);
    await other.enter('room.create', { name: 'Bo', solo: true });
    await begin(other);
    expect(vi.getTimerCount()).toBe(1);
    await server.close();
    // Closing sockets keep a timer of their own for a moment.
    await until(() => vi.getTimerCount() === 0);
  });
  test('the limits for running stay the same', async () => {
    const server = await start({ limits: { runsPerMinute: 5, runsPerRoomLifetime: 6 } });
    const [owner, ada] = await server.room(['Ada']);
    const open = [await begin(ada), await begin(ada), await begin(ada)];
    expect((await ada.run('x')).error.code).toBe('RATE_LIMITED');
    for (const runId of open) await report(ada, runId, solved);
    for (let i = 0; i < 2; i += 1) await report(ada, await begin(ada), { status: 'unavailable' });
    expect((await ada.run('x')).error).toMatchObject({ code: 'RATE_LIMITED', message: expect.not.stringContaining('every run') });
    server.clock.advance(12_000);
    await report(ada, await begin(ada), solved);
    server.clock.advance(60_000);
    expect((await ada.run('x')).error.message).toContain('every run');
    const old = owner.round().id;
    await owner.change('session.setDifficulty', { level: 'Practice' });
    expect((await owner.run('x', { roundId: old })).error.code).toBe('STALE_ROUND');
  });
  test('other languages need the sandbox, and a language it supports always runs there', async () => {
    const [owner] = await home.room();
    expect((await owner.run('class Main {}', { language: 'Java' })).error.code).toBe('LANGUAGE_UNAVAILABLE');
    expect((await owner.submit('class Main {}', { language: 'Java' })).type).toBe('ack');
    expect(Object.entries(owner.round().exercise.languages).filter(([, l]) => l.status !== 'unavailable').map(([name]) => name)).toEqual(['Python', 'JavaScript']);

    const mixed = await start({ env: { ...fake.env, JUDGE0_LANGUAGE_IDS: '{"C":50,"JavaScript":63}' } });
    const [host] = await mixed.room();
    const sent = () => fake.requests.filter((r) => r.method === 'POST').length;
    const before = sent();
    const runId = await begin(host);
    await report(host, runId, solved);
    expect((await host.next('execution.result')).status).toBe('passed');
    expect(sent()).toBe(before);
    for (const [source, language] of [['fake:prints 1', 'C'], ['console.log(1)', 'JavaScript']]) {
      const id = randomUUID();
      expect((await host.run(source, { language, runId: id })).result).toEqual({ runId: id, status: 'queued' });
      // The sandbox decides this one. A browser cannot speak for it, before or after it is finished.
      const early = await report(host, id, solved);
      expect(early.error?.code ?? early.type).toMatch(/^(?:NOT_FOUND|ack)$/);
      expect((await host.next('execution.result', (r) => r.runId === id, PROGRAM_MS)).status).toBe('different');
    }
    expect(sent()).toBe(before + 2);
    expect((await host.run('class Main {}', { language: 'Java' })).error.code).toBe('LANGUAGE_UNAVAILABLE');
  });
  test('a run in the sandbox cannot be reported by a browser', async () => {
    let answer;
    const held = new Promise((resolve) => { answer = resolve; });
    const server = await start({ env: fake.env, fetchImpl: async (...request) => { await held; return fetch(...request); } });
    const [owner] = await server.room();
    const runId = randomUUID();
    expect((await owner.run('fake:prints 1', { language: 'C', runId })).result).toEqual({ runId, status: 'queued' });
    expect((await report(owner, runId, solved)).error.code).toBe('NOT_FOUND');
    answer();
    expect((await owner.next('execution.result')).status).toBe('different');
  });
  test('tracing never runs anything and never gives out inputs', async () => {
    const [owner] = await home.room();
    await owner.change('session.configure', settings({ activity: 'Code tracing' }));
    const runId = randomUUID();
    expect((await owner.run('my answer', { language: 'Plain text', runId })).result).toEqual({ runId, status: 'queued' });
    expect(await owner.next('execution.result')).toMatchObject({ kind: 'trace', status: 'different' });
    expect((await owner.run('print(1)')).error.code).toBe('LANGUAGE_UNAVAILABLE');
    expect(JSON.stringify(owner.log)).not.toContain('"inputs"');
  });
  test('broken and very long text is handled like any other output', async () => {
    const [, ada] = await home.room(['Ada']);
    const broken = '\ud800 \udc00\u0000\u2028\u001b[31m</script>';
    const runId = await begin(ada, { stdin: 'x', expected: ['x'] });
    ada.raw(`{"v":1,"type":"execution.report","requestId":"broken","roomId":"${ada.room.id}","roundId":"${ada.round().id}","payload":{"runId":"${runId}","outcome":{"status":"ok","cases":[{"exit":"error","stdout":${JSON.stringify(broken)},"stderr":${JSON.stringify(broken.repeat(300))}}]}}}`);
    const { status, evidence } = await ada.next('execution.result');
    expect(status).toBe('runtime_error');
    expect(evidence.stdout.isWellFormed()).toBe(true);
    expect(evidence.stderr.isWellFormed()).toBe(true);
    const full = await begin(ada);
    const heavy = Math.floor((LIMITS.messageBytes - 5000) / cases.length / 2);
    await report(ada, full, { status: 'ok', cases: cases.map(() => ended('error', 'y'.repeat(Math.min(heavy, LIMITS.outputLength)), `SyntaxError: ${' \u00a0\t'.repeat(heavy)}`.slice(0, Math.min(heavy / 2, 8000)))) });
    expect((await ada.next('execution.result', (r) => r.runId === full)).status).toMatch(/_error$/);
  });
});

describe('removing participants', () => {
  const closings = (client) => client.events('room.closed');
  /** Wait until the server has ended every connection of a removed client. */
  const gone = async (...clients) => {
    for (const client of clients) {
      expect(await client.closed).toBe(CLOSE_CODES.removed);
      expect(closings(client)).toEqual([{ reason: 'removed' }]);
      expect(client.log.at(-1).type).toBe('room.closed');
    }
  };
  const joinRequest = (client, name, code, requestId = randomUUID()) => client.send('room.join', { name, code }, { requestId });

  test('several people at once lose every tab, and everyone else gets the same new list', async () => {
    const [owner, ada, bo, cy] = await shared.room(['Ada', 'Bo', 'Cy']);
    const tab = await shared.client(ada.cookie);
    await tab.enter('room.resume', {}, { roomId: owner.room.id });
    const before = owner.roster().revision;
    const from = cy.log.length;
    const requestId = randomUUID();
    const result = await remove(owner, [ada, bo, ada, bo], { requestId });
    expect(result).toMatchObject({ removed: [idOf(ada), idOf(bo)], unavailable: [], roster: { revision: before + 1, activeCount: 2 } });
    expect(result.roster.participants.map((p) => p.displayName)).toEqual(['Host', 'Cy']);
    await gone(ada, tab, bo);
    await Promise.all([owner.settle(), cy.settle()]);
    for (const client of [owner, cy]) {
      expect(client.roster()).toEqual(result.roster);
      expect(client.last('submission.status').participants.map((p) => p.displayName)).toEqual(['Host', 'Cy']);
      expect(closings(client)).toEqual([]);
    }
    expect(news(cy, from)).toEqual(['presence.roster', 'submission.status']);
    // The answer comes first, so the host never sees the list change without knowing why.
    const at = (match) => owner.log.findIndex(match);
    expect(at((m) => m.requestId === requestId)).toBeLessThan(at((m) => m.payload?.revision === result.roster.revision));
  });
  test('the host cannot be removed, alone or among others, and then nobody is', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    for (const targets of [[owner], [ada, owner], [owner, ada, 'unknown']]) {
      expect((await askRemoval(owner, targets)).error.code).toBe('PAYLOAD_INVALID');
    }
    const { snapshot } = await ada.ok('room.resume');
    expect(snapshot.roster).toEqual(owner.roster());
    expect(snapshot.roster.activeCount).toBe(2);
    expect(closings(ada)).toEqual([]);
  });
  test('only the host of this room can ask, whatever the request claims', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const [stranger] = await shared.room();
    const payload = { participantIds: [idOf(bo)] };
    expect(await ada.refused('room.removeParticipants', payload)).toBe('FORBIDDEN_ROLE');
    expect(await ada.refused('room.removeParticipants', { ...payload, isOwner: true })).toBe('PAYLOAD_INVALID');
    expect(await stranger.refused('room.removeParticipants', payload, { roomId: owner.room.id })).toBe('UNAUTHENTICATED');
    expect(await (await shared.client()).refused('room.removeParticipants', payload, { roomId: owner.room.id })).toBe('UNAUTHENTICATED');
    // The host of another room does not find them there either.
    expect(await remove(stranger, [bo])).toMatchObject({ removed: [], unavailable: [idOf(bo)] });
    expect((await bo.ok('room.resume')).snapshot.roster.activeCount).toBe(3);
  });
  test('unknown, already gone and foreign IDs are unavailable, beside those that worked', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const [, far] = await shared.room(['Far']);
    await ada.ok('room.leave');
    await until(() => owner.roster().activeCount === 2);
    const from = bo.log.length;
    const { revision } = owner.roster();
    const missing = [idOf(ada), idOf(far), 'unknown', '__proto__', 'constructor'];
    expect(await remove(owner, missing)).toEqual({ removed: [], unavailable: missing, roster: owner.roster() });
    await bo.settle();
    expect(news(bo, from)).toEqual([]);
    expect(await remove(owner, [...missing, bo])).toMatchObject({ removed: [idOf(bo)], unavailable: missing, roster: { revision: revision + 1, activeCount: 1 } });
    await gone(bo);
    expect((await far.ok('room.resume')).snapshot.roster.activeCount).toBe(2);
  });
  test('whoever left and came back under the same name is not reached by the old ID', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const old = idOf(ada);
    await ada.ok('room.leave');
    await ada.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect(await remove(owner, [old])).toMatchObject({ removed: [], unavailable: [old] });
    expect((await ada.ok('room.resume')).snapshot.roster.participants.map((p) => p.displayName)).toEqual(['Host', 'Ada']);
    expect(await remove(owner, [ada])).toMatchObject({ removed: [idOf(ada)] });
  });
  test('someone reconnecting, or gone for longer, loses the way back', async () => {
    const server = await start({ timings: { reconnectGraceMs: 150 } });
    const [owner, ada, bo] = await server.room(['Ada', 'Bo']);
    const cookie = await server.cookie();
    stopTimers();
    await ada.drop();
    await until(() => owner.roster().participants.find((p) => p.name === 'Ada').connection === 'reconnecting');
    const { roster } = await remove(owner, [ada]);
    expect(roster).toMatchObject({ activeCount: 2, participants: [{ name: 'Host' }, { name: 'Bo' }] });
    const back = await server.client(ada.cookie);
    expect(await back.refused('room.resume', {}, { roomId: owner.room.id })).toBe('REMOVED');
    // The timer that would have taken her off the list has nothing left to do.
    passTime(1000);
    await owner.settle();
    expect(owner.roster()).toEqual(roster);

    await bo.drop();
    await until(() => owner.roster().activeCount === 1);
    passTime(150);
    await until(() => owner.roster().participants.length === 1);
    expect(await remove(owner, [bo])).toMatchObject({ removed: [idOf(bo)], unavailable: [] });
    const late = await server.client(bo.cookie);
    expect(await late.refused('room.resume', {}, { roomId: owner.room.id })).toBe('REMOVED');
    // Somebody who was never here is only unknown.
    expect(await (await server.client(cookie)).refused('room.resume', {}, { roomId: owner.room.id })).toBe('UNAUTHENTICATED');
  });
  test('a repeated request gives the first answer and removes nobody new', async () => {
    const [owner, ada, bo, cy] = await shared.room(['Ada', 'Bo', 'Cy']);
    const requestId = randomUUID();
    const one = await askRemoval(owner, [ada], { requestId });
    await remove(owner, [bo]);
    expect(await askRemoval(owner, [cy], { requestId })).toEqual(one);
    // Also from the connection that replaces the one on which the answer was lost.
    await owner.drop();
    const back = await shared.client(owner.cookie);
    await back.enter('room.resume', {}, { roomId: owner.room.id });
    expect(await askRemoval(back, [ada], { requestId })).toEqual(one);
    expect((await cy.ok('room.resume')).snapshot.roster.participants.map((p) => p.displayName)).toEqual(['Host', 'Cy']);
    expect(closings(cy)).toEqual([]);
  });
  test('two requests at the same time remove each person once', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    const replies = await Promise.all([askRemoval(owner, [ada]), askRemoval(owner, [ada, bo])]);
    expect(replies.map(({ result }) => [result.removed, result.unavailable])).toEqual([[[idOf(ada)], []], [[idOf(bo)], [idOf(ada)]]]);
    await gone(ada, bo);
  });
  test('the last guest can go, and the room stays open for the next one', async () => {
    const server = await start({ limits: { roomParticipants: 2 } });
    const [owner, ada] = await server.room(['Ada']);
    const bo = await server.client();
    expect((await joinRequest(bo, 'Bo', owner.room.code)).error.code).toBe('ROOM_FULL');
    expect((await remove(owner, [ada])).roster).toMatchObject({ activeCount: 1, participants: [{ name: 'Host' }] });
    await bo.enter('room.join', { name: 'Bo', code: owner.room.code });
    await until(() => owner.roster().activeCount === 2);
    await remove(owner, [bo]);
    await until(() => owner.roster().activeCount === 1);
  });
  test('a solo session has nobody to remove', async () => {
    const [owner] = await shared.room([], { solo: true });
    for (const target of [owner, 'x']) expect((await askRemoval(owner, [target])).error.code).toBe('NOT_FOUND');
    expect((await owner.ok('room.resume')).snapshot.roster.activeCount).toBe(1);
  });
  test('what a removed connection had already sent takes no effect', async () => {
    const server = await start();
    const [owner, ada] = await server.room(['Ada']);
    const roundId = ada.round().id;
    const from = ada.log.length;
    // Her browser has not read the news yet, so these arrive after the removal.
    ada.ws.pause();
    await remove(owner, [ada]);
    for (const [type, payload, fields] of [
      ['submission.submit', { submissionId: 's', language: 'Python', source: 'late' }, { roomId: ada.room.id, roundId }],
      ['execution.run', { runId: 'r', language: 'Python', source: 'late' }, { roomId: ada.room.id, roundId }],
      ['editor.claim', {}, { roomId: ada.room.id }], ['room.resume', {}, { roomId: ada.room.id }],
      ['room.join', { name: 'Ada', code: owner.room.code }, {}], ['room.create', { name: 'Ada', solo: false }, {}],
    ]) ada.raw(clientMessage(type, { requestId: randomUUID(), payload, ...fields }));
    ada.ws.resume();
    await gone(ada);
    expect(news(ada, from)).toEqual(['room.closed']);
    const { snapshot } = await owner.ok('room.resume');
    expect(snapshot.roster.participants.map((p) => p.name)).toEqual(['Host']);
    await owner.submit('host');
    expect((await owner.ok('peers.list', {}, { roundId })).submissions.map((s) => s.authorName)).toEqual(['Host']);
    expect(server.lines.filter((l) => l.level === 'error')).toEqual([]);
  });
  test('neither the old join request nor a saved room leads back, in any tab and after any delay', async () => {
    const server = await start();
    const [owner] = await server.room();
    const ada = await server.client();
    const requestId = randomUUID();
    await ada.enter('room.join', { name: 'Ada', code: owner.room.code }, { requestId });
    await remove(owner, [ada]);
    await gone(ada);
    // Long enough for the server to forget the requests of browsers that are not connected.
    server.clock.advance(60 * 60_000);
    await wait(FAST.sweepIntervalMs * 4);
    const tabs = [await server.client(ada.cookie), await server.client(ada.cookie)];
    for (const tab of [...tabs, ...tabs]) {
      expect((await joinRequest(tab, 'Ada', owner.room.code, requestId)).error.code).toBe('REMOVED');
      expect(await tab.refused('room.resume', {}, { roomId: owner.room.id })).toBe('REMOVED');
      expect(await tab.refused('peers.list', {}, { roomId: owner.room.id, roundId: owner.round().id })).toBe('UNAUTHENTICATED');
    }
    expect((await owner.ok('room.resume')).snapshot.roster.participants).toHaveLength(1);

    // A new request with the code is a new membership, and the old request still belongs to the old one.
    const [tab, other] = tabs;
    await tab.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect(tab.self).toMatchObject({ name: 'Ada', isOwner: false, holdsEditor: true });
    expect(idOf(tab)).not.toBe(idOf(ada));
    expect((await joinRequest(other, 'Ada', owner.room.code, requestId)).error.code).toBe('REMOVED');
    expect((await other.enter('room.resume', {}, { roomId: owner.room.id })).self.participantId).toBe(idOf(tab));
    await until(() => owner.roster().activeCount === 2);
    expect(names(owner)).toEqual(['Host', 'Ada']);
    expect(await remove(owner, [ada])).toMatchObject({ removed: [], unavailable: [idOf(ada)] });
    // Without the code there is no way in.
    await remove(owner, [tab]);
    await owner.ok('room.rotateCode');
    const last = await server.client(ada.cookie);
    expect((await joinRequest(last, 'Ada', owner.room.code)).error.code).toBe('ROOM_NOT_FOUND');
  });
  test('submitted work stays comparable, and its author keeps the name on it', async () => {
    const [owner, ada, bo, cy] = await shared.room(['Ada', 'Bo', 'Cy']);
    const roundId = owner.round().id;
    const sent = (await ada.submit('print("ada")')).result.submission;
    await bo.submit('print("bo")');
    await remove(owner, [ada]);
    await gone(ada);
    expect((await bo.ok('peers.open', { submissionId: sent.id }, { roundId })).submission).toEqual({ ...sent, source: 'print("ada")' });
    expect(await cy.refused('peers.open', { submissionId: sent.id }, { roundId })).toBe('NOT_SUBMITTED');
    await cy.submit('print("cy")');
    for (const client of [bo, cy]) await client.next('peers.available', (p) => p.submissions.map((s) => s.authorName).join() === 'Ada,Bo,Cy');
    expect((await cy.ok('peers.open', { submissionId: sent.id }, { roundId })).submission.source).toBe('print("ada")');

    const back = await shared.client(ada.cookie);
    const snapshot = await back.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect(snapshot).toMatchObject({ submission: { mine: null }, submittedRounds: [] });
    expect(await back.refused('peers.open', { submissionId: sent.id }, { roundId })).toBe('NOT_SUBMITTED');
    await until(() => names(owner).includes('Ada (2)'));
    expect((await back.submit('print("new")')).result.submission).toMatchObject({ authorName: 'Ada (2)', origin: 'individual' });
    expect((await bo.ok('peers.list', {}, { roundId })).submissions.map((s) => s.authorName)).toEqual(['Ada', 'Bo', 'Cy', 'Ada (2)']);
    // Nobody can take over the name by changing their own.
    const tab = await shared.client(cy.cookie);
    await tab.enter('room.join', { name: 'ada', code: owner.room.code });
    await until(() => names(owner).includes('ada (3)'));
  });
  test('the question, the timer and the work of everyone else stay as they are', async () => {
    const [owner, ada, bo] = await shared.room(['Ada', 'Bo']);
    await owner.change('session.next');
    const { revision } = await owner.change('session.adjust', { minutes: 25 });
    await bo.next('round.changed', (e) => e.session.revision === revision);
    await bo.submit('int main(void) { return 0; }', { language: 'C' });
    const view = async (client) => {
      const { snapshot: { serverTime: _time, roster: _roster, submission: { participants: _people, ...submission }, ...rest } } = await client.ok('room.resume');
      return { ...rest, submission };
    };
    const before = [await view(owner), await view(bo)];
    expect(before[1].submission.mine.language).toBe('C');
    const changes = bo.events('round.changed').length;
    shared.clock.advance(5000);
    await remove(owner, [ada]);
    expect([await view(owner), await view(bo)]).toEqual(before);
    expect(bo.events('round.changed')).toHaveLength(changes);
    expect(bo.events('editor.lease')).toEqual([]);
    expect(stateOf(bo, bo)).toBe('submitted');
    // Host commands go on from the revision the host already had.
    expect((await owner.send('session.setDifficulty', { level: 'Practice' }, { baseRevision: revision })).type).toBe('ack');
  });
  test('programs in the sandbox are stopped, and no late result is recorded or delivered', async () => {
    const signals = [];
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    const server = await start({
      env: fake.env,
      fetchImpl: async (url, init) => { signals.push(init.signal); await held; return fetch(url, init); },
    });
    const [owner, ada] = await server.room(['Ada']);
    const runId = randomUUID();
    await ada.run('fake:prints 1', { language: 'C', runId });
    await until(() => signals.length === 1);
    await remove(owner, [ada]);
    expect(signals[0].aborted).toBe(true);
    release();
    await until(() => server.lines.some((l) => l.event === 'runner.unavailable'));
    const back = await server.client(ada.cookie);
    await back.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect((await back.result('fake:prints 1', { language: 'C' })).runId).not.toBe(runId);
    expect(back.events('execution.result')).toHaveLength(1);
    for (const client of [owner, ada]) expect(client.events('execution.result')).toEqual([]);
    expect(server.lines.filter((l) => l.level === 'error')).toEqual([]);
  });
  test('runs in the removed browser are forgotten at once, and those of others go on', async () => {
    const server = await start({ timings: { browserJobMs: 1000 } });
    const [owner, ada, bo] = await server.room(['Ada', 'Bo']);
    const cookie = ada.cookie;
    stopTimers();
    const [runId, theirs] = [randomUUID(), randomUUID()];
    const { inputs } = (await ada.run('print(1)', { runId })).result;
    await bo.run('print(1)', { runId: theirs });
    const outcome = { status: 'ok', cases: inputs.map(() => ({ exit: 'ok', stdout: 'x', stderr: '' })) };
    const roundId = owner.round().id;
    await remove(owner, [ada]);
    await gone(ada);
    const back = await server.client(cookie);
    expect(await back.refused('execution.report', { runId, outcome }, { roomId: owner.room.id, roundId })).toBe('UNAUTHENTICATED');
    await back.enter('room.join', { name: 'Ada', code: owner.room.code });
    expect(await back.refused('execution.report', { runId, outcome }, { roundId })).toBe('NOT_FOUND');
    expect((await bo.send('execution.report', { runId: theirs, outcome }, { roundId })).type).toBe('ack');
    expect((await bo.next('execution.result')).runId).toBe(theirs);
    passTime(5000);
    await Promise.all([back.settle(), owner.settle()]);
    for (const client of [owner, ada, back]) expect(client.events('execution.result')).toEqual([]);
  });
  test('a tab of the same browser in another room stays there', async () => {
    const [owner, ada] = await shared.room(['Ada']);
    const tab = await shared.client(ada.cookie);
    const [other] = await shared.room();
    await tab.enter('room.join', { name: 'Ada', code: other.room.code });
    await remove(owner, [ada]);
    await gone(ada);
    expect((await tab.submit('print(1)')).type).toBe('ack');
    expect(closings(tab)).toEqual([]);
    await until(() => other.roster().activeCount === 2);
  });
  test('no part of the server still counts them as a member, not even a sandbox that ignores being stopped', async () => {
    // The gateway alone, with sockets and a sandbox that this test controls.
    const errors = [];
    const waiting = [];
    const feedback = createFeedbackEngine({ retriever: createRetriever(units), newId: randomUUID });
    const recorded = vi.spyOn(feedback, 'record');
    const gateway = createRoomGateway({
      content: createContent({ units, runnerLanguages: ['Python'] }), feedback, submissions: createSubmissionStore(), materials: { deleteRoom() {} },
      runner: { configured: true, run: () => new Promise((resolve) => { waiting.push(resolve); }) },
      timings: TIMINGS, limits: LIMITS, logger: { error: (...details) => { errors.push(details); } },
    });
    const connect = (session) => {
      const ws = Object.assign(new EventEmitter(), {
        readyState: 1, bufferedAmount: 0, sent: [], send(text) { this.sent.push(JSON.parse(text)); }, close(code) { this.readyState = 2; this.code = code; },
      });
      gateway.accept(ws, { session, origin: 'http://localhost', address: 'local' });
      return ws;
    };
    const send = (ws, type, payload, fields = {}) => {
      const requestId = randomUUID();
      ws.emit('message', Buffer.from(JSON.stringify(clientMessage(type, { requestId, payload, ...fields }))), false);
      return ws.sent.find((m) => m.requestId === requestId).result;
    };
    try {
      const [host, ada] = [connect('host-session'), connect('ada-session')];
      const { room, session: { round } } = send(host, 'room.create', { name: 'Host', solo: false }).snapshot;
      const { self } = send(ada, 'room.join', { name: 'Ada', code: room.code }).snapshot;
      for (const ws of [ada, host]) send(ws, 'execution.run', { runId: 'r', language: 'Python', source: 'x' }, { roomId: room.id, roundId: round.id });
      expect(gateway.member('ada-session', room.id).participant.id).toBe(self.participantId);

      const { removed } = send(host, 'room.removeParticipants', { participantIds: [self.participantId] }, { roomId: room.id });
      expect(removed).toEqual([self.participantId]);
      expect([ada.code, ada.sent.at(-1).payload]).toEqual([CLOSE_CODES.removed, { reason: 'removed' }]);
      expect(gateway.member('ada-session', room.id)).toBeNull();
      expect(gateway.hasSession('ada-session')).toBe(false);
      expect(gateway.member('host-session', room.id).participant.isOwner).toBe(true);

      const { cases } = content.exercise(round.exercise.unitId, round.exercise.level);
      for (const finish of waiting) finish({ status: 'ok', cases: cases.map(() => ({ status: 'completed', stdout: 'x', stderr: '', compilerOutput: '', line: null, signal: null })) });
      await until(() => host.sent.some((m) => m.type === 'execution.result'));
      expect(recorded.mock.calls.map(([attempt]) => attempt.participantId)).toEqual([host.sent[0].result.snapshot.self.participantId]);
      expect(ada.sent.filter((m) => m.type === 'execution.result')).toEqual([]);
      expect(errors).toEqual([]);
    } finally { gateway.close(); }
  });
  test('the private sources stay closed to someone removed and open to the host', async () => {
    const [owner, bo] = await shared.room(['Bo']);
    await remove(owner, [bo]);
    const status = async (cookie) => (await shared.fetch(`/api/rooms/${owner.room.id}/materials`, { cookie })).status;
    expect([await status(owner.cookie), await status(bo.cookie)]).toEqual([200, 403]);
  });
  test('one roster revision always means one list, and no message or log holds anything private', async () => {
    const server = await start();
    const [owner, ada, bo, cy] = await server.room(['Ada', 'Bo', 'Cy']);
    await ada.submit('SOURCEMARK');
    await ada.ok('review.request', { needed: true }, { roundId: ada.round().id });
    const acks = [await remove(owner, [ada]), await remove(owner, [ada, 'unknown'])];
    const back = await server.client(ada.cookie);
    await back.enter('room.join', { name: 'Ada', code: owner.room.code });
    await until(() => owner.roster().activeCount === 4);
    acks.push(await remove(owner, [bo, back]));
    await Promise.all([owner.settle(), cy.settle()]);
    const everyone = [owner, ada, bo, cy, back];
    const lists = new Map();
    for (const view of [...acks.map((a) => a.roster), ...everyone.flatMap((c) => [c.snapshot.roster, ...c.events('presence.roster')])]) {
      expect(view).toEqual(lists.get(view.revision) ?? view);
      lists.set(view.revision, view);
    }
    expect(owner.roster()).toEqual(acks.at(-1).roster);
    const sent = JSON.stringify([everyone.map((c) => c.log), server.lines]);
    expect(sent).not.toMatch(/SOURCEMARK|reviewRequested":true/);
    for (const token of everyone.map((c) => c.cookie.split('=')[1])) {
      for (const secret of [token, createHash('sha256').update(token).digest('base64url')]) expect(sent).not.toContain(secret);
    }
    expect(JSON.stringify(server.lines)).not.toMatch(/Ada|Bo|Cy/);
  });
});

describe('hostile messages', () => {
  test.each([
    ['text that is not JSON', '{"v":1'], ['a number', '5'], ['null', 'null'], ['an array', '[]'], ['a prototype key as type', '{"v":1,"type":"__proto__","requestId":"x"}'],
    ['a prototype key in the payload', '{"v":1,"type":"room.create","requestId":"x","payload":{"name":"a","solo":false,"__proto__":{"isOwner":true}}}'],
    ['a deep value', `{"v":1,"type":"room.create","requestId":"x","payload":${'['.repeat(5000)}${']'.repeat(5000)}}`],
    ['a binary frame', Buffer.from('{"v":1}')],
  ])('%s gets one refusal and the connection stays usable', async (_, frame) => {
    const client = await shared.client();
    client.ws.send(frame, { binary: Buffer.isBuffer(frame) });
    await until(() => client.log.length);
    expect(client.log).toMatchObject([{ type: 'nack', error: { code: 'PAYLOAD_INVALID' } }]);
    await client.enter('room.create', { name: 'Still here', solo: true });
    expect({}.isOwner).toBeUndefined();
  });
  test('a large message is refused, and a huge one closes the connection', async () => {
    const client = await shared.client();
    client.raw('x'.repeat(LIMITS.messageBytes + 1));
    await until(() => client.log.length);
    expect(client.log[0].error.code).toBe('PAYLOAD_TOO_LARGE');
    client.raw('x'.repeat(LIMITS.messageBytes * 3));
    expect(await client.closed).toBe(1009);
  });
  test('a flood is slowed down and then disconnected, without touching others', async () => {
    const server = await start({ limits: { messagesPerMinute: 30 } });
    const [owner] = await server.room();
    const flooder = await server.client();
    for (let i = 0; i < 100; i += 1) flooder.raw({ v: 1, type: 'room.resume', requestId: `f${i}`, roomId: owner.room.id, payload: {} });
    expect(await flooder.closed).toBe(1008);
    expect(flooder.log.some((m) => m.error?.code === 'RATE_LIMITED')).toBe(true);
    expect((await owner.send('session.next', {}, { baseRevision: owner.session().revision })).type).toBe('ack');
  });
});

test('nothing private is in any message a participant receives', async () => {
  const [owner, ada, bo] = await shared.room(['Ada', 'Bo'], { unitId: second.id });
  await bo.submit('print("bo only")');
  const shown = [];
  for (const activity of ['Implementation', 'Debugging', 'Code tracing']) {
    const configured = await owner.change('session.configure', settings({ activity }));
    shown.push(configured.round.task.snippet?.source);
    for (const level of ['Practice', 'Application', 'Challenge', 'Foundation']) {
      const session = await owner.change('session.setDifficulty', { level });
      await ada.next('round.changed', (e) => e.session.revision === session.revision);
      shown.push(session.round.task.snippet?.source);
      if (activity !== 'Implementation') continue;
      // Solves what is visible, then tries to print every private input it is given.
      const exercise = second.exercises.find((e) => e.level === level);
      const probe = ['import sys, io', 'data = sys.stdin.read()', `if data not in ${JSON.stringify(exercise.examples.map((e) => e.input))}:`,
        '    print("PROBE", data)', '    raise ValueError("PROBE" + data)', 'sys.stdin = io.StringIO(data)', exercise.reference.source].join('\n');
      const result = await ada.result(probe);
      expect(result).toMatchObject({ status: 'runtime_error', evidence: { cases: expect.any(Array) } });
      expect(result.evidence.cases.filter((c) => c.visibility === 'example').every((c) => c.matched)).toBe(true);
      expect(JSON.stringify(result)).not.toContain('PROBE');
      const hidden = result.evidence.cases.filter((c) => c.visibility === 'private');
      expect(hidden).toHaveLength(exercise.tests.length);
      for (const c of hidden) expect(Object.keys(c).sort()).toEqual(['label', 'matched', 'visibility']);
      // No help text arrives before the learner opens it.
      for (const text of Object.values(exercise.hints)) expect(JSON.stringify(ada.log)).not.toContain(JSON.stringify(text).slice(1, -1));
      for (const step of ['hint', 'concept', 'repair']) expect(JSON.stringify(await ada.ok('feedback.reveal', { attemptId: result.attemptId, level: step }))).not.toContain('PROBE');
    }
  }
  const sent = JSON.stringify(ada.log);
  const inside = (text) => JSON.stringify(text).slice(1, -1);
  for (const exercise of second.exercises) {
    expect(sent).not.toContain(inside(exercise.reference.source));
    // Hints were opened on purpose above. Texts about known bugs never belong to this evidence.
    for (const text of exercise.commonBugs.flatMap((b) => [b.misconception, b.repair])) expect(sent).not.toContain(inside(text));
    // Two activities show one buggy program on purpose. The others must stay private.
    for (const bug of exercise.commonBugs) if (!shown.includes(bug.source)) expect(sent).not.toContain(inside(bug.source));
  }
  for (const guest of [owner, bo]) for (const { hints } of second.exercises) for (const text of Object.values(hints)) expect(JSON.stringify(guest.log)).not.toContain(inside(text));
  expect(sent).not.toContain('bo only');
  for (const cookie of [owner, bo].map((c) => c.cookie.split('=')[1])) expect(sent).not.toContain(cookie);
  expect(sent).not.toMatch(/"(?:tests|reference|commonBugs|hints|invariants|secret|bugId|answer|reviewSuggested)":/);
  expect(JSON.stringify(shared.lines)).not.toMatch(/bo only|print\(/);
});
