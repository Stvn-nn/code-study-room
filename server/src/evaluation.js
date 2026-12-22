// Turn sandbox outcomes into a public result and private evidence.
// Private cases never expose their input, expected output, observed output or error text, because a
// learner's program could print its own input.
import { ERRORS, normalizeOutput } from '@codestudy/shared';
import { shorten } from './codeRunner.js';

const STOPPED = {
  runtime_error: 'stopped with an error',
  timeout: 'was still running when the time limit ended',
  output_limit: 'printed more than this room can show',
};
const STATUS_TEXT = {
  runtime_error: 'Your program started, then stopped with an error.',
  timeout: 'Your program was still running when the time limit ended.',
  output_limit: 'Your program printed more than this room can show.',
  completed: 'Your program finished.',
};
const optional = (name, value) => (value ? { [name]: value } : {});

export const outageResult = () => ({
  status: 'provider_error', message: ERRORS.RUNNER_UNAVAILABLE.message, evidence: { cases: [] }, observed: null,
});

function compileResult(language, { compilerOutput, line }) {
  const interpreted = language === 'Python' || language === 'JavaScript';
  return {
    status: 'compile_error',
    message: interpreted ? `${language} could not read the program, so nothing ran.` : 'The compiler stopped before your program ran.',
    evidence: { cases: [], ...optional('compilerOutput', shorten(compilerOutput)), ...optional('line', line) },
    observed: { compilerOutput, line },
  };
}

/** Check a program against every example and private test of a verified exercise. */
export function judgeChecked(exercise, language, result) {
  if (result.status === 'provider_error') return outageResult();
  if (result.status === 'compile_error') return compileResult(language, result);
  const checked = exercise.cases.map((c, i) => {
    const outcome = result.cases[i];
    const output = normalizeOutput(outcome.stdout);
    const matched = outcome.status === 'completed' && output === normalizeOutput(c.output);
    return { ...c, outcome, observed: output, matched };
  });
  const first = checked.find((c) => !c.matched) ?? null;
  const visible = first?.visibility === 'example';
  let status = 'passed';
  let message = 'Your output matches every checked case.';
  if (first && first.outcome.status === 'completed') {
    status = 'different';
    message = visible
      ? `${first.label} gives a different result. Compare your output with the expected output.`
      : `The examples match. A case that is not shown gives a different result: ${first.label}.`;
  } else if (first) {
    status = first.outcome.status;
    message = visible ? STATUS_TEXT[status] : `The examples match. In a case that is not shown, your program ${STOPPED[status]}: ${first.label}.`;
  }
  return {
    status,
    message,
    evidence: {
      ...(first && visible && status === 'runtime_error' ? optional('stderr', shorten(first.outcome.stderr)) : {}),
      ...(first && status === 'runtime_error' ? optional('line', first.outcome.line) : {}),
      cases: checked.map((c) => ({
        label: c.label, visibility: c.visibility, matched: c.matched,
        ...(c.visibility === 'example' ? { input: c.input, expected: c.output, observed: shorten(c.observed) } : {}),
      })),
    },
    observed: {
      outputs: Object.fromEntries(checked.map((c) => [c.id, c.outcome.status === 'completed' ? c.observed : null])),
      first: first && {
        id: first.id, label: first.label, visible, status: first.outcome.status,
        stderr: first.outcome.stderr, signal: first.outcome.signal, line: first.outcome.line,
      },
    },
  };
}

/** One run whose output is only shown: custom input, or an exercise without automatic checks. */
export function describeRun(language, result) {
  if (result.status === 'provider_error') return outageResult();
  if (result.status === 'compile_error') return compileResult(language, result);
  const [outcome] = result.cases;
  return {
    status: outcome.status,
    message: STATUS_TEXT[outcome.status],
    evidence: {
      cases: [], stdout: shorten(outcome.stdout.replace(/\r\n?/g, '\n')),
      ...optional('stderr', shorten(outcome.stderr)), ...optional('line', outcome.line),
    },
    observed: {
      first: outcome.status === 'completed' ? null : {
        id: null, label: null, visible: true, status: outcome.status, stderr: outcome.stderr, signal: outcome.signal, line: outcome.line,
      },
    },
  };
}

/** Compare a tracing answer without the sandbox. The recorded answer is never sent. */
export function judgeTrace(round, answer) {
  const observed = normalizeOutput(answer);
  const matched = observed === normalizeOutput(round.secret.answer);
  return {
    status: matched ? 'passed' : 'different',
    message: matched ? 'Your trace matches what the program prints.' : 'The program prints something different. Follow it one line at a time.',
    evidence: { cases: [{ label: 'This input', visibility: 'example', matched, input: round.task.input, observed: shorten(observed) }] },
    observed: { answer: observed },
  };
}
