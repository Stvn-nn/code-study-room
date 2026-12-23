import { z } from 'zod';
import {
  ACTIVITIES, BROWSER_LIMITS, FEEDBACK_LEVELS, LANGUAGES, LEVELS, LIMITS, MODES, PROTOCOL_VERSION, PROVENANCE,
  RUN_STATUSES, SOURCES, TRACE_LANGUAGE,
} from './constants.js';
import { ERRORS } from './errors.js';

const id = z.string().min(1).max(100);
const name = z.string().trim().min(1).max(LIMITS.nameLength);
const revision = z.number().int().min(0);
const timestamp = z.number().int().min(0);
const language = z.enum(LANGUAGES);
const editorLanguage = z.enum([...LANGUAGES, TRACE_LANGUAGE]);
const level = z.enum(LEVELS);
const source = z.string().max(LIMITS.sourceLength);
const empty = z.strictObject({});

/* ------------------------------------------------------------------ commands */

export const SettingsSchema = z.strictObject({
  mode: z.enum(MODES),
  activity: z.enum(ACTIVITIES),
  source: z.enum(SOURCES),
  count: z.number().int().min(1).max(LIMITS.sessionCountMax),
  minutes: z.number().int().min(0).max(LIMITS.sessionMinutesMax),
  shuffle: z.boolean(),
  hints: z.boolean(),
});

// scope: which envelope fields are mandatory. role: who may send it.
const command = (payload, { room = true, round = false, base = false, owner = false } = {}) =>
  Object.freeze({ payload, room, round, base, owner });

/**
 * What a learner's own browser reports after running a program. Raw facts only: the server decides
 * what they mean, so expected outputs and diagnoses never travel to the browser.
 */
export const BrowserOutcomeSchema = z.union([
  z.strictObject({
    status: z.literal('ok'),
    cases: z.array(z.strictObject({
      exit: z.enum(['ok', 'error', 'timeout', 'output_limit']),
      stdout: z.string().max(LIMITS.outputLength), stderr: z.string().max(BROWSER_LIMITS.stderrLength),
    })).min(1).max(20),
  }),
  // The browser could not run programs at all. Never a learning difficulty.
  z.strictObject({ status: z.literal('unavailable') }),
]);

export const COMMANDS = Object.freeze({
  'room.create': command(z.strictObject({
    name, solo: z.boolean(), unitId: id.optional(), level: level.optional(),
  }), { room: false }),
  'room.join': command(z.strictObject({ name, code: z.string().trim().min(1).max(12) }), { room: false }),
  'room.resume': command(empty),
  'room.leave': command(empty),
  'room.rotateCode': command(empty, { owner: true }),
  // Public participant IDs from the roster. A target that is gone comes back as unavailable.
  'room.removeParticipants': command(z.strictObject({
    participantIds: z.array(id).min(1).max(LIMITS.roomParticipants),
  }), { owner: true }),
  'editor.claim': command(empty),
  'session.setDifficulty': command(z.strictObject({ level }), { base: true, owner: true }),
  'session.select': command(z.union([
    z.strictObject({ unitId: id }), z.strictObject({ setId: id }),
  ]), { base: true, owner: true }),
  'session.next': command(empty, { base: true, owner: true }),
  'session.configure': command(SettingsSchema, { base: true, owner: true }),
  // Timer and hints only. Unlike session.configure it never restarts the question count.
  'session.adjust': command(z.strictObject({
    minutes: SettingsSchema.shape.minutes.optional(), hints: z.boolean().optional(),
  }).refine((change) => change.minutes !== undefined || change.hints !== undefined), { base: true, owner: true }),
  'session.publishSet': command(z.strictObject({ packId: id, reviewed: z.literal(true) }), { base: true, owner: true }),
  'session.removeSet': command(z.strictObject({ setId: id }), { base: true, owner: true }),
  'submission.submit': command(z.strictObject({
    submissionId: id, language: editorLanguage, source,
  }), { round: true }),
  'collect.reply': command(z.strictObject({
    collectionId: id, submissionId: id, language: editorLanguage, source,
  }), { round: true }),
  'owner.forceSubmit': command(empty, { round: true, owner: true }),
  'execution.run': command(z.strictObject({
    runId: id, language: editorLanguage, source,
    // Present only for a custom-input run, which is never checked against tests.
    stdin: z.string().max(LIMITS.stdinLength).optional(),
  }), { round: true }),
  'execution.report': command(z.strictObject({ runId: id, outcome: BrowserOutcomeSchema }), { round: true }),
  'feedback.reveal': command(z.strictObject({ attemptId: id, level: z.enum(FEEDBACK_LEVELS) })),
  'review.request': command(z.strictObject({ needed: z.boolean() }), { round: true }),
  'peers.list': command(empty, { round: true }),
  'peers.open': command(z.strictObject({ submissionId: id }), { round: true }),
});

const envelope = z.strictObject({
  v: z.literal(PROTOCOL_VERSION),
  type: z.string().max(40),
  requestId: id,
  roomId: id.optional(),
  roundId: id.optional(),
  baseRevision: revision.optional(),
  payload: z.unknown(),
});

const PongSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION), type: z.literal('presence.pong'), nonce: id,
});

/**
 * Validate a decoded client message.
 * Returns { ok: true, message, spec } or { ok: false, requestId, code }.
 * `spec` is null for presence.pong, which has no request ID and gets no reply.
 */
export function parseClientMessage(value) {
  const requestId = typeof value?.requestId === 'string' ? value.requestId.slice(0, 100) : null;
  const bad = { ok: false, requestId, code: 'PAYLOAD_INVALID' };
  if (value?.type === 'presence.pong') {
    const pong = PongSchema.safeParse(value);
    return pong.success ? { ok: true, message: pong.data, spec: null } : bad;
  }
  const outer = envelope.safeParse(value);
  if (!outer.success || !Object.hasOwn(COMMANDS, outer.data.type)) return bad;
  const spec = COMMANDS[outer.data.type];
  if (spec.room && !outer.data.roomId) return bad;
  if (spec.round && !outer.data.roundId) return bad;
  if (spec.base && outer.data.baseRevision === undefined) return bad;
  const payload = spec.payload.safeParse(outer.data.payload ?? {});
  if (!payload.success) return bad;
  return { ok: true, message: { ...outer.data, payload: payload.data }, spec };
}

/** Build a client command envelope. Omits fields that are undefined. */
export function clientMessage(type, { requestId, roomId, roundId, baseRevision, payload = {} }) {
  const message = { v: PROTOCOL_VERSION, type, requestId, roomId, roundId, baseRevision, payload };
  for (const key of Object.keys(message)) if (message[key] === undefined) delete message[key];
  return message;
}

/* --------------------------------------------------------------------- views */

export const ExampleSchema = z.strictObject({
  input: z.string(), output: z.string(), note: z.string().optional(),
});

export const LanguageSupportSchema = z.strictObject({
  status: z.enum(['supported', 'adapted', 'unavailable']),
  note: z.string().optional(),
});

/** The only exercise shape that may leave the server. Strict: an extra key is a leak. */
export const PublicExerciseSchema = z.strictObject({
  id, version: z.number().int().min(1), unitId: id, unitTitle: z.string(), course: z.string(),
  level, title: z.string(), prompt: z.string(), inputDescription: z.string(),
  outputDescription: z.string(), examples: z.array(ExampleSchema), restrictions: z.array(z.string()),
  provenance: z.enum(PROVENANCE),
  // 'verified' has private tests behind it. 'none' is practice material without automatic checks.
  checks: z.enum(['verified', 'none']),
  languages: z.partialRecord(language, LanguageSupportSchema),
  starters: z.partialRecord(language, z.string()),
});

export const TaskSchema = z.strictObject({
  kind: z.enum(['code', 'trace', 'debug']),
  instructions: z.string(),
  snippet: z.strictObject({ language, source: z.string() }).nullable(),
  input: z.string().nullable(),
});

export const RoundViewSchema = z.strictObject({
  id, number: z.number().int().min(1), startedAt: timestamp,
  exercise: PublicExerciseSchema, task: TaskSchema,
});

export const SessionViewSchema = z.strictObject({
  revision, unitId: id, setId: id.nullable(), level,
  levels: z.array(z.strictObject({ level, status: z.enum(['ready', 'preparing', 'unavailable']) })).length(4),
  position: z.number().int().min(1), count: z.number().int().min(1),
  mode: z.enum(MODES), activity: z.enum(ACTIVITIES), source: z.enum(SOURCES), shuffle: z.boolean(),
  hintsAllowed: z.boolean(), minutes: z.number().int().min(0), timerEndsAt: timestamp.nullable(),
  round: RoundViewSchema,
  // Host only. Absent from every other participant's copy.
  host: z.strictObject({
    sets: z.array(z.strictObject({ id, title: z.string(), checks: z.enum(['verified', 'none']) })),
    reviewSuggested: z.boolean(),
  }).optional(),
});

export const RosterSchema = z.strictObject({
  revision, activeCount: z.number().int().min(0),
  participants: z.array(z.strictObject({
    id, name: z.string(),
    // Equal to name, or name plus " (2)" and so on when names repeat.
    displayName: z.string(),
    isOwner: z.boolean(), connection: z.enum(['active', 'reconnecting']),
  })),
});

export const SubmissionMetaSchema = z.strictObject({
  id, roundId: id, participantId: id, authorName: z.string(), language: editorLanguage,
  submittedAt: timestamp, origin: z.enum(['individual', 'collected', 'late']),
});
export const SubmissionSchema = SubmissionMetaSchema.extend({ source: z.string() });

export const CollectionSchema = z.strictObject({
  id, roundId: id, startedAt: timestamp, deadlineAt: timestamp, status: z.enum(['collecting', 'complete']),
});

export const SubmissionStatusSchema = z.strictObject({
  roundId: id,
  mine: SubmissionMetaSchema.nullable(),
  collection: CollectionSchema.nullable(),
  participants: z.array(z.strictObject({
    participantId: id, displayName: z.string(), state: z.enum(['pending', 'submitted', 'unavailable']),
  })),
});

export const RoomSnapshotSchema = z.strictObject({
  room: z.strictObject({
    id, solo: z.boolean(), code: z.string(), codeExpiresAt: timestamp, expiresAt: timestamp, joinUrl: z.string(),
  }),
  self: z.strictObject({
    participantId: id, name: z.string(), isOwner: z.boolean(), holdsEditor: z.boolean(), reviewRequested: z.boolean(),
  }),
  session: SessionViewSchema, roster: RosterSchema, submission: SubmissionStatusSchema,
  // Rounds this participant submitted to, newest first, so old comparisons stay reachable.
  submittedRounds: z.array(z.strictObject({ roundId: id, title: z.string(), level })),
  serverTime: timestamp,
});

export const RunResultSchema = z.strictObject({
  runId: id, roundId: id, attemptId: id.nullable(),
  kind: z.enum(['checked', 'custom', 'trace', 'unchecked']),
  status: z.enum(RUN_STATUSES),
  message: z.string(),
  evidence: z.strictObject({
    compilerOutput: z.string().optional(), stderr: z.string().optional(), stdout: z.string().optional(),
    line: z.number().int().min(1).optional(),
    cases: z.array(z.strictObject({
      label: z.string(), visibility: z.enum(['example', 'private']), matched: z.boolean(),
      // Only ever present on example cases.
      input: z.string().optional(), expected: z.string().optional(), observed: z.string().optional(),
    })),
  }),
  nextFeedback: z.enum(FEEDBACK_LEVELS).nullable(),
  finishedAt: timestamp,
}).refine(
  (run) => run.evidence.cases.every((c) => c.visibility === 'example'
    || (c.input === undefined && c.expected === undefined && c.observed === undefined)),
  { message: 'Private case data must not be sent.' },
);

export const FeedbackSchema = z.strictObject({
  attemptId: id, level: z.enum(FEEDBACK_LEVELS), text: z.string(),
  invariant: z.string().optional(),
  source: z.strictObject({ label: z.string(), page: z.number().int().min(1).optional() }).optional(),
  // False when the evidence did not point to one likely cause. The text then asks, not asserts.
  confident: z.boolean(),
  next: z.enum(FEEDBACK_LEVELS).nullable(),
});

/* ---------------------------------------------------- acknowledgment results */

const SnapshotResult = z.strictObject({ snapshot: RoomSnapshotSchema });
const SessionResult = z.strictObject({ session: SessionViewSchema });
export const RESULTS = Object.freeze({
  'room.create': SnapshotResult,
  'room.join': SnapshotResult,
  'room.resume': SnapshotResult,
  'room.leave': empty,
  'room.rotateCode': z.strictObject({ code: z.string(), codeExpiresAt: timestamp, joinUrl: z.string() }),
  'room.removeParticipants': z.strictObject({ removed: z.array(id), unavailable: z.array(id), roster: RosterSchema }),
  'editor.claim': z.strictObject({ holdsEditor: z.literal(true) }),
  'session.setDifficulty': SessionResult,
  'session.select': SessionResult,
  'session.next': SessionResult,
  'session.configure': SessionResult,
  'session.adjust': SessionResult,
  'session.publishSet': SessionResult,
  'session.removeSet': SessionResult,
  'submission.submit': z.strictObject({ submission: SubmissionMetaSchema }),
  'collect.reply': z.strictObject({ submission: SubmissionMetaSchema }),
  'owner.forceSubmit': z.strictObject({ collection: CollectionSchema }),
  'execution.run': z.strictObject({
    runId: id, status: z.literal('queued'),
    // Present only when the learner's own browser must run the program, once per input, and report back.
    inputs: z.array(z.string()).min(1).max(20).optional(),
  }),
  'execution.report': empty,
  'feedback.reveal': FeedbackSchema,
  'review.request': z.strictObject({ needed: z.boolean() }),
  'peers.list': z.strictObject({ submissions: z.array(SubmissionMetaSchema) }),
  'peers.open': z.strictObject({ submission: SubmissionSchema }),
});

/* -------------------------------------------------------------- server events */

export const EVENTS = Object.freeze({
  'presence.ping': z.strictObject({ nonce: id, serverTime: timestamp }),
  'presence.roster': RosterSchema,
  'round.changed': SessionResult,
  'editor.lease': z.strictObject({ holdsEditor: z.boolean() }),
  'submission.collect': z.strictObject({
    collectionId: id, submissionId: id, roundId: id, deadlineAt: timestamp, attempt: z.number().int().min(1),
  }),
  'submission.status': SubmissionStatusSchema,
  'execution.result': RunResultSchema,
  'peers.available': z.strictObject({ roundId: id, submissions: z.array(SubmissionMetaSchema) }),
  'room.code': z.strictObject({ code: z.string(), codeExpiresAt: timestamp, joinUrl: z.string() }),
  'room.closed': z.strictObject({ reason: z.enum(['expired', 'left', 'replaced', 'removed']) }),
});

const ErrorSchema = z.strictObject({
  code: z.enum(Object.keys(ERRORS)), message: z.string(), retryable: z.boolean(),
});
const AckSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION), type: z.literal('ack'), requestId: id, result: z.unknown(),
});
const NackSchema = z.strictObject({
  v: z.literal(PROTOCOL_VERSION), type: z.literal('nack'), requestId: id.nullable(), error: ErrorSchema,
});

export const ack = (requestId, result = {}) => ({ v: PROTOCOL_VERSION, type: 'ack', requestId, result });
export const nack = (requestId, error) => ({
  v: PROTOCOL_VERSION, type: 'nack', requestId: requestId ?? null,
  error: { code: error.code, message: error.message, retryable: error.retryable },
});
export const event = (type, payload) => ({ v: PROTOCOL_VERSION, type, payload });

/** Validate a decoded server message. Throws a ZodError when it breaks the contract. */
export function parseServerMessage(value) {
  if (value?.type === 'ack') return AckSchema.parse(value);
  if (value?.type === 'nack') return NackSchema.parse(value);
  const schema = Object.hasOwn(EVENTS, value?.type ?? '') ? EVENTS[value.type] : null;
  if (!schema) throw new Error(`Unknown server event: ${String(value?.type)}`);
  return z.strictObject({
    v: z.literal(PROTOCOL_VERSION), type: z.literal(value.type), payload: schema,
  }).parse(value);
}
