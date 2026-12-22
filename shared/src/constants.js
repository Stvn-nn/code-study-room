// Frozen product constants. Changing any value here is a contract revision.
export const PROTOCOL_VERSION = 1;

export const COURSES = ['Programming Fundamentals', 'Data Structures', 'Algorithms'];
export const LEVELS = ['Foundation', 'Practice', 'Application', 'Challenge'];
export const LANGUAGES = ['Python', 'Java', 'C++', 'C', 'JavaScript', 'C#'];
// The editor language used only for code tracing answers. It never reaches the sandbox.
export const TRACE_LANGUAGE = 'Plain text';
export const ACTIVITIES = [
  'Implementation', 'Concept practice', 'Code tracing', 'Debugging', 'Challenge', 'Mock exam',
];
export const MODES = ['Practice', 'Exam simulation', 'Targeted review'];
export const SOURCES = ['Mixed', 'Curriculum', 'Custom'];
export const PACK_KINDS = ['Hybrid', 'Preserve', 'Recreate'];
export const PROVENANCE = ['curated', 'preserved', 'corrected', 'generated', 'host-reviewed'];
export const FEEDBACK_LEVELS = ['hint', 'concept', 'repair'];
export const RUN_STATUSES = [
  'passed', 'different', 'compile_error', 'runtime_error', 'timeout', 'output_limit',
  'provider_error', 'completed',
];

export const TIMINGS = Object.freeze({
  heartbeatIntervalMs: 10_000,
  heartbeatTimeoutMs: 25_000,
  // A dropped participant is listed as reconnecting for this long, then leaves the roster.
  reconnectGraceMs: 60_000,
  backoffBaseMs: 500,
  backoffMaxMs: 10_000,
  // A connection must stay live this long before the backoff attempt counter resets.
  backoffResetMs: 10_000,
  ackTimeoutMs: 8_000,
  collectDeadlineMs: 8_000,
  collectRetryAtMs: Object.freeze([2_000, 5_000]),
  roomLifetimeMs: 4 * 60 * 60_000,
  codeLifetimeMs: 4 * 60 * 60_000,
  sweepIntervalMs: 15_000,
});

export const LIMITS = Object.freeze({
  nameLength: 40,
  codeLength: 6,
  // No 0/O, 1/I/L or U, so codes survive being read aloud.
  codeAlphabet: '23456789ABCDEFGHJKMNPQRSTVWXYZ',
  roomParticipants: 40,
  rooms: 200,
  connections: 400,
  connectionsPerParticipant: 5,
  sourceLength: 20_000,
  stdinLength: 4_000,
  messageBytes: 100_000,
  messagesPerMinute: 240,
  joinAttemptsPerMinute: 12,
  runsPerMinute: 12,
  runsPerRoomLifetime: 200,
  outputLength: 16_000,
  materialBytes: 8 * 1024 * 1024,
  materialsPerBatch: 8,
  materialsPerRoom: 50,
  aiRequestsPerRoom: 8,
  promptLength: 5_000,
  restrictionsLength: 900,
  titleLength: 250,
  hintLength: 500,
  setsPerRoom: 60,
  sessionCountMax: 100,
  sessionMinutesMax: 240,
  requestIdMemory: 512,
  // A topic signal is shown to the host only at or above both values, and never as a number.
  signalMinActive: 4,
  signalMinRequests: 3,
});

// Sandbox limits sent with every submission. Memory is in kilobytes, time in seconds.
export const SANDBOX_LIMITS = Object.freeze({
  default: Object.freeze({ cpu: 2, wall: 6, memory: 131_072 }),
  Java: Object.freeze({ cpu: 4, wall: 10, memory: 524_288 }),
  'C#': Object.freeze({ cpu: 4, wall: 10, memory: 524_288 }),
  JavaScript: Object.freeze({ cpu: 3, wall: 8, memory: 262_144 }),
});
