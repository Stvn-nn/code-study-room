// Small helpers for docs/units/src/*.mjs. Strings use String.raw so program text needs no escaping.
import { LEVELS } from '@codestudy/shared';

/** Remove the first newline and shared indentation from a template literal. */
export function py(strings, ...values) {
  const lines = String.raw(strings, ...values).replace(/^\n/, '').trimEnd().split('\n');
  const indent = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^ */)[0].length));
  return `${lines.map((l) => l.slice(indent)).join('\n')}\n`;
}

/** A known bug as an edit of the reference: edits is [from, to, from, to, ...], each found exactly once. */
function edited(ref, edits, name) {
  let source = ref;
  for (let i = 0; i < edits.length; i += 2) {
    if (source.split(edits[i]).length !== 2) throw new Error(`${name}: "${edits[i]}" must appear exactly once`);
    source = source.replace(edits[i], () => edits[i + 1]);
  }
  return source;
}

/** Case input or output given as lines. The input always ends with one newline. */
export const L = (...lines) => (lines.length ? `${lines.join('\n')}\n` : '');

/**
 * unit(meta, exercises). Exercises are positional: Foundation, Practice, Application, Challenge.
 * ex: [input, output, note?] pairs written by hand. They are the independent check on `ref`.
 * bugs: [key, invariant key, misconception, repair, program or edits of `ref`].
 * tests: [label, input, output?]. When output is given it must match what `ref` prints.
 */
export function unit(meta, exercises) {
  const inv = meta.invariants.map(([key, statement, explanation]) => ({ id: `${meta.id}.${key}`, statement, explanation }));
  return {
    schemaVersion: 1, adaptations: {}, ...meta, invariants: inv,
    exercises: exercises.map((e, i) => {
      const level = LEVELS[i];
      const exerciseId = `${meta.id}.${level.toLowerCase()}`;
      return {
        id: exerciseId, version: e.version ?? 1, level, title: e.title, prompt: e.prompt.trim(),
        inputDescription: e.in, outputDescription: e.out,
        fields: Object.entries(e.fields).map(([name, type]) => ({ name, type })),
        examples: e.ex.map(([input, output, note]) => ({ input, output, ...(note ? { note } : {}) })),
        tests: e.tests.map(([label, input, output], n) => ({ id: `t${n + 1}`, label, input, output })),
        reference: { language: 'Python', source: e.ref },
        commonBugs: e.bugs.map(([key, invariantKey, misconception, repair, source]) => ({
          id: `${exerciseId}.${key}`, invariantId: `${meta.id}.${invariantKey}`, misconception, repair,
          source: Array.isArray(source) ? edited(e.ref, source, `${exerciseId}.${key}`) : source, outputs: {},
        })),
        hints: { hint: e.hints[0], concept: e.hints[1], repair: e.hints[2] },
        restrictions: e.rules ?? [],
      };
    }),
  };
}
