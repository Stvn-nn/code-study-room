// The question, exactly as written. Everything here is untrusted text and is only ever rendered as text.
const PROVENANCE_LABEL = {
  curated: 'Curated exercise',
  preserved: 'Original question from your host',
  corrected: 'Correction approved by your host',
  generated: 'AI-generated variation',
  'host-reviewed': 'Reviewed by your host',
};

export function Block({ label, children }) {
  return (
    <pre className="csr-evidence type-code overflow-x-auto" role="group" tabIndex={0} aria-label={label}>
      <code>{children}</code>
    </pre>
  );
}

/** Plain text with whitespace kept. Fenced code stays whole, fences included, in a code block. */
export function PromptText({ text }) {
  return text.split(/(```[\s\S]*?```)/).map((part, index) => {
    if (part.startsWith('```') && part.endsWith('```') && part.length > 3) {
      return <Block key={index}>{part}</Block>;
    }
    const plain = part.replace(/^\n+|\n+$/g, '');
    return plain ? <p key={index} className="whitespace-pre-wrap break-words">{plain}</p> : null;
  });
}

export default function QuestionPanel({ round, language, reviewRequested, reviewDisabled, onRequestReview }) {
  const { exercise, task } = round;
  const support = exercise.languages[language];

  return (
    <section aria-label="Question" className="flex min-w-0 flex-col gap-3">
      <p className="type-caption text-ink-muted">{`${exercise.unitTitle} · ${exercise.level}`}</p>
      <h1 className="type-section break-words">{exercise.title}</h1>
      <p className="type-caption text-ink-muted">
        {PROVENANCE_LABEL[exercise.provenance]}
        {exercise.checks === 'none' ? ' · No automatic checks' : ''}
      </p>

      {task.instructions && <div className="type-label"><PromptText text={task.instructions} /></div>}
      <PromptText text={exercise.prompt} />

      {task.snippet && (
        <div className="flex flex-col gap-1">
          <h2 className="type-label">
            {task.kind === 'trace' ? 'Code to read' : 'Code to fix'}
            {` (${task.snippet.language})`}
          </h2>
          <Block label="Code for this task">{task.snippet.source}</Block>
        </div>
      )}
      {task.input !== null && (
        <div className="flex flex-col gap-1">
          <h2 className="type-label">Input for this task</h2>
          <Block label="Task input">{task.input}</Block>
        </div>
      )}

      {exercise.inputDescription && (
        <div>
          <h2 className="type-label">Input</h2>
          <p className="whitespace-pre-wrap break-words">{exercise.inputDescription}</p>
        </div>
      )}
      {exercise.outputDescription && (
        <div>
          <h2 className="type-label">Output</h2>
          <p className="whitespace-pre-wrap break-words">{exercise.outputDescription}</p>
        </div>
      )}

      {exercise.examples.map((example, index) => (
        <div key={index} className="flex flex-col gap-1">
          <h2 className="type-label">{`Example ${index + 1}`}</h2>
          <p className="type-caption text-ink-muted">Input</p>
          <Block label={`Example ${index + 1} input`}>{example.input}</Block>
          <p className="type-caption text-ink-muted">Output</p>
          <Block label={`Example ${index + 1} output`}>{example.output}</Block>
          {example.note && <p className="type-caption whitespace-pre-wrap">{example.note}</p>}
        </div>
      ))}

      {exercise.restrictions.length > 0 && (
        <div>
          <h2 className="type-label">Restrictions</h2>
          <ul className="list-disc pl-5">
            {exercise.restrictions.map((rule, index) => <li key={index} className="whitespace-pre-wrap break-words">{rule}</li>)}
          </ul>
        </div>
      )}

      {support?.note && (
        <p className="csr-notice whitespace-pre-wrap">{`${language}: ${support.note}`}</p>
      )}

      <div>
        <button
          type="button" className="csr-btn csr-btn-quiet" aria-pressed={reviewRequested} disabled={reviewDisabled}
          onClick={() => onRequestReview(!reviewRequested)}
        >
          Review this concept again
        </button>
      </div>
    </section>
  );
}
