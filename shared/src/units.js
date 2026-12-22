import { z } from 'zod';
import { COURSES, LANGUAGES, LEVELS } from './constants.js';
import { ExampleSchema, LanguageSupportSchema, PublicExerciseSchema } from './protocol.js';
import { buildStarter, FIELD_TYPES } from './starters.js';

const id = z.string().min(1).max(100);
const text = z.string().trim().min(1);

/** docs/units/*.json. Private: only toPublicExercise output may leave the server. */
export const UnitExerciseSchema = z.strictObject({
  id, version: z.number().int().min(1), level: z.enum(LEVELS), title: text, prompt: text,
  inputDescription: text, outputDescription: text,
  fields: z.array(z.strictObject({ name: z.string().regex(/^[a-z]{1,12}$/), type: z.enum(FIELD_TYPES) })).min(1),
  examples: z.array(ExampleSchema).min(1).max(3),
  tests: z.array(z.strictObject({ id, label: text, input: z.string(), output: z.string() })).min(3).max(8),
  reference: z.strictObject({ language: z.literal('Python'), source: text }),
  commonBugs: z.array(z.strictObject({
    id, invariantId: id,
    // What the learner probably believes, phrased as a possibility and never as a verdict.
    misconception: text,
    // Names the place to change without giving the finished line.
    repair: text,
    source: text,
    // Output of `source` per case ID (e1.. for examples, t1.. for tests). null: it stopped with an error.
    outputs: z.record(z.string(), z.string().nullable()),
  })).min(1),
  hints: z.strictObject({ hint: text, concept: text, repair: text }),
  restrictions: z.array(text),
});

export const UnitSchema = z.strictObject({
  schemaVersion: z.literal(1), id, slug: z.string().regex(/^[a-z0-9-]+$/), course: z.enum(COURSES),
  title: text, concept: text, keywords: z.array(text).min(1),
  invariants: z.array(z.strictObject({ id, statement: text, explanation: text })).min(1),
  // Language-specific changes a learner must know about before starting.
  adaptations: z.partialRecord(z.enum(LANGUAGES), text),
  exercises: z.array(UnitExerciseSchema).length(4),
}).superRefine((unit, ctx) => {
  const invariants = new Set(unit.invariants.map((i) => i.id));
  unit.exercises.forEach((exercise, i) => {
    if (exercise.level !== LEVELS[i]) ctx.addIssue({ code: 'custom', message: `${exercise.id}: level order` });
    for (const bug of exercise.commonBugs) {
      if (!invariants.has(bug.invariantId)) ctx.addIssue({ code: 'custom', message: `${bug.id}: unknown invariant` });
    }
  });
});

/** Every checkable case of an exercise, with stable IDs. Private. */
export function exerciseCases(exercise) {
  return [
    ...exercise.examples.map((e, i) => ({
      id: `e${i + 1}`, visibility: 'example', label: `Example ${i + 1}`, input: e.input, output: e.output,
    })),
    ...exercise.tests.map((t) => ({
      id: t.id, visibility: 'private', label: t.label, input: t.input, output: t.output,
    })),
  ];
}

/**
 * The public projection. `runnerLanguages` lists what can run, in the sandbox or the learner's browser. An empty
 * list still returns starters, because reading and writing code never needs the sandbox.
 */
export function toPublicExercise(unit, exercise, { runnerLanguages = [] } = {}) {
  const languages = {};
  const starters = {};
  for (const language of LANGUAGES) {
    const note = unit.adaptations[language];
    const runnable = runnerLanguages.length === 0 || runnerLanguages.includes(language);
    languages[language] = LanguageSupportSchema.parse(
      runnable
        ? { status: note ? 'adapted' : 'supported', ...(note ? { note } : {}) }
        : { status: 'unavailable', note: 'This server cannot run this language yet.' },
    );
    starters[language] = buildStarter(language, exercise.fields);
  }
  return PublicExerciseSchema.parse({
    id: exercise.id, version: exercise.version, unitId: unit.id, unitTitle: unit.title, course: unit.course,
    level: exercise.level, title: exercise.title, prompt: exercise.prompt,
    inputDescription: exercise.inputDescription, outputDescription: exercise.outputDescription,
    examples: exercise.examples, restrictions: exercise.restrictions,
    provenance: 'curated', checks: 'verified', languages, starters,
  });
}

/** Compare program output the way every checker in this project does. */
export function normalizeOutput(value) {
  return String(value ?? '').replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd()).join('\n').trimEnd();
}
