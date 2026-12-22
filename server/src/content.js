// Private study content. Only `exercise.public` and `catalog` may leave the server.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import {
  ACTIVITIES, COURSES, exerciseCases, LANGUAGES, LEVELS, toPublicExercise, UnitSchema,
} from '@codestudy/shared';

const unitNumber = (unit) => Number(unit.id.replace(/\D/g, '')) || 0;

/** Read and validate every unit file, however many there are. */
export function loadUnits(directory) {
  const units = readdirSync(directory).filter((f) => f.endsWith('.json')).sort().map((file) => {
    const parsed = UnitSchema.safeParse(JSON.parse(readFileSync(path.join(directory, file), 'utf8')));
    if (!parsed.success) throw new Error(`${file} does not match the unit format.`);
    return parsed.data;
  });
  if (!units.length) throw new Error('No study units were found.');
  if (new Set(units.map((u) => u.id)).size !== units.length) throw new Error('Two units share an ID.');
  return units.sort((a, b) => COURSES.indexOf(a.course) - COURSES.indexOf(b.course) || unitNumber(a) - unitNumber(b));
}

/**
 * Wrap validated units for the session engine, the runner and the feedback engine.
 * An exercise is { public, unit, checks, cases, commonBugs, hints, source }. Everything except
 * `public` is private to the server.
 */
export function createContent({ units, runnerLanguages = [] }) {
  const byId = new Map(units.map((unit) => [unit.id, unit]));
  const exercises = new Map();
  for (const unit of units) {
    for (const exercise of unit.exercises) {
      exercises.set(`${unit.id}|${exercise.level}`, Object.freeze({
        public: Object.freeze(toPublicExercise(unit, exercise, { runnerLanguages })),
        unit,
        checks: 'verified',
        cases: Object.freeze(exerciseCases(exercise)),
        commonBugs: exercise.commonBugs,
        hints: exercise.hints,
        source: Object.freeze({ label: `${unit.title}, ${unit.course}` }),
      }));
    }
  }
  const catalog = Object.freeze({
    courses: [...COURSES], levels: [...LEVELS], languages: [...LANGUAGES], activities: [...ACTIVITIES],
    units: units.map((unit) => ({
      id: unit.id, course: unit.course, title: unit.title, concept: unit.concept,
      exercises: unit.exercises.map(({ id, level, title }) => ({ id, level, title })),
    })),
  });
  return Object.freeze({
    units,
    unit: (id) => byId.get(id) ?? null,
    exercise: (unitId, level) => exercises.get(`${unitId}|${level}`) ?? null,
    catalog,
    runnerLanguages: [...runnerLanguages],
  });
}
