// The one WebSocket in the app, and the client store built on it. Behavior: docs/contracts.md.
import {
  BROWSER_LIMITS, clientMessage, CLOSE_CODES, FEEDBACK_LEVELS, LIMITS, parseServerMessage, RESULTS, RoomError, TIMINGS,
} from '@codestudy/shared';
import { createBrowserRunner } from './browserRunner.js';
import { browserStorage, createDraftArchive } from './draftArchive.js';

export const ROOM_KEY = 'csr:room';
export const RUN_WAIT_MS = 45_000;
const COLLECT_WAIT_MS = 250;
const PROTOCOL = 1;
const OPEN = 1;

/** Random ID. crypto.randomUUID is missing on plain-HTTP LAN addresses, getRandomValues is not. */
export function newId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function defaultUrl() {
  const { protocol, host } = globalThis.location;
  return `${protocol === 'https:' ? 'wss:' : 'ws:'}//${host}/live`;
}

const noRoom = () => ({
  room: null, self: null, session: null, roster: null, submission: null, submittedRounds: [],
  runs: {}, feedback: {}, peers: {}, pendingLevel: null, removal: null,
});
const idleRun = Object.freeze({ status: 'idle', result: null, stale: false });
const emptyStatus = (roundId) => ({ roundId, mine: null, collection: null, participants: [] });
const noAnswer = () => Object.assign(
  new RoomError('INTERNAL', 'The room did not answer. Check your connection and try again.'), { unanswered: true },
);
const UNAVAILABLE = Object.freeze({ status: 'unavailable' });
// What to show again when a run is abandoned: an earlier result is kept, marked as out of date.
const settled = (run = idleRun) => {
  if (run.status !== 'running') return run;
  return run.result ? { status: 'done', result: run.result, stale: true } : idleRun;
};
const offlineError = () => new RoomError('INTERNAL', 'You are offline. Your code is saved in this browser.');
const tooLong = () => new RoomError(
  'PAYLOAD_TOO_LARGE', `Your code is longer than this room accepts (${LIMITS.sourceLength.toLocaleString('en-US')} characters).`,
);

export function createRoomClient(options = {}) {
  const {
    url,
    WebSocketImpl = globalThis.WebSocket,
    fetchImpl = (input, init) => globalThis.fetch(input, init),
    storage = browserStorage(),
    now = () => Date.now(),
    random = () => Math.random(),
    timings: overrides,
    browserRunner = createBrowserRunner(),
  } = options;
  const timings = { ...TIMINGS, ...overrides };
  const archive = createDraftArchive({ storage, now });

  let state = {
    connection: { status: 'idle', attempt: 0, lastSyncAt: null },
    restoring: false, clockOffset: 0, ...noRoom(), notice: null, announcement: '',
  };
  const listeners = new Set();

  // Connection
  let wanted = false;
  let socket = null;
  let ready = false; // live, so queued commands may be sent
  let generation = 0;
  let attempt = 0;
  let reconnectTimer = null;
  let connectTimer = null;
  let stableTimer = null;
  let watchdog = null;
  const pending = new Map(); // requestId -> command waiting for its ack

  // Memory for the current room
  const roundStatus = new Map();
  const roundInfo = new Map();
  const submissionIds = new Map();
  const collections = new Map();
  const seenCollections = new Set();
  const latestRun = new Map();
  const runTimers = new Map();
  const revisionWaiters = new Set();
  const browserLanguages = new Set();
  const jobs = new Set(); // runs this browser still has to load, run or report
  const difficulty = { busy: false, waiting: null, callers: [] };
  // Removal by a host. Both live only as long as this page: a removed room is never resumed by
  // itself, and only a page that was there can tell which drafts were written by which membership.
  const removedRooms = new Set();
  let formerMembership = null; // { roomId, participantId }
  let provider = null;
  let leaving = false;

  function set(patch) {
    if (Object.keys(patch).every((key) => state[key] === patch[key])) return;
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener();
  }

  function setConnection(patch) {
    if (Object.keys(patch).every((key) => state.connection[key] === patch[key])) return;
    set({ connection: { ...state.connection, ...patch } });
  }

  const serverNow = () => now() + state.clockOffset;

  /* ------------------------------------------------------------- remembered */

  function remembered() {
    try {
      const value = JSON.parse(storage?.getItem(ROOM_KEY) ?? 'null');
      return typeof value?.roomId === 'string' ? value : null;
    } catch {
      return null;
    }
  }

  function remember(room) {
    try {
      storage?.setItem(ROOM_KEY, JSON.stringify({ roomId: room.id, expiresAt: room.expiresAt }));
    } catch {
      // Without storage a reload cannot resume, which the draft messages already explain.
    }
  }

  // The room to go back to after a reload or a dropped connection.
  function rememberedRoomId() {
    const roomId = remembered()?.roomId;
    return removedRooms.has(roomId) ? undefined : roomId;
  }

  function unremember(roomId) {
    // Another tab may have joined a different room since, so only this room is forgotten.
    if (remembered()?.roomId !== roomId) return;
    try {
      storage.removeItem(ROOM_KEY);
    } catch {
      // A stale entry is harmless: resuming it reports that the room has ended.
    }
  }

  /* --------------------------------------------------------------- commands */

  function settle(requestId, result, error) {
    const entry = pending.get(requestId);
    if (!entry) return;
    pending.delete(requestId);
    clearTimeout(entry.timer);
    if (error) entry.reject(error);
    else {
      entry.apply?.(result);
      entry.resolve(result);
    }
  }

  function arm(entry) {
    clearTimeout(entry.timer);
    entry.timer = setTimeout(() => settle(entry.message.requestId, null, noAnswer()), timings.ackTimeoutMs);
  }

  function transmit(entry) {
    if (socket?.readyState !== OPEN) return;
    arm(entry); // every send gets a full window for its answer
    socket.send(JSON.stringify(entry.message));
  }

  function command(type, fields, { apply, resend = true, immediate = false, requestId = newId() } = {}) {
    return new Promise((resolve, reject) => {
      if (!wanted) {
        reject(offlineError());
        return;
      }
      const entry = { type, message: clientMessage(type, { ...fields, requestId }), apply, resend, resolve, reject };
      pending.set(requestId, entry);
      arm(entry);
      if (ready || immediate) transmit(entry);
    });
  }

  function roomCommand(type, payload, { round = false, base = false, ...rest } = {}) {
    if (!state.room || !state.session) return Promise.reject(new RoomError('ROOM_NOT_FOUND', 'Join a room first.'));
    return command(type, {
      roomId: state.room.id,
      roundId: round === true ? state.session.round.id : round || undefined,
      baseRevision: base ? state.session.revision : undefined,
      payload,
    }, rest);
  }

  /* ------------------------------------------------------------- connection */

  const isOffline = () => globalThis.navigator?.onLine === false || attempt > 5;

  function detach() {
    const ws = socket;
    socket = null;
    ready = false;
    clearTimeout(connectTimer);
    clearTimeout(stableTimer);
    clearTimeout(watchdog);
    if (!ws) return;
    ws.onopen = null;
    ws.onmessage = null;
    ws.onclose = null;
    ws.onerror = null;
    try {
      ws.close(1000);
    } catch {
      // Already closed.
    }
  }

  function retry() {
    clearTimeout(reconnectTimer);
    const ceiling = Math.min(timings.backoffMaxMs, timings.backoffBaseMs * 2 ** attempt);
    const delay = (0.5 + random() * 0.5) * ceiling;
    attempt += 1;
    setConnection({ status: isOffline() ? 'offline' : 'reconnecting', attempt });
    reconnectTimer = setTimeout(openSocket, delay);
  }

  function lost() {
    generation += 1;
    detach();
    for (const [requestId, entry] of [...pending]) if (!entry.resend) settle(requestId, null, noAnswer());
    if (wanted) retry();
  }

  function watch() {
    clearTimeout(watchdog);
    watchdog = setTimeout(lost, timings.heartbeatTimeoutMs);
  }

  async function openSocket() {
    clearTimeout(reconnectTimer);
    if (!wanted || socket) return;
    generation += 1;
    const mine = generation;
    let status = 'connecting';
    if (attempt > 0 || state.room) status = isOffline() ? 'offline' : 'reconnecting';
    setConnection({ status });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timings.ackTimeoutMs);
    let allowed;
    try {
      const response = await fetchImpl('/api/session', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
        credentials: 'same-origin', signal: controller.signal,
      });
      allowed = response.ok;
    } catch {
      allowed = false;
    }
    clearTimeout(timeout);
    // close(), or a newer attempt, happened while the request was on its way.
    if (mine !== generation || !wanted) return;
    if (!allowed) {
      retry();
      return;
    }
    let ws;
    try {
      ws = new WebSocketImpl(url ?? defaultUrl());
    } catch {
      retry();
      return;
    }
    socket = ws;
    connectTimer = setTimeout(lost, timings.ackTimeoutMs);
    ws.onopen = () => { if (ws === socket) opened(); };
    ws.onmessage = (event) => { if (ws === socket) receive(event.data); };
    ws.onclose = (closing) => {
      if (ws !== socket) return;
      // The close code alone says enough, should the event before it never arrive.
      if (closing?.code === CLOSE_CODES.removed && removedFrom(currentRoomId())) return;
      lost();
    };
    ws.onerror = () => {}; // A close event always follows.
  }

  function opened() {
    clearTimeout(connectTimer);
    const roomId = state.room?.id ?? rememberedRoomId();
    if (!roomId) {
      goLive();
      return;
    }
    watch();
    const ws = socket;
    command('room.resume', { roomId, payload: {} }, {
      immediate: true, resend: false,
      apply: ({ snapshot }) => { applySnapshot(snapshot); goLive(); },
    }).catch((error) => {
      if (ws !== socket) return;
      if (error.retryable) {
        lost();
        return;
      }
      const ended = error.code === 'ROOM_NOT_FOUND' || error.code === 'ROOM_EXPIRED';
      forgetRoom({ roomId, clearDrafts: ended, notice: { code: error.code, message: ended ? 'This room has ended.' : error.message } });
      goLive();
    });
  }

  function goLive() {
    ready = true;
    clearTimeout(stableTimer);
    stableTimer = setTimeout(() => { attempt = 0; setConnection({ attempt: 0 }); }, timings.backoffResetMs);
    setConnection({ status: 'live', lastSyncAt: now() });
    set({ restoring: false });
    for (const entry of pending.values()) if (entry.resend) transmit(entry);
    answerCollections();
  }

  /** Drop this socket and start a fresh one, used after leaving a room. */
  function cycle() {
    if (!wanted) return;
    generation += 1;
    detach();
    attempt = 0;
    setConnection({ status: 'connecting', attempt: 0 });
    openSocket();
  }

  function goOffline() {
    if (!wanted) return;
    lost();
    setConnection({ status: 'offline' });
  }

  function goOnline() {
    if (!wanted || socket) return;
    attempt = 0;
    openSocket();
  }

  /* ----------------------------------------------------------------- inbox */

  function receive(data) {
    let message;
    try {
      message = parseServerMessage(JSON.parse(data));
    } catch {
      return; // Anything outside the contract is ignored.
    }
    watch();
    if (message.type === 'ack') {
      const entry = pending.get(message.requestId);
      if (!entry) return;
      const parsed = RESULTS[entry.type].safeParse(message.result ?? {});
      if (parsed.success) settle(message.requestId, parsed.data);
      else settle(message.requestId, null, new RoomError('INTERNAL', 'The room sent an answer this page cannot read. Reload the page.'));
      return;
    }
    if (message.type === 'nack') {
      const { code, message: text } = message.error;
      const entry = pending.get(message.requestId);
      if (!entry) return;
      settle(message.requestId, null, new RoomError(code, text));
      if (code === 'EDITOR_ELSEWHERE' && state.self) set({ self: { ...state.self, holdsEditor: false } });
      if (code === 'REMOVED') removedFrom(entry.message.roomId);
      if (code === 'ROOM_EXPIRED' && entry.type !== 'room.resume' && state.room) {
        forgetRoom({ notice: { code, message: 'This room has ended.' } });
      }
      return;
    }
    events[message.type](message.payload);
  }

  function addSubmitted(roundId) {
    if (state.submittedRounds.some((r) => r.roundId === roundId)) return;
    const info = roundInfo.get(roundId) ?? { title: 'Earlier question', level: state.session?.level ?? 'Foundation' };
    set({ submittedRounds: [{ roundId, ...info }, ...state.submittedRounds] });
  }

  const showsFinishedCollection = () => state.notice?.code === 'COLLECTION_FINISHED';

  // Other notices are about the last thing the user tried, so trying again clears them.
  // A finished class submission is news, and stays until the room moves on.
  function clearActionNotice() {
    if (!showsFinishedCollection()) set({ notice: null });
  }

  function noteCollection(id) {
    if (!id || seenCollections.has(id)) return;
    seenCollections.add(id);
    if (showsFinishedCollection()) set({ notice: null });
  }

  // The host has moved on, so this result has no place on screen except a notice.
  function reportFinished({ roundId, participants }) {
    const received = participants.filter((p) => p.state === 'submitted').length;
    const missing = participants.filter((p) => p.state === 'unavailable').map((p) => p.displayName);
    const title = roundInfo.get(roundId)?.title ?? 'an earlier question';
    let message = `Class submission for ${title} finished: ${received} of ${participants.length} received.`;
    if (missing.length) message += ` Not received from ${missing.join(', ')}. They can still submit.`;
    set({ notice: { code: 'COLLECTION_FINISHED', message } });
  }

  function putStatus(status) {
    noteCollection(status.collection?.id);
    roundStatus.set(status.roundId, status);
    if (status.roundId === state.session?.round.id) set({ submission: status });
  }

  function recordMine(meta) {
    if (!state.room) return;
    addSubmitted(meta.roundId);
    const status = roundStatus.get(meta.roundId) ?? emptyStatus(meta.roundId);
    putStatus({
      ...status,
      mine: meta,
      participants: status.participants.map((p) => (
        p.participantId === meta.participantId ? { ...p, state: 'submitted' } : p
      )),
    });
  }

  function rememberRound(round) {
    roundInfo.set(round.id, { title: round.exercise.title, level: round.exercise.level });
  }

  function announce(text) {
    // A repeated message must still be read out, so it is made to differ invisibly.
    set({ announcement: text === state.announcement ? `${text}\u00a0` : text });
  }

  function applySession(session) {
    if (!state.room) return;
    if (state.session && session.revision < state.session.revision) return;
    const previous = state.session?.round.id;
    rememberRound(session.round);
    const roundId = session.round.id;
    const changed = Boolean(previous) && previous !== roundId;
    const newer = Boolean(state.session) && session.revision > state.session.revision;
    set({
      session,
      ...(newer && showsFinishedCollection() ? { notice: null } : {}),
      ...(changed ? { submission: roundStatus.get(roundId) ?? emptyStatus(roundId) } : {}),
    });
    if (changed) announce(`New question: ${session.round.exercise.unitTitle}, ${session.level}`);
    for (const waiter of [...revisionWaiters]) if (session.revision > waiter.base) waiter.done(true);
  }

  function applySnapshot(snapshot) {
    const same = state.room?.id === snapshot.room.id;
    const previous = same ? state.session?.round.id : null;
    const session = same && state.session && snapshot.session.revision < state.session.revision
      ? state.session : snapshot.session;
    const roster = same && state.roster && snapshot.roster.revision < state.roster.revision
      ? state.roster : snapshot.roster;
    rejoined(snapshot);
    for (const { roundId, title, level } of snapshot.submittedRounds) roundInfo.set(roundId, { title, level });
    rememberRound(session.round);
    noteCollection(snapshot.submission.collection?.id);
    roundStatus.set(snapshot.submission.roundId, snapshot.submission);
    const keepNotice = same && showsFinishedCollection() && !(state.session && session.revision > state.session.revision);
    remember(snapshot.room);
    set({
      room: snapshot.room, self: snapshot.self, session, roster,
      submission: roundStatus.get(session.round.id) ?? emptyStatus(session.round.id),
      submittedRounds: snapshot.submittedRounds, clockOffset: snapshot.serverTime - now(),
      notice: keepNotice ? state.notice : null,
    });
    setConnection({ lastSyncAt: now() });
    if (previous && previous !== session.round.id) announce(`New question: ${session.round.exercise.unitTitle}, ${session.level}`);
    for (const waiter of [...revisionWaiters]) if (session.revision > waiter.base) waiter.done(true);
  }

  // Back in the room the host removed this page from: its drafts follow the new membership, and are
  // offered as earlier drafts. Entering any other room ends that memory.
  function rejoined({ room, self }) {
    removedRooms.delete(room.id);
    const former = formerMembership;
    formerMembership = null;
    if (former?.roomId === room.id && former.participantId !== self.participantId) {
      archive.moveDrafts(room.id, former.participantId, self.participantId);
    }
  }

  function enterRoom({ snapshot }) {
    applySnapshot(snapshot);
    set({ restoring: false, announcement: '' });
  }

  const currentRoomId = () => state.room?.id ?? remembered()?.roomId;

  function forgetRoom({ roomId = currentRoomId(), clearDrafts = true, notice = null, refusal = 'ROOM_EXPIRED' } = {}) {
    if (roomId) {
      unremember(roomId);
      if (clearDrafts) archive.clearRoom(roomId);
    }
    for (const job of [...jobs]) drop(job);
    roundStatus.clear();
    roundInfo.clear();
    submissionIds.clear();
    latestRun.clear();
    for (const entry of collections.values()) clearTimeout(entry.timer);
    collections.clear();
    seenCollections.clear();
    for (const timer of runTimers.values()) clearTimeout(timer);
    runTimers.clear();
    difficulty.waiting = null;
    refuseAdjustments(new RoomError(refusal));
    for (const waiter of [...revisionWaiters]) waiter.done(false);
    for (const [requestId, entry] of [...pending]) {
      // A room.leave still gets its own answer, unless the host got there first.
      if (roomId && entry.message.roomId === roomId && (entry.type !== 'room.leave' || refusal === 'REMOVED')) {
        settle(requestId, null, new RoomError(refusal));
      }
    }
    set({ ...noRoom(), restoring: false, notice, announcement: '' });
  }

  // The host removed this person. Drafts stay, and the lobby gets a connection of its own.
  function removedFrom(roomId) {
    if (!roomId || (state.room && state.room.id !== roomId)) return false;
    removedRooms.add(roomId);
    if (state.room && state.self) formerMembership = { roomId, participantId: state.self.participantId };
    const { message } = new RoomError('REMOVED');
    forgetRoom({ roomId, clearDrafts: false, refusal: 'REMOVED', notice: { code: 'REMOVED', message } });
    cycle();
    return true;
  }

  function setRun(roundId, record) {
    set({ runs: { ...state.runs, [roundId]: record } });
  }

  function stopRunTimer(roundId) {
    clearTimeout(runTimers.get(roundId));
    runTimers.delete(roundId);
  }

  // Stop waiting for a result. An earlier result, if there was one, is shown again as out of date.
  function giveUpOnRun(roundId) {
    stopRunTimer(roundId);
    const { result } = state.runs[roundId];
    setRun(roundId, result ? { status: 'done', result, stale: true } : idleRun);
  }

  /* ------------------------------------------------------ runs in the browser */

  // Tell the server what happened. It is sent again after a reconnect until the server has it, or
  // until the server has stopped waiting for this run.
  async function report(job, outcome) {
    job.reported = true;
    jobs.delete(job);
    const giveUpAt = now() + BROWSER_LIMITS.jobMs;
    const current = () => state.room?.id === job.roomId && latestRun.get(job.roundId) === job.runId;
    for (;;) {
      try {
        await command('execution.report', {
          roomId: job.roomId, roundId: job.roundId, payload: { runId: job.runId, outcome },
        });
        break;
      } catch (error) {
        if (error.unanswered && wanted && state.room?.id === job.roomId && now() < giveUpAt) continue;
        if (current()) {
          latestRun.delete(job.roundId);
          giveUpOnRun(job.roundId);
          set({ notice: { code: 'RUNNER_UNAVAILABLE', message: 'The run result could not be sent. Your code is safe. Run it again.' } });
        }
        return;
      }
    }
    // Only now does the wait for a result begin: the program's own time must not count against it.
    if (current()) awaitResult(job.roundId);
  }

  async function runInBrowser(job, inputs) {
    job.accepted = true;
    const { signal } = job.controller;
    const stale = signal.aborted || latestRun.get(job.roundId) !== job.runId;
    const outcome = stale ? UNAVAILABLE : await Promise.resolve()
      .then(() => browserRunner.execute({ language: job.language, source: job.source, inputs, signal }))
      .catch(() => UNAVAILABLE);
    if (!job.reported) await report(job, outcome);
  }

  // End a run whose report nobody is waiting for.
  function drop(job) {
    job.reported = true;
    job.controller.abort();
    jobs.delete(job);
  }

  // A newer run, leaving, closing or a reload ends what is running. A run the server has accepted is
  // still reported, so that the server stops waiting for it.
  function stopBrowserRuns() {
    for (const job of [...jobs]) {
      job.controller.abort();
      jobs.delete(job);
      if (state.room && latestRun.get(job.roundId) === job.runId) {
        latestRun.set(job.roundId, `stopped:${job.runId}`);
        setRun(job.roundId, job.before);
      }
      if (job.accepted && !job.reported) report(job, UNAVAILABLE);
    }
  }

  function awaitResult(roundId) {
    stopRunTimer(roundId);
    if (state.runs[roundId]?.status !== 'running') return;
    runTimers.set(roundId, setTimeout(() => {
      latestRun.delete(roundId);
      giveUpOnRun(roundId);
      set({ notice: { code: 'RUNNER_UNAVAILABLE', message: 'The run result did not arrive. Your code is safe. Run it again.' } });
    }, RUN_WAIT_MS));
  }

  function mergePeers(roundId, items) {
    const current = state.peers[roundId] ?? { items: [], opened: {} };
    const byId = new Map(current.items.map((item) => [item.id, item]));
    for (const item of items) byId.set(item.id, item);
    const merged = [...byId.values()].sort((a, b) => a.submittedAt - b.submittedAt);
    set({ peers: { ...state.peers, [roundId]: { ...current, items: merged } } });
  }

  /* -------------------------------------------------------------- collection */

  function currentBuffer(roundId) {
    try {
      const buffer = provider?.(roundId);
      return typeof buffer?.source === 'string' && buffer.language ? buffer : null;
    } catch {
      return null;
    }
  }

  function answer(entry) {
    clearTimeout(entry.timer);
    if (!ready || !state.room || !state.self?.holdsEditor) return;
    if (serverNow() >= entry.deadlineAt) return;
    if (!entry.reply) {
      // The buffer is captured once. Every later repeat sends exactly this snapshot again.
      const buffer = currentBuffer(entry.roundId);
      if (!buffer) {
        entry.timer = setTimeout(() => answer(entry), COLLECT_WAIT_MS);
        return;
      }
      if (buffer.source.length > LIMITS.sourceLength) {
        set({ notice: { code: 'PAYLOAD_TOO_LARGE', message: `${tooLong().message} It was not collected. Shorten it and submit.` } });
        return;
      }
      entry.reply = {
        requestId: newId(),
        payload: {
          collectionId: entry.collectionId, submissionId: entry.submissionId,
          language: buffer.language, source: buffer.source,
        },
      };
    }
    const waiting = pending.get(entry.reply.requestId);
    if (waiting) {
      transmit(waiting);
      return;
    }
    command('collect.reply', { roomId: state.room.id, roundId: entry.roundId, payload: entry.reply.payload }, {
      requestId: entry.reply.requestId,
      resend: false, // the server repeats its request after a reconnect
      apply: ({ submission }) => {
        recordMine(submission);
        announce('Your code was submitted for the class.');
      },
    }).catch(() => {
      // The server repeats the request while it still wants an answer.
    });
  }

  function answerCollections() {
    for (const entry of collections.values()) answer(entry);
  }

  /* ----------------------------------------------------------------- events */

  const events = {
    'presence.ping': ({ nonce, serverTime }) => {
      if (socket?.readyState === OPEN) socket.send(JSON.stringify({ v: PROTOCOL, type: 'presence.pong', nonce }));
      const offset = serverTime - now();
      if (Math.abs(offset - state.clockOffset) > 500) set({ clockOffset: offset });
    },
    'presence.roster': (roster) => {
      if (!state.room || (state.roster && roster.revision < state.roster.revision)) return;
      set({ roster });
      setConnection({ lastSyncAt: now() });
    },
    'round.changed': ({ session }) => applySession(session),
    'editor.lease': ({ holdsEditor }) => {
      if (!state.self) return;
      set({ self: { ...state.self, holdsEditor } });
      if (holdsEditor) answerCollections();
    },
    'submission.collect': ({ collectionId, submissionId, roundId, deadlineAt }) => {
      const entry = collections.get(collectionId) ?? { collectionId, submissionId, roundId, reply: null, timer: null };
      entry.deadlineAt = deadlineAt;
      collections.set(collectionId, entry);
      noteCollection(collectionId);
      answer(entry);
    },
    'submission.status': (status) => {
      if (!state.room) return;
      if (status.mine) addSubmitted(status.roundId);
      const finishedEarlier = status.roundId !== state.session?.round.id && status.collection?.status === 'complete'
        && roundStatus.get(status.roundId)?.collection?.status !== 'complete';
      putStatus(status);
      if (finishedEarlier && state.self?.isOwner) reportFinished(status);
    },
    'execution.result': (result) => {
      if (!state.room) return;
      const expected = latestRun.get(result.roundId);
      if (expected && expected !== result.runId) return; // superseded by a newer run
      // The server has stopped waiting, so a program still running for this result is ended.
      for (const job of [...jobs]) if (job.runId === result.runId) drop(job);
      stopRunTimer(result.roundId);
      setRun(result.roundId, { status: 'done', result, stale: state.runs[result.roundId]?.stale ?? false });
    },
    'peers.available': ({ roundId, submissions }) => {
      if (state.room) mergePeers(roundId, submissions.filter((s) => s.roundId === roundId));
    },
    'room.code': (code) => {
      if (state.room) set({ room: { ...state.room, ...code } });
    },
    'room.closed': ({ reason }) => {
      if (reason === 'removed') {
        removedFrom(currentRoomId());
        return;
      }
      if (!state.room) return;
      const text = {
        expired: { code: 'ROOM_EXPIRED', message: 'This room has ended.' },
        replaced: { code: 'ROOM_CLOSED', message: 'You left that room because you joined another one.' },
        left: leaving ? null : { code: 'ROOM_CLOSED', message: 'You left this room in another tab.' },
      };
      forgetRoom({ notice: text[reason] });
    },
  };

  /* ------------------------------------------------------------- difficulty */

  function revisionAfter(base) {
    if (state.session && state.session.revision > base) return Promise.resolve(true);
    return new Promise((resolve) => {
      const waiter = { base };
      const timer = setTimeout(() => waiter.done(false), timings.ackTimeoutMs);
      waiter.done = (value) => {
        clearTimeout(timer);
        revisionWaiters.delete(waiter);
        resolve(value);
      };
      revisionWaiters.add(waiter);
    });
  }

  // One request in flight. Later clicks replace the waiting level, so only the latest one is sent.
  async function drainDifficulty() {
    difficulty.busy = true;
    let result = null;
    let failure = null;
    let retries = 0;
    while (difficulty.waiting && state.session) {
      const level = difficulty.waiting;
      difficulty.waiting = null;
      const base = state.session.revision;
      failure = null;
      try {
        result = await roomCommand('session.setDifficulty', { level }, {
          base: true, apply: ({ session }) => applySession(session),
        });
      } catch (error) {
        if (error.code === 'STALE_REVISION' && retries < 5 && await revisionAfter(base)) {
          retries += 1;
          difficulty.waiting ??= level;
        } else failure = error;
      }
    }
    difficulty.busy = false;
    set({ pendingLevel: null });
    for (const { resolve, reject } of difficulty.callers.splice(0)) {
      if (failure) reject(failure);
      else resolve(result);
    }
  }

  function setDifficulty(level) {
    if (!state.room || !state.session) return Promise.reject(new RoomError('ROOM_NOT_FOUND', 'Join a room first.'));
    return new Promise((resolve, reject) => {
      difficulty.callers.push({ resolve, reject });
      difficulty.waiting = level;
      set({ pendingLevel: level });
      if (!difficulty.busy) drainDifficulty();
    });
  }

  const sessionCommand = (type, payload) => roomCommand(type, payload, {
    base: true, apply: ({ session }) => applySession(session),
  });

  /* ------------------------------------------------------------ adjustments */

  // One at a time: each change needs the revision the one before it left behind.
  const adjustments = [];
  let adjusting = false;

  function sendAdjustment() {
    let next = adjustments.shift();
    while (next && next.roomId !== state.room?.id) {
      next.reject(new RoomError('ROOM_EXPIRED'));
      next = adjustments.shift();
    }
    adjusting = Boolean(next);
    if (!next) return;
    // The queue moves on before the caller hears back, so a change made then is not held up.
    const then = (answer) => (value) => {
      sendAdjustment();
      answer(value);
    };
    sessionCommand('session.adjust', next.change).then(then(next.resolve), then(next.reject));
  }

  function adjust(change) {
    if (!state.room || !state.session) return Promise.reject(new RoomError('ROOM_NOT_FOUND', 'Join a room first.'));
    return new Promise((resolve, reject) => {
      adjustments.push({ roomId: state.room.id, change, resolve, reject });
      if (!adjusting) sendAdjustment();
    });
  }

  function refuseAdjustments(error) {
    for (const { reject } of adjustments.splice(0)) reject(error);
  }

  /* ------------------------------------------------------------------ store */

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    connect() {
      if (wanted) return;
      wanted = true;
      archive.cleanup();
      let saved = rememberedRoomId() ? remembered() : null;
      if (saved?.expiresAt && saved.expiresAt < serverNow()) {
        forgetRoom({ roomId: saved.roomId, notice: { code: 'ROOM_EXPIRED', message: 'This room has ended.' } });
        saved = null;
      }
      set({ restoring: Boolean(saved) && !state.room });
      globalThis.addEventListener?.('online', goOnline);
      globalThis.addEventListener?.('offline', goOffline);
      globalThis.addEventListener?.('pagehide', stopBrowserRuns);
      openSocket();
    },

    close() {
      if (!wanted) return;
      stopBrowserRuns(); // while the report can still be sent
      browserRunner.close();
      wanted = false;
      generation += 1;
      clearTimeout(reconnectTimer);
      detach();
      refuseAdjustments(offlineError());
      for (const requestId of [...pending.keys()]) settle(requestId, null, offlineError());
      for (const entry of collections.values()) clearTimeout(entry.timer);
      for (const roundId of [...runTimers.keys()]) giveUpOnRun(roundId);
      globalThis.removeEventListener?.('online', goOnline);
      globalThis.removeEventListener?.('offline', goOffline);
      globalThis.removeEventListener?.('pagehide', stopBrowserRuns);
      attempt = 0;
      setConnection({ status: 'idle', attempt: 0 });
      set({ restoring: false });
    },

    create({ name, solo, unitId, level }) {
      set({ notice: null });
      const payload = { name: name.trim(), solo: Boolean(solo), ...(unitId ? { unitId } : {}), ...(level ? { level } : {}) };
      return command('room.create', { payload }, { apply: enterRoom });
    },

    join({ name, code }) {
      set({ notice: null });
      const payload = { name: name.trim(), code: code.trim().toUpperCase() };
      return command('room.join', { payload }, { apply: enterRoom });
    },

    async leave() {
      const roomId = state.room?.id;
      if (!roomId) return {};
      let told = false;
      stopBrowserRuns();
      if (ready) {
        leaving = true;
        try {
          await roomCommand('room.leave', {}, { resend: false });
          told = true;
        } catch {
          // Leaving still happens here. A new connection lets the server notice.
        }
        leaving = false;
      }
      // Removed while leaving: the lobby is already there, and the drafts stay as after any removal.
      if (removedRooms.has(roomId)) return {};
      forgetRoom({ roomId });
      if (!told) cycle();
      return {};
    },

    rotateCode: () => roomCommand('room.rotateCode', {}, {
      apply: (code) => { if (state.room) set({ room: { ...state.room, ...code } }); },
    }),

    claimEditor: () => roomCommand('editor.claim', {}, {
      apply: () => {
        if (!state.self) return;
        set({ self: { ...state.self, holdsEditor: true } });
        answerCollections();
      },
    }),

    setDifficulty,
    adjust,

    // One removal at a time. state.removal outlives the dialog that asked, so it can be shown again.
    removeParticipants(participantIds) {
      if (state.removal) {
        return Promise.reject(new RoomError('RATE_LIMITED', 'The last removal is still waiting for its answer. Give it a moment.'));
      }
      const removal = { participantIds: [...participantIds] };
      set({ removal });
      return roomCommand('room.removeParticipants', { participantIds: removal.participantIds }, {
        apply: ({ roster }) => {
          // A repeated answer carries the roster of the first one, which may be old by now.
          const newer = !state.roster || roster.revision > state.roster.revision;
          set({ removal: null, ...(newer ? { roster } : {}) });
        },
      }).finally(() => { if (state.removal === removal) set({ removal: null }); });
    },

    select: (choice) => sessionCommand('session.select', choice),
    next: () => sessionCommand('session.next', {}),
    configure: (settings) => sessionCommand('session.configure', settings),
    publishSet: (packId) => sessionCommand('session.publishSet', { packId, reviewed: true }),
    removeSet: (setId) => sessionCommand('session.removeSet', { setId }),

    submit({ language, source }) {
      if (source.length > LIMITS.sourceLength) return Promise.reject(tooLong());
      const roundId = state.session?.round.id;
      // A repeat after a lost answer keeps its ID, so the room returns the first submission.
      const submissionId = submissionIds.get(roundId) ?? newId();
      submissionIds.set(roundId, submissionId);
      clearActionNotice();
      return roomCommand('submission.submit', { submissionId, language, source }, {
        round: true, apply: ({ submission }) => recordMine(submission),
      });
    },

    forceSubmit: () => roomCommand('owner.forceSubmit', {}, {
      round: true,
      apply: ({ collection }) => {
        const status = roundStatus.get(collection.roundId) ?? emptyStatus(collection.roundId);
        // A status event may already carry something newer than this acknowledgment.
        if (status.collection?.id !== collection.id) putStatus({ ...status, collection });
      },
    }),

    setBrowserLanguages(languages) {
      browserLanguages.clear();
      for (const language of languages) browserLanguages.add(language);
    },

    /** Load a language that runs in this browser ahead of its first run. Never rejects. */
    prepareLanguage(language) {
      if (!browserLanguages.has(language)) return Promise.resolve();
      return Promise.resolve().then(() => browserRunner.prepare(language)).then(() => {}, () => {});
    },

    run({ language, source, stdin }) {
      if (source.length > LIMITS.sourceLength) return Promise.reject(tooLong());
      if (stdin !== undefined && stdin.length > LIMITS.stdinLength) {
        return Promise.reject(new RoomError('PAYLOAD_TOO_LARGE', 'That input is longer than this room accepts.'));
      }
      const roundId = state.session?.round.id;
      if (!roundId) return Promise.reject(new RoomError('ROOM_NOT_FOUND', 'Join a room first.'));
      stopBrowserRuns();
      const runId = newId();
      const before = settled(state.runs[roundId]);
      latestRun.set(roundId, runId);
      stopRunTimer(roundId);
      clearActionNotice();
      const latest = () => latestRun.get(roundId) === runId && Boolean(state.room);
      const restore = () => {
        latestRun.delete(roundId);
        setRun(roundId, before);
      };
      const local = browserLanguages.has(language);
      const job = local
        ? { roomId: state.room.id, roundId, runId, language, source, before, controller: new AbortController() }
        : null;
      setRun(roundId, { status: 'running', result: before.result, stale: false, ...(local ? { preparing: true } : {}) });

      const send = () => roomCommand('execution.run', { runId, language, source, ...(stdin === undefined ? {} : { stdin }) }, {
        round: roundId,
        apply: ({ inputs }) => {
          if (inputs) {
            // A sandbox language never brings inputs. If one does, there is nothing here to run it.
            if (job) runInBrowser(job, inputs);
            return;
          }
          if (job) jobs.delete(job);
          if (latest()) awaitResult(roundId);
        },
      }).catch((error) => {
        if (job) jobs.delete(job);
        if (latest()) restore();
        throw error;
      });
      if (!job) return send();

      // Load first: the server only starts waiting once this browser can run the program.
      jobs.add(job);
      return Promise.resolve().then(() => browserRunner.prepare(language)).then(
        () => {
          if (!latest()) return {};
          if (state.session.round.id !== roundId) { // the question changed while loading
            jobs.delete(job);
            restore();
            return {};
          }
          setRun(roundId, { status: 'running', result: before.result, stale: state.runs[roundId].stale });
          return send();
        },
        () => {
          jobs.delete(job);
          if (!latest()) return {};
          restore();
          throw new RoomError('RUNNER_UNAVAILABLE', `${language} could not start in this browser. Your code is safe.`);
        },
      );
    },

    markEdited() {
      const roundId = state.session?.round.id;
      const run = state.runs[roundId];
      if (run && !run.stale) setRun(roundId, { ...run, stale: true });
    },

    reveal: (attemptId, level) => roomCommand('feedback.reveal', { attemptId, level }, {
      apply: (feedback) => {
        const others = (state.feedback[feedback.attemptId] ?? []).filter((f) => f.level !== feedback.level);
        const ordered = [...others, feedback].sort((a, b) => FEEDBACK_LEVELS.indexOf(a.level) - FEEDBACK_LEVELS.indexOf(b.level));
        set({ feedback: { ...state.feedback, [feedback.attemptId]: ordered } });
      },
    }),

    requestReview: (needed) => roomCommand('review.request', { needed }, {
      round: true,
      apply: (result) => { if (state.self) set({ self: { ...state.self, reviewRequested: result.needed } }); },
    }),

    listPeers: (roundId) => roomCommand('peers.list', {}, {
      round: roundId,
      apply: ({ submissions }) => mergePeers(roundId, submissions),
    }),

    openPeer: (roundId, submissionId) => roomCommand('peers.open', { submissionId }, {
      round: roundId,
      apply: ({ submission }) => {
        const current = state.peers[roundId] ?? { items: [], opened: {} };
        const opened = { ...current.opened, [submission.id]: submission };
        set({ peers: { ...state.peers, [roundId]: { ...current, opened } } });
      },
    }),

    registerBufferProvider(fn) {
      provider = fn;
      queueMicrotask(answerCollections);
      return () => { if (provider === fn) provider = null; };
    },
  };
}
