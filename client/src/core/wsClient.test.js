import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { ack, event, nack, parseClientMessage, RoomError, RoomSnapshotSchema } from '@codestudy/shared';
import {
  compileErrorRun, differentRun, exercise, feedback, hostSession, passedRun, roster, round, snapshot, submissionMeta,
  submissionStatus,
} from '../../../tests/fixtures/views.js';
import { createDraftArchive } from './draftArchive.js';
import { createRoomClient, newId, ROOM_KEY, RUN_WAIT_MS } from './wsClient.js';

const T = 1_800_000_000_000;

class FakeSocket {
  static all = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    this.invalid = [];
    this.closed = false;
    FakeSocket.all.push(this);
  }

  send(data) {
    const message = JSON.parse(data);
    // Everything the client sends must satisfy the frozen protocol.
    if (!parseClientMessage(message).ok) this.invalid.push(message);
    this.sent.push(message);
  }

  close() { this.closed = true; this.readyState = 3; }
  open() { this.readyState = 1; this.onopen?.(); }
  drop() { this.readyState = 3; this.onclose?.(); }
  closeWith(code) { this.readyState = 3; this.onclose?.({ code }); }
  receive(message) { this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) }); }
  of(type) { return this.sent.filter((m) => m.type === type); }
  last(type) { return this.of(type).at(-1); }
  ack(type, result = {}) { this.receive(ack(this.last(type).requestId, result)); }
  nack(type, code) { this.receive(nack(this.last(type).requestId, new RoomError(code))); }
  emit(type, payload) { this.receive(event(type, payload)); }
}

const flush = () => vi.advanceTimersByTimeAsync(0);
const wait = (ms) => vi.advanceTimersByTimeAsync(ms);
const socket = () => FakeSocket.all.at(-1);
let fetchImpl;
let clients;

function make(options = {}) {
  const client = createRoomClient({
    url: 'ws://test/live', WebSocketImpl: FakeSocket, fetchImpl, storage: localStorage, now: () => Date.now(),
    random: () => 1, ...options,
  });
  clients.push(client);
  return client;
}

async function lobby(options) {
  const client = make(options);
  client.connect();
  await flush();
  socket().open();
  return client;
}

async function inRoom(overrides = {}, options) {
  const client = await lobby(options);
  const done = client.create({ name: 'Sam', solo: false, unitId: 'u4', level: 'Foundation' });
  socket().ack('room.create', { snapshot: snapshot(overrides) });
  await done;
  return client;
}

async function reconnect(overrides = {}) {
  socket().drop();
  await wait(500);
  socket().open();
  socket().ack('room.resume', { snapshot: snapshot(overrides) });
}

const collect = (overrides = {}) => ({
  collectionId: 'col-1', submissionId: 'sub-col-1', roundId: 'round-1', deadlineAt: T + 8000, attempt: 1, ...overrides,
});
const secondRound = (overrides = {}) => hostSession({
  revision: 2, level: 'Practice',
  round: round({ id: 'round-2', number: 2, exercise: exercise({ id: 'u4.practice', level: 'Practice', title: 'Sum up' }) }),
  ...overrides,
});

beforeEach(() => {
  vi.useFakeTimers({ now: T });
  localStorage.clear();
  FakeSocket.all = [];
  clients = [];
  fetchImpl = vi.fn(async () => ({ ok: true }));
});

afterEach(() => {
  for (const client of clients) client.close();
  for (const each of FakeSocket.all) expect(each.invalid).toEqual([]);
  vi.useRealTimers();
});

test('the fixture snapshot is a valid contract snapshot', () => {
  expect(() => RoomSnapshotSchema.parse(snapshot())).not.toThrow();
});

test('random IDs come from getRandomValues and do not repeat', () => {
  const ids = new Set(Array.from({ length: 50 }, newId));
  expect(ids.size).toBe(50);
  expect([...ids][0]).toMatch(/^[0-9a-f]{32}$/);
});

describe('connection lifecycle', () => {
  test('creating a client has no side effects and keeps one state reference', () => {
    const client = make();
    expect(FakeSocket.all).toHaveLength(0);
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(client.getState()).toBe(client.getState());
    expect(client.getState().connection.status).toBe('idle');
  });

  test('a session is requested before the socket opens, and the lobby becomes live', async () => {
    const client = make();
    client.connect();
    expect(FakeSocket.all).toHaveLength(0);
    expect(client.getState().connection.status).toBe('connecting');
    await flush();
    expect(fetchImpl).toHaveBeenCalledWith('/api/session', expect.objectContaining({ method: 'POST', body: '{}' }));
    expect(socket().url).toBe('ws://test/live');
    socket().open();
    expect(client.getState().connection.status).toBe('live');
    expect(socket().sent).toEqual([]);
  });

  test('a StrictMode double mount leaves exactly one socket', async () => {
    const client = make();
    client.connect();
    client.close();
    client.connect();
    client.connect();
    await flush();
    expect(FakeSocket.all).toHaveLength(1);
    socket().open();
    expect(client.getState().connection.status).toBe('live');
  });

  test('closing stops reconnecting and rejects what was waiting', async () => {
    const client = await lobby();
    const joining = client.join({ name: 'Ana', code: ' k7m2qx ' });
    const rejected = expect(joining).rejects.toMatchObject({ code: 'INTERNAL', retryable: true });
    expect(socket().last('room.join').payload).toEqual({ name: 'Ana', code: 'K7M2QX' });
    client.close();
    await rejected;
    expect(socket().closed).toBe(true);
    await wait(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(vi.getTimerCount()).toBe(0);
    await expect(client.join({ name: 'Ana', code: 'K7M2QX' })).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  test('backoff doubles, is jittered and never passes ten seconds', async () => {
    let jitter = 1;
    const client = await lobby({ random: () => jitter });
    socket().drop();
    for (const delay of [500, 1000, 2000, 4000, 8000, 10_000, 10_000]) {
      const count = FakeSocket.all.length;
      await wait(delay - 1);
      expect(FakeSocket.all).toHaveLength(count);
      await wait(1);
      expect(FakeSocket.all).toHaveLength(count + 1);
      socket().drop();
    }
    expect(client.getState().connection).toMatchObject({ status: 'offline', attempt: 8 });
    jitter = 0;
    await wait(10_000);
    socket().drop();
    const count = FakeSocket.all.length;
    await wait(5000);
    expect(FakeSocket.all).toHaveLength(count + 1);
  });

  test('the attempt counter resets only after a connection stays live', async () => {
    const client = await lobby();
    socket().drop();
    await wait(500);
    socket().open();
    socket().drop();
    await wait(999);
    expect(FakeSocket.all).toHaveLength(2);
    await wait(1);
    socket().open();
    await wait(10_000);
    expect(client.getState().connection.attempt).toBe(0);
  });

  test('a failed session request is retried without opening a socket', async () => {
    fetchImpl.mockResolvedValueOnce({ ok: false }).mockRejectedValueOnce(new Error('down'));
    const client = make();
    client.connect();
    await flush();
    expect(FakeSocket.all).toHaveLength(0);
    expect(client.getState().connection.status).toBe('reconnecting');
    await wait(500);
    expect(FakeSocket.all).toHaveLength(0);
    await wait(1000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  test('pings are answered, set the clock offset, and silence closes the socket', async () => {
    const client = await lobby();
    socket().emit('presence.ping', { nonce: 'n1', serverTime: T + 5000 });
    expect(socket().last('presence.pong')).toEqual({ v: 1, type: 'presence.pong', nonce: 'n1' });
    expect(client.getState().clockOffset).toBe(5000);
    const first = socket();
    await wait(24_999);
    expect(first.closed).toBe(false);
    await wait(1);
    expect(first.closed).toBe(true);
    expect(client.getState().connection.status).toBe('reconnecting');
  });

  test('browser offline and online events move the status and reconnect at once', async () => {
    const client = await lobby();
    const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    window.dispatchEvent(new Event('offline'));
    expect(client.getState().connection.status).toBe('offline');
    online.mockReturnValue(true);
    window.dispatchEvent(new Event('online'));
    await flush();
    socket().open();
    expect(client.getState().connection.status).toBe('live');
    online.mockRestore();
  });

  test('messages outside the contract are ignored', async () => {
    const client = await inRoom();
    const before = client.getState();
    socket().receive('not json');
    socket().receive({ v: 1, type: 'made.up', payload: {} });
    socket().receive({ v: 1, type: 'presence.roster', payload: { revision: 99 } });
    socket().receive({ v: 2, type: 'room.closed', payload: { reason: 'expired' } });
    expect(client.getState()).toBe(before);
  });
});

describe('commands', () => {
  test('create sends only known values, applies the snapshot and remembers the room', async () => {
    const client = await lobby();
    const done = client.create({ name: ' Sam ', solo: true, unitId: null, level: 'Practice' });
    expect(socket().last('room.create').payload).toEqual({ name: 'Sam', solo: true, level: 'Practice' });
    socket().ack('room.create', { snapshot: snapshot() });
    await done;
    const state = client.getState();
    expect(state.room.id).toBe('room-1');
    expect(state.self.isOwner).toBe(true);
    expect(state.session.round.id).toBe('round-1');
    expect(JSON.parse(localStorage.getItem(ROOM_KEY))).toMatchObject({ roomId: 'room-1' });
  });

  test('a refusal rejects with code, message and retryable', async () => {
    const client = await lobby();
    const done = client.join({ name: 'Ana', code: 'NOPE22' });
    socket().nack('room.join', 'ROOM_NOT_FOUND');
    await expect(done).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND', retryable: false, message: expect.stringContaining('code') });
    expect(client.getState().room).toBeNull();
  });

  test('an unanswered command times out', async () => {
    const client = await inRoom();
    const done = client.next();
    const rejected = expect(done).rejects.toMatchObject({ code: 'INTERNAL', retryable: true });
    await wait(8000);
    await rejected;
  });

  test('an unreadable answer rejects the command', async () => {
    const client = await inRoom();
    const done = client.claimEditor();
    socket().ack('editor.claim', { holdsEditor: 'yes' });
    await expect(done).rejects.toMatchObject({ code: 'INTERNAL' });
  });

  test('session commands carry the revision and apply the new session', async () => {
    const client = await inRoom();
    for (const [call, type, payload] of [
      [() => client.next(), 'session.next', {}],
      [() => client.select({ unitId: 'u29' }), 'session.select', { unitId: 'u29' }],
      [() => client.select({ setId: 'set-1' }), 'session.select', { setId: 'set-1' }],
      [() => client.configure({ mode: 'Practice', activity: 'Implementation', source: 'Mixed', count: 5, minutes: 0, shuffle: false, hints: true }), 'session.configure', expect.objectContaining({ count: 5 })],
      [() => client.publishSet('pack-1'), 'session.publishSet', { packId: 'pack-1', reviewed: true }],
      [() => client.removeSet('set-1'), 'session.removeSet', { setId: 'set-1' }],
      [() => client.adjust({ minutes: 10 }), 'session.adjust', { minutes: 10 }],
      [() => client.adjust({ hints: false }), 'session.adjust', { hints: false }],
    ]) {
      const revision = client.getState().session.revision;
      const done = call();
      expect(socket().last(type)).toMatchObject({ roomId: 'room-1', baseRevision: revision, payload });
      socket().ack(type, { session: hostSession({ revision: revision + 1 }) });
      await done;
      expect(client.getState().session.revision).toBe(revision + 1);
    }
  });

  test('room actions without a room are refused locally', async () => {
    const client = await lobby();
    await expect(client.next()).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
    await expect(client.setDifficulty('Practice')).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
    await expect(client.run({ language: 'Python', source: '' })).rejects.toMatchObject({ code: 'ROOM_NOT_FOUND' });
  });

  test('over-long source and input never leave the browser', async () => {
    const client = await inRoom();
    const long = 'x'.repeat(20_001);
    await expect(client.submit({ language: 'Python', source: long })).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    await expect(client.run({ language: 'Python', source: long })).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    await expect(client.run({ language: 'Python', source: '', stdin: 'y'.repeat(4001) })).rejects.toMatchObject({ code: 'PAYLOAD_TOO_LARGE' });
    expect(socket().sent.filter((m) => m.type !== 'room.create')).toEqual([]);
  });

  test('claim, review request and code rotation update the store', async () => {
    const client = await inRoom({ self: { participantId: 'p1', name: 'Sam', isOwner: true, holdsEditor: false, reviewRequested: false } });
    const claim = client.claimEditor();
    socket().ack('editor.claim', { holdsEditor: true });
    await claim;
    const review = client.requestReview(true);
    expect(socket().last('review.request')).toMatchObject({ roundId: 'round-1', payload: { needed: true } });
    socket().ack('review.request', { needed: true });
    await review;
    const rotate = client.rotateCode();
    socket().ack('room.rotateCode', { code: 'NEW234', codeExpiresAt: T + 1, joinUrl: 'http://x/?join=NEW234' });
    await rotate;
    const state = client.getState();
    expect(state.self).toMatchObject({ holdsEditor: true, reviewRequested: true });
    expect(state.room.code).toBe('NEW234');
    socket().emit('room.code', { code: 'THR345', codeExpiresAt: T + 2, joinUrl: 'http://x/?join=THR345' });
    expect(client.getState().room.code).toBe('THR345');
    socket().emit('editor.lease', { holdsEditor: false });
    expect(client.getState().self.holdsEditor).toBe(false);
  });

  test('a refusal that names another tab makes this one read-only', async () => {
    const client = await inRoom();
    const done = client.submit({ language: 'Python', source: 'print(1)' });
    socket().nack('submission.submit', 'EDITOR_ELSEWHERE');
    await expect(done).rejects.toMatchObject({ code: 'EDITOR_ELSEWHERE' });
    expect(client.getState().self.holdsEditor).toBe(false);
  });
});

describe('reconnect and resume', () => {
  test('a room is live again only after resume returns a snapshot', async () => {
    const client = await inRoom();
    socket().drop();
    await wait(500);
    socket().open();
    expect(socket().last('room.resume')).toMatchObject({ roomId: 'room-1' });
    expect(client.getState().connection.status).toBe('reconnecting');
    socket().ack('room.resume', { snapshot: snapshot({ roster: roster({ revision: 9, activeCount: 2 }) }) });
    expect(client.getState().connection.status).toBe('live');
    expect(client.getState().roster.revision).toBe(9);
  });

  test('an interrupted command is sent again with the same requestId after resume', async () => {
    const client = await inRoom();
    const done = client.submit({ language: 'Python', source: 'print(1)' });
    const first = socket().last('submission.submit');
    socket().drop();
    await wait(500);
    socket().open();
    expect(socket().of('submission.submit')).toEqual([]);
    socket().ack('room.resume', { snapshot: snapshot() });
    expect(socket().last('submission.submit')).toEqual(first);
    socket().ack('submission.submit', { submission: submissionMeta({ participantId: 'p1' }) });
    await expect(done).resolves.toBeTruthy();
  });

  test('a command made while disconnected waits for the resume', async () => {
    const client = await inRoom();
    socket().drop();
    const done = client.next();
    await wait(500);
    socket().open();
    socket().ack('room.resume', { snapshot: snapshot() });
    socket().ack('session.next', { session: hostSession({ revision: 2 }) });
    await done;
  });

  test('a remembered room is restored on load and survives a resume timeout', async () => {
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1', expiresAt: T + 1000_000 }));
    const client = make();
    client.connect();
    expect(client.getState().restoring).toBe(true);
    await flush();
    socket().open();
    expect(client.getState()).toMatchObject({ restoring: true, room: null });
    await wait(8000); // no answer: try a fresh socket
    await wait(500);
    socket().open();
    socket().ack('room.resume', { snapshot: snapshot() });
    expect(client.getState()).toMatchObject({ restoring: false });
    expect(client.getState().connection.status).toBe('live');
    expect(client.getState().room.id).toBe('room-1');
  });

  test.each([
    ['ROOM_NOT_FOUND', false],
    ['UNAUTHENTICATED', true],
  ])('a resume refused with %s returns to the lobby', async (code, keepsDrafts) => {
    const archive = createDraftArchive({ storage: localStorage });
    const id = { roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'e', language: 'Python' };
    archive.save(id, { source: 'mine', starter: '', title: 't', level: 'Foundation', unitTitle: 'Loops' });
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1' }));
    const client = make();
    client.connect();
    await flush();
    socket().open();
    socket().nack('room.resume', code);
    await flush();
    expect(client.getState()).toMatchObject({ room: null, restoring: false, notice: { code } });
    expect(client.getState().connection.status).toBe('live');
    expect(localStorage.getItem(ROOM_KEY)).toBeNull();
    expect(Boolean(archive.read(id))).toBe(keepsDrafts);
  });

  test('a remembered room past its expiry is not resumed', async () => {
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1', expiresAt: T - 1 }));
    const client = await lobby();
    expect(socket().sent).toEqual([]);
    expect(client.getState().notice.code).toBe('ROOM_EXPIRED');
  });
});

describe('ordering', () => {
  test('older session and roster revisions are ignored separately', async () => {
    const client = await inRoom();
    socket().emit('presence.roster', roster({ revision: 8, activeCount: 1 }));
    socket().emit('presence.roster', roster({ revision: 7, activeCount: 2 }));
    expect(client.getState().roster.activeCount).toBe(1);
    // A roster revision far ahead does not block a session change, and the reverse.
    socket().emit('round.changed', { session: secondRound() });
    socket().emit('round.changed', { session: hostSession({ revision: 1 }) });
    expect(client.getState().session.round.id).toBe('round-2');
  });

  test('a new round is announced and starts with an empty submission status', async () => {
    const client = await inRoom({ submission: submissionStatus({ mine: submissionMeta({ participantId: 'p1' }) }) });
    socket().emit('round.changed', { session: secondRound() });
    expect(client.getState().announcement).toBe('New question: Loops, Practice');
    expect(client.getState().submission).toMatchObject({ roundId: 'round-2', mine: null, participants: [] });
  });

  test('a status that arrives before its round is shown once the round opens', async () => {
    const client = await inRoom();
    socket().emit('submission.status', submissionStatus({ roundId: 'round-2' }));
    expect(client.getState().submission.roundId).toBe('round-1');
    socket().emit('round.changed', { session: secondRound() });
    expect(client.getState().submission.participants).toHaveLength(4);
  });

});

describe('a class submission that finishes after the host moved on', () => {
  const collectionOf = (status, id = 'col-1', roundId = 'round-1') => ({
    id, roundId, startedAt: T, deadlineAt: T + 8000, status,
  });
  const people = (...states) => states.map((state, i) => ({ participantId: `p${i + 1}`, displayName: ['Sam', 'Ana', 'Ben'][i], state }));
  const finished = (states = ['submitted', 'submitted', 'unavailable'], id = 'col-1', roundId = 'round-1') => submissionStatus({
    roundId, collection: collectionOf('complete', id, roundId), participants: people(...states),
  });
  const text = 'Class submission for Count up finished: 2 of 3 received. Not received from Ben. They can still submit.';

  async function movedOn(overrides) {
    const client = await inRoom(overrides);
    socket().emit('submission.status', submissionStatus({
      collection: collectionOf('collecting'), participants: people('submitted', 'pending', 'pending'),
    }));
    socket().emit('round.changed', { session: secondRound() });
    return client;
  }

  test('the host is told in a visible notice, without repeating it to the live region', async () => {
    const client = await movedOn();
    socket().emit('submission.status', finished());
    expect(client.getState().notice).toEqual({ code: 'COLLECTION_FINISHED', message: text });
    expect(client.getState().announcement).toBe('New question: Loops, Practice');
    expect(client.getState().submission.roundId).toBe('round-2');
  });

  test('with nobody missing the notice stops at the counts', async () => {
    const client = await movedOn();
    socket().emit('submission.status', finished(['submitted', 'submitted', 'submitted']));
    expect(client.getState().notice.message).toBe('Class submission for Count up finished: 3 of 3 received.');
  });

  test('a question this page never saw is called an earlier question', async () => {
    const client = await inRoom();
    socket().emit('submission.status', finished(undefined, 'col-9', 'round-0'));
    expect(client.getState().notice.message).toContain('Class submission for an earlier question finished: 2 of 3');
  });

  test('only the host is told, and only about another question', async () => {
    const guest = await movedOn({ self: { participantId: 'p2', name: 'Ana', isOwner: false, holdsEditor: true, reviewRequested: false } });
    socket().emit('submission.status', finished());
    expect(guest.getState().notice).toBeNull();
    socket().emit('submission.status', finished(undefined, 'col-2', 'round-2'));
    expect(guest.getState().notice).toBeNull();
  });

  test('a collection for the question on screen raises no notice, even after the question changes', async () => {
    const client = await inRoom();
    socket().emit('submission.status', finished());
    expect(client.getState().notice).toBeNull();
    socket().emit('round.changed', { session: secondRound() });
    socket().emit('submission.status', finished(['submitted', 'submitted', 'submitted']));
    expect(client.getState().notice).toBeNull();
  });

  test('it stays through repeats, running, submitting and a reconnect, until the session changes', async () => {
    const client = await movedOn();
    socket().emit('submission.status', finished());
    const { notice } = client.getState();
    socket().emit('submission.status', finished(['submitted', 'submitted', 'submitted']));
    socket().emit('round.changed', { session: secondRound() });
    for (const each of [client.run({ language: 'Python', source: 'a' }), client.submit({ language: 'Python', source: 'a' })]) each.catch(() => {});
    expect(client.getState().notice).toBe(notice);
    await reconnect({ session: secondRound() });
    expect(client.getState().notice).toBe(notice);
    // Any newer session change clears it, even one that keeps the same question.
    socket().emit('round.changed', { session: secondRound({ revision: 3 }) });
    expect(client.getState().notice).toBeNull();
  });

  test('a reconnect that brings a newer session clears it', async () => {
    const client = await movedOn();
    socket().emit('submission.status', finished());
    await reconnect({ session: secondRound({ revision: 5 }) });
    expect(client.getState().notice).toBeNull();
  });

  test.each([
    ['a new collection status', () => socket().emit('submission.status', submissionStatus({
      roundId: 'round-2', collection: collectionOf('collecting', 'col-2', 'round-2'),
    }))],
    ['a request to collect', () => socket().emit('submission.collect', collect({ collectionId: 'col-2', roundId: 'round-2' }))],
    ['the host starting one', async (client) => {
      const done = client.forceSubmit();
      socket().ack('owner.forceSubmit', { collection: collectionOf('collecting', 'col-2', 'round-2') });
      await done;
    }],
  ])('%s clears it', async (_name, start) => {
    const client = await movedOn();
    socket().emit('submission.status', finished());
    // An update about the collection already reported is not a new one.
    socket().emit('submission.collect', collect());
    expect(client.getState().notice.code).toBe('COLLECTION_FINISHED');
    await start(client);
    expect(client.getState().notice).toBeNull();
  });
});

describe('difficulty', () => {
  test('one request is in flight and only the latest click follows', async () => {
    const client = await inRoom();
    const clicks = ['Practice', 'Application', 'Challenge'].map((level) => client.setDifficulty(level));
    expect(socket().of('session.setDifficulty')).toHaveLength(1);
    expect(client.getState().pendingLevel).toBe('Challenge');
    socket().ack('session.setDifficulty', { session: secondRound() });
    await flush();
    expect(socket().of('session.setDifficulty').map((m) => [m.payload.level, m.baseRevision])).toEqual([['Practice', 1], ['Challenge', 2]]);
    socket().ack('session.setDifficulty', { session: hostSession({ revision: 3, level: 'Challenge' }) });
    await Promise.all(clicks);
    expect(client.getState().pendingLevel).toBeNull();
    expect(client.getState().session.level).toBe('Challenge');
  });

  test.each([['before'], ['after']])('a stale revision retries the latest level when the new session arrives %s the refusal', async (order) => {
    const client = await inRoom();
    const done = client.setDifficulty('Practice');
    const update = () => socket().emit('round.changed', { session: hostSession({ revision: 5 }) });
    if (order === 'before') update();
    socket().nack('session.setDifficulty', 'STALE_REVISION');
    await flush();
    if (order === 'after') update();
    await flush();
    expect(socket().of('session.setDifficulty').map((m) => m.baseRevision)).toEqual([1, 5]);
    socket().ack('session.setDifficulty', { session: hostSession({ revision: 6, level: 'Practice' }) });
    await done;
  });

  test('a refusal other than stale rejects every waiting click and clears pending', async () => {
    const client = await inRoom();
    const done = client.setDifficulty('Challenge');
    socket().nack('session.setDifficulty', 'LEVEL_NOT_READY');
    await expect(done).rejects.toMatchObject({ code: 'LEVEL_NOT_READY' });
    expect(client.getState().pendingLevel).toBeNull();
  });
});

describe('class submission', () => {
  test('the current buffer is captured once, at the moment the request arrives', async () => {
    const client = await inRoom();
    let text = 'unsaved keystrokes';
    client.registerBufferProvider(() => ({ language: 'Python', source: text }));
    socket().emit('submission.collect', collect());
    const reply = socket().last('collect.reply');
    expect(reply).toMatchObject({
      roomId: 'room-1', roundId: 'round-1',
      payload: { collectionId: 'col-1', submissionId: 'sub-col-1', language: 'Python', source: 'unsaved keystrokes' },
    });
    text = 'typed later';
    socket().emit('submission.collect', collect({ attempt: 2 }));
    expect(socket().of('collect.reply')).toEqual([reply, reply]);
    socket().ack('collect.reply', { submission: submissionMeta({ participantId: 'p1', origin: 'collected' }) });
    const state = client.getState();
    expect(state.submission.mine.origin).toBe('collected');
    expect(state.submission.participants[0].state).toBe('submitted');
    expect(state.submittedRounds).toEqual([{ roundId: 'round-1', title: 'Count up', level: 'Foundation' }]);
    // Asked again after the answer: the same snapshot, never a newer one.
    socket().emit('submission.collect', collect({ attempt: 3 }));
    expect(socket().last('collect.reply')).toEqual(reply);
  });

  test('after a dropped connection the same snapshot is sent for the repeated request', async () => {
    const client = await inRoom();
    let text = 'first';
    client.registerBufferProvider(() => ({ language: 'Python', source: text }));
    socket().emit('submission.collect', collect());
    const reply = socket().last('collect.reply');
    text = 'changed offline';
    await reconnect();
    expect(socket().of('collect.reply')).toEqual([reply]);
    socket().emit('submission.collect', collect({ attempt: 2 }));
    expect(socket().last('collect.reply').payload).toEqual(reply.payload);
  });

  test('a collection for an earlier round asks the provider for that round', async () => {
    const client = await inRoom();
    const provider = vi.fn((roundId) => ({ language: 'Python', source: `saved for ${roundId}` }));
    client.registerBufferProvider(provider);
    socket().emit('round.changed', { session: secondRound() });
    socket().emit('submission.collect', collect());
    expect(provider).toHaveBeenLastCalledWith('round-1');
    expect(socket().last('collect.reply')).toMatchObject({ roundId: 'round-1', payload: { source: 'saved for round-1' } });
    socket().ack('collect.reply', { submission: submissionMeta({ participantId: 'p1', origin: 'collected' }) });
    expect(client.getState().submission.mine).toBeNull();
    expect(client.getState().submittedRounds[0].roundId).toBe('round-1');
  });

  test('nothing is sent once the deadline has passed, using the server clock', async () => {
    const client = await inRoom({ serverTime: T + 60_000 });
    client.registerBufferProvider(() => ({ language: 'Python', source: 'x' }));
    socket().emit('submission.collect', collect({ deadlineAt: T + 59_000 }));
    expect(socket().of('collect.reply')).toEqual([]);
  });

  test('a request that arrives before the editor is ready is answered when it registers', async () => {
    const client = await inRoom();
    socket().emit('submission.collect', collect());
    expect(socket().of('collect.reply')).toEqual([]);
    client.registerBufferProvider(() => ({ language: 'Python', source: 'now ready' }));
    await flush();
    expect(socket().last('collect.reply').payload.source).toBe('now ready');
  });

  test('a provider that has nothing yet is asked again until the deadline', async () => {
    const client = await inRoom();
    let buffer = null;
    client.registerBufferProvider(() => buffer);
    socket().emit('submission.collect', collect());
    await wait(500);
    expect(socket().of('collect.reply')).toEqual([]);
    buffer = { language: 'Python', source: 'loaded' };
    await wait(250);
    expect(socket().of('collect.reply')).toHaveLength(1);
  });

  test('a tab without the editor lease stays quiet until it holds it', async () => {
    const client = await inRoom({ self: { participantId: 'p1', name: 'Sam', isOwner: false, holdsEditor: false, reviewRequested: false } });
    client.registerBufferProvider(() => ({ language: 'Python', source: 'x' }));
    socket().emit('submission.collect', collect());
    await flush();
    expect(socket().of('collect.reply')).toEqual([]);
    socket().emit('editor.lease', { holdsEditor: true });
    expect(socket().of('collect.reply')).toHaveLength(1);
  });

  test('on a fresh load the repeated request is answered after resume', async () => {
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1' }));
    const client = make();
    client.registerBufferProvider(() => ({ language: 'Python', source: 'restored' }));
    client.connect();
    await flush();
    socket().open();
    socket().ack('room.resume', { snapshot: snapshot() });
    socket().emit('submission.collect', collect());
    expect(socket().last('collect.reply').payload.source).toBe('restored');
  });

  test('forceSubmit records the collection without undoing a newer status', async () => {
    const client = await inRoom();
    const done = client.forceSubmit();
    const collection = { id: 'col-1', roundId: 'round-1', startedAt: T, deadlineAt: T + 8000, status: 'collecting' };
    socket().emit('submission.status', submissionStatus({ collection: { ...collection, status: 'complete' } }));
    socket().ack('owner.forceSubmit', { collection });
    await done;
    expect(client.getState().submission.collection.status).toBe('complete');
  });

  test('an individual submission reuses its ID when repeated and is recorded once', async () => {
    const client = await inRoom();
    const first = client.submit({ language: 'Python', source: 'print(1)' });
    const rejected = expect(first).rejects.toMatchObject({ code: 'INTERNAL' });
    await wait(8000);
    await rejected;
    socket().emit('presence.ping', { nonce: 'n', serverTime: Date.now() });
    const second = client.submit({ language: 'Python', source: 'print(1)' });
    const [a, b] = socket().of('submission.submit');
    expect(b.payload.submissionId).toBe(a.payload.submissionId);
    expect(b.requestId).not.toBe(a.requestId);
    socket().ack('submission.submit', { submission: submissionMeta({ participantId: 'p1' }) });
    await second;
    expect(client.getState().submittedRounds).toHaveLength(1);
    expect(client.getState().submission.mine.participantId).toBe('p1');
  });
});

describe('running and feedback', () => {
  test('a result is filed by round, marked stale after editing, and kept after a round change', async () => {
    const client = await inRoom();
    const done = client.run({ language: 'Python', source: 'print(1)' });
    const sent = socket().last('execution.run');
    expect(sent.payload).not.toHaveProperty('stdin');
    expect(client.getState().runs['round-1']).toMatchObject({ status: 'running' });
    socket().ack('execution.run', { runId: sent.payload.runId, status: 'queued' });
    await done;
    client.markEdited();
    const marked = client.getState();
    client.markEdited();
    expect(client.getState()).toBe(marked);
    socket().emit('round.changed', { session: secondRound() });
    socket().emit('execution.result', differentRun({ runId: sent.payload.runId }));
    expect(client.getState().runs['round-1']).toMatchObject({ status: 'done', stale: true, result: { status: 'different' } });
    expect(client.getState().runs['round-2']).toBeUndefined();
  });

  test('a superseded result is ignored', async () => {
    const client = await inRoom();
    // Neither run is acknowledged here, so both are still waiting when the client closes.
    const waiting = [client.run({ language: 'Python', source: 'a' })];
    const old = socket().last('execution.run').payload.runId;
    waiting.push(client.run({ language: 'Python', source: 'b', stdin: '' }));
    for (const each of waiting) each.catch((error) => expect(error.code).toBe('INTERNAL'));
    const latest = socket().last('execution.run').payload;
    expect(latest.stdin).toBe('');
    socket().emit('execution.result', compileErrorRun());
    socket().emit('execution.result', passedRun({ runId: old }));
    expect(client.getState().runs['round-1'].status).toBe('running');
    socket().emit('execution.result', passedRun({ runId: latest.runId }));
    expect(client.getState().runs['round-1'].result.runId).toBe(latest.runId);
  });

  test('a refused run restores what was shown before', async () => {
    const client = await inRoom();
    const done = client.run({ language: 'Python', source: 'a' });
    socket().nack('execution.run', 'RATE_LIMITED');
    await expect(done).rejects.toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    expect(client.getState().runs['round-1']).toEqual({ status: 'idle', result: null, stale: false });
  });

  test('a result that never arrives stops the running state with a notice', async () => {
    const client = await inRoom();
    const done = client.run({ language: 'Python', source: 'a' });
    socket().ack('execution.run', { runId: socket().last('execution.run').payload.runId, status: 'queued' });
    await done;
    for (let passed = 0; passed < RUN_WAIT_MS; passed += 10_000) {
      socket().emit('presence.ping', { nonce: `n${passed}`, serverTime: Date.now() });
      await wait(10_000);
    }
    expect(client.getState().runs['round-1'].status).toBe('idle');
    expect(client.getState().notice.code).toBe('RUNNER_UNAVAILABLE');
    client.run({ language: 'Python', source: 'a' }).catch(() => {});
    expect(client.getState().notice).toBeNull();
  });

  test('when a later result is lost, the earlier one returns marked out of date', async () => {
    const client = await inRoom();
    client.run({ language: 'Python', source: 'a' });
    const first = socket().last('execution.run').payload.runId;
    socket().ack('execution.run', { runId: first, status: 'queued' });
    socket().emit('execution.result', passedRun({ runId: first }));
    client.run({ language: 'Python', source: 'b' });
    socket().ack('execution.run', { runId: socket().last('execution.run').payload.runId, status: 'queued' });
    await flush();
    client.close();
    expect(client.getState().runs['round-1']).toMatchObject({ status: 'done', stale: true, result: { runId: first } });
  });

  test('feedback is kept in level order, once per level', async () => {
    const client = await inRoom();
    for (const level of ['concept', 'hint', 'concept']) {
      const done = client.reveal('attempt-1', level);
      expect(socket().last('feedback.reveal').payload).toEqual({ attemptId: 'attempt-1', level });
      socket().ack('feedback.reveal', feedback(level));
      await done;
    }
    expect(client.getState().feedback['attempt-1'].map((f) => f.level)).toEqual(['hint', 'concept']);
  });
});

describe('runs in the learner\'s browser', () => {
  const outcome = { status: 'ok', cases: [{ exit: 'ok', stdout: '6\n', stderr: '' }] };

  /** A runner that loads at once unless `hold` is set, and finishes a program when the test says. */
  function fakeRunner({ hold = false } = {}) {
    const runner = {
      loads: [], jobs: [],
      prepare: vi.fn(() => (hold ? new Promise((resolve, reject) => { runner.loads.push({ resolve, reject }); }) : Promise.resolve())),
      execute: vi.fn((job) => new Promise((finish) => { runner.jobs.push({ ...job, finish }); })),
      close: vi.fn(),
    };
    return runner;
  }
  async function setup(options, overrides = {}) {
    const browserRunner = fakeRunner(options);
    const client = await inRoom(overrides, { browserRunner });
    client.setBrowserLanguages(['Python', 'JavaScript']);
    return { client, browserRunner };
  }
  const code = { language: 'Python', source: 'print(6)' };
  // For runs a test does not wait for: closing the client afterwards refuses them.
  const start = (client, job = code) => {
    const done = client.run(job);
    done.catch(() => {});
    return done;
  };
  const ofRun = (client, roundId = 'round-1') => client.getState().runs[roundId];
  const sent = (type) => FakeSocket.all.flatMap((each) => each.of(type));
  const reports = () => sent('execution.report').map((m) => m.payload);
  const acceptRun = (inputs = ['3\n']) => {
    const { runId } = socket().last('execution.run').payload;
    socket().ack('execution.run', { runId, status: 'queued', inputs });
    return runId;
  };
  const result = (runId, roundId = 'round-1') => passedRun({ runId, roundId });
  const notice = (client) => client.getState().notice?.code;
  /** Let time pass with the room still answering, so the connection is not taken for dead. */
  async function quietly(ms) {
    for (let passed = 0; passed < ms; passed += 5000) {
      await wait(Math.min(5000, ms - passed));
      socket().emit('presence.ping', { nonce: 'n', serverTime: Date.now() });
    }
  }

  async function started(options) {
    const all = await setup(options);
    const done = all.client.run(code);
    await flush();
    const runId = acceptRun();
    await done;
    return { ...all, runId };
  }

  test('loads the language before asking the server, and says so meanwhile', async () => {
    const { client, browserRunner } = await setup({ hold: true });
    start(client);
    await flush();
    expect(ofRun(client)).toEqual({ status: 'running', result: null, stale: false, preparing: true });
    expect(browserRunner.prepare).toHaveBeenCalledWith('Python');
    expect(sent('execution.run')).toEqual([]);
    client.markEdited();
    browserRunner.loads[0].resolve();
    await flush();
    expect(ofRun(client)).toEqual({ status: 'running', result: null, stale: true });
    expect(socket().last('execution.run').payload).toMatchObject(code);
  });

  test('runs the inputs from the answer, reports the facts, and only then waits for the result', async () => {
    const { client, browserRunner, runId } = await started();
    expect(browserRunner.jobs[0]).toMatchObject({ ...code, inputs: ['3\n'] });
    // However long the program takes, no timer is running against it.
    await quietly(RUN_WAIT_MS + 1000);
    expect(ofRun(client).status).toBe('running');
    expect(notice(client)).toBeUndefined();
    browserRunner.jobs[0].finish(outcome);
    await flush();
    expect(socket().last('execution.report')).toMatchObject({ roomId: 'room-1', roundId: 'round-1', payload: { runId, outcome } });
    socket().ack('execution.report');
    await quietly(1000);
    socket().emit('execution.result', result(runId));
    expect(ofRun(client)).toMatchObject({ status: 'done', result: { runId }, stale: false });
  });

  test('a result that never follows the report stops the running state', async () => {
    const { client, browserRunner } = await started();
    browserRunner.jobs[0].finish(outcome);
    await flush();
    socket().ack('execution.report');
    await quietly(RUN_WAIT_MS);
    expect(ofRun(client).status).toBe('idle');
    expect(notice(client)).toBe('RUNNER_UNAVAILABLE');
  });

  test('a custom input is sent with the run', async () => {
    const { client } = await setup();
    start(client, { ...code, stdin: '21' });
    await flush();
    expect(socket().last('execution.run').payload.stdin).toBe('21');
  });

  test('a language that needs the sandbox never touches the browser', async () => {
    const { client, browserRunner } = await setup();
    const done = start(client, { language: 'Java', source: 'x' });
    expect(ofRun(client)).not.toHaveProperty('preparing');
    socket().ack('execution.run', { runId: socket().last('execution.run').payload.runId, status: 'queued' });
    await done;
    expect(browserRunner.prepare).not.toHaveBeenCalled();
    await quietly(RUN_WAIT_MS);
    expect(notice(client)).toBe('RUNNER_UNAVAILABLE');
  });

  test('an answer without inputs means the server is running it', async () => {
    const { client, browserRunner } = await setup();
    start(client);
    await flush();
    const { runId } = socket().last('execution.run').payload;
    socket().ack('execution.run', { runId, status: 'queued' });
    await quietly(RUN_WAIT_MS);
    expect(browserRunner.execute).not.toHaveBeenCalled();
    expect(notice(client)).toBe('RUNNER_UNAVAILABLE');
  });

  test('a language that cannot load is refused, and nothing is sent', async () => {
    const { client, browserRunner } = await setup({ hold: true });
    socket().emit('execution.result', result('earlier'));
    const done = client.run(code);
    const refused = expect(done).rejects.toMatchObject({ code: 'RUNNER_UNAVAILABLE', message: expect.stringContaining('Python could not start') });
    await flush();
    browserRunner.loads[0].reject(new Error('offline'));
    await refused;
    expect(sent('execution.run')).toEqual([]);
    expect(ofRun(client)).toEqual({ status: 'done', result: result('earlier'), stale: false });
  });

  test('loading ahead of time never rejects, and only for browser languages', async () => {
    const { client, browserRunner } = await setup();
    browserRunner.prepare.mockRejectedValueOnce(new Error('offline'));
    await expect(client.prepareLanguage('Python')).resolves.toBeUndefined();
    browserRunner.prepare.mockImplementationOnce(() => { throw new Error('no workers'); });
    await expect(client.prepareLanguage('JavaScript')).resolves.toBeUndefined();
    await client.prepareLanguage('Java');
    expect(browserRunner.prepare).toHaveBeenCalledTimes(2);
  });

  test('a newer run ends the one before and tells the server', async () => {
    const { client, browserRunner, runId } = await started();
    start(client, { ...code, source: 'print(7)' });
    expect(browserRunner.jobs[0].signal.aborted).toBe(true);
    expect(reports()).toEqual([{ runId, outcome: { status: 'unavailable' } }]);
    await flush();
    const second = acceptRun();
    // The stopped program's outcome, and the server's word on it, both arrive too late to matter.
    browserRunner.jobs[0].finish(outcome);
    socket().emit('execution.result', result(runId));
    await flush();
    expect(reports()).toHaveLength(1);
    expect(ofRun(client).status).toBe('running');
    socket().emit('execution.result', result(second));
    expect(ofRun(client).result.runId).toBe(second);
  });

  test('a run replaced while loading is never sent', async () => {
    const { client, browserRunner } = await setup({ hold: true });
    const first = start(client);
    await flush();
    start(client, { ...code, source: 'print(7)' });
    await flush();
    for (const load of browserRunner.loads) load.resolve();
    await expect(first).resolves.toEqual({});
    await flush();
    expect(sent('execution.run').map((m) => m.payload.source)).toEqual(['print(7)']);
    expect(reports()).toEqual([]);
  });

  test('a run the server accepts after it was replaced is reported, not run', async () => {
    const { client, browserRunner } = await setup();
    start(client);
    await flush();
    const first = socket().last('execution.run');
    start(client, { ...code, source: 'print(7)' });
    socket().receive(ack(first.requestId, { runId: first.payload.runId, status: 'queued', inputs: ['1'] }));
    await flush();
    expect(browserRunner.execute).not.toHaveBeenCalled();
    expect(reports()).toEqual([{ runId: first.payload.runId, outcome: { status: 'unavailable' } }]);
  });

  test('a new question while loading leaves nothing running', async () => {
    const { client, browserRunner } = await setup({ hold: true });
    const done = client.run(code);
    await flush();
    socket().emit('round.changed', { session: secondRound() });
    browserRunner.loads[0].resolve();
    await expect(done).resolves.toEqual({});
    expect(sent('execution.run')).toEqual([]);
    expect(ofRun(client)).toEqual({ status: 'idle', result: null, stale: false });
    expect(client.getState().runs['round-2']).toBeUndefined();
  });

  test('a new question while the program runs does not stop it', async () => {
    const { client, browserRunner, runId } = await started();
    socket().emit('round.changed', { session: secondRound() });
    browserRunner.jobs[0].finish(outcome);
    await flush();
    expect(socket().last('execution.report')).toMatchObject({ roundId: 'round-1', payload: { runId, outcome } });
    socket().ack('execution.report');
    socket().emit('execution.result', result(runId));
    expect(ofRun(client).status).toBe('done');
  });

  test('leaving ends the program and frees the run before leaving', async () => {
    const { client, browserRunner, runId } = await started();
    client.leave().catch(() => {});
    expect(browserRunner.jobs[0].signal.aborted).toBe(true);
    const order = socket().sent.map((m) => m.type).filter((type) => type === 'execution.report' || type === 'room.leave');
    expect(order).toEqual(['execution.report', 'room.leave']);
    expect(reports()).toEqual([{ runId, outcome: { status: 'unavailable' } }]);
  });

  test.each([
    ['closing', (client) => client.close()],
    ['reloading the page', () => globalThis.dispatchEvent(new Event('pagehide'))],
  ])('%s ends the program and says so while it still can', async (_name, end) => {
    const { client, browserRunner, runId } = await started();
    end(client);
    expect(browserRunner.jobs[0].signal.aborted).toBe(true);
    expect(reports()).toEqual([{ runId, outcome: { status: 'unavailable' } }]);
    browserRunner.jobs[0].finish(outcome);
    await flush();
    expect(reports()).toHaveLength(1);
    expect(ofRun(client).status).toBe('idle');
  });

  test('closing also closes the runner', async () => {
    const { client, browserRunner } = await setup();
    client.close();
    expect(browserRunner.close).toHaveBeenCalledOnce();
  });

  test('a room that ends stops the program without a report', async () => {
    const { browserRunner } = await started();
    socket().emit('room.closed', { reason: 'expired' });
    expect(browserRunner.jobs[0].signal.aborted).toBe(true);
    browserRunner.jobs[0].finish(outcome);
    await flush();
    expect(reports()).toEqual([]);
  });

  test('if the server stops waiting first, the program is ended', async () => {
    const { client, browserRunner, runId } = await started();
    socket().emit('execution.result', result(runId));
    expect(browserRunner.jobs[0].signal.aborted).toBe(true);
    browserRunner.jobs[0].finish(outcome);
    await flush();
    expect(reports()).toEqual([]);
    expect(ofRun(client).status).toBe('done');
  });

  test('a runner that breaks is reported as unable to run', async () => {
    const browserRunner = fakeRunner();
    browserRunner.execute.mockRejectedValue(new Error('broken'));
    const client = await inRoom({}, { browserRunner });
    client.setBrowserLanguages(['Python']);
    start(client);
    await flush();
    acceptRun();
    await flush();
    expect(reports()[0].outcome).toEqual({ status: 'unavailable' });
  });

  test('a report made while offline is sent after the reconnect', async () => {
    const { client, browserRunner, runId } = await started();
    socket().drop();
    browserRunner.jobs[0].finish(outcome);
    // Longer than any single send waits, so it has to be tried again.
    await wait(20_000);
    socket().open();
    socket().ack('room.resume', { snapshot: snapshot() });
    await flush();
    expect(socket().last('execution.report').payload).toEqual({ runId, outcome });
    socket().ack('execution.report');
    await flush();
    socket().emit('execution.result', result(runId));
    expect(ofRun(client).status).toBe('done');
    expect(notice(client)).toBeUndefined();
  });

  test('it stops trying once the server has stopped waiting', async () => {
    const { client, browserRunner } = await started();
    socket().drop();
    browserRunner.jobs[0].finish(outcome);
    await wait(100_000);
    expect(ofRun(client).status).toBe('idle');
    expect(notice(client)).toBe('RUNNER_UNAVAILABLE');
  });

  test('a report the server refuses ends the running state', async () => {
    const { client, browserRunner } = await started();
    browserRunner.jobs[0].finish(outcome);
    await flush();
    socket().nack('execution.report', 'NOT_FOUND');
    await flush();
    expect(ofRun(client).status).toBe('idle');
    expect(notice(client)).toBe('RUNNER_UNAVAILABLE');
    expect(sent('execution.report')).toHaveLength(1);
  });
});

describe('peers', () => {
  test('list, incremental arrivals and opened source are kept per round', async () => {
    const client = await inRoom();
    const list = client.listPeers('round-1');
    expect(socket().last('peers.list').roundId).toBe('round-1');
    socket().ack('peers.list', { submissions: [submissionMeta()] });
    await list;
    socket().emit('peers.available', {
      roundId: 'round-1',
      submissions: [submissionMeta(), submissionMeta({ id: 'sub-2', participantId: 'p3', submittedAt: T + 90_000 })],
    });
    expect(client.getState().peers['round-1'].items.map((i) => i.id)).toEqual(['sub-1', 'sub-2']);
    const open = client.openPeer('round-1', 'sub-1');
    expect(socket().last('peers.open')).toMatchObject({ roundId: 'round-1', payload: { submissionId: 'sub-1' } });
    socket().ack('peers.open', { submission: { ...submissionMeta(), source: 'print(2)' } });
    await open;
    expect(client.getState().peers['round-1'].opened['sub-1'].source).toBe('print(2)');
  });
});

describe('leaving and room end', () => {
  async function withDraft() {
    const client = await inRoom();
    const archive = createDraftArchive({ storage: localStorage });
    const id = { roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'e', language: 'Python' };
    archive.save(id, { source: 'mine', starter: '', title: 't', level: 'Foundation', unitTitle: 'Loops' });
    return { client, saved: () => archive.read(id) };
  }

  test('leaving tells the room, then forgets it and clears its drafts', async () => {
    const { client, saved } = await withDraft();
    const done = client.leave();
    socket().emit('room.closed', { reason: 'left' });
    socket().ack('room.leave');
    await done;
    expect(client.getState()).toMatchObject({ room: null, session: null, notice: null, runs: {} });
    expect(localStorage.getItem(ROOM_KEY)).toBeNull();
    expect(saved()).toBeNull();
    expect(FakeSocket.all).toHaveLength(1);
  });

  test('leaving while disconnected still leaves and reconnects to the lobby', async () => {
    const { client, saved } = await withDraft();
    socket().drop();
    await client.leave();
    await flush();
    socket().open();
    expect(client.getState().room).toBeNull();
    expect(socket().sent).toEqual([]);
    expect(saved()).toBeNull();
  });

  test.each([
    ['expired', 'ROOM_EXPIRED'], ['replaced', 'ROOM_CLOSED'], ['left', 'ROOM_CLOSED'],
  ])('a room closed because it %s shows a notice and is forgotten', async (reason, code) => {
    const { client, saved } = await withDraft();
    const waiting = client.next();
    const rejected = expect(waiting).rejects.toMatchObject({ code: 'ROOM_EXPIRED' });
    socket().emit('room.closed', { reason });
    await rejected;
    expect(client.getState()).toMatchObject({ room: null, notice: { code } });
    expect(saved()).toBeNull();
  });

  test('forgetting a room keeps the memory another tab wrote for a different one', async () => {
    const { client } = await withDraft();
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-2' }));
    socket().emit('room.closed', { reason: 'expired' });
    expect(client.getState().room).toBeNull();
    expect(JSON.parse(localStorage.getItem(ROOM_KEY)).roomId).toBe('room-2');
  });

  test('subscribers hear changes and can leave', async () => {
    const client = await inRoom();
    const listener = vi.fn();
    const unsubscribe = client.subscribe(listener);
    socket().emit('presence.roster', roster({ revision: 20 }));
    expect(listener).toHaveBeenCalled();
    unsubscribe();
    listener.mockClear();
    socket().emit('presence.roster', roster({ revision: 21 }));
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('removing participants, for the host', () => {
  const without = (revision, ...ids) => {
    const full = roster();
    const participants = full.participants.filter((p) => !ids.includes(p.id));
    return { revision, participants, activeCount: participants.filter((p) => p.connection === 'active').length };
  };
  const answer = (extra = {}) => ({ removed: ['p2'], unavailable: [], roster: without(4, 'p2'), ...extra });

  test('the request is in the store while it waits, and its roster is applied', async () => {
    const client = await inRoom();
    const ids = ['p2', 'p3'];
    const done = client.removeParticipants(ids);
    expect(socket().last('room.removeParticipants')).toMatchObject({ roomId: 'room-1', payload: { participantIds: ids } });
    expect(client.getState().removal).toEqual({ participantIds: ids });
    const result = answer({ removed: ids, roster: without(4, ...ids) });
    socket().ack('room.removeParticipants', result);
    await expect(done).resolves.toEqual(result);
    expect(client.getState().removal).toBeNull();
    expect(client.getState().roster).toEqual(result.roster);
  });

  test('only one removal is in flight', async () => {
    const client = await inRoom();
    const first = client.removeParticipants(['p2']);
    await expect(client.removeParticipants(['p3'])).rejects.toMatchObject({ code: 'RATE_LIMITED', retryable: true });
    expect(socket().of('room.removeParticipants')).toHaveLength(1);
    expect(client.getState().removal).toEqual({ participantIds: ['p2'] });
    socket().ack('room.removeParticipants', answer());
    await first;
    client.removeParticipants(['p3']).catch(() => {});
    expect(socket().of('room.removeParticipants')).toHaveLength(2);
  });

  test('an answer with an older roster does not bring anyone back', async () => {
    const client = await inRoom();
    const done = client.removeParticipants(['p2']);
    socket().emit('presence.roster', without(9, 'p2', 'p3'));
    socket().ack('room.removeParticipants', answer());
    await done;
    expect(client.getState().roster.revision).toBe(9);
    expect(client.getState().removal).toBeNull();
  });

  test('a refusal clears the pending request', async () => {
    const client = await inRoom();
    const done = client.removeParticipants(['p2']);
    socket().nack('room.removeParticipants', 'FORBIDDEN_ROLE');
    await expect(done).rejects.toMatchObject({ code: 'FORBIDDEN_ROLE' });
    expect(client.getState()).toMatchObject({ removal: null, roster: roster() });
  });

  test('without an answer it gives up, and the roster says who is still there', async () => {
    const client = await inRoom();
    const done = client.removeParticipants(['p2']);
    const rejected = expect(done).rejects.toMatchObject({ code: 'INTERNAL', retryable: true });
    await wait(8000);
    await rejected;
    expect(client.getState()).toMatchObject({ removal: null, roster: roster() });
  });

  test('after a dropped connection it is sent again with the same requestId', async () => {
    const client = await inRoom();
    const done = client.removeParticipants(['p2']);
    const first = socket().last('room.removeParticipants');
    socket().drop();
    expect(client.getState().removal).not.toBeNull();
    await wait(500);
    socket().open();
    socket().ack('room.resume', { snapshot: snapshot({ roster: without(7, 'p2') }) });
    expect(socket().last('room.removeParticipants')).toEqual(first);
    socket().ack('room.removeParticipants', answer());
    await done;
    expect(client.getState().roster.revision).toBe(7);
  });
});

describe('being removed by the host', () => {
  const guest = { participantId: 'p2', name: 'Sam', isOwner: false, holdsEditor: true, reviewRequested: false };
  const rejoinedAs = { ...guest, participantId: 'p9' };
  const draftId = { roomId: 'room-1', participantId: 'p2', roundId: 'round-1', exerciseId: 'e', language: 'Python' };
  const archiveHere = () => createDraftArchive({ storage: localStorage });
  const listedFor = (participantId) => archiveHere().list({ roomId: 'room-1', participantId }).map((d) => d.source);

  async function guestInRoom(options) {
    const client = await inRoom({ self: guest }, options);
    archiveHere().save(draftId, { source: 'mine', starter: '', title: 't', level: 'Foundation', unitTitle: 'Loops' });
    return client;
  }
  const expectRemoved = async (client) => {
    expect(client.getState()).toMatchObject({
      room: null, self: null, session: null, roster: null, removal: null, restoring: false,
      notice: { code: 'REMOVED', message: expect.stringContaining('The host removed you') },
    });
    expect(localStorage.getItem(ROOM_KEY)).toBeNull();
    expect(archiveHere().read(draftId).source).toBe('mine');
    // A connection of its own for the lobby, which asks for nothing.
    await flush();
    socket().open();
    expect(client.getState().connection.status).toBe('live');
    expect(socket().sent).toEqual([]);
    expect(client.getState().notice.code).toBe('REMOVED');
  };
  async function joinAgain(client, overrides = {}) {
    const done = client.join({ name: 'Sam', code: 'K7M2QX' });
    socket().ack('room.join', { snapshot: snapshot({ self: rejoinedAs, ...overrides }) });
    await done;
  }

  test('the event forgets the room, keeps the drafts and rejects what was waiting', async () => {
    const client = await guestInRoom();
    const waiting = client.submit({ language: 'Python', source: 'print(1)' });
    const rejected = expect(waiting).rejects.toMatchObject({ code: 'REMOVED' });
    const old = socket();
    old.emit('room.closed', { reason: 'removed' });
    expect(old.closed).toBe(true);
    await rejected;
    await expectRemoved(client);
    expect(FakeSocket.all).toHaveLength(2);
    old.closeWith(4001); // the close that follows changes nothing
    await wait(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  test('the close code is enough when the event never arrived', async () => {
    const client = await guestInRoom();
    socket().closeWith(4001);
    await expectRemoved(client);
  });

  test.each(['dropped connection', 'page load'])('a resume refused after a %s does the same', async (when) => {
    let client;
    if (when === 'page load') {
      archiveHere().save(draftId, { source: 'mine', starter: '', title: 't', level: 'Foundation', unitTitle: 'Loops' });
      localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1' }));
      client = await lobby();
    } else {
      client = await guestInRoom();
      socket().drop();
      await wait(500);
      socket().open();
    }
    const refused = socket();
    refused.nack('room.resume', 'REMOVED');
    await flush();
    expect(refused.closed).toBe(true);
    await expectRemoved(client);
  });

  test('a command refused with REMOVED does the same', async () => {
    const client = await guestInRoom();
    const done = client.requestReview(true);
    socket().nack('review.request', 'REMOVED');
    await expect(done).rejects.toMatchObject({ code: 'REMOVED' });
    await expectRemoved(client);
  });

  test('the room is never resumed by itself, even if another tab remembers it again', async () => {
    const client = await guestInRoom();
    socket().emit('room.closed', { reason: 'removed' });
    await flush();
    socket().open();
    localStorage.setItem(ROOM_KEY, JSON.stringify({ roomId: 'room-1' }));
    socket().drop();
    await wait(500);
    socket().open();
    expect(socket().sent).toEqual([]);
    expect(client.getState()).toMatchObject({ room: null, connection: { status: 'live' } });
  });

  test('a removal while leaving keeps the drafts and the message', async () => {
    const client = await guestInRoom();
    const done = client.leave();
    socket().emit('room.closed', { reason: 'removed' });
    await done;
    await expectRemoved(client);
  });

  test('a program running in the browser is ended without a report', async () => {
    const browserRunner = {
      prepare: vi.fn(async () => {}), close: vi.fn(),
      execute: vi.fn((job) => new Promise(() => { browserRunner.signal = job.signal; })),
    };
    const client = await guestInRoom({ browserRunner });
    client.setBrowserLanguages(['Python']);
    const running = client.run({ language: 'Python', source: 'print(1)' });
    await flush();
    const { runId } = socket().last('execution.run').payload;
    socket().ack('execution.run', { runId, status: 'queued', inputs: ['1'] });
    await running;
    await flush();
    const old = socket();
    old.emit('room.closed', { reason: 'removed' });
    expect(browserRunner.signal.aborted).toBe(true);
    expect(old.of('execution.report')).toEqual([]);
    expect(client.getState().runs).toEqual({});
  });

  test('joining the same room again moves the drafts to the new membership', async () => {
    const client = await guestInRoom();
    socket().emit('room.closed', { reason: 'removed' });
    await flush();
    socket().open();
    await joinAgain(client);
    expect(client.getState()).toMatchObject({ self: rejoinedAs, notice: null });
    expect(listedFor('p9')).toEqual(['mine']);
    expect(listedFor('p2')).toEqual([]);
    // The new membership is resumed like any other.
    socket().drop();
    await wait(500);
    socket().open();
    expect(socket().last('room.resume')).toMatchObject({ roomId: 'room-1' });
  });

  test('a reload forgets which drafts were whose', async () => {
    const client = await guestInRoom();
    socket().emit('room.closed', { reason: 'removed' });
    client.close();
    const reloaded = await lobby();
    await joinAgain(reloaded);
    expect(listedFor('p9')).toEqual([]);
    expect(listedFor('p2')).toEqual(['mine']);
  });

  test('joining another room in between ends that memory', async () => {
    const client = await guestInRoom();
    socket().emit('room.closed', { reason: 'removed' });
    await flush();
    socket().open();
    const other = snapshot({ self: rejoinedAs });
    await joinAgain(client, { room: { ...other.room, id: 'room-2' } });
    socket().emit('room.closed', { reason: 'expired' });
    await joinAgain(client);
    expect(listedFor('p9')).toEqual([]);
    expect(listedFor('p2')).toEqual(['mine']);
  });
});

describe('quick changes to a running session', () => {
  const answered = (revision) => ({ session: hostSession({ revision }) });

  async function twoChanges() {
    const client = await inRoom();
    const base = client.getState().session.revision;
    const first = client.adjust({ minutes: 10 });
    const second = client.adjust({ hints: false });
    return { client, base, first, second };
  }

  test('the second waits for the first answer and takes its revision', async () => {
    const { client, base, first, second } = await twoChanges();
    expect(socket().of('session.adjust')).toHaveLength(1);
    socket().ack('session.adjust', answered(base + 1));
    await expect(first).resolves.toMatchObject({ session: { revision: base + 1 } });
    expect(socket().of('session.adjust')).toHaveLength(2);
    expect(socket().last('session.adjust')).toMatchObject({ baseRevision: base + 1, payload: { hints: false } });
    socket().ack('session.adjust', answered(base + 2));
    await expect(second).resolves.toMatchObject({ session: { revision: base + 2 } });
    expect(client.getState().session.revision).toBe(base + 2);
  });

  test('a refused one neither blocks nor rejects the next', async () => {
    const { base, first, second } = await twoChanges();
    socket().nack('session.adjust', 'STALE_REVISION');
    await expect(first).rejects.toMatchObject({ code: 'STALE_REVISION' });
    expect(socket().last('session.adjust')).toMatchObject({ baseRevision: base, payload: { hints: false } });
    socket().ack('session.adjust', answered(base + 1));
    await expect(second).resolves.toMatchObject({ session: { revision: base + 1 } });
  });

  test('an unanswered one gives way after the timeout', async () => {
    const { base, first, second } = await twoChanges();
    const lost = expect(first).rejects.toMatchObject({ code: 'INTERNAL' });
    await wait(8000);
    await lost;
    expect(socket().of('session.adjust')).toHaveLength(2);
    socket().ack('session.adjust', answered(base + 1));
    await expect(second).resolves.toMatchObject({ session: { revision: base + 1 } });
  });

  test.each([
    ['the room expires', 'ROOM_EXPIRED', () => socket().emit('room.closed', { reason: 'expired' })],
    ['the host removes this person', 'REMOVED', () => socket().emit('room.closed', { reason: 'removed' })],
    ['the client closes', 'INTERNAL', (client) => client.close()],
  ])('both reject when %s, and the second is never sent', async (_, code, end) => {
    const { client, first, second } = await twoChanges();
    const rejected = Promise.all([first, second].map((each) => expect(each).rejects.toMatchObject({ code })));
    end(client);
    await rejected;
    expect(FakeSocket.all.flatMap((each) => each.of('session.adjust'))).toHaveLength(1);
  });

  test('a waiting change is never sent to another room', async () => {
    const { client, first, second } = await twoChanges();
    const lost = expect(first).rejects.toMatchObject({ code: 'INTERNAL' });
    const refused = expect(second).rejects.toMatchObject({ code: 'ROOM_EXPIRED' });
    const moved = client.join({ name: 'Sam', code: 'K7M2QX' });
    socket().ack('room.join', { snapshot: snapshot({ room: { ...snapshot().room, id: 'room-2' } }) });
    await moved;
    await wait(8000);
    await lost;
    await refused;
    expect(socket().of('session.adjust')).toHaveLength(1);
  });
});
