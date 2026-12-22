import { describe, expect, test } from 'vitest';
import { RunResultSchema } from '@codestudy/shared';
import { describeRun, judgeChecked, judgeTrace } from './evaluation.js';
import { content, units } from './testing/content.js';

const exercise = content.exercise(units[0].id, 'Foundation');
const done = (stdout) => ({ status: 'completed', stdout, stderr: '', signal: null, line: null });
const results = (make) => ({ status: 'ok', cases: exercise.cases.map(make) });
const publish = ({ status, message, evidence }, kind = 'checked') => RunResultSchema.parse({
  runId: 'r', roundId: 'o', attemptId: null, kind, status, message, evidence, nextFeedback: null, finishedAt: 1,
});

describe('checked runs', () => {
  test('matching output passes, whatever the line endings', () => {
    const run = judgeChecked(exercise, 'Python', results((c) => done(`${c.output.replaceAll('\n', '\r\n')}  \r\n`)));
    expect(publish(run).status).toBe('passed');
    expect(run.evidence.cases).toHaveLength(exercise.cases.length);
  });
  test('examples show their data, private cases show only a label', () => {
    const run = judgeChecked(exercise, 'Python', results(() => done('SOMETHING ELSE')));
    expect(publish(run)).toMatchObject({ status: 'different', message: expect.stringContaining('Example 1') });
    const [example, hidden] = [run.evidence.cases[0], run.evidence.cases.at(-1)];
    expect(example).toMatchObject({ expected: exercise.cases[0].output, observed: 'SOMETHING ELSE' });
    expect(Object.keys(hidden).sort()).toEqual(['label', 'matched', 'visibility']);
  });
  test('an error on a private case never shows its message, because it can repeat the input', () => {
    const hidden = exercise.cases.find((c) => c.visibility === 'private');
    const run = judgeChecked(exercise, 'Python', results((c) => (c.id === hidden.id
      ? { ...done(hidden.input), status: 'runtime_error', stderr: `ValueError: ${hidden.input}`, line: 3 } : done(c.output))));
    const sent = publish(run);
    expect(sent).toMatchObject({ status: 'runtime_error', evidence: { line: 3 } });
    expect(sent.evidence).not.toHaveProperty('stderr');
    expect(sent.message).toContain(hidden.label);
    expect(JSON.stringify(sent)).not.toContain(hidden.input.trim());
  });
  test('an error on an example shows its message and line', () => {
    const run = judgeChecked(exercise, 'Python', results(() => ({ ...done(''), status: 'runtime_error', stderr: 'IndexError: x', line: 2 })));
    expect(publish(run)).toMatchObject({ status: 'runtime_error', evidence: { stderr: 'IndexError: x', line: 2 } });
  });
  test('compiler, time limit, output limit and outage stay distinct', () => {
    expect(publish(judgeChecked(exercise, 'C', { status: 'compile_error', compilerOutput: 'main.c:1:1: error', line: 1 })))
      .toMatchObject({ status: 'compile_error', message: expect.stringContaining('compiler'), evidence: { cases: [], line: 1 } });
    for (const status of ['timeout', 'output_limit']) {
      expect(publish(judgeChecked(exercise, 'C', results(() => ({ ...done(''), status })))).status).toBe(status);
    }
    const outage = judgeChecked(exercise, 'C', { status: 'provider_error' });
    expect(publish(outage)).toMatchObject({ status: 'provider_error', message: expect.stringContaining('Your code is safe') });
    expect(outage.observed).toBeNull();
  });
});

test('a custom run shows output and is never compared', () => {
  const run = describeRun('Python', { status: 'ok', cases: [done('hello\r\nthere\r\n')] });
  expect(publish(run, 'custom')).toMatchObject({ status: 'completed', evidence: { cases: [], stdout: 'hello\nthere\n' } });
  const stopped = describeRun('Python', { status: 'ok', cases: [{ ...done('partial'), status: 'runtime_error', stderr: 'KeyError', line: 4 }] });
  expect(publish(stopped, 'custom')).toMatchObject({ status: 'runtime_error', evidence: { stdout: 'partial', stderr: 'KeyError', line: 4 } });
});

test('a trace is compared without sending the recorded answer', () => {
  const round = { task: { input: '3\n' }, secret: { answer: '1\n2' } };
  expect(publish(judgeTrace(round, '1\r\n2\n'), 'trace').status).toBe('passed');
  const sent = publish(judgeTrace(round, '1 2'), 'trace');
  expect(sent.status).toBe('different');
  expect(sent.evidence.cases[0]).not.toHaveProperty('expected');
  expect(JSON.stringify(sent)).not.toContain('1\\n2');
});
test('results never use the word this project avoids', () => {
  const all = [judgeChecked(exercise, 'Python', results(() => done('x'))), judgeTrace({ task: { input: '' }, secret: { answer: 'a' } }, 'b')];
  expect(JSON.stringify(all.map((r) => r.message))).not.toMatch(/wrong|fail/i);
});
