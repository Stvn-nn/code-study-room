// One frozen submission per participant and round, in memory, with peer access rules.
// Every write is synchronous, so the first commit to run is the one that counts.
import { RoomError } from '@codestudy/shared';

const DEFAULT_ROOM_BYTES = 32 * 1024 * 1024;

const meta = ({ source: _source, ...rest }) => ({ ...rest });

export function createSubmissionStore({ now = Date.now, maxRoomBytes = DEFAULT_ROOM_BYTES } = {}) {
  // roomId -> { rounds: Map(roundId -> { byParticipant, unavailable }), ids: Map(submissionId -> submission), bytes }
  const rooms = new Map();

  const roomOf = (roomId) => {
    if (!rooms.has(roomId)) rooms.set(roomId, { rounds: new Map(), ids: new Map(), bytes: 0 });
    return rooms.get(roomId);
  };
  const roundOf = (roomId, roundId) => {
    const room = roomOf(roomId);
    if (!room.rounds.has(roundId)) room.rounds.set(roundId, { byParticipant: new Map(), unavailable: new Set() });
    return room.rounds.get(roundId);
  };
  const peek = (roomId, roundId) => rooms.get(roomId)?.rounds.get(roundId) ?? null;

  function requireOwnSubmission(roomId, roundId, viewerId) {
    const round = peek(roomId, roundId);
    if (!round?.byParticipant.has(viewerId)) throw new RoomError('NOT_SUBMITTED');
    return round;
  }

  return {
    /** Returns { submission, created }. Repeating a submission ID returns the original unchanged. */
    commit({ roomId, roundId, participantId, submissionId, authorName, language, source, origin }) {
      const room = roomOf(roomId);
      const round = roundOf(roomId, roundId);
      const existing = round.byParticipant.get(participantId);
      if (existing) {
        if (existing.id === submissionId) return { submission: meta(existing), created: false };
        throw new RoomError('ALREADY_SUBMITTED');
      }
      // An ID may never point at somebody else's work or at another round.
      if (room.ids.has(submissionId)) throw new RoomError('PAYLOAD_INVALID');
      const bytes = Buffer.byteLength(source);
      if (room.bytes + bytes > maxRoomBytes) {
        throw new RoomError('PAYLOAD_TOO_LARGE', 'This room has stored as much code as it can. Start a new room to continue.');
      }
      const submission = Object.freeze({
        id: submissionId, roundId, participantId, authorName, language, submittedAt: now(), origin, source,
      });
      round.byParticipant.set(participantId, submission);
      round.unavailable.delete(participantId);
      room.ids.set(submissionId, submission);
      room.bytes += bytes;
      return { submission: meta(submission), created: true };
    },

    mine(roomId, roundId, participantId) {
      const found = peek(roomId, roundId)?.byParticipant.get(participantId);
      return found ? meta(found) : null;
    },

    /** Records that nobody answered for these participants. It never removes a submission. */
    markUnavailable(roomId, roundId, participantIds) {
      const round = roundOf(roomId, roundId);
      for (const id of participantIds) if (!round.byParticipant.has(id)) round.unavailable.add(id);
    },
    isUnavailable: (roomId, roundId, participantId) => peek(roomId, roundId)?.unavailable.has(participantId) ?? false,
    submitters: (roomId, roundId) => [...(peek(roomId, roundId)?.byParticipant.keys() ?? [])],

    /** The same person under a new public ID. Order, content and authorship stay as they were. */
    transfer(roomId, fromId, toId) {
      const room = rooms.get(roomId);
      for (const round of room?.rounds.values() ?? []) {
        if (round.unavailable.delete(fromId)) round.unavailable.add(toId);
        const submission = round.byParticipant.get(fromId);
        if (!submission) continue;
        const moved = Object.freeze({ ...submission, participantId: toId });
        round.byParticipant = new Map([...round.byParticipant].map(([id, own]) => (id === fromId ? [toId, moved] : [id, own])));
        room.ids.set(moved.id, moved);
      }
    },

    /** Rounds one participant submitted to, newest submission first. */
    roundsOf(roomId, participantId) {
      const rounds = [...(rooms.get(roomId)?.rounds ?? [])].filter(([, round]) => round.byParticipant.has(participantId));
      return rounds.map(([roundId]) => roundId).reverse();
    },

    list(roomId, roundId, viewerId) {
      return [...requireOwnSubmission(roomId, roundId, viewerId).byParticipant.values()].map(meta);
    },
    open(roomId, roundId, viewerId, submissionId) {
      const round = requireOwnSubmission(roomId, roundId, viewerId);
      const submission = rooms.get(roomId).ids.get(submissionId);
      if (!submission || round.byParticipant.get(submission.participantId) !== submission) throw new RoomError('NOT_FOUND');
      return { ...submission };
    },

    deleteRoom: (roomId) => rooms.delete(roomId),
    size: () => rooms.size,
  };
}
