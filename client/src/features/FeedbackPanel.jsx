import { useEffect, useId, useRef } from 'react';

const OUTCOMES = {
  passed: 'Every checked case matched',
  different: 'A result came out differently',
  compile_error: 'The code did not compile',
  runtime_error: 'The program stopped with an error',
  timeout: 'The program ran out of time',
  output_limit: 'The program printed more than the limit',
  provider_error: 'Running code is unavailable',
  completed: 'Your program ran',
};
// Outcomes that come from the learner's program, where a hint can help.
const HINTABLE = ['different', 'compile_error', 'runtime_error', 'timeout', 'output_limit'];
const BUTTONS = { hint: 'Show a hint', concept: 'Explain the concept', repair: 'Show a targeted repair' };
const TITLES = { hint: 'Hint', concept: 'Concept', repair: 'Targeted repair' };

function Block({ label, text }) {
  const id = useId();
  return (
    <div className="min-w-0">
      <p id={id} className="type-caption text-ink-muted">{label}</p>
      {/* Focusable so a long value can be scrolled with the keyboard. */}
      <pre role="group" aria-labelledby={id} tabIndex={0} className="csr-evidence">
        {text === '' ? <span className="text-ink-muted">(nothing printed)</span> : text}
      </pre>
    </div>
  );
}

function Case({ item }) {
  const example = item.visibility === 'example';
  return (
    <li className="flex min-w-0 flex-col gap-2 border-b border-line py-3">
      <p className="wrap-anywhere">
        <span className="type-label">{example ? item.label : `Private check: ${item.label}`}</span>
        {' '}
        <span className={item.matched ? 'text-success' : 'text-issue'}>
          {item.matched ? '✓ Matched' : '≠ Came out differently'}
        </span>
      </p>
      {/* Private cases never show data, whatever arrives. */}
      {example && [item.input, item.expected, item.observed].some((v) => v !== undefined) && (
        <>
          {item.input !== undefined && <Block label="Input" text={item.input} />}
          {/* The two outputs stay together, so they can be compared line by line. */}
          <div className="csr-compare" data-testid="outputs">
            {item.expected !== undefined && <Block label="Expected output" text={item.expected} />}
            {item.observed !== undefined && <Block label="Your output" text={item.observed} />}
          </div>
        </>
      )}
    </li>
  );
}

function Outcome({ result }) {
  const { status, kind, message, evidence } = result;
  const custom = kind === 'custom';
  const unchecked = kind === 'unchecked';
  return (
    <>
      <h3 className={status === 'passed' ? 'text-success' : undefined}>{OUTCOMES[status]}</h3>
      {message && <p>{message}</p>}
      {status === 'provider_error' && (
        <p className="csr-notice">This is a problem with the code running service, not with your code. Try again in a moment.</p>
      )}
      {custom && <p className="type-caption text-ink-muted">This run used your own input, so it was not checked against the question.</p>}
      {unchecked && <p className="type-caption text-ink-muted">This question has no automatic checks. Compare the output with the question yourself.</p>}
      {evidence.line !== undefined && <p>Look around line {evidence.line}.</p>}
      {evidence.compilerOutput && <Block label="Compiler message" text={evidence.compilerOutput} />}
      {evidence.stderr && <Block label="Error output" text={evidence.stderr} />}
      {(evidence.stdout || (status === 'completed' && !evidence.stderr)) && (
        <Block label="Printed output" text={evidence.stdout ?? ''} />
      )}
      {evidence.cases.length > 0 && (
        <ul aria-label="Checked cases" className="flex flex-col">
          {evidence.cases.map((item, index) => <Case key={`${index}-${item.label}`} item={item} />)}
        </ul>
      )}
    </>
  );
}

export default function FeedbackPanel({ run, revealed = [], busy = false, hintsAllowed = true, error = null, onReveal }) {
  const headingId = useId();
  const result = run.status === 'done' ? run.result : null;
  const next = result?.attemptId ? (revealed.length ? revealed.at(-1).next : result.nextFeedback) : null;

  // Move focus to a level the learner just asked for, and to nothing else.
  const asked = useRef(null);
  const items = useRef({});
  useEffect(() => {
    if (!asked.current) return;
    const { level, attemptId } = asked.current;
    if (result?.attemptId !== attemptId || error) asked.current = null;
    else if (revealed.some((f) => f.level === level)) {
      asked.current = null;
      items.current[level]?.focus();
    }
  }, [revealed, result, error]);

  const reveal = () => {
    if (busy) return;
    asked.current = { level: next, attemptId: result.attemptId };
    onReveal(next);
  };

  return (
    <section aria-labelledby={headingId} className="csr-section flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="type-section">Feedback</h2>

      {run.stale && run.status === 'done' && (
        <p className="csr-notice">You have edited your code since this run. Run it again to check the new version.</p>
      )}

      <div aria-live="polite" className="flex min-w-0 flex-col gap-3">
        {run.status === 'running' && <p className="text-ink-muted">Running your code…</p>}
        {!result && run.status !== 'running' && (
          <p className="text-ink-muted">Run your code to see what happens. Feedback appears here.</p>
        )}
        {result && <Outcome result={result} />}
      </div>

      {result && revealed.length > 0 && (
        <ol className="flex flex-col gap-3">
          {revealed.map((feedback) => (
            <li
              key={feedback.level} ref={(node) => { items.current[feedback.level] = node; }} tabIndex={-1}
              className="min-w-0 rounded-field bg-surface-muted p-4 wrap-anywhere"
            >
              <h3>{feedback.confident ? TITLES[feedback.level] : `${TITLES[feedback.level]}: a question to consider`}</h3>
              {!feedback.confident && (
                <p className="type-caption text-ink-muted">The result could have more than one cause, so start with this question.</p>
              )}
              <p className="whitespace-pre-wrap">{feedback.text}</p>
              {feedback.invariant && (
                <p className="pt-2"><span className="type-label">Rule to keep in mind: </span>{feedback.invariant}</p>
              )}
              {feedback.source && (
                <p className="pt-2 type-caption text-ink-muted">
                  From {feedback.source.label}{feedback.source.page ? `, page ${feedback.source.page}` : ''}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}

      {result && !hintsAllowed && HINTABLE.includes(result.status) && (
        <p className="text-ink-muted">Hints are off for this session.</p>
      )}
      {error && <p role="alert" className="csr-notice">{error.message}</p>}
      {result && hintsAllowed && next && (
        <div>
          <button type="button" className="csr-btn csr-btn-secondary" aria-busy={busy} onClick={reveal}>
            {BUTTONS[next]}
          </button>
        </div>
      )}
    </section>
  );
}
