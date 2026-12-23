// Valid sample views for component tests. tests/contract/views.test.js checks each against its schema.
import { buildStarter, LANGUAGES, LEVELS } from '@codestudy/shared';

const T = 1_800_000_000_000;
export const LONG_NAME = 'Maximiliana Alexandrovna Featherstonehaugh';

export function exercise(overrides = {}) {
  const fields = [{ name: 'n', type: 'int' }];
  return {
    id: 'u4.foundation', version: 1, unitId: 'u4', unitTitle: 'Loops', course: 'Programming Fundamentals', level: 'Foundation',
    title: 'Count up', prompt: 'Read n and print the integers from 1 through n, one per line.',
    inputDescription: 'One integer n.', outputDescription: 'n lines.', examples: [{ input: '3\n', output: '1\n2\n3' }],
    restrictions: ['Use a loop'], provenance: 'curated', checks: 'verified',
    languages: Object.fromEntries(LANGUAGES.map((l) => [l, { status: 'supported' }])),
    starters: Object.fromEntries(LANGUAGES.map((l) => [l, buildStarter(l, fields)])), ...overrides,
  };
}
export function round(overrides = {}) {
  return {
    id: 'round-1', number: 1, startedAt: T, exercise: exercise(),
    task: { kind: 'code', instructions: '', snippet: null, input: null }, ...overrides,
  };
}
export function session(overrides = {}) {
  return {
    revision: 1, unitId: 'u4', setId: null, level: 'Foundation', levels: LEVELS.map((level) => ({ level, status: 'ready' })),
    position: 1, count: 10, mode: 'Practice', activity: 'Implementation', source: 'Mixed', shuffle: false,
    hintsAllowed: true, minutes: 0, timerEndsAt: null, round: round(), ...overrides,
  };
}
export const hostSession = (overrides = {}) => session({
  host: { sets: [{ id: 'set-1', title: 'Week 3 review', checks: 'none' }], reviewSuggested: false }, ...overrides,
});
export function roster(overrides = {}) {
  return {
    revision: 3, activeCount: 3,
    participants: [
      { id: 'p1', name: 'Sam', displayName: 'Sam', isOwner: true, connection: 'active' },
      { id: 'p2', name: 'Sam', displayName: 'Sam (2)', isOwner: false, connection: 'active' },
      { id: 'p3', name: LONG_NAME, displayName: LONG_NAME, isOwner: false, connection: 'active' },
      { id: 'p4', name: 'Rui', displayName: 'Rui', isOwner: false, connection: 'reconnecting' },
    ], ...overrides,
  };
}
export const submissionMeta = (overrides = {}) => ({
  id: 'sub-1', roundId: 'round-1', participantId: 'p2', authorName: 'Sam (2)', language: 'Python', submittedAt: T + 60_000, origin: 'individual', ...overrides,
});
export function submissionStatus(overrides = {}) {
  return {
    roundId: 'round-1', mine: null, collection: null,
    participants: [
      { participantId: 'p1', displayName: 'Sam', state: 'pending' }, { participantId: 'p2', displayName: 'Sam (2)', state: 'submitted' },
      { participantId: 'p3', displayName: LONG_NAME, state: 'pending' }, { participantId: 'p4', displayName: 'Rui', state: 'unavailable' },
    ], ...overrides,
  };
}
export function snapshot(overrides = {}) {
  return {
    room: { id: 'room-1', solo: false, code: 'K7M2QX', codeExpiresAt: T + 14_400_000, expiresAt: T + 14_400_000, joinUrl: 'http://localhost:5173/?join=K7M2QX' },
    self: { participantId: 'p1', name: 'Sam', isOwner: true, holdsEditor: true, reviewRequested: false },
    session: hostSession(), roster: roster(), submission: submissionStatus(), submittedRounds: [], serverTime: T, ...overrides,
  };
}
export const passedRun = (overrides = {}) => ({
  runId: 'run-1', roundId: 'round-1', attemptId: 'attempt-1', kind: 'checked', status: 'passed',
  message: 'Your output matches every checked case.',
  evidence: { cases: [{ label: 'Example 1', visibility: 'example', matched: true, input: '3\n', expected: '1\n2\n3', observed: '1\n2\n3' }, { label: 'one value', visibility: 'private', matched: true }] },
  nextFeedback: null, finishedAt: T + 5000, ...overrides,
});
export const differentRun = (overrides = {}) => passedRun({
  status: 'different', message: 'One case produced a different result.', nextFeedback: 'hint',
  evidence: { cases: [{ label: 'Example 1', visibility: 'example', matched: false, input: '3\n', expected: '1\n2\n3', observed: '1\n2' }, { label: 'one value', visibility: 'private', matched: false }] },
  ...overrides,
});
export const compileErrorRun = () => passedRun({
  status: 'compile_error', message: 'The compiler stopped before your program ran.', nextFeedback: 'hint',
  evidence: { cases: [], compilerOutput: "main.cpp:3:5: error: expected ';' before 'return'", line: 3 },
});
export const providerErrorRun = () => passedRun({
  attemptId: null, status: 'provider_error', message: 'Running code is not available right now. Your code is safe.', evidence: { cases: [] },
});
export const feedback = (level = 'hint', overrides = {}) => ({
  attemptId: 'attempt-1', level, text: { hint: 'What is the counter before the first iteration?', concept: 'A range can leave out its end value.', repair: 'Check the end of your range with n equal to 1.' }[level],
  ...(level === 'concept' ? { invariant: 'The loop body runs once for each included value.' } : {}),
  confident: true, next: { hint: 'concept', concept: 'repair', repair: null }[level], ...overrides,
});
export const config = (overrides = {}) => ({
  runner: { configured: true, languages: [...LANGUAGES], browser: [] }, ai: { review: false, generate: false }, uploads: { enabled: true }, loopbackOnly: true, ...overrides,
});
export const catalog = () => ({
  courses: ['Programming Fundamentals', 'Data Structures', 'Algorithms'], levels: [...LEVELS], languages: [...LANGUAGES],
  activities: ['Implementation', 'Concept practice', 'Code tracing', 'Debugging', 'Challenge', 'Mock exam'],
  units: [['u4', 'Programming Fundamentals', 'Loops'], ['u17', 'Data Structures', 'Linked lists'], ['u29', 'Algorithms', 'Binary search']].map(([id, course, title]) => ({
    id, course, title, concept: `${title} concept.`, exercises: LEVELS.map((level) => ({ id: `${id}.${level.toLowerCase()}`, level, title: `${title} ${level}` })),
  })),
});
export const materialItem = (overrides = {}) => ({
  id: 'item-1', materialId: 'mat-1', status: 'needs-review', reasons: ['A Python line may be missing a colon.'], startPage: 1, endPage: 1, method: 'text', plain: false,
  original: '1. Complete this function.\ndef total(values)\n    return 0', working: '1. Complete this function.\ndef total(values)\n    return 0',
  suggestion: { text: '1. Complete this function.\ndef total(values):\n    return 0', reason: 'Adds the missing colon.', origin: 'local' },
  decision: 'pending', excluded: false, restrictions: 'Do not use sum().', unitId: 'u4', level: 'Foundation', language: 'Python', ...overrides,
});
export const material = (overrides = {}) => ({
  id: 'mat-1', name: 'notes.txt', bytes: 120, pages: [{ number: 1, hasImage: false, warning: '' }], items: [materialItem()], ...overrides,
});
/** What the host's browser found in a file, as the reader returns it. */
export const readItem = (overrides = {}) => ({
  text: '1. Print n.', startPage: 1, endPage: 1, method: 'text', notes: [], answers: false, heading: false, broken: false, fix: null, ...overrides,
});
export const reading = (overrides = {}) => ({
  pages: [{ number: 1, text: '1. Print n.', notes: [], image: null }], items: [readItem()], ...overrides,
});
export const pack = (overrides = {}) => ({
  id: 'pack-1', title: 'Loops, custom', unitId: 'u4', kind: 'Hybrid', restrictions: 'Do not use sum().', itemId: 'item-1',
  variants: LEVELS.map((level, i) => ({ level, title: `Question ${i + 1}`, prompt: `Prompt ${i + 1}`, hint: '', provenance: i ? 'curated' : 'corrected', checks: i ? 'verified' : 'none', status: 'ready', note: '' })),
  changeNote: '', languages: ['Python'], publishable: true, ...overrides,
});
