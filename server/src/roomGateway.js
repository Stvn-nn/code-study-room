// Authoritative room state. Every command runs synchronously from start to finish, so commands for a
// room take effect one at a time in arrival order, and a repeated request always meets a stored reply.
import { randomInt, randomUUID } from 'node:crypto';
import {
  ack, CLOSE_CODES, ERRORS, event, nack, parseClientMessage, RoomError, TRACE_LANGUAGE,
} from '@codestudy/shared';
import { browserResult } from './codeRunner.js';
import { describeRun, judgeChecked, judgeTrace } from './evaluation.js';
import { createRateLimiter } from './rateLimiter.js';
import { cleanName, displayNameFor, rosterView } from './roster.js';
import { createSession, hintsAllowed, reduceSession, viewSession } from './sessionEngine.js';

const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
const IDENTITIES_PER_SEAT = 5;
const RUNS_IN_FLIGHT = 3;
// More than anyone can start while one run is still open, so an open run is never forgotten.
const RUNS_REMEMBERED = 30;
const ROOMS_PER_SESSION = 10;
const FAILED_JOINS_PER_ADDRESS = 10;
// Per room. A browser older than that is refused as unknown instead of removed.
const REMOVALS_REMEMBERED = 1000;
// A refused or failed attempt never ran, so the same request ID may try again.
const NOT_REMEMBERED = new Set(['RATE_LIMITED', 'INTERNAL']);

const remember = (map, id, value, limit) => {
  map.set(id, value);
  while (map.size > limit) map.delete(map.keys().next().value);
};

export function createRoomGateway({
  content, runner, browserLanguages = [], feedback, submissions, materials, timings, limits, now = Date.now, logger, publicOrigin = null,
}) {
  const rooms = new Map();
  const codes = new Map(); // code -> roomId
  const ended = new Map(); // room IDs and codes of ended rooms, so late visitors get a clear answer
  const connections = new Set();
  const sessionReplies = new Map(); // session -> Map(requestId -> { roomId, membership } | { error })
  const messageLimit = createRateLimiter({ perMinute: limits.messagesPerMinute, now });
  const joinLimit = createRateLimiter({ perMinute: limits.joinAttemptsPerMinute, now });
  const failedJoinLimit = createRateLimiter({ perMinute: limits.joinAttemptsPerMinute * FAILED_JOINS_PER_ADDRESS, now });
  const runLimit = createRateLimiter({ perMinute: limits.runsPerMinute, now });
  let closed = false;

  /* ---------------------------------------------------------------- sending */

  function send(connection, message) {
    const { ws } = connection;
    if (ws.readyState !== 1) return false;
    // A reader that stopped reading must not hold unlimited messages in memory.
    if (ws.bufferedAmount > MAX_BUFFERED_BYTES) { ws.terminate(); return false; }
    ws.send(JSON.stringify(message));
    return true;
  }
  const tell = (participant, type, payload) => { for (const c of participant.connections) send(c, event(type, payload)); };
  const everyone = (room) => [...room.participants.values()];
  const listed = (room) => everyone(room).filter((p) => p.listed);
  const active = (room) => everyone(room).filter((p) => p.connections.size);

  /* ------------------------------------------------------------------ views */

  const joinUrl = (room) => (room.solo ? `${room.origin}/` : `${room.origin}/?join=${room.code}`);
  const codeView = (room) => ({ code: room.code, codeExpiresAt: room.codeExpiresAt, joinUrl: joinUrl(room) });

  /** Units a participant asked to review or has not solved yet. Never sent to anyone. */
  const needsOf = (room, participant) => new Set([...participant.reviewUnits, ...feedback.openUnits(room.id, participant.id)]);
  function needs(room) {
    const totals = new Map();
    for (const p of active(room)) for (const unitId of needsOf(room, p)) totals.set(unitId, (totals.get(unitId) ?? 0) + 1);
    return totals;
  }
  const reviewSuggested = (room) => active(room).length >= limits.signalMinActive
    && (needs(room).get(room.session.unitId) ?? 0) >= limits.signalMinRequests;

  const sessionFor = (room, participant) => viewSession(room.session, {
    content, host: participant.isOwner ? { reviewSuggested: reviewSuggested(room) } : null,
  });
  const roster = (room) => rosterView(room.rosterRevision, everyone(room));

  function stateOf(room, round, participant) {
    if (submissions.mine(room.id, round.id, participant.id)) return 'submitted';
    const entry = room.collections.get(round.id)?.entries.get(participant.id);
    if (entry?.state === 'pending') return 'pending';
    return submissions.isUnavailable(room.id, round.id, participant.id) ? 'unavailable' : 'pending';
  }
  const collectionView = (c) => (c ? { id: c.id, roundId: c.roundId, startedAt: c.startedAt, deadlineAt: c.deadlineAt, status: c.status } : null);
  function statusFor(room, round, viewer) {
    const collection = room.collections.get(round.id);
    const shown = everyone(room).filter((p) => p.listed || collection?.entries.has(p.id) || submissions.mine(room.id, round.id, p.id));
    return {
      roundId: round.id, mine: submissions.mine(room.id, round.id, viewer.id), collection: collectionView(collection),
      participants: shown.map((p) => ({ participantId: p.id, displayName: p.displayName, state: stateOf(room, round, p) })),
    };
  }
  function snapshot(connection) {
    const { room, participant } = connection;
    const rounds = submissions.roundsOf(room.id, participant.id).map((id) => room.rounds.get(id)).sort((a, b) => b.number - a.number);
    return {
      room: { id: room.id, solo: room.solo, ...codeView(room), expiresAt: room.expiresAt },
      self: {
        participantId: participant.id, name: participant.name, isOwner: participant.isOwner,
        holdsEditor: participant.editor === connection, reviewRequested: participant.reviewUnits.has(room.session.unitId),
      },
      session: sessionFor(room, participant), roster: roster(room),
      submission: statusFor(room, room.session.round, participant),
      submittedRounds: rounds.map((r) => ({ roundId: r.id, title: r.title, level: r.level })),
      serverTime: now(),
    };
  }

  /* ------------------------------------------------------------- broadcasts */

  const sendStatus = (room, round) => { for (const p of active(room)) tell(p, 'submission.status', statusFor(room, round, p)); };
  const sendSession = (room) => { for (const p of active(room)) tell(p, 'round.changed', { session: sessionFor(room, p) }); };
  function rosterChanged(room, { counted = false } = {}) {
    if (!counted) room.rosterRevision += 1;
    const view = roster(room);
    for (const p of active(room)) tell(p, 'presence.roster', view);
    sendStatus(room, room.session.round);
    refreshSignal(room);
  }
  /** Tell the host only when the yes-or-no signal flips. The count behind it is never sent. */
  function refreshSignal(room) {
    const suggested = reviewSuggested(room);
    if (suggested === room.signal) return;
    room.signal = suggested;
    const owner = everyone(room).find((p) => p.isOwner);
    tell(owner, 'round.changed', { session: sessionFor(room, owner) });
  }

  /* --------------------------------------------------- rooms and identities */

  function issueCode(room) {
    if (room.code) codes.delete(room.code);
    let code;
    do {
      code = Array.from({ length: limits.codeLength }, () => limits.codeAlphabet[randomInt(limits.codeAlphabet.length)]).join('');
    } while (codes.has(code) || ended.has(code));
    room.code = code;
    room.codeExpiresAt = Math.min(room.expiresAt, now() + timings.codeLifetimeMs);
    codes.set(code, room.id);
  }

  /** Names in use by anyone else, and names on work whose author was removed. */
  const takenNames = (room, self = null) => [...room.authors, ...everyone(room).filter((p) => p !== self).map((p) => p.displayName)];

  function addParticipant(room, session, name, isOwner) {
    room.removed.delete(session);
    room.memberships += 1;
    const participant = {
      id: randomUUID(), membership: room.memberships, session, name, displayName: displayNameFor(name, takenNames(room)),
      isOwner, listed: true, left: false, connections: new Set(), editor: null, graceTimer: null,
      replies: new Map(), runs: new Map(), runCount: 0, reviewUnits: new Set(),
    };
    room.participants.set(participant.id, participant);
    room.bySession.set(session, participant);
    return participant;
  }

  /**
   * Leaving ends a membership, so whoever joins again gets a new public ID and a host command that was
   * meant for the old one cannot reach them. It is still the same person, so their work comes along.
   */
  function renewId(room, participant) {
    const old = participant.id;
    participant.id = randomUUID();
    room.participants.delete(old);
    room.participants.set(participant.id, participant);
    for (const { entries } of room.collections.values()) {
      if (entries.has(old)) entries.set(participant.id, entries.get(old));
      entries.delete(old);
    }
    submissions.transfer(room.id, old, participant.id);
    feedback.transfer(room.id, old, participant.id);
  }

  /** Take every connection from a participant at once. Returns them, so they can be told afterwards. */
  function release(participant) {
    const tabs = [...participant.connections];
    for (const tab of tabs) {
      tab.room = null;
      tab.participant = null;
    }
    participant.connections.clear();
    participant.editor = null;
    clearTimeout(participant.graceTimer);
    forgetBrowserRuns(participant);
    return tabs;
  }

  function closeRoom(room, reason, except = null) {
    if (!rooms.delete(room.id)) return;
    codes.delete(room.code);
    remember(ended, room.id, true, 2000);
    if (room.code) remember(ended, room.code, true, 2000);
    for (const collection of room.collections.values()) collection.timers.forEach(clearTimeout);
    for (const participant of everyone(room)) {
      for (const run of participant.runs.values()) run.abort?.abort();
      for (const tab of release(participant)) if (tab !== except) send(tab, event('room.closed', { reason }));
    }
    submissions.deleteRoom(room.id);
    feedback.deleteRoom(room.id);
    materials.deleteRoom(room.id);
  }

  /* ------------------------------------------------- connections and leases */

  function giveEditor(participant, connection, { quiet = false } = {}) {
    const previous = participant.editor;
    if (previous === connection) return;
    participant.editor = connection;
    if (previous && participant.connections.has(previous)) send(previous, event('editor.lease', { holdsEditor: false }));
    if (connection && !quiet) send(connection, event('editor.lease', { holdsEditor: true }));
  }

  function detach(connection) {
    const { room, participant } = connection;
    connection.room = null;
    connection.participant = null;
    if (!participant?.connections.delete(connection)) return;
    if (participant.editor === connection) {
      participant.editor = null;
      const next = [...participant.connections].at(-1) ?? null;
      if (next) { giveEditor(participant, next); askPending(room, participant); }
    }
    if (participant.connections.size || !participant.listed) return;
    participant.graceTimer = setTimeout(() => {
      participant.listed = false;
      if (rooms.has(room.id)) rosterChanged(room);
    }, timings.reconnectGraceMs);
    rosterChanged(room);
  }

  /** Bind a connection to a participant. Returns whether the roster changed. */
  function attach(connection, room, participant) {
    if (connection.participant === participant) return false;
    if (connection.room) detach(connection);
    if (participant.connections.size >= limits.connectionsPerParticipant) {
      // Drop the tab that has been silent longest, and never the one being edited in.
      const [oldest] = [...participant.connections].filter((c) => c !== participant.editor).sort((a, b) => a.lastSeen - b.lastSeen);
      const replaced = oldest ?? participant.editor;
      send(replaced, event('room.closed', { reason: 'replaced' }));
      participant.connections.delete(replaced);
      if (participant.editor === replaced) participant.editor = null;
      replaced.room = null;
      replaced.participant = null;
    }
    if (participant.left && !participant.isOwner) renewId(room, participant);
    const changed = !participant.listed || participant.connections.size === 0;
    clearTimeout(participant.graceTimer);
    participant.graceTimer = null;
    participant.listed = true;
    participant.left = false;
    participant.connections.add(connection);
    connection.room = room;
    connection.participant = participant;
    // A holder that missed a heartbeat is probably a dropped connection the server has not closed yet.
    const silent = participant.editor && now() - participant.editor.lastSeen > timings.heartbeatIntervalMs * 1.5;
    if (!participant.editor || silent) giveEditor(participant, connection, { quiet: true });
    return changed;
  }

  /** What a connection needs after its snapshot: open requests and results it may have missed. */
  function catchUp(connection) {
    const { room, participant } = connection;
    if (participant.editor === connection) askPending(room, participant);
    for (const run of participant.runs.values()) if (run.result && !run.delivered) deliverRun(participant, run);
  }

  function entered(connection, changed) {
    const { room } = connection;
    // Counted before the snapshot, so one revision always means one list.
    if (changed) room.rosterRevision += 1;
    return {
      result: { snapshot: snapshot(connection) },
      after: () => { if (changed) rosterChanged(room, { counted: true }); catchUp(connection); },
    };
  }

  /* ---------------------------------------------------- entering and leaving */

  function createRoom(connection, { name, solo, unitId, level }) {
    const own = [...rooms.values()].filter((r) => r.owner.session === connection.session);
    if (solo) {
      // A forgotten solo room cannot be reached again, so it makes way for the new one.
      for (const old of own.filter((r) => r.solo && !r.owner.connections.size)) closeRoom(old, 'expired');
    }
    if (rooms.size >= limits.rooms || own.filter((r) => rooms.has(r.id)).length >= ROOMS_PER_SESSION) {
      throw new RoomError('RATE_LIMITED', 'Every room is in use right now. Try again in a few minutes.');
    }
    const time = now();
    const session = createSession({ unitId, level }, engineContext(null));
    const room = {
      id: randomUUID(), solo, origin: publicOrigin ?? connection.origin, code: '', codeExpiresAt: time + timings.roomLifetimeMs,
      expiresAt: time + timings.roomLifetimeMs, session, rounds: new Map([[session.round.id, session.round]]),
      participants: new Map(), bySession: new Map(), rosterRevision: 0, collections: new Map(), signal: false, owner: null,
      memberships: 0, removed: new Map(), authors: new Set(),
    };
    room.owner = addParticipant(room, connection.session, name, true);
    rooms.set(room.id, room);
    if (!solo) issueCode(room);
    attach(connection, room, room.owner);
    return room;
  }

  function findByCode(connection, input) {
    const code = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
    const room = rooms.get(codes.get(code));
    if (room && room.codeExpiresAt > now() && room.expiresAt > now()) return room;
    if (!failedJoinLimit.take(connection.address)) throw new RoomError('RATE_LIMITED');
    throw new RoomError(!room && ended.has(code) ? 'ROOM_EXPIRED' : 'ROOM_NOT_FOUND');
  }

  function join(connection, room, name) {
    let participant = room.bySession.get(connection.session);
    const seats = listed(room).length;
    if (!participant?.listed && !participant?.isOwner && (seats >= limits.roomParticipants
      || (!participant && room.participants.size >= limits.roomParticipants * IDENTITIES_PER_SEAT))) throw new RoomError('ROOM_FULL');
    let renamed = false;
    if (!participant) participant = addParticipant(room, connection.session, name, false);
    else if (participant.name !== name) {
      Object.assign(participant, { name, displayName: displayNameFor(name, takenNames(room, participant)) });
      renamed = true;
    }
    return attach(connection, room, participant) || renamed;
  }

  /** room.create and room.join have no participant yet, so their replies are remembered per session. */
  function enter(connection, { type, requestId, payload }) {
    if (!sessionReplies.has(connection.session)) sessionReplies.set(connection.session, new Map());
    const replies = sessionReplies.get(connection.session);
    const earlier = replies.get(requestId);
    if (earlier?.error) throw earlier.error;
    if (earlier) {
      // The first reply may have been lost with its connection, so this one gets the same room.
      const room = rooms.get(earlier.roomId);
      if (!room) throw new RoomError('ROOM_EXPIRED');
      const participant = room.bySession.get(connection.session);
      // It asked for a membership that the host has ended. Only a new request can start another one.
      if (participant?.membership !== earlier.membership) throw new RoomError('REMOVED');
      return entered(connection, attach(connection, room, participant));
    }
    if (!joinLimit.take(connection.session)) throw new RoomError('RATE_LIMITED');
    try {
      const name = cleanName(payload.name);
      if (!name) throw new RoomError('PAYLOAD_INVALID', 'Enter a name others can read.');
      let changed = true;
      if (type === 'room.create') createRoom(connection, { ...payload, name });
      else changed = join(connection, findByCode(connection, payload.code), name);
      remember(replies, requestId, { roomId: connection.room.id, membership: connection.participant.membership }, limits.requestIdMemory);
      return entered(connection, changed);
    } catch (error) {
      if (error instanceof RoomError && !NOT_REMEMBERED.has(error.code)) remember(replies, requestId, { error }, limits.requestIdMemory);
      throw error;
    }
  }

  function resume(connection, roomId) {
    const room = rooms.get(roomId);
    if (!room || room.expiresAt <= now()) throw new RoomError('ROOM_EXPIRED');
    const participant = room.bySession.get(connection.session);
    if (!participant || participant.left) throw new RoomError(room.removed.has(connection.session) ? 'REMOVED' : 'UNAUTHENTICATED');
    if (!participant.listed && !participant.isOwner && listed(room).length >= limits.roomParticipants) throw new RoomError('ROOM_FULL');
    return entered(connection, attach(connection, room, participant));
  }

  function leave({ room, participant, connection }) {
    return {
      result: {},
      after: () => {
        // Nobody can return to a solo room, so its code and history go at once.
        if (room.solo) { closeRoom(room, 'left', connection); return; }
        participant.left = true;
        participant.listed = false;
        for (const tab of release(participant)) if (tab !== connection) send(tab, event('room.closed', { reason: 'left' }));
        rosterChanged(room);
      },
    };
  }

  /** End a membership together with every way back to it. Returns the connections it had. */
  function revoke(room, participant) {
    room.participants.delete(participant.id);
    room.bySession.delete(participant.session);
    remember(room.removed, participant.session, true, REMOVALS_REMEMBERED);
    // Submitted work stays, so nobody else may go by the name on it.
    for (const roundId of submissions.roundsOf(room.id, participant.id)) room.authors.add(submissions.mine(room.id, roundId, participant.id).authorName);
    for (const { entries } of room.collections.values()) entries.delete(participant.id);
    for (const run of participant.runs.values()) run.abort?.abort();
    return release(participant);
  }

  function removeParticipants({ room, message: { payload } }) {
    if (room.solo) throw new RoomError('NOT_FOUND', 'Nobody else is in a solo session.');
    const ids = [...new Set(payload.participantIds)];
    if (ids.includes(room.owner.id)) throw new RoomError('PAYLOAD_INVALID', 'The host cannot be removed.');
    // Someone whose connection timed out can still come back, so that way back can be taken too.
    const targets = ids.map((id) => room.participants.get(id)).filter((p) => p && !p.left);
    const removed = targets.map((p) => p.id);
    const tabs = targets.flatMap((p) => revoke(room, p));
    const finished = [...room.collections.values()].filter(isAnswered);
    finished.forEach((collection) => endCollection(room, collection));
    // Counted before the reply, so one revision always means one list.
    if (removed.length) room.rosterRevision += 1;
    return {
      result: { removed, unavailable: ids.filter((id) => !removed.includes(id)), roster: roster(room) },
      after: () => {
        if (!removed.length) return;
        for (const tab of tabs) {
          send(tab, event('room.closed', { reason: 'removed' }));
          tab.ws.close(CLOSE_CODES.removed, 'Removed from the room');
        }
        rosterChanged(room, { counted: true });
        for (const { roundId } of finished) if (roundId !== room.session.round.id) sendStatus(room, room.rounds.get(roundId));
      },
    };
  }

  /* ---------------------------------------------------------------- session */

  const engineContext = (room) => ({
    content, now: now(), newId: randomUUID, random: () => randomInt(2 ** 32) / 2 ** 32, needs: room ? needs(room) : new Map(),
  });

  function changeSession({ room, participant, message }) {
    let payload = message.payload;
    if (message.type === 'session.publishSet') {

      // Copies approved text only. Later edits or deletions of the private pack do not reach it.
      payload = { set: { ...materials.approvedSet(room.id, payload.packId), id: randomUUID() } };
    }
    const before = room.session;
    const next = reduceSession(before, { type: message.type, payload }, engineContext(room));
    const newRound = next.round !== before.round;
    room.session = next;
    if (newRound) room.rounds.set(next.round.id, next.round);
    if (next !== before) room.signal = reviewSuggested(room);
    return {
      result: { session: sessionFor(room, participant) },
      after: () => {
        if (next === before) return;
        // A running collection keeps its own round. Everyone sees the new question at once.
        sendSession(room);
        if (newRound) sendStatus(room, next.round);
      },
    };
  }

  /* ------------------------------------------------------------ submissions */

  const requireEditor = ({ participant, connection }) => {
    if (participant.editor !== connection) throw new RoomError('EDITOR_ELSEWHERE');
  };
  function requireLanguage(round, language) {
    const allowed = round.task.kind === 'trace' ? language === TRACE_LANGUAGE : Object.hasOwn(round.exercise.public.languages, language);
    if (!allowed) throw new RoomError('LANGUAGE_UNAVAILABLE');
  }

  function commit(context, origin) {
    const { room, participant, round, message: { payload } } = context;
    const { submission, created } = submissions.commit({
      roomId: room.id, roundId: round.id, participantId: participant.id, submissionId: payload.submissionId,
      authorName: participant.displayName, language: payload.language, source: payload.source, origin,
    });
    return {
      result: { submission },
      after: () => {
        if (!created) return;
        const collection = room.collections.get(round.id);
        const entry = collection?.entries.get(participant.id);
        if (entry?.state === 'pending') entry.state = 'submitted';
        if (collection && isAnswered(collection)) finishCollection(room, collection);
        else sendStatus(room, round);
        // The author of a submission may have been removed since.
        for (const viewer of submissions.submitters(room.id, round.id).map((id) => room.participants.get(id)).filter(Boolean)) {
          tell(viewer, 'peers.available', { roundId: round.id, submissions: submissions.list(room.id, round.id, viewer.id) });
        }
      },
    };
  }

  function submit(context) {
    const { room, participant, round, message: { payload } } = context;
    requireEditor(context);
    requireLanguage(round, payload.language);
    const late = round !== room.session.round || submissions.isUnavailable(room.id, round.id, participant.id);
    return commit(context, late ? 'late' : 'individual');
  }

  function ask(room, participant, collection) {
    const entry = collection.entries.get(participant.id);
    if (collection.status !== 'collecting' || entry?.state !== 'pending' || !participant.editor) return;
    const sent = send(participant.editor, event('submission.collect', {
      collectionId: collection.id, submissionId: entry.submissionId, roundId: collection.roundId,
      deadlineAt: collection.deadlineAt, attempt: entry.attempts + 1,
    }));
    if (sent) entry.attempts += 1;
  }
  const askPending = (room, participant) => { for (const c of room.collections.values()) ask(room, participant, c); };

  /** Still open, although nobody is waited for any longer. */
  const isAnswered = ({ status, entries }) => status === 'collecting' && ![...entries.values()].some((e) => e.state === 'pending');

  function endCollection(room, collection) {
    collection.status = 'complete';
    collection.timers.forEach(clearTimeout);
    const missing = [...collection.entries].filter(([, entry]) => entry.state === 'pending');
    for (const [, entry] of missing) entry.state = 'unavailable';
    submissions.markUnavailable(room.id, collection.roundId, missing.map(([id]) => id));
  }
  function finishCollection(room, collection) {
    if (collection.status !== 'collecting') return;
    endCollection(room, collection);
    sendStatus(room, room.rounds.get(collection.roundId));
  }

  function forceSubmit({ room, round }) {
    const existing = room.collections.get(round.id);
    if (existing?.status === 'collecting') return { result: { collection: collectionView(existing) } };
    if (round !== room.session.round) throw new RoomError('STALE_ROUND');
    const eligible = listed(room).filter((p) => !submissions.mine(room.id, round.id, p.id));
    // After a collection ends, another one starts only if somebody who can answer is still missing.
    if (existing && !eligible.some((p) => p.connections.size)) return { result: { collection: collectionView(existing) } };
    const startedAt = now();
    const collection = {
      id: randomUUID(), roundId: round.id, startedAt, deadlineAt: startedAt + timings.collectDeadlineMs, status: 'collecting', timers: [],
      entries: new Map(eligible.map((p) => [p.id, { submissionId: randomUUID(), state: 'pending', attempts: 0 }])),
    };
    room.collections.set(round.id, collection);
    const askAll = () => { for (const id of collection.entries.keys()) ask(room, room.participants.get(id), collection); };
    if (eligible.length) {
      collection.timers = [
        ...timings.collectRetryAtMs.map((at) => setTimeout(askAll, at)),
        setTimeout(() => finishCollection(room, collection), timings.collectDeadlineMs),
      ];
    } else finishCollection(room, collection);
    return {
      result: { collection: collectionView(collection) },
      after: () => { askAll(); sendStatus(room, round); },
    };
  }

  function collectReply(context) {
    const { room, participant, round, message: { payload } } = context;
    const collection = room.collections.get(round.id);
    const entry = collection?.id === payload.collectionId ? collection.entries.get(participant.id) : null;
    if (!entry || entry.submissionId !== payload.submissionId) {
      // A reply to an earlier collection of the same round is late, not invalid.
      if (collection) throw new RoomError('COLLECTION_CLOSED');
      throw new RoomError('NOT_FOUND');
    }
    requireEditor(context);
    const mine = submissions.mine(room.id, round.id, participant.id);
    if (collection.status !== 'collecting' && !mine) throw new RoomError('COLLECTION_CLOSED');
    requireLanguage(round, payload.language);
    return commit(context, 'collected');
  }

  /* -------------------------------------------------------------- execution */

  function deliverRun(participant, run) {
    let delivered = false;
    for (const c of participant.connections) delivered = send(c, event('execution.result', run.result)) || delivered;
    run.delivered = delivered;
  }

  /** The acknowledgment of a run. It carries inputs only while the learner's own browser still has to report. */
  const accepted = (run) => ({ runId: run.id, status: 'queued', ...(run.browser ? { inputs: run.browser.inputs } : {}) });

  /** Nobody is left to report these, so they must not wait for their time limit. */
  function forgetBrowserRuns(participant) {
    for (const [id, { browser }] of participant.runs) {
      if (!browser) continue;
      clearTimeout(browser.timer);
      participant.runs.delete(id);
    }
  }

  function finishRun(room, participant, run, round, judged) {
    // Nobody is waiting for this result once the room has ended or its member was removed.
    if (!rooms.has(room.id) || room.participants.get(participant.id) !== participant) return;
    clearTimeout(run.browser?.timer);
    run.browser = null;
    const { attemptId, nextFeedback } = feedback.record({
      roomId: room.id, participantId: participant.id, round, kind: run.kind, status: judged.status, observed: judged.observed,
    });
    run.abort = null;
    run.result = {
      runId: run.id, roundId: round.id, attemptId, kind: run.kind, status: judged.status, message: judged.message,
      evidence: judged.evidence, nextFeedback, finishedAt: now(),
    };
    deliverRun(participant, run);
    refreshSignal(room);
  }

  function run(context) {
    const { room, participant, round, message: { payload } } = context;
    const { runId, language, source, stdin } = payload;
    requireEditor(context);
    const known = participant.runs.get(runId);
    if (known) return { result: accepted(known), after: () => { if (known.result) deliverRun(participant, known); } };
    if (round !== room.session.round) throw new RoomError('STALE_ROUND');
    requireLanguage(round, language);
    const trace = round.task.kind === 'trace';
    if (trace && stdin !== undefined) throw new RoomError('PAYLOAD_INVALID');
    if (!trace) {
      if (!runner.configured && !browserLanguages.length) throw new RoomError('RUNNER_UNAVAILABLE');
      if (round.exercise.public.languages[language].status === 'unavailable') throw new RoomError('LANGUAGE_UNAVAILABLE');
    }
    if (participant.runCount >= limits.runsPerRoomLifetime) {
      throw new RoomError('RATE_LIMITED', 'You have used every run for this room. You can still edit and submit your code.');
    }
    if ([...participant.runs.values()].filter((r) => !r.result).length >= RUNS_IN_FLIGHT || !runLimit.take(`${room.id} ${participant.session}`)) throw new RoomError('RATE_LIMITED');

    const checked = round.exercise.checks === 'verified' && stdin === undefined;
    const entry = {
      id: runId, kind: trace ? 'trace' : checked ? 'checked' : stdin === undefined ? 'unchecked' : 'custom',
      result: null, delivered: false, abort: new AbortController(), browser: null,
    };
    const judge = (result) => (checked ? judgeChecked(round.exercise, language, result) : describeRun(language, result));
    const inputs = checked ? round.exercise.cases.map((c) => c.input) : [stdin ?? ''];
    let work = null;
    if (!trace && browserLanguages.includes(language)) {
      const finish = (outcome) => {
        const judged = judge(browserResult(language, source, outcome));
        return () => finishRun(room, participant, entry, round, judged);
      };
      const expire = () => {
        try { finish({ status: 'unavailable' })(); } catch (error) { logger.error('run.finish', error); }
      };
      entry.browser = { inputs, round, finish, timer: setTimeout(expire, timings.browserJobMs) };
      // Throws at once when the queue is full, before anything is counted.
    } else if (!trace) work = runner.run({ language, source, inputs, signal: entry.abort.signal });
    participant.runCount += 1;
    remember(participant.runs, runId, entry, RUNS_REMEMBERED);
    return {
      result: accepted(entry),
      after: () => {
        if (trace) finishRun(room, participant, entry, round, judgeTrace(round, source));
        else work?.then((result) => finishRun(room, participant, entry, round, judge(result))).catch((error) => logger.error('run.finish', error));
      },
    };
  }

  /** Raw facts from the browser that ran a program. What they mean is decided here, and only once. */
  function report({ participant, round, message: { payload: { runId, outcome } } }) {
    const known = participant.runs.get(runId);
    if (known?.result) return { result: {} };
    if (known?.browser?.round !== round) throw new RoomError('NOT_FOUND');
    if (outcome.status === 'ok' && outcome.cases.length !== known.browser.inputs.length) throw new RoomError('PAYLOAD_INVALID');
    return { result: {}, after: known.browser.finish(outcome) };
  }

  /* --------------------------------------------------------------- commands */

  const HANDLERS = {
    'room.leave': leave,
    'room.removeParticipants': removeParticipants,
    'room.rotateCode': ({ room, connection }) => {
      if (room.solo) throw new RoomError('NOT_FOUND', 'A solo session has no code.');
      issueCode(room);
      const view = codeView(room);
      return {
        result: view,
        after: () => { for (const p of active(room)) for (const c of p.connections) if (c !== connection) send(c, event('room.code', view)); },
      };
    },
    'editor.claim': ({ room, participant, connection }) => {
      giveEditor(participant, connection, { quiet: true });
      return { result: { holdsEditor: true }, after: () => askPending(room, participant) };
    },
    'session.setDifficulty': changeSession,
    'session.select': changeSession,
    'session.next': changeSession,
    'session.configure': changeSession,
    'session.adjust': changeSession,
    'session.publishSet': changeSession,
    'session.removeSet': changeSession,
    'submission.submit': submit,
    'collect.reply': collectReply,
    'owner.forceSubmit': forceSubmit,
    'execution.run': run,
    'execution.report': report,
    'feedback.reveal': ({ room, participant, message: { payload } }) => ({
      result: feedback.reveal({ roomId: room.id, participantId: participant.id, ...payload, allowed: hintsAllowed(room.session) }),
    }),
    'review.request': ({ room, participant, round, message: { payload } }) => {
      if (round !== room.session.round) throw new RoomError('STALE_ROUND');
      participant.reviewUnits[payload.needed ? 'add' : 'delete'](round.unitId);
      return { result: { needed: payload.needed }, after: () => refreshSignal(room) };
    },
    'peers.list': ({ room, participant, round }) => ({ result: { submissions: submissions.list(room.id, round.id, participant.id) } }),
    'peers.open': ({ room, participant, round, message: { payload } }) => ({
      result: { submission: submissions.open(room.id, round.id, participant.id, payload.submissionId) },
    }),
  };

  /** Membership, role, round, revision, then the command itself. */
  function runCommand(connection, message, spec) {
    const { room, participant } = connection;
    if (!room || room.id !== message.roomId) {
      if (message.type === 'room.leave') return { result: {} };
      throw new RoomError('UNAUTHENTICATED');
    }
    if (spec.owner && !participant.isOwner) throw new RoomError('FORBIDDEN_ROLE');
    const round = spec.round ? room.rounds.get(message.roundId) : null;
    if (spec.round && !round) throw new RoomError('STALE_ROUND');
    if (spec.base && message.baseRevision !== room.session.revision) {
      send(connection, event('round.changed', { session: sessionFor(room, participant) }));
      throw new RoomError('STALE_REVISION');
    }
    return HANDLERS[message.type]({ room, participant, connection, round, message });
  }

  function dispatch(connection, message, spec) {
    const { requestId, type } = message;
    const participant = spec.room && connection.room?.id === message.roomId ? connection.participant : null;
    const earlier = type === 'room.resume' ? null : participant?.replies.get(requestId);
    if (earlier) {
      // The result of a repeated run request may have been lost together with its first reply.
      const known = type === 'execution.run' ? participant.runs.get(earlier.result?.runId) : null;
      send(connection, known ? ack(requestId, accepted(known)) : earlier);
      if (known?.result) deliverRun(participant, known);
      return;
    }
    let reply;
    let after = null;
    try {
      let outcome;
      if (!spec.room) outcome = enter(connection, message);
      else if (type === 'room.resume') outcome = resume(connection, message.roomId);
      else outcome = runCommand(connection, message, spec);
      after = outcome.after ?? null;
      reply = ack(requestId, outcome.result);
    } catch (error) {
      if (!(error instanceof RoomError)) logger.error('command.error', error, { type });
      reply = nack(requestId, error instanceof RoomError ? error : new RoomError('INTERNAL'));
    }
    if (participant && type !== 'room.resume' && !NOT_REMEMBERED.has(reply.error?.code)) {
      // The inputs of a run stay with the run, because they are given out only until it is finished.
      const { inputs, ...kept } = reply.result ?? {};
      remember(participant.replies, requestId, inputs ? ack(requestId, kept) : reply, limits.requestIdMemory);
    }
    send(connection, reply);
    if (!after) return;
    try { after(); } catch (error) { logger.error('command.after', error, { type }); }
  }

  function receive(connection, data, isBinary) {
    // The server has already ended this connection, so what still arrives on it must not take effect.
    if (connection.ws.readyState !== 1) return;
    const refuse = (requestId, code) => send(connection, nack(requestId, { code, ...ERRORS[code] }));
    const withinLimit = messageLimit.take(connection.session);
    if (!withinLimit) {
      connection.excess += 1;
      if (connection.excess > limits.messagesPerMinute) { connection.ws.close(1008, 'Too many messages'); return; }
    } else connection.excess = Math.max(0, connection.excess - 1);
    if (data.length > limits.messageBytes) { refuse(null, 'PAYLOAD_TOO_LARGE'); return; }
    let value = null;
    if (!isBinary) try { value = JSON.parse(data.toString('utf8')); } catch { value = null; }
    const parsed = parseClientMessage(value);
    if (!parsed.ok) { refuse(parsed.requestId, parsed.code); return; }
    if (!parsed.spec) {
      if (connection.nonces.includes(parsed.message.nonce)) alive(connection);
      return;
    }
    alive(connection);
    if (!withinLimit) { refuse(parsed.message.requestId, 'RATE_LIMITED'); return; }
    dispatch(connection, parsed.message, parsed.spec);
  }

  /* -------------------------------------------------------------- heartbeat */

  function alive(connection) {
    connection.lastSeen = now();
    connection.silence.refresh();
  }

  function accept(ws, { session, origin, address }) {
    const connection = {
      ws, session, origin, address, room: null, participant: null, lastSeen: now(), nonces: [], excess: 0, pulse: null, silence: null,
    };
    connections.add(connection);
    connection.silence = setTimeout(() => ws.terminate(), timings.heartbeatTimeoutMs);
    connection.pulse = setInterval(() => {
      const nonce = randomUUID();
      connection.nonces = [...connection.nonces.slice(-2), nonce];
      send(connection, event('presence.ping', { nonce, serverTime: now() }));
    }, timings.heartbeatIntervalMs);
    ws.on('message', (data, isBinary) => {
      try { receive(connection, data, isBinary); } catch (error) { logger.error('message.error', error); }
    });
    ws.on('error', () => {});
    ws.on('close', () => {
      clearInterval(connection.pulse);
      clearTimeout(connection.silence);
      connections.delete(connection);
      if (!closed) detach(connection);
    });
  }

  function sweep() {
    const time = now();
    for (const room of [...rooms.values()]) if (room.expiresAt <= time) closeRoom(room, 'expired');
    for (const limiter of [messageLimit, joinLimit, failedJoinLimit, runLimit]) limiter.sweep();
    const known = new Set([...connections].map((c) => c.session));
    // Removed ones too, or their old join request would be forgotten and could run again as a new one.
    for (const room of rooms.values()) for (const session of [...room.bySession.keys(), ...room.removed.keys()]) known.add(session);
    for (const session of sessionReplies.keys()) if (!known.has(session)) sessionReplies.delete(session);
  }
  const sweeper = setInterval(sweep, timings.sweepIntervalMs);
  sweeper.unref();

  return {
    accept,
    sweep,
    /** The room and participant for an HTTP request, or null. */
    member(session, roomId) {
      const room = rooms.get(roomId);
      const participant = room?.bySession.get(session);
      return participant && !participant.left && room.expiresAt > now() ? { room, participant } : null;
    },
    hasSession: (session) => [...rooms.values()].some((room) => room.bySession.has(session)),
    counts: () => ({ rooms: rooms.size, connections: connections.size }),
    close() {
      closed = true;
      clearInterval(sweeper);
      for (const room of [...rooms.values()]) closeRoom(room, 'expired');
      for (const connection of connections) {
        clearInterval(connection.pulse);
        clearTimeout(connection.silence);
        connection.ws.close(1001, 'Server stopping');
      }
    },
  };
}
