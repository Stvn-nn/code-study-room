import { beforeEach, describe, expect, test } from 'vitest';
import { FEEDBACK_LEVELS, FeedbackSchema, LEVELS, normalizeOutput } from '@codestudy/shared';
import { describeRun, judgeChecked, judgeTrace } from './evaluation.js';
import { coach, createFeedbackEngine, diagnose, retrieveInvariant } from './feedbackEngine.js';
import { explainCompile, explainStop } from './diagnosis.js';
import { createRetriever } from './materials/knowledgeRetriever.js';
import { approvedSet, content, units } from './testing/content.js';

const retriever = createRetriever(units);
const exercises = units.flatMap((unit) => LEVELS.map((level) => content.exercise(unit.id, level)));
const loops = units.find((u) => u.title === 'Loops');
const countUp = content.exercise(loops.id, 'Foundation');
const roundOf = (exercise, secret = null) => ({ id: 'r', unitId: exercise.unit.id, exercise, secret, task: { input: exercise.cases[0].input } });
const done = (stdout) => ({ status: 'completed', stdout, stderr: '', signal: null, line: null });
const stopped = (stderr, extra = {}) => ({ ...done(''), status: 'runtime_error', stderr, ...extra });
/** Judge a program that gives `make(case)` for every case. */
const attempt = (exercise, make, language = 'Python') => ({
  kind: 'checked', round: roundOf(exercise), ...judgeChecked(exercise, language, { status: 'ok', cases: exercise.cases.map(make) }),
});
const asBug = (bug) => (c) => (bug.outputs[c.id] === null ? stopped('') : done(bug.outputs[c.id]));

let engine;
let ids;
beforeEach(() => { ids = 0; engine = createFeedbackEngine({ retriever, newId: () => `a${ids += 1}` }); });
const record = (run, participantId = 'ada') => engine.record({ roomId: 'room', participantId, ...run });
const reveal = (attemptId, level, extra = {}) => FeedbackSchema.parse(engine.reveal({ roomId: 'room', participantId: 'ada', attemptId, level, allowed: true, ...extra }));
const codeOf = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };
const allLevels = (run) => { const { attemptId } = record(run); return FEEDBACK_LEVELS.map((level) => reveal(attemptId, level)); };

describe('diagnosis from real evidence', () => {
  test('each known bug with visible output is recognized by its own signature', () => {
    let recognized = 0;
    for (const exercise of exercises) {
      for (const bug of exercise.commonBugs) {
        const found = diagnose(attempt(exercise, asBug(bug)));
        const visible = exercise.cases.some((c) => bug.outputs[c.id] && normalizeOutput(bug.outputs[c.id]) !== normalizeOutput(c.output));
        if (visible) { expect(found, bug.id).toMatchObject({ category: 'known-bug', confident: true, bug: { id: bug.id } }); recognized += 1; }
        else expect(found.category, bug.id).not.toBe('known-bug');
      }
    }
    expect(recognized).toBeGreaterThan(units.length * 4);
  });
  test('one case that does not fit removes the match', () => {
    const bug = countUp.commonBugs[0];
    const found = diagnose(attempt(countUp, (c) => (c.id === 't3' ? done('7 7 7') : asBug(bug)(c))));
    expect(found).toMatchObject({ category: 'unclear', confident: false, bug: null });
  });
  test('two bugs with the same evidence are ambiguous', () => {
    const [bug] = countUp.commonBugs;
    const twin = { ...countUp, commonBugs: [bug, { ...bug, id: 'twin' }] };
    expect(diagnose(attempt(twin, asBug(bug))).confident).toBe(false);
  });
  test('stopping where a known bug stops is not enough to name it', () => {
    const crash = { ...countUp.commonBugs[0], id: 'crash', outputs: Object.fromEntries(countUp.cases.map((c, i) => [c.id, i ? c.output : null])) };
    const exercise = { ...countUp, commonBugs: [crash] };
    const make = (c, i) => (i ? done(c.output) : stopped(''));
    expect(diagnose(attempt(exercise, make))).toMatchObject({ category: 'unclear', confident: false, bug: null });
    // A readable message still explains itself.
    expect(diagnose(attempt(exercise, (c, i) => (i ? done(c.output) : stopped('IndexError: list index out of range'))))).toMatchObject({ category: 'index-range', confident: true, bug: null });
  });
  test('general output shapes are recognized without a known bug', () => {
    const plain = { ...countUp, commonBugs: [] };
    expect(diagnose(attempt(plain, () => done(''))).category).toBe('no-output');
    expect(diagnose(attempt(plain, (c) => done(c.output.replaceAll('\n', ' ')))).category).toBe('format');
    expect(diagnose(attempt(plain, (c) => done(`Enter n: ${c.output}`))).category).toBe('extra-text');
    expect(diagnose(attempt(plain, () => done('banana')))).toMatchObject({ category: 'unclear', confident: false });
  });
  test('tracing the goal instead of the program is recognized', () => {
    const bug = countUp.commonBugs[0];
    const round = roundOf(countUp, { bugId: bug.id, caseId: 'e1', answer: bug.outputs.e1 });
    expect(diagnose({ kind: 'trace', round, ...judgeTrace(round, countUp.cases[0].output) })).toMatchObject({ category: 'traced-the-goal', confident: true });
    expect(diagnose({ kind: 'trace', round, ...judgeTrace(round, 'no idea') })).toMatchObject({ category: 'trace', confident: false });
  });
});

describe('compiler and runtime messages', () => {
  test.each([
    ['missing-semicolon', "main.cpp:3:5: error: expected ';' before 'return'"], ['missing-semicolon', 'main.cs(3,5): error CS1002: ; expected'],
    ['missing-semicolon', "Main.java:3: error: ';' expected"], ['missing-semicolon', 'main.c:3:5: error: expected ‘;’ before ‘return’'],
    ['undeclared-name', "main.cpp:3:5: error: 'total' was not declared in this scope"], ['undeclared-name', 'Main.java:3: error: cannot find symbol\n  symbol:   variable total'],
    ['indentation', 'IndentationError: expected an indented block'], ['missing-colon', "SyntaxError: expected ':'"],
    ['unclosed', "SyntaxError: '(' was never closed"], ['unclosed', 'Main.java:9: error: reached end of file while parsing'],
    ['type-mismatch', 'Main.java:3: error: incompatible types: String cannot be converted to int'], ['missing-return', 'Main.java:3: error: missing return statement'],
    ['syntax', 'SyntaxError: invalid syntax'],
  ])('%s from %s', (category, compilerOutput) => {
    const found = explainCompile({ compilerOutput, line: 3 });
    expect(found).toMatchObject({ category, confident: category !== 'syntax' });
    expect(found.texts.hint).toMatch(/\?/);
  });
  test('the first error decides, and the learner\'s own name is repeated', () => {
    const found = explainCompile({ compilerOutput: "main.cpp:3:5: error: 'total' was not declared in this scope\nmain.cpp:4:1: error: expected ';' before 'x'", line: 3 });
    expect(found.category).toBe('undeclared-name');
    expect(found.texts.hint).toContain('"total"');
    expect(found.texts.hint).toContain('on line 3');
  });
  test.each([
    ['input-conversion', 'TypeError: can only concatenate str (not "int") to str'], ['input-conversion', "TypeError: '<' not supported between instances of 'str' and 'int'"],
    ['number-format', "ValueError: invalid literal for int() with base 10: '3 4'"], ['number-format', 'java.lang.NumberFormatException: For input string: "3 4"'],
    ['index-range', 'IndexError: list index out of range'], ['index-range', 'java.lang.ArrayIndexOutOfBoundsException: 3'],
    ['division-by-zero', 'ZeroDivisionError: division by zero'], ['recursion-limit', 'RecursionError: maximum recursion depth exceeded'],
    ['missing-value', "TypeError: Cannot read properties of undefined (reading 'length')"], ['name-not-set', "NameError: name 'total' is not defined"],
    ['end-of-input', 'EOFError: EOF when reading a line'], ['missing-key', "KeyError: 'a'"],
  ])('%s from %s', (category, stderr) => {
    expect(explainStop({ status: 'runtime_error', stderr, line: 2, visible: true })).toMatchObject({ category, confident: true });
  });
  test('a signal or an unfamiliar error is never treated as certain', () => {
    expect(explainStop({ status: 'runtime_error', signal: 'SIGSEGV', visible: true })).toMatchObject({ category: 'memory-access', confident: false });
    expect(explainStop({ status: 'runtime_error', stderr: 'CustomThing: 5', visible: true })).toBeNull();
  });
  test('a time limit asks about the ending condition', () => {
    const [hint] = allLevels(attempt(countUp, () => ({ ...done(''), status: 'timeout' })));
    expect(hint.text).toMatch(/Which condition ends your loop/);
  });
});

describe('three levels', () => {
  test('one level opens at a time, in order, and repeats unchanged', () => {
    const { attemptId, nextFeedback } = record(attempt(countUp, asBug(countUp.commonBugs[0])));
    expect(nextFeedback).toBe('hint');
    expect(codeOf(() => reveal(attemptId, 'concept'))).toBe('PAYLOAD_INVALID');
    expect(codeOf(() => reveal(attemptId, 'repair'))).toBe('PAYLOAD_INVALID');
    const hint = reveal(attemptId, 'hint');
    expect(hint).toMatchObject({ level: 'hint', next: 'concept', confident: true });
    expect(hint).not.toHaveProperty('invariant');
    expect(reveal(attemptId, 'hint')).toEqual(hint);
    expect(codeOf(() => reveal(attemptId, 'repair'))).toBe('PAYLOAD_INVALID');
    const concept = reveal(attemptId, 'concept');
    const bug = countUp.commonBugs[0];
    expect(concept.invariant).toBe(loops.invariants.find((i) => i.id === bug.invariantId).statement);
    expect(concept.source.label).toContain('Loops');
    expect(reveal(attemptId, 'repair')).toMatchObject({ text: bug.repair, next: null });
    expect(reveal(attemptId, 'hint')).toEqual(hint);
  });
  test('ambiguous evidence asks questions at every level and says it is not certain', () => {
    for (const exercise of exercises) {
      for (const feedback of allLevels(attempt(exercise, (c, i) => done(`unexpected ${i}`)))) {
        expect(feedback.confident).toBe(false);
        expect(feedback.text).toMatch(/\?/);
      }
    }
  });
  test('hints can be turned off by the host', () => {
    const { attemptId } = record(attempt(countUp, () => done('x')));
    expect(codeOf(() => reveal(attemptId, 'hint', { allowed: false }))).toBe('HINTS_DISABLED');
  });
  test('success needs no help, and another person cannot open an attempt', () => {
    const passed = record(attempt(countUp, (c) => done(c.output)));
    expect(passed.nextFeedback).toBeNull();
    expect(codeOf(() => reveal(passed.attemptId, 'hint'))).toBe('NOT_FOUND');
    const { attemptId } = record(attempt(countUp, () => done('x')));
    expect(codeOf(() => reveal(attemptId, 'hint', { participantId: 'bo' }))).toBe('NOT_FOUND');
    expect(codeOf(() => reveal(attemptId, 'hint', { roomId: 'other' }))).toBe('NOT_FOUND');
    expect(codeOf(() => reveal('constructor', 'hint'))).toBe('NOT_FOUND');
  });
  test('a question from the host uses the host\'s hint and points to its page', () => {
    const { exercise } = approvedSet({ unitId: loops.id }).variants.Foundation;
    const round = { ...roundOf(countUp), exercise: { ...exercise, hints: { ...exercise.hints, hint: 'Is the wrong value printed first?' } } };
    const run = { kind: 'unchecked', round, ...describeRun('Python', { status: 'ok', cases: [done('5')] }) };
    const [hint, concept, repair] = allLevels(run);
    expect(hint.text).toBe('Is the unexpected value printed first?');
    expect(concept.source).toEqual({ label: 'Week 3', page: 2 });
    expect(repair.text).toMatch(/\?/);
  });
});

describe('privacy and wording', () => {
  const samples = (exercise) => [
    ...exercise.commonBugs.map(asBug), () => done(''), () => done('zz'), (c) => done(`Result: ${c.output}`),
    (c) => stopped(`ValueError: invalid literal for int() with base 10: ${JSON.stringify(c.input)}`),
    (c, i) => (i < exercise.cases.length - 1 ? done(c.output) : stopped(`NameError: name '${c.input.trim()}' is not defined`)),
    () => ({ ...done(''), status: 'timeout' }),
  ];
  test('no level contains private inputs, expected values, the reference or a bug program', () => {
    for (const unit of units) {
      for (const source of unit.exercises) {
        const exercise = content.exercise(unit.id, source.level);
        const shown = JSON.stringify([source.prompt, source.examples, source.inputDescription, source.outputDescription, source.hints, source.commonBugs.map((b) => [b.misconception, b.repair]), source.tests.map((t) => t.label), unit.invariants]);
        const secrets = [
          source.reference.source, ...source.commonBugs.map((b) => b.source), ...source.commonBugs.map((b) => b.id),
          // Short values such as "0" appear in ordinary sentences, so only distinctive ones prove anything.
          ...source.tests.flatMap((t) => [t.input.trim(), t.output]).filter((v) => v.length > 5 && !shown.includes(JSON.stringify(v).slice(1, -1))),
        ];
        for (const make of samples(exercise)) {
          const sent = JSON.stringify(allLevels(attempt(exercise, make)));
          for (const secret of secrets) expect(sent, source.id).not.toContain(JSON.stringify(secret).slice(1, -1));
          expect(sent).not.toMatch(/\bwrong\b/i);
        }
      }
    }
  });
  test('text from elsewhere is softened too', () => {
    expect(coach('That is Wrong. Not wrongly.')).toBe('That is unexpected. Not wrongly.');
  });
});

describe('attempt history', () => {
  test('outages and custom input never count', () => {
    const outage = record({ kind: 'checked', round: roundOf(countUp), ...judgeChecked(countUp, 'Python', { status: 'provider_error' }) });
    const custom = record({ kind: 'custom', round: roundOf(countUp), ...describeRun('Python', { status: 'ok', cases: [stopped('KeyError')] }) });
    expect([outage, custom]).toEqual([{ attemptId: null, nextFeedback: null }, { attemptId: null, nextFeedback: null }]);
    expect(engine.openUnits('room', 'ada').size).toBe(0);
  });
  test('a topic stays open for one person until a later attempt passes', () => {
    record(attempt(countUp, () => done('x')));
    expect([...engine.openUnits('room', 'ada')]).toEqual([loops.id]);
    expect(engine.openUnits('room', 'bo').size).toBe(0);
    record(attempt(countUp, (c) => done(c.output)));
    expect(engine.openUnits('room', 'ada').size).toBe(0);
  });
  test('a person under a new ID keeps their help and history, and the old ID opens nothing', () => {
    const { attemptId } = record(attempt(countUp, () => done('x')));
    const other = record(attempt(countUp, () => done('x')), 'bo').attemptId;
    const hint = reveal(attemptId, 'hint');
    engine.transfer('room', 'ada', 'ada-2');
    expect(reveal(attemptId, 'hint', { participantId: 'ada-2' })).toEqual(hint);
    expect([...engine.openUnits('room', 'ada-2')]).toEqual([loops.id]);
    expect(codeOf(() => reveal(attemptId, 'hint'))).toBe('NOT_FOUND');
    expect(engine.openUnits('room', 'ada').size).toBe(0);
    expect(codeOf(() => reveal(other, 'hint', { participantId: 'ada-2' }))).toBe('NOT_FOUND');
  });
  test('deleting a room removes attempts and history', () => {
    const { attemptId } = record(attempt(countUp, () => done('x')));
    engine.deleteRoom('room');
    expect(codeOf(() => reveal(attemptId, 'hint'))).toBe('NOT_FOUND');
    expect([engine.size(), engine.openUnits('room', 'ada').size]).toEqual([0, 0]);
  });
});

test('general advice names an invariant only when one clearly matches', () => {
  const round = roundOf(countUp);
  const texts = (concept) => ({ category: 'x', confident: true, bug: null, texts: { concept } });
  expect(retrieveInvariant(texts('Quantum entanglement'), round, retriever)).toBeNull();
  expect(loops.invariants.map((i) => i.id)).toContain(retrieveInvariant(texts(loops.invariants[1].explanation), round, retriever).id);
});
