import { useCallback, useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../Icon.jsx';

const SUBMISSION = { pending: 'Not submitted yet', submitted: 'Submitted', unavailable: 'Unavailable' };
// How many active people show before the rest are behind "More".
const SHOWN = 3;

export const initialOf = (name) => [...name.trim()][0]?.toUpperCase() ?? '?';

/** True while the element holds more than it shows, so the keyboard needs a way to scroll it. */
function useScrolls() {
  const [scrolls, setScrolls] = useState(false);
  const [node, setNode] = useState(null);
  const measure = useCallback(() => setScrolls(Boolean(node) && node.scrollHeight > node.clientHeight), [node]);
  useLayoutEffect(measure);
  // The cap follows the window height.
  useLayoutEffect(() => {
    if (!node) return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [node, measure]);
  return [scrolls, setNode];
}

function Person({ person, isSelf, state }) {
  const away = person.connection === 'reconnecting';
  return (
    <li className="csr-name">
      <span className="csr-avatar" aria-hidden="true">{initialOf(person.displayName)}</span>
      <div className="min-w-0">
        <p className="flex min-w-0 flex-wrap items-center gap-x-3 wrap-anywhere">
          <span className={`min-w-0 ${away ? 'text-ink-muted' : ''}`}>
            {person.displayName}{isSelf && ' (you)'}
          </span>
          {person.isOwner && <>{' '}<span className="csr-tag">Host</span></>}
        </p>
        {(away || state) && (
          <p className="flex flex-wrap gap-x-3 type-caption text-ink-muted">
            {away && <span className="text-issue">Reconnecting…</span>}
            {state && <span>{state}</span>}
          </p>
        )}
      </div>
    </li>
  );
}

/** The count, the dot and the names all come from the same versioned roster object. */
export default function ParticipantRoster({ roster, selfId, connection, submission, headingRef, onRemove = null }) {
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);
  const [scrolls, listRef] = useScrolls();
  const toggle = useRef(null);
  const stale = connection?.status !== 'live';
  const states = new Map(submission?.participants.map((p) => [p.participantId, p.state]));
  const people = roster?.participants ?? [];
  const active = people.filter((person) => person.connection === 'active');
  const canExpand = active.length > SHOWN;
  // Without a More button there is nothing expanded, so a list that grows again starts short.
  if (expanded && !canExpand) setExpanded(false);
  const open = expanded && canExpand;

  // The first active people, and anyone reconnecting, who is never hidden. The order stays the roster's.
  const first = new Set(active.slice(0, SHOWN).map((person) => person.id));
  const shown = open ? people : people.filter((person) => person.connection !== 'active' || first.has(person.id));
  const removable = people.some((person) => !person.isOwner && person.id !== selfId);

  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h2 id={headingId} ref={headingRef} tabIndex={-1} className="type-section">Participants</h2>
        {roster && (
          <p className="flex items-center gap-2">
            <span className={`csr-dot ${stale ? 'csr-dot-stale' : 'csr-dot-active'}`} aria-hidden="true" />
            <span>{roster.activeCount} active</span>
          </p>
        )}
      </div>
      {!roster ? (
        <p className="text-ink-muted">Waiting for the participant list…</p>
      ) : (
        <>
          {stale && <p className="type-caption text-ink-muted">Last updated before the connection dropped</p>}
          {people.length === 0 && <p className="text-ink-muted">No one is here yet.</p>}
          <ul
            id={listId} ref={listRef} aria-label="Participant names" className="csr-names"
            tabIndex={scrolls ? 0 : undefined}
          >
            {shown.map((person) => (
              <Person
                key={person.id} person={person} isSelf={person.id === selfId}
                state={SUBMISSION[states.get(person.id)]}
              />
            ))}
          </ul>
          {(canExpand || onRemove) && (
            <div className="flex flex-wrap items-center gap-3">
              {canExpand && (
                <button
                  ref={toggle} type="button" className="csr-btn csr-btn-quiet csr-btn-flush" aria-expanded={open} aria-controls={listId}
                  onClick={() => setExpanded(!open)}
                >
                  {open ? 'Show less' : `More (${active.length - SHOWN})`}
                  <Icon name={open ? 'chevron-up' : 'chevron-down'} />
                </button>
              )}
              {onRemove && (
                <button
                  type="button" className="csr-btn csr-btn-danger-soft ml-auto" aria-haspopup="dialog"
                  disabled={!removable} onClick={onRemove}
                >
                  <Icon name="user-minus" /> Remove
                </button>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}
