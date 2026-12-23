import { beforeEach, describe, expect, test } from 'vitest';
import { SubmissionMetaSchema, SubmissionSchema } from '@codestudy/shared';
import { createSubmissionStore } from './submissionStore.js';

let store;
const entry = (overrides = {}) => ({
  roomId: 'room', roundId: 'r1', participantId: 'ada', submissionId: 's-ada', authorName: 'Ada',
  language: 'Python', source: 'print("ada")', origin: 'individual', ...overrides,
});
const bo = (overrides = {}) => entry({ participantId: 'bo', submissionId: 's-bo', authorName: 'Bo', source: 'print("bo")', ...overrides });
const codeOf = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };
beforeEach(() => { store = createSubmissionStore({ now: () => 42 }); });

describe('committing', () => {
  test('the first commit is frozen and the reply never carries source', () => {
    const { submission, created } = store.commit(entry());
    expect(created).toBe(true);
    expect(SubmissionMetaSchema.parse(submission)).toMatchObject({ id: 's-ada', submittedAt: 42, origin: 'individual' });
    expect(JSON.stringify(submission)).not.toContain('print');
  });
  test('repeating an ID returns the original even when the retry carries other code', () => {
    store.commit(entry());
    expect(store.commit(entry({ source: 'changed', origin: 'late' }))).toMatchObject({ created: false, submission: { origin: 'individual' } });
    expect(store.open('room', 'r1', 'ada', 's-ada').source).toBe('print("ada")');
  });
  test('a second submission in the round is refused, whichever way it arrives', () => {
    store.commit(entry({ submissionId: 'collected-1', origin: 'collected' }));
    expect(codeOf(() => store.commit(entry()))).toBe('ALREADY_SUBMITTED');
    expect(store.mine('room', 'r1', 'ada').origin).toBe('collected');
  });
  test('each round accepts its own submission and earlier ones stay', () => {
    store.commit(entry());
    store.commit(entry({ roundId: 'r2', submissionId: 's2', source: 'second' }));
    expect(store.roundsOf('room', 'ada')).toEqual(['r2', 'r1']);
    expect(store.open('room', 'r1', 'ada', 's-ada').source).toBe('print("ada")');
  });
  test('an ID that belongs to another person or round is refused', () => {
    store.commit(entry());
    expect(codeOf(() => store.commit(bo({ submissionId: 's-ada' })))).toBe('PAYLOAD_INVALID');
    expect(codeOf(() => store.commit(entry({ roundId: 'r2' })))).toBe('PAYLOAD_INVALID');
    expect(store.mine('room', 'r1', 'bo')).toBeNull();
  });
  test('a room can hold only so much code', () => {
    const small = createSubmissionStore({ maxRoomBytes: 20 });
    small.commit(entry());
    expect(codeOf(() => small.commit(bo()))).toBe('PAYLOAD_TOO_LARGE');
    expect(small.commit(bo({ roomId: 'other' })).created).toBe(true);
  });
});

describe('peer access', () => {
  test('needs the viewer to have submitted in the same round', () => {
    store.commit(bo());
    expect(codeOf(() => store.list('room', 'r1', 'ada'))).toBe('NOT_SUBMITTED');
    expect(codeOf(() => store.open('room', 'r1', 'ada', 's-bo'))).toBe('NOT_SUBMITTED');
    store.commit(entry({ roundId: 'r2', submissionId: 's2' }));
    expect(codeOf(() => store.open('room', 'r1', 'ada', 's-bo'))).toBe('NOT_SUBMITTED');
    store.commit(entry());
    expect(store.list('room', 'r1', 'ada').map((s) => s.authorName)).toEqual(['Bo', 'Ada']);
    expect(SubmissionSchema.parse(store.open('room', 'r1', 'ada', 's-bo')).source).toBe('print("bo")');
  });
  test('never crosses rounds or rooms', () => {
    store.commit(entry());
    store.commit(bo({ roundId: 'r2' }));
    store.commit(bo({ roomId: 'elsewhere', submissionId: 's-far' }));
    expect(codeOf(() => store.open('room', 'r1', 'ada', 's-bo'))).toBe('NOT_FOUND');
    expect(codeOf(() => store.open('room', 'r1', 'ada', 's-far'))).toBe('NOT_FOUND');
    expect(codeOf(() => store.list('elsewhere', 'r1', 'ada'))).toBe('NOT_SUBMITTED');
    expect(codeOf(() => store.open('room', 'r1', 'ada', '__proto__'))).toBe('NOT_FOUND');
  });
});

test('an unavailable mark never replaces work and a late submission clears it', () => {
  store.commit(entry());
  store.markUnavailable('room', 'r1', ['ada', 'bo']);
  expect([store.isUnavailable('room', 'r1', 'ada'), store.isUnavailable('room', 'r1', 'bo')]).toEqual([false, true]);
  store.commit(bo({ origin: 'late' }));
  expect(store.isUnavailable('room', 'r1', 'bo')).toBe(false);
  expect(store.submitters('room', 'r1')).toEqual(['ada', 'bo']);
});
test('a person under a new ID keeps their work, and the old ID opens nothing', () => {
  store.commit(entry());
  store.commit(bo());
  store.commit(bo({ roundId: 'r2', submissionId: 's-bo-2' }));
  store.markUnavailable('room', 'r2', ['ada']);
  store.transfer('room', 'ada', 'ada-2');
  expect(store.list('room', 'r1', 'ada-2').map((s) => [s.participantId, s.id, s.authorName])).toEqual([['ada-2', 's-ada', 'Ada'], ['bo', 's-bo', 'Bo']]);
  expect(store.open('room', 'r1', 'bo', 's-ada')).toMatchObject({ participantId: 'ada-2', source: 'print("ada")', submittedAt: 42 });
  expect([store.isUnavailable('room', 'r2', 'ada'), store.isUnavailable('room', 'r2', 'ada-2')]).toEqual([false, true]);
  expect(codeOf(() => store.list('room', 'r1', 'ada'))).toBe('NOT_SUBMITTED');
  expect(codeOf(() => store.commit(entry({ participantId: 'ada-2', submissionId: 'other' })))).toBe('ALREADY_SUBMITTED');
  store.transfer('nowhere', 'ada-2', 'ada');
  expect(store.size()).toBe(1);
});
test('deleting a room removes everything in it', () => {
  store.commit(entry());
  store.deleteRoom('room');
  expect(codeOf(() => store.list('room', 'r1', 'ada'))).toBe('NOT_SUBMITTED');
  expect(store.roundsOf('room', 'ada')).toEqual([]);
  expect(store.size()).toBe(0);
});
test('what a caller receives cannot change the stored copy', () => {
  store.commit(entry());
  store.open('room', 'r1', 'ada', 's-ada').source = 'tampered';
  store.list('room', 'r1', 'ada')[0].authorName = 'Eve';
  expect(store.open('room', 'r1', 'ada', 's-ada')).toMatchObject({ source: 'print("ada")', authorName: 'Ada' });
});
