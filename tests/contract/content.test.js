import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test } from 'vitest';
import { exerciseCases, LANGUAGES, LEVELS, UnitSchema } from '@codestudy/shared';

const dir = new URL('../../docs/units/', import.meta.url);
const units = readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => UnitSchema.parse(JSON.parse(readFileSync(new URL(f, dir), 'utf8'))));
const kit = createRequire(import.meta.url)('../../study-kit/server/catalog.cjs');
// Raised to 33 on the foundation branch once every unit is written. Never lowered.
const REQUIRED_UNITS = 33;

test('units keep the kit identity, course and title', () => {
  expect(units.length).toBeGreaterThanOrEqual(REQUIRED_UNITS);
  for (const unit of units) {
    const source = kit.units.find((u) => u.id === unit.id);
    expect(source, unit.id).toBeTruthy();
    expect([unit.course, unit.title]).toEqual([source.course, source.title]);
  }
  expect([...LEVELS]).toEqual(kit.levels);
  expect([...LANGUAGES]).toEqual(kit.languages);
});
test('exercise, bug and invariant IDs are unique, and every bug is distinguishable', () => {
  const ids = units.flatMap((u) => [u.id, ...u.invariants.map((i) => i.id), ...u.exercises.flatMap((e) => [e.id, ...e.commonBugs.map((b) => b.id)])]);
  expect(new Set(ids).size).toBe(ids.length);
  for (const e of units.flatMap((u) => u.exercises)) {
    const cases = exerciseCases(e);
    for (const bug of e.commonBugs) {
      expect(Object.keys(bug.outputs).sort()).toEqual(cases.map((c) => c.id).sort());
      expect(cases.some((c) => bug.outputs[c.id] !== c.output), bug.id).toBe(true);
    }
  }
});
