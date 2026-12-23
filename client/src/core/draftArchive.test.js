import { beforeEach, describe, expect, test, vi } from 'vitest';
import { TIMINGS } from '@codestudy/shared';
import { createDraftArchive, DRAFT_UNREADABLE, STORAGE_FULL } from './draftArchive.js';

const id = (overrides = {}) => ({
  roomId: 'room-1', participantId: 'p1', roundId: 'round-1', exerciseId: 'u4.foundation', language: 'Python', ...overrides,
});
const meta = { starter: 'n = int(input())\n', title: 'Count up', level: 'Foundation', unitTitle: 'Loops' };
const who = { roomId: 'room-1', participantId: 'p1' };

let clock;
let archive;
beforeEach(() => {
  localStorage.clear();
  clock = 1_800_000_000_000;
  archive = createDraftArchive({ storage: localStorage, now: () => clock });
});

test('opening a new question shows the starter and does not list it as an earlier draft', () => {
  expect(archive.open(id(), meta)).toEqual({ source: meta.starter, message: null });
  expect(archive.list(who)).toEqual([]);
});

test('a changed draft survives a reload and is labelled by unit, level and language', () => {
  archive.save(id(), { ...meta, source: 'print(1)' });
  const reloaded = createDraftArchive({ storage: localStorage, now: () => clock });
  expect(reloaded.open(id(), meta).source).toBe('print(1)');
  expect(reloaded.list(who)).toEqual([expect.objectContaining({ label: 'Loops · Foundation · Python', source: 'print(1)' })]);
});

test('drafts are separate per room, participant, round, exercise and language', () => {
  archive.save(id(), { ...meta, source: 'mine' });
  for (const other of [
    { roomId: 'room-2' }, { participantId: 'p2' }, { roundId: 'round-2' }, { exerciseId: 'u4.practice' }, { language: 'C++' },
  ]) expect(archive.read(id(other))).toBeNull();
  expect(archive.read(id()).source).toBe('mine');
  expect(archive.list({ roomId: 'room-1', participantId: 'p2' })).toEqual([]);
});

test('returning a draft to the starter removes it from the list', () => {
  archive.save(id(), { ...meta, source: 'x' });
  archive.save(id(), { ...meta, source: meta.starter });
  expect(archive.list(who)).toEqual([]);
});

test('drafts with the same label are numbered, newest first', () => {
  archive.save(id(), { ...meta, source: 'older' });
  clock += 10;
  archive.save(id({ roundId: 'round-2' }), { ...meta, source: 'newer' });
  expect(archive.list(who).map((d) => [d.label, d.source])).toEqual([
    ['Loops · Foundation · Python', 'newer'], ['Loops · Foundation · Python (2)', 'older'],
  ]);
});

test('the latest draft for a round is the one last shown, even when untouched', () => {
  archive.save(id(), { ...meta, source: 'python work' });
  clock += 10;
  archive.open(id({ language: 'Java' }), { ...meta, starter: 'class Main {}' });
  expect(archive.latestForRound({ ...who, roundId: 'round-1' })).toMatchObject({ language: 'Java', source: 'class Main {}' });
  clock += 10;
  archive.open(id(), meta);
  expect(archive.latestForRound({ ...who, roundId: 'round-1' })).toMatchObject({ language: 'Python', source: 'python work' });
  expect(archive.latestForRound({ ...who, roundId: 'round-9' })).toBeNull();
});

test('a read-only tab never writes', () => {
  expect(archive.open(id(), meta, { readOnly: true }).source).toBe(meta.starter);
  expect(localStorage.length).toBe(0);
});

test('drafts move to a new membership as earlier drafts, without taking over the editor', () => {
  archive.save(id(), { ...meta, source: 'written before' });
  archive.open(id({ roundId: 'round-2' }), meta);
  archive.save(id({ participantId: 'p2' }), { ...meta, source: 'someone else' });
  archive.save(id({ roomId: 'room-2' }), { ...meta, source: 'another room' });
  archive.moveDrafts('room-1', 'p1', 'p9');
  const next = { roomId: 'room-1', participantId: 'p9' };
  expect(archive.list(next).map((d) => d.source)).toEqual(['written before']);
  expect(archive.list(who)).toEqual([]);
  // The new membership starts from the starter, on the same question too.
  expect(archive.read(id({ participantId: 'p9' }))).toBeNull();
  expect(archive.latestForRound({ ...next, roundId: 'round-1' })).toBeNull();
  expect(archive.read(id({ participantId: 'p2' })).source).toBe('someone else');
  expect(archive.read(id({ roomId: 'room-2' })).source).toBe('another room');

  // Moving twice keeps every draft, and leaving the room still clears them all.
  archive.save(id({ participantId: 'p9' }), { ...meta, source: 'second visit' });
  archive.moveDrafts('room-1', 'p9', 'p12');
  expect(archive.list({ roomId: 'room-1', participantId: 'p12' }).map((d) => d.source)).toEqual(['second visit', 'written before']);
  archive.clearRoom('room-1');
  expect(archive.list({ roomId: 'room-1', participantId: 'p12' })).toEqual([]);
});

test('a move without space keeps the draft available in this tab', () => {
  archive.save(id(), { ...meta, source: 'kept' });
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  archive.moveDrafts('room-1', 'p1', 'p9');
  expect(archive.list({ roomId: 'room-1', participantId: 'p9' }).map((d) => d.source)).toEqual(['kept']);
  full.mockRestore();
});

test('clearing one room leaves other rooms alone', () => {
  archive.save(id(), { ...meta, source: 'a' });
  archive.save(id({ roomId: 'room-2' }), { ...meta, source: 'b' });
  archive.clearRoom('room-1');
  expect(archive.read(id())).toBeNull();
  expect(archive.read(id({ roomId: 'room-2' })).source).toBe('b');
});

test('drafts older than a room can live are removed', () => {
  archive.save(id(), { ...meta, source: 'old' });
  clock += TIMINGS.roomLifetimeMs + 1;
  archive.save(id({ roomId: 'room-2' }), { ...meta, source: 'fresh' });
  archive.cleanup();
  expect(archive.read(id())).toBeNull();
  expect(archive.read(id({ roomId: 'room-2' })).source).toBe('fresh');
});

describe('storage trouble', () => {
  test('a corrupt entry is reported and kept aside, not silently replaced', () => {
    archive.save(id(), { ...meta, source: 'good' });
    const key = localStorage.key(0);
    localStorage.setItem(key, '{broken');
    expect(archive.open(id(), meta)).toEqual({ source: meta.starter, message: DRAFT_UNREADABLE });
    const aside = Object.keys(localStorage).filter((k) => k.startsWith('csr:unreadable:'));
    expect(aside.map((k) => localStorage.getItem(k))).toEqual(['{broken']);
    archive.clearRoom('room-1');
    expect(localStorage.length).toBe(0);
  });

  test('listing or reading never moves a corrupt entry, so opening it still reports it', () => {
    archive.save(id(), { ...meta, source: 'good' });
    const key = localStorage.key(0);
    localStorage.setItem(key, '{broken');
    expect(archive.list(who)).toEqual([]);
    expect(archive.read(id())).toBeNull();
    expect(archive.latestForRound({ ...who, roundId: 'round-1' })).toBeNull();
    archive.cleanup();
    expect(localStorage.getItem(key)).toBe('{broken');
    expect(archive.open(id(), meta, { readOnly: true })).toEqual({ source: meta.starter, message: DRAFT_UNREADABLE });
    expect(localStorage.getItem(key)).toBe('{broken');
    expect(archive.open(id(), meta).message).toBe(DRAFT_UNREADABLE);
  });

  test('a corrupt entry that cannot be copied aside is left untouched', () => {
    const data = new Map();
    const stuck = {
      get length() { return data.size; }, key: (i) => [...data.keys()][i] ?? null, getItem: (k) => data.get(k) ?? null,
      removeItem: (k) => data.delete(k), setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    };
    const limited = createDraftArchive({ storage: stuck, now: () => clock });
    const other = createDraftArchive({ storage: localStorage, now: () => clock });
    other.save(id(), { ...meta, source: 'x' });
    const key = localStorage.key(0);
    data.set(key, '{broken');
    expect(limited.open(id(), meta)).toEqual({ source: meta.starter, message: DRAFT_UNREADABLE });
    expect(data.get(key)).toBe('{broken');
    expect(limited.read(id()).source).toBe(meta.starter);
  });

  test('a full storage is reported and the draft stays available in this tab', () => {
    const full = {
      length: 0, key: () => null, getItem: () => null, removeItem() {},
      setItem() { throw new DOMException('full', 'QuotaExceededError'); },
    };
    const limited = createDraftArchive({ storage: full, now: () => clock });
    expect(limited.save(id(), { ...meta, source: 'kept' })).toEqual({ ok: false, message: STORAGE_FULL });
    expect(limited.read(id()).source).toBe('kept');
    expect(limited.open(id(), meta)).toEqual({ source: 'kept', message: STORAGE_FULL });
    expect(limited.list(who).map((d) => d.source)).toEqual(['kept']);
    limited.clearRoom('room-1');
    expect(limited.read(id())).toBeNull();
  });

  test('no storage at all still works and says so', () => {
    const none = createDraftArchive({ storage: null, now: () => clock });
    expect(none.save(id({ roomId: 'room-none' }), { ...meta, source: 'kept' }).message).toBe(STORAGE_FULL);
    expect(none.read(id({ roomId: 'room-none' })).source).toBe('kept');
    none.clearRoom('room-none');
  });
});
