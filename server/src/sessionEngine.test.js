import { describe, expect, test } from 'vitest';
import { ACTIVITIES, LEVELS, SessionViewSchema } from '@codestudy/shared';
import { createSession, reduceSession, viewSession } from './sessionEngine.js';
import { approvedSet, content, context, units } from './testing/content.js';

const [first, second] = units;
const settings = (overrides = {}) => ({
  mode: 'Practice', activity: 'Implementation', source: 'Mixed', count: 10, minutes: 0, shuffle: false, hints: true, ...overrides,
});
const start = (ctx = context()) => createSession({ unitId: first.id, level: 'Foundation' }, ctx);
const run = (state, type, payload = {}, ctx = context({ newId: () => `r-${state.revision + 1}` })) => reduceSession(state, { type, payload }, ctx);
const view = (state) => SessionViewSchema.parse(viewSession(state, { content }));
const codeOf = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };

describe('levels', () => {
  test('changing the level replaces the exercise and keeps position and timer', () => {
    const timed = run(run(start(), 'session.configure', settings({ minutes: 30 })), 'session.next');
    const changed = run(timed, 'session.setDifficulty', { level: 'Challenge' });
    expect(changed.round.id).not.toBe(timed.round.id);
    expect(changed.round.exercise.public.level).toBe('Challenge');
    expect(changed.round.exercise.public.unitId).toBe(timed.round.exercise.public.unitId);
    expect([changed.position, changed.timerEndsAt]).toEqual([timed.position, timed.timerEndsAt]);
    expect(changed.revision).toBe(timed.revision + 1);
  });
  test('all four levels of a unit are different questions', () => {
    let state = start();
    const prompts = LEVELS.map((level) => { state = run(state, 'session.setDifficulty', { level }); return view(state).round.exercise.prompt; });
    expect(new Set(prompts).size).toBe(4);
  });
  test('the level already shown is accepted without any change', () => {
    const state = start();
    expect(run(state, 'session.setDifficulty', { level: 'Foundation' })).toBe(state);
  });
  test('returning to an earlier level opens a new round', () => {
    const state = start();
    const back = run(run(state, 'session.setDifficulty', { level: 'Practice' }), 'session.setDifficulty', { level: 'Foundation' });
    expect(back.round.exercise.public.id).toBe(state.round.exercise.public.id);
    expect(back.round.id).not.toBe(state.round.id);
    expect(back.round.number).toBe(3);
  });
  test('a level that is not ready is refused and the task stays', () => {
    const set = approvedSet();
    set.variants.Challenge = { status: 'needs-review', curated: false, exercise: null };
    const state = run(start(), 'session.publishSet', { set });
    expect(codeOf(() => run(state, 'session.setDifficulty', { level: 'Challenge' }))).toBe('LEVEL_NOT_READY');
    expect(view(state).levels.find((l) => l.level === 'Challenge').status).toBe('preparing');
  });
});

describe('question order', () => {
  test('next follows the pool, counts the position and ends the set', () => {
    let state = run(start(), 'session.configure', settings({ count: 2 }));
    state = run(state, 'session.next');
    expect([state.unitId, state.position]).toEqual([second.id, 2]);
    expect(codeOf(() => run(state, 'session.next'))).toBe('SESSION_COMPLETE');
  });
  test('curriculum and custom pools stay separate', () => {
    const shared = run(start(), 'session.publishSet', { set: approvedSet() });
    const curriculum = run(run(shared, 'session.configure', settings({ source: 'Curriculum' })), 'session.next');
    expect(curriculum.setId).toBeNull();
    const custom = run(curriculum, 'session.configure', settings({ source: 'Custom' }));
    expect(run(custom, 'session.next').setId).toBe('set-1');
  });
  test('an empty pool explains what to do', () => {
    const state = run(start(), 'session.configure', settings({ source: 'Custom' }));
    expect(() => run(state, 'session.next')).toThrow(/Add another reviewed set/);
  });
  test('random order shows every topic once before repeating', () => {
    let state = start();
    for (const n of [1, 2]) state = run(state, 'session.publishSet', { set: approvedSet({ packId: `p${n}`, id: `s${n}` }) });
    state = run(state, 'session.configure', settings({ shuffle: true, count: 50 }));
    const total = units.length + 2;
    const seen = new Set([state.setId ?? state.unitId]);
    for (let i = 1; i < total; i += 1) { state = run(state, 'session.next', {}, context({ random: () => 0.99 })); seen.add(state.setId ?? state.unitId); }
    expect(seen.size).toBe(total);
  });
  test('targeted review goes to the topic most people need', () => {
    const last = units.at(-1);
    const state = run(start(), 'session.configure', settings({ mode: 'Targeted review' }));
    expect(run(state, 'session.next', {}, context({ needs: new Map([[last.id, 2], [first.id, 9]]) })).unitId).toBe(last.id);
    expect(run(state, 'session.next').unitId).toBe(second.id);
  });
});

describe('options and sets', () => {
  test('options restart position and timer, and only an activity change opens a round', () => {
    const state = run(start(), 'session.next');
    const same = run(state, 'session.configure', settings({ minutes: 5 }));
    expect([same.position, same.timerEndsAt, same.round.id]).toEqual([1, 1_000_000 + 300_000, state.round.id]);
    expect(run(same, 'session.configure', settings({ activity: 'Challenge' })).round.id).not.toBe(state.round.id);
  });
  test('hints are off in an exam simulation', () => {
    expect(view(run(start(), 'session.configure', settings({ mode: 'Exam simulation' }))).hintsAllowed).toBe(false);
    expect(view(run(start(), 'session.configure', settings({ hints: false }))).hintsAllowed).toBe(false);
  });
  test('an adjustment changes the timer or the hints and nothing else', () => {
    const later = (now) => context({ now });
    const running = run(run(start(), 'session.next'), 'session.next');
    const timed = run(running, 'session.adjust', { minutes: 20 }, later(2_000_000));
    expect(timed).toEqual({ ...running, minutes: 20, timerEndsAt: 2_000_000 + 1_200_000, revision: running.revision + 1 });
    expect([timed.position, timed.visited.length]).toEqual([3, 3]);
    expect(timed.round).toBe(running.round);

    const quiet = run(timed, 'session.adjust', { hints: false }, later(3_000_000));
    expect(quiet).toEqual({ ...timed, hints: false, revision: timed.revision + 1 });
    expect(view(quiet)).toMatchObject({ hintsAllowed: false, minutes: 20, timerEndsAt: timed.timerEndsAt });
    // The same minutes beside changed hints do not start the timer again.
    expect(run(quiet, 'session.adjust', { minutes: 20, hints: true }, later(3_500_000)).timerEndsAt).toBe(timed.timerEndsAt);
    expect(run(quiet, 'session.adjust', { minutes: 5, hints: true }, later(4_000_000))).toMatchObject({ minutes: 5, timerEndsAt: 4_300_000, hints: true, position: 3 });
    expect(run(quiet, 'session.adjust', { minutes: 0 }, later(4_000_000))).toMatchObject({ minutes: 0, timerEndsAt: null, hints: false, position: 3 });
  });
  test('an adjustment to the values already set is no change', () => {
    const timed = run(start(), 'session.adjust', { minutes: 20 });
    for (const payload of [{ minutes: 20 }, { hints: true }, { minutes: 20, hints: true }]) {
      expect(run(timed, 'session.adjust', payload, context({ now: 9_000_000 })), JSON.stringify(payload)).toBe(timed);
    }
    const state = start();
    expect(run(state, 'session.adjust', { minutes: 0 })).toBe(state);
  });
  test('an adjustment never turns hints on during an exam simulation', () => {
    const exam = run(start(), 'session.configure', settings({ mode: 'Exam simulation', hints: false }));
    const asked = run(exam, 'session.adjust', { hints: true });
    expect(view(asked).hintsAllowed).toBe(false);
    expect(asked.mode).toBe('Exam simulation');
    expect(view(run(asked, 'session.adjust', { minutes: 45 }))).toMatchObject({ hintsAllowed: false, minutes: 45, mode: 'Exam simulation' });
  });
  test('publishing opens the set, republishing an edit makes a new version, removing returns to its unit', () => {
    const shared = run(start(), 'session.publishSet', { set: approvedSet({ unitId: second.id }) });
    expect(view(shared).round.exercise).toMatchObject({ id: 'set-1.foundation', version: 1, checks: 'none' });
    expect(run(shared, 'session.publishSet', { set: approvedSet({ unitId: second.id, id: 'other' }) })).toBe(shared);
    const edited = run(shared, 'session.publishSet', { set: approvedSet({ unitId: second.id, id: 'other', fingerprint: 'b', prompt: 'Changed.' }) });
    expect(edited.sets).toHaveLength(1);
    expect(view(edited).round.exercise).toMatchObject({ id: 'set-1.foundation', version: 2 });
    expect(edited.round.id).not.toBe(shared.round.id);
    expect(shared.round.exercise.public.prompt).toBe('Print the total. Part 1.');
    const removed = run(edited, 'session.removeSet', { setId: 'set-1' });
    expect([removed.setId, removed.unitId]).toEqual([null, second.id]);
    expect(codeOf(() => run(removed, 'session.removeSet', { setId: 'set-1' }))).toBe('NOT_FOUND');
  });
  test('only the host view has sets and the review signal', () => {
    const state = run(start(), 'session.publishSet', { set: approvedSet() });
    expect(viewSession(state, { content })).not.toHaveProperty('host');
    expect(SessionViewSchema.parse(viewSession(state, { content, host: { reviewSuggested: true } })).host)
      .toEqual({ sets: [{ id: 'set-1', title: 'Week 3', checks: 'none' }], reviewSuggested: true });
  });
  test('unknown topics and commands are refused', () => {
    expect(codeOf(() => run(start(), 'session.select', { unitId: 'u999' }))).toBe('NOT_FOUND');
    expect(codeOf(() => run(start(), 'session.select', { setId: '__proto__' }))).toBe('NOT_FOUND');
    expect(codeOf(() => run(start(), 'constructor'))).toBe('PAYLOAD_INVALID');
  });
});

describe('activities', () => {
  const inActivity = (activity, ctx) => run(start(), 'session.configure', settings({ activity }), ctx);
  test('every activity gives a valid task for every exercise', () => {
    for (const unit of units) {
      for (const level of LEVELS) {
        for (const activity of ACTIVITIES) {
          let state = run(start(), 'session.select', { unitId: unit.id });
          state = run(state, 'session.setDifficulty', { level });
          state = run(state, 'session.configure', settings({ activity }));
          expect(view(state).round.task.kind).toBe({ 'Code tracing': 'trace', Debugging: 'debug' }[activity] ?? 'code');
        }
      }
    }
  });
  test('concept practice asks for the concept, an invariant and a boundary example', () => {
    expect(view(inActivity('Concept practice')).round.task.instructions).toMatch(/concept.*invariant.*boundary example/s);
  });
  test('tracing uses a real program with a recorded answer and never says which bug it is', () => {
    for (const random of [() => 0, () => 0.5, () => 0.999]) {
      const { round } = inActivity('Code tracing', context({ random }));
      const bug = round.exercise.commonBugs.find((b) => b.id === round.secret.bugId);
      const example = round.exercise.cases.find((c) => c.id === round.secret.caseId);
      expect(example.visibility).toBe('example');
      expect(round.task).toMatchObject({ kind: 'trace', input: example.input, snippet: { language: 'Python', source: bug.source } });
      expect(round.secret.answer).toBe(bug.outputs[example.id]);
      expect(typeof round.secret.answer).toBe('string');
      const sent = JSON.stringify(view(inActivity('Code tracing', context({ random }))));
      expect(sent).toContain('This program may not do what the exercise asks.');
      for (const secret of [bug.id, bug.misconception, bug.repair]) expect(sent).not.toContain(secret);
      expect(viewSession(inActivity('Code tracing'), { content }).round).not.toHaveProperty('secret');
    }
  });
  test('a program that stopped with an error is never used for tracing', () => {
    const base = content.exercise(first.id, 'Foundation');
    const crashing = { ...base, commonBugs: base.commonBugs.map((b) => ({ ...b, outputs: Object.fromEntries(Object.keys(b.outputs).map((k) => [k, null])) })) };
    const stub = { ...content, exercise: () => crashing };
    const { round } = createSession({ unitId: first.id }, context({ content: stub }));
    expect(round.task.kind).toBe('code');
    const traced = reduceSession(createSession({ unitId: first.id }, context({ content: stub })), { type: 'session.configure', payload: settings({ activity: 'Code tracing' }) }, context({ content: stub }));
    expect(traced.round.task).toMatchObject({ kind: 'code', snippet: null });
    expect(traced.round.task.instructions).toMatch(/predict the output/);
  });
  test('debugging shows a known program without naming the defect', () => {
    const state = inActivity('Debugging');
    const sent = view(state).round.task;
    expect(sent).toMatchObject({ kind: 'debug', input: null, snippet: { language: 'Python' } });
    expect(state.round.exercise.commonBugs.map((b) => b.source)).toContain(sent.snippet.source);
    expect(JSON.stringify(sent)).not.toContain(state.round.secret.bugId);
  });
});

test('the reducer is deterministic and never changes its input', () => {
  const state = Object.freeze(start());
  const before = JSON.stringify(state);
  const again = () => run(state, 'session.configure', settings({ activity: 'Debugging' }), context({ random: () => 0.4 }));
  expect(again()).toEqual(again());
  expect(JSON.stringify(state)).toBe(before);
});
test('the public view never contains private content', () => {
  for (const unit of units) {
    let state = run(start(), 'session.select', { unitId: unit.id });
    for (const level of LEVELS) {
      state = run(state, 'session.setDifficulty', { level });
      const sent = JSON.stringify(viewSession(state, { content }));
      const source = unit.exercises.find((e) => e.level === level);
      const secrets = [
        source.reference.source, ...Object.values(source.hints), ...unit.invariants.flatMap((i) => [i.statement, i.explanation]),
        ...source.commonBugs.flatMap((b) => [b.id, b.source, b.misconception, b.repair]),
      ];
      for (const secret of secrets) {
        expect(sent).not.toContain(JSON.stringify(secret).slice(1, -1));
      }
    }
  }
});
