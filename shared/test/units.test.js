import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { exerciseCases, normalizeOutput, toPublicExercise, UnitSchema } from '../src/index.js';

const unit = UnitSchema.parse(JSON.parse(readFileSync(new URL('../../docs/units/u04-loops.json', import.meta.url), 'utf8')));

test('the public projection drops every private field', () => {
  for (const exercise of unit.exercises) {
    const view = JSON.stringify(toPublicExercise(unit, exercise));
    for (const t of exercise.tests) expect(view).not.toContain(JSON.stringify(t.label));
    for (const b of exercise.commonBugs) { expect(view).not.toContain(JSON.stringify(b.misconception)); expect(view).not.toContain(JSON.stringify(b.source)); }
    for (const h of Object.values(exercise.hints)) expect(view).not.toContain(JSON.stringify(h));
    expect(view).not.toContain(JSON.stringify(exercise.reference.source));
  }
});
test('languages the sandbox lacks are unavailable with a reason', () => {
  const view = toPublicExercise(unit, unit.exercises[0], { runnerLanguages: ['Python'] });
  expect(view.languages.Python.status).toBe('supported');
  expect(view.languages.C).toEqual({ status: 'unavailable', note: expect.any(String) });
});
test('case IDs are stable and only examples are visible', () => {
  const cases = exerciseCases(unit.exercises[1]);
  expect(cases.map((c) => c.id)).toEqual(['e1', 'e2', 't1', 't2', 't3', 't4']);
  expect(cases.filter((c) => c.visibility === 'example')).toHaveLength(2);
});
test('output comparison ignores line endings and trailing space only', () => {
  expect(normalizeOutput('a \r\nb\n\n')).toBe('a\nb');
  expect(normalizeOutput(' a')).toBe(' a');
});
