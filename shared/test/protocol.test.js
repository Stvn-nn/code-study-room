import { describe, expect, test } from 'vitest';
import { ack, BROWSER_LIMITS, clientMessage, CLOSE_CODES, COMMANDS, ERRORS, event, EVENTS, LIMITS, nack, parseClientMessage, parseServerMessage, RESULTS, RoomError } from '../src/index.js';
import { differentRun, roster } from '../../tests/fixtures/views.js';

const base = { requestId: 'r1', roomId: 'room', roundId: 'round', baseRevision: 0 };

describe('client messages', () => {
  test('every command has a result contract', () => {
    expect(Object.keys(RESULTS).sort()).toEqual(Object.keys(COMMANDS).sort());
  });
  test('accepts a valid command and trims the name', () => {
    const parsed = parseClientMessage(clientMessage('room.join', { requestId: 'a', payload: { name: ' Ada ', code: 'K7M2QX' } }));
    expect(parsed.ok).toBe(true);
    expect(parsed.message.payload.name).toBe('Ada');
  });
  test.each([
    ['unknown type', clientMessage('room.destroy', base)],
    ['prototype key as type', clientMessage('constructor', base)],
    ['missing room', clientMessage('session.next', { requestId: 'a', baseRevision: 0 })],
    ['missing round', clientMessage('owner.forceSubmit', { requestId: 'a', roomId: 'room' })],
    ['missing revision', clientMessage('session.next', { requestId: 'a', roomId: 'room' })],
    ['extra payload key', clientMessage('session.next', { ...base, payload: { owner: true } })],
    ['unreviewed set', clientMessage('session.publishSet', { ...base, payload: { packId: 'p', reviewed: false } })],
    ['oversized source', clientMessage('submission.submit', { ...base, payload: { submissionId: 's', language: 'C', source: 'x'.repeat(20_001) } })],
    ['wrong version', { ...clientMessage('room.leave', base), v: 2 }],
    ['not an object', null],
  ])('rejects %s', (_, message) => {
    expect(parseClientMessage(message)).toMatchObject({ ok: false, code: 'PAYLOAD_INVALID' });
  });
  test('host-only commands are marked', () => {
    const owner = Object.entries(COMMANDS).filter(([, c]) => c.owner).map(([k]) => k);
    expect(owner).toEqual(expect.arrayContaining(['owner.forceSubmit', 'session.setDifficulty', 'session.publishSet', 'session.adjust', 'room.rotateCode', 'room.removeParticipants']));
    expect(owner).not.toContain('submission.submit');
  });
});

describe('removing participants', () => {
  const ask = (payload) => parseClientMessage(clientMessage('room.removeParticipants', { requestId: 'r', roomId: 'room', payload }));
  test('takes public IDs only, never a role, a name or an empty or endless list', () => {
    expect(ask({ participantIds: ['p2', 'p3'] }).ok).toBe(true);
    for (const payload of [
      {}, { participantIds: [] }, { participantIds: 'p2' }, { participantIds: [''] }, { participantIds: ['p2'], host: true },
      { names: ['Sam'] }, { participantIds: Array.from({ length: LIMITS.roomParticipants + 1 }, (_, i) => `p${i}`) },
    ]) expect(ask(payload)).toMatchObject({ ok: false, code: 'PAYLOAD_INVALID' });
  });
  test('the answer names who was removed and who was not, with the new roster and nothing private', () => {
    const result = RESULTS['room.removeParticipants'];
    const answer = { removed: ['p2'], unavailable: ['p9'], roster: roster() };
    expect(result.parse(answer)).toEqual(answer);
    expect(result.safeParse({ ...answer, sessions: ['secret'] }).success).toBe(false);
  });
  test('the removed person hears only that they were removed', () => {
    expect(parseServerMessage(event('room.closed', { reason: 'removed' })).payload).toEqual({ reason: 'removed' });
    expect(() => parseServerMessage(event('room.closed', { reason: 'removed', by: 'Sam' }))).toThrow();
    expect(CLOSE_CODES.removed).toBeGreaterThanOrEqual(4000);
    expect(new RoomError('REMOVED').retryable).toBe(false);
  });
});

test('an adjustment carries the timer, the hints or both, and nothing that restarts the set', () => {
  const adjust = (payload) => parseClientMessage(clientMessage('session.adjust', { ...base, roundId: undefined, payload })).ok;
  for (const payload of [{ minutes: 0 }, { hints: false }, { minutes: 20, hints: true }]) expect(adjust(payload)).toBe(true);
  for (const payload of [{}, { minutes: -1 }, { minutes: 1.5 }, { minutes: LIMITS.sessionMinutesMax + 1 }, { count: 3, hints: true }]) expect(adjust(payload)).toBe(false);
});

describe('runs in the learner\'s browser', () => {
  const report = (outcome) => parseClientMessage(clientMessage('execution.report', { ...base, baseRevision: undefined, payload: { runId: 'run', outcome } })).ok;
  const one = { exit: 'ok', stdout: '1\n', stderr: '' };
  test('accepts raw facts only', () => {
    expect(report({ status: 'ok', cases: [one, { exit: 'timeout', stdout: '', stderr: '' }] })).toBe(true);
    expect(report({ status: 'unavailable' })).toBe(true);
    // A browser cannot send a verdict, an empty report or more output than a message may hold.
    expect(report({ status: 'ok', cases: [{ ...one, matched: true }] })).toBe(false);
    expect(report({ status: 'passed' })).toBe(false);
    expect(report({ status: 'ok', cases: [] })).toBe(false);
    expect(report({ status: 'ok', cases: [{ ...one, stdout: 'x'.repeat(LIMITS.outputLength + 1) }] })).toBe(false);
    expect(BROWSER_LIMITS.reportBytes).toBeLessThan(LIMITS.messageBytes);
  });
  test('the acknowledgment may carry inputs and nothing else about a test', () => {
    const run = RESULTS['execution.run'];
    expect(run.parse({ runId: 'r', status: 'queued', inputs: ['3\n'] }).inputs).toEqual(['3\n']);
    expect(run.safeParse({ runId: 'r', status: 'queued' }).success).toBe(true);
    expect(run.safeParse({ runId: 'r', status: 'queued', inputs: [{ input: '3', output: '6' }] }).success).toBe(false);
    expect(run.safeParse({ runId: 'r', status: 'queued', inputs: ['3'], expected: ['6'] }).success).toBe(false);
  });
});

describe('server messages', () => {
  test('round trips acknowledgments, errors and events', () => {
    expect(parseServerMessage(ack('r1', { needed: true })).result).toEqual({ needed: true });
    expect(parseServerMessage(nack('r1', new RoomError('NOT_SUBMITTED'))).error.code).toBe('NOT_SUBMITTED');
    expect(parseServerMessage(event('presence.roster', roster())).payload.activeCount).toBe(3);
    expect(Object.keys(EVENTS)).toContain('submission.collect');
  });
  test('refuses private case data and extra keys', () => {
    const run = differentRun();
    run.evidence.cases[1].input = 'secret';
    expect(() => parseServerMessage(event('execution.result', run))).toThrow(/Private case data/);
    const leaky = roster(); leaky.participants[0].source = 'print(1)';
    expect(() => parseServerMessage(event('presence.roster', leaky))).toThrow();
    expect(() => parseServerMessage(event('nope', {}))).toThrow(/Unknown/);
  });
});

test('error text avoids verdicts and unknown codes become INTERNAL', () => {
  for (const { message } of Object.values(ERRORS)) expect(message).not.toMatch(/\bwrong answer\b|\bfailed\b|\bbad\b/i);
  expect(new RoomError('nonsense').code).toBe('INTERNAL');
});
