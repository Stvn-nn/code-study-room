import { useEffect, useId, useRef, useState } from 'react';
import Icon from '../Icon.jsx';

// The room settings for the host. Session settings and the unit choice are passed in as children.
const LEVEL_REASON = {
  preparing: 'is still being prepared.',
  unavailable: 'is not available for this question.',
};

function ClassSubmission({ session, submission, live, busy, onForceSubmit }) {
  const roundId = session.round.id;
  const [asking, setAsking] = useState(null); // the round the host is being asked about
  const startRef = useRef(null);
  const cancelRef = useRef(null);
  const statusRef = useRef(null);
  const nextFocus = useRef(null);
  const confirming = asking === roundId;
  const current = submission?.roundId === roundId ? submission : null;
  const collection = current?.collection ?? null;
  const collecting = collection?.status === 'collecting';

  useEffect(() => {
    const target = nextFocus.current;
    nextFocus.current = null;
    if (target === 'cancel') cancelRef.current?.focus();
    if (target === 'start') startRef.current?.focus();
    if (target === 'status') statusRef.current?.focus();
  }, [confirming]);

  const answer = (collect) => {
    nextFocus.current = collect ? 'status' : 'start';
    setAsking(null);
    if (collect) onForceSubmit();
  };

  let status = 'No class submission yet for this question.';
  if (collection) {
    const total = current.participants.length;
    const received = current.participants.filter((p) => p.state === 'submitted').length;
    const missing = current.participants.filter((p) => p.state === 'unavailable').map((p) => p.displayName);
    status = collecting
      ? `Collecting work: ${received} of ${total} received.`
      : `Class submission finished: ${received} of ${total} received.`;
    if (!collecting && missing.length) status += ` Not received from ${missing.join(', ')}. They can still submit.`;
  }

  return (
    <div className="flex flex-col gap-2">
      {confirming ? (
        <div className="csr-notice flex flex-col gap-2">
          <p>Collect everyone’s current code for this question now? This cannot be undone.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="csr-btn csr-btn-primary" disabled={!live} onClick={() => answer(true)}>Collect now</button>
            <button ref={cancelRef} type="button" className="csr-btn csr-btn-secondary" onClick={() => answer(false)}>Cancel</button>
          </div>
        </div>
      ) : (
        <div>
          <button
            ref={startRef} type="button" className="csr-btn csr-btn-secondary"
            disabled={!live || collecting} aria-busy={collecting || busy === 'collect'}
            onClick={() => { nextFocus.current = 'cancel'; setAsking(roundId); }}
          >
            Submit for everyone
          </button>
        </div>
      )}
      <p ref={statusRef} role="status" aria-label="Class submission" tabIndex={-1} className="type-caption">{status}</p>
    </div>
  );
}

function PublishedSets({ sets, activeId, live, onSelectSet, onRemoveSet }) {
  const [chosen, setChosen] = useState('');
  const [deleting, setDeleting] = useState(null);
  const id = useId();
  const set = sets.find((s) => s.id === chosen) ?? sets.find((s) => s.id === activeId) ?? sets[0];

  return (
    <div className="flex flex-col gap-2">
      <label className="csr-label" htmlFor={id}>Published sets</label>
      <select id={id} className="csr-field w-full" value={set.id} onChange={(e) => { setChosen(e.target.value); setDeleting(null); }}>
        {sets.map((s) => (
          <option key={s.id} value={s.id}>{s.checks === 'none' ? `${s.title} (no automatic checks)` : s.title}</option>
        ))}
      </select>
      {deleting === set.id ? (
        <div className="csr-notice flex flex-col gap-2">
          <p className="break-words">Delete “{set.title}” for everyone?</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="csr-btn csr-btn-secondary" disabled={!live} onClick={() => { setDeleting(null); onRemoveSet(set.id); }}>
              Confirm delete
            </button>
            <button type="button" className="csr-btn csr-btn-quiet" onClick={() => setDeleting(null)}>Keep set</button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="csr-btn csr-btn-secondary" disabled={!live || set.id === activeId} onClick={() => onSelectSet(set.id)}>
            Use this set
          </button>
          <button type="button" className="csr-btn csr-btn-quiet" disabled={!live} onClick={() => setDeleting(set.id)}>Delete set</button>
        </div>
      )}
    </div>
  );
}

export default function OwnerControls({
  session, solo, submission, pendingLevel, connection, busy, children,
  onSetLevel, onForceSubmit, onSelectSet, onRemoveSet, onOpenUpload,
}) {
  const id = useId();
  const live = connection.status === 'live';
  const blocked = session.levels.filter((l) => l.status !== 'ready' && l.level !== session.level);
  const sets = session.host?.sets ?? [];

  return (
    <section aria-label="Host controls" className="flex min-w-0 flex-col gap-5">
      <h2 className="sr-only">Host controls</h2>
      {!live && <p className="type-caption text-ink-muted">Controls return when the connection is back.</p>}

      <div role="group" aria-labelledby={`${id}-difficulty`} className="flex flex-col gap-2">
        <span id={`${id}-difficulty`} className="type-section">Difficulty</span>
        <div className="csr-segments">
          {session.levels.map(({ level, status }) => (
            // Buttons stay clickable while a change is pending: the latest choice wins.
            <button
              key={level} type="button" className="csr-btn csr-segment"
              aria-pressed={session.level === level} aria-busy={pendingLevel === level && session.level !== level}
              aria-describedby={status !== 'ready' && session.level !== level ? `${id}-${level}` : undefined}
              disabled={!live || (status !== 'ready' && session.level !== level)}
              onClick={() => onSetLevel(level)}
            >
              {level}
            </button>
          ))}
        </div>
        <p className="type-caption text-ink-muted">
          {solo
            ? 'Changing difficulty replaces the question. Your current draft is saved.'
            : 'Changing difficulty replaces the question for everyone. Current drafts are saved.'}
        </p>
        {blocked.map(({ level, status }) => (
          <p key={level} id={`${id}-${level}`} className="type-caption text-ink-muted">{`${level} ${LEVEL_REASON[status]}`}</p>
        ))}
        <p role="status" className="type-caption">
          {pendingLevel && pendingLevel !== session.level ? `Changing to ${pendingLevel}…` : ''}
        </p>
      </div>

      {children && <div className="csr-work-settings">{children}</div>}

      <div className="csr-section flex min-w-0 flex-col gap-4">
        {session.host?.reviewSuggested && (
          <p className="csr-notice">Some participants would like to review this concept again.</p>
        )}

        {!solo && (
          <ClassSubmission
            session={session} submission={submission} live={live} busy={busy} onForceSubmit={onForceSubmit}
          />
        )}

        {sets.length > 0 && (
          <PublishedSets sets={sets} activeId={session.setId} live={live} onSelectSet={onSelectSet} onRemoveSet={onRemoveSet} />
        )}

        {onOpenUpload && (
          <div>
            <button type="button" className="csr-btn csr-btn-secondary" disabled={!live} onClick={onOpenUpload}>
              <Icon name="upload" /> Custom study
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
