import { useId } from 'react';

const SUBMISSION = { pending: 'Not submitted yet', submitted: 'Submitted', unavailable: 'Unavailable' };

/** The count, the dot and the names all come from the same versioned roster object. */
export default function ParticipantRoster({ roster, selfId, connection, submission }) {
  const headingId = useId();
  const stale = connection?.status !== 'live';
  const states = new Map(submission?.participants.map((p) => [p.participantId, p.state]));

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <h2 id={headingId} className="type-section">Participants</h2>
      {!roster ? (
        <p className="text-ink-muted">Waiting for the participant list…</p>
      ) : (
        <>
          <p className="flex items-center gap-2 type-label">
            <span className={`csr-dot ${stale ? 'csr-dot-stale' : 'csr-dot-active'}`} aria-hidden="true" />
            <span>{roster.activeCount} active</span>
          </p>
          {stale && <p className="type-caption text-ink-muted">Last updated before the connection dropped</p>}
          {roster.participants.length === 0 && <p className="text-ink-muted">No one is here yet.</p>}
          <ul aria-label="Participant names" className="flex flex-col">
            {roster.participants.map((person) => {
              const away = person.connection === 'reconnecting';
              const state = SUBMISSION[states.get(person.id)];
              return (
                <li key={person.id} className="min-w-0 border-b border-line py-2 last:border-b-0">
                  <p className="wrap-anywhere">
                    <span className={away ? 'text-ink-muted' : 'type-label'}>{person.displayName}</span>
                    {person.isOwner && <span className="type-caption text-ink-muted"> · Host</span>}
                    {person.id === selfId && <span className="type-caption text-ink-muted"> · You</span>}
                  </p>
                  {(away || state) && (
                    <p className="flex flex-wrap gap-x-3 type-caption text-ink-muted">
                      {away && <span className="text-issue">Reconnecting…</span>}
                      {state && <span>{state}</span>}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
