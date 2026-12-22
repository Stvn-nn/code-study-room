import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { LEVELS, PublicExerciseSchema } from '@codestudy/shared';
import { startFakeJudge0 } from '../../../tests/fakes/judge0.mjs';
import { createCodeRunner } from '../codeRunner.js';
import { candidate } from '../testing/ai.js';
import { units } from '../testing/content.js';
import { PROGRAM_TEST_MS } from '../testing/harness.js';
import { createProblemValidator, forbiddenNames, mutantsOf, trivialProgramPasses, usableFields } from './problemValidator.js';

vi.setConfig({ testTimeout: PROGRAM_TEST_MS });
// The fake sandbox really runs Python and JavaScript. It is not evidence about a live provider.
let fake;
let runner;
let validator;
beforeAll(async () => {
  fake = await startFakeJudge0();
  runner = createCodeRunner({ env: fake.env, options: { pollMs: 5, pollMaxMs: 20 } });
  validator = createProblemValidator({ runner });
});
afterAll(async () => { runner.close(); await fake.close(); });

const settings = (level, more = {}) => ({ unit: units[0], level, language: 'Python', languages: ['Python', 'JavaScript'], restrictions: '', avoid: [], ...more });
const check = (overrides, more) => validator.validate(candidate('Practice', overrides), settings('Practice', more));
const [boundary, middle] = candidate('Practice').tests;

test.each(LEVELS)('a complete %s question passes and becomes a checked exercise', async (level) => {
  const { ok, exercise } = await validator.validate(candidate(level), settings(level));
  expect(ok).toBe(true);
  expect(PublicExerciseSchema.parse(exercise.public)).toMatchObject({ level, provenance: 'generated', checks: 'verified' });
  expect(Object.keys(exercise.public.languages)).toEqual(['Python', 'JavaScript']);
  expect(exercise.public.starters.Python).toContain('reading = int(input())');
  expect(exercise.cases).toHaveLength(5);
  // Nothing private is part of what learners receive.
  expect(JSON.stringify(exercise.public)).not.toMatch(/result = |gap|state = |boundary/i);
});

describe('a question is discarded when', () => {
  test.each([
    ['it is for another level', { level: 'Challenge' }, 'incomplete'], ['its prompt is missing', { prompt: ' ' }, 'incomplete'], ['it has one test', { tests: [boundary] }, 'too few'],
    ['a test repeats an example', { tests: [boundary, middle, { input: '4', output: '7', boundary: false }] }, 'repeat'], ['no test is a boundary', { tests: [{ ...boundary, boundary: false }, middle] }, 'boundary'],
    ['constant output would pass', { examples: [{ input: '1', output: '5' }], tests: [{ input: '2', output: '5', boundary: true }, { input: '3', output: '5', boundary: false }] }, 'ignores the input'],
    ['repeating the input would pass', { examples: [{ input: '1', output: '1' }], tests: [{ input: '2', output: '2', boundary: true }, { input: '3', output: '3', boundary: false }] }, 'ignores the input'],
    ['the prompt shows the solution', { prompt: 'Read one integer and print it plus three.\nresult = n + 3 is the main step.', references: [{ language: 'Python', source: 'n = int(input())\nresult = n + 3 is\nprint(result)' }] }, 'gives the answer'],
    ['the hint has an answer label', { hint: 'Answer: add three to the value.' }, 'gives the answer'],
    ['no reference uses the chosen language', { references: candidate('Practice').references.slice(1) }, 'no reference program in Python'],
    ['its reference is mistaken', { references: [{ language: 'Python', source: 'n = int(input())\nprint(n + 4)' }] }, 'expected output'],
    ['its reference does not finish normally', { references: [{ language: 'Python', source: 'n = int(input())\nprint(n + 3)\nraise SystemExit(3)' }] }, 'expected output'],
    ['its reference does not parse', { references: [{ language: 'Python', source: 'n = int(input()\nprint(n + 3)' }] }, 'expected output'],
  ])('%s', async (_, overrides, note) => {
    expect(await check(overrides)).toEqual({ ok: false, note: expect.stringContaining(note) });
  });
  test('it repeats another question, ignoring case and punctuation', async () => {
    expect(await check({}, { avoid: [candidate('Practice').prompt.toUpperCase().replace('.', '!')] })).toMatchObject({ ok: false, note: expect.stringContaining('repeats') });
  });
  test('its solution uses something the original forbids', async () => {
    const references = [{ language: 'Python', source: 'n = int(input())\nprint(sum([n, 3]))' }];
    expect(await check({ references }, { restrictions: 'Do not use sum().' })).toMatchObject({ ok: false, note: expect.stringContaining('restriction') });
    expect((await check({ references }, { restrictions: 'You must read one line.' })).ok).toBe(true);
  });
  test('its tests do not notice a changed program', async () => {
    // Every value is at or below zero, so the comparison with 5 is never exercised.
    const weak = {
      examples: [{ input: '-1', output: '-1 low' }], tests: [{ input: '-2', output: '-2 low', boundary: true }, { input: '-3', output: '-3 low', boundary: false }],
      references: [{ language: 'Python', source: 'n = int(input())\nprint(n, "low" if n < 5 else "high")' }],
    };
    expect(await check(weak)).toMatchObject({ ok: false, note: expect.stringContaining('do not notice') });
  });
  test('the sandbox fails or is missing', async () => {
    fake.behavior.mode = 'down';
    expect(await check({})).toMatchObject({ ok: false, note: expect.stringContaining('sandbox was not available') });
    fake.behavior.mode = 'ok';
    const none = createCodeRunner({ env: {} });
    expect(await createProblemValidator({ runner: none }).validate(candidate('Practice'), settings('Practice'))).toMatchObject({ ok: false, note: expect.stringContaining('not available') });
    none.close();
  });
});

test('a language whose own reference fails is not offered', async () => {
  const [python] = candidate('Practice').references;
  const { exercise } = await check({ references: [python, { language: 'JavaScript', source: 'console.log(1)' }] });
  expect(Object.keys(exercise.public.languages)).toEqual(['Python']);
});

test('deleting the source stops the checks', async () => {
  const stop = new AbortController();
  fake.behavior.mode = 'slow';
  const work = check({}, { signal: stop.signal });
  stop.abort(new Error('deleted'));
  await expect(work).rejects.toThrow('deleted');
  fake.behavior.mode = 'ok';
});

test('restricted names come only from sentences that forbid something', () => {
  expect(forbiddenNames('Do not use sum() or `sorted`.\nYou must use len().\nWithout calling Math.max()')).toEqual(['sum', 'sorted', 'Math.max']);
  expect(forbiddenNames('')).toEqual([]);
});
test('trivial programs are recognized from the cases alone', () => {
  const cases = (...pairs) => pairs.map(([input, output]) => ({ input, output }));
  expect(trivialProgramPasses(cases(['1', ''], ['2', '\n']))).toBe(true);
  expect(trivialProgramPasses(cases(['3\n1', '3'], ['4\n2', '4']))).toBe(true);
  expect(trivialProgramPasses(cases(['3\n1', '4'], ['4\n2', '6']))).toBe(false);
});
test('changed programs differ from the original in one place', () => {
  const source = 'n = int(input())\nif n <= 0:\n    print(n + 1)';
  const changed = mutantsOf(source);
  expect(changed.length).toBeGreaterThan(1);
  for (const program of changed) expect(program).not.toBe(source);
  expect(mutantsOf('print(input())')).toEqual([]);
});
test('input fields are used only when they describe every input', () => {
  const fields = [{ name: 'limit', type: 'int' }, { name: 'values', type: 'ints' }];
  expect(usableFields(fields, ['3\n1 2 3', '0\n'])).toEqual(fields);
  expect(usableFields(fields, ['3\nx'])).toEqual([]);
  expect(usableFields(fields, ['3\n1\n2'])).toEqual([]);
  expect(usableFields([{ name: '__proto__', type: 'int' }], ['1'])).toEqual([]);
  expect(usableFields([{ name: 'class', type: 'int' }], ['1'])).toEqual([]);
  expect(usableFields('x', ['1'])).toEqual([]);
});
