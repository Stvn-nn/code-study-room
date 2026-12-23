import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import Icon from '../Icon.jsx';
import { initialOf } from './ParticipantRoster.jsx';
import { useModal } from './useModal.js';

/** What the server did, in words. `names` maps each requested ID to the name it had when asked. */
function outcome({ removed = [], unavailable = [] }, names) {
  const sentences = [];
  if (removed.length === 1) sentences.push(`${names.get(removed[0]) ?? 'One person'} was removed.`);
  else if (removed.length) sentences.push(`${removed.length} people were removed.`);
  if (unavailable.length === 1) sentences.push(`${names.get(unavailable[0]) ?? 'One person'} had already left.`);
  else if (unavailable.length) sentences.push(`${unavailable.length} people had already left.`);
  return sentences.join(' ');
}

/**
 * The content of the dialog, mounted only while it is open, so closing forgets the selection and message.
 * Nothing in here closes it: only Done, X and Escape do.
 */
function Picker({ roster, selfId, connection, pending, onRemove, onClose, titleId, descriptionId }) {
  const id = useId();
  const [selected, setSelected] = useState([]);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState('');
  // Where focus goes once a removal has been applied. The render that ends the request reads it.
  const wanted = useRef(null);
  const inFlight = useRef(false);
  const mounted = useRef(true);
  const focused = useRef(null);
  const boxes = useRef(new Map());
  const done = useRef(null);

  const people = (roster?.participants ?? []).filter((person) => !person.isOwner && person.id !== selfId);
  const present = new Set(people.map((person) => person.id));
  // Someone who left is no longer selected. A new arrival has a new ID, so they arrive unselected.
  if (selected.some((one) => !present.has(one))) setSelected(selected.filter((one) => present.has(one)));
  const chosen = selected.filter((one) => present.has(one));
  const busy = sending || Boolean(pending);
  const live = connection?.status === 'live';
  // While a request is out, the rows show what is in it, also after the dialog was reopened.
  const ticked = new Set(pending && !sending ? pending.participantIds : chosen);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useLayoutEffect(() => {
    const nearest = (index) => {
      const box = boxes.current.get(people[Math.min(index, people.length - 1)]?.id);
      return box && !box.disabled ? box : done.current;
    };
    if (wanted.current && !busy) {
      // The next person after the first one removed who is still here, then the closest before.
      const { order, gone, from } = wanted.current;
      const stays = (one) => present.has(one) && !gone.has(one);
      wanted.current = null;
      const next = order.slice(from).find(stays) ?? order.slice(0, from).reverse().find(stays);
      (boxes.current.get(next) ?? done.current)?.focus();
      return;
    }
    // Focus is moved only when the thing that held it is gone or unusable, so it stays in the dialog.
    const held = focused.current;
    if (held && (!held.isConnected || held.disabled)) {
      focused.current = null;
      (held.dataset.index === undefined ? done.current : nearest(Number(held.dataset.index)))?.focus();
    }
  });

  const toggle = (personId, on) => {
    if (busy) return;
    setSelected(on ? [...chosen, personId] : chosen.filter((one) => one !== personId));
  };

  const remove = async () => {
    if (inFlight.current || busy || !live || !chosen.length) return;
    inFlight.current = true;
    const order = people.map((person) => person.id);
    const ids = order.filter((one) => chosen.includes(one));
    const names = new Map(people.map((person) => [person.id, person.displayName]));
    setSending(true);
    setMessage('');
    try {
      const result = await onRemove(ids);
      // The dialog may have been closed meanwhile. The removal still happened; nothing here needs it.
      if (!mounted.current) return;
      const gone = new Set([...(result?.removed ?? []), ...(result?.unavailable ?? [])]);
      setSelected((now) => now.filter((one) => !gone.has(one)));
      setMessage(outcome(result ?? {}, names));
      const first = order.findIndex((one) => gone.has(one));
      if (first >= 0) wanted.current = { order, gone, from: first };
    } catch (error) {
      if (mounted.current) setMessage(`${error?.message ?? 'That did not work.'} The list shows who is still here.`);
    } finally {
      inFlight.current = false;
      if (mounted.current) setSending(false);
    }
  };

  const offline = !live && (connection?.status === 'offline'
    ? 'You are offline. People can be removed once the connection is back.'
    : 'Removing needs a live connection. It returns when the room reconnects.');
  // Remembers what holds focus, for the layout effect above. The dialog's parts stay its direct children.
  const follow = {
    onFocus: (event) => { focused.current = event.target; },
    onBlur: (event) => { if (focused.current === event.target && !event.target.disabled) focused.current = null; },
  };

  return (
    <>
      <div className="csr-dialog-head" {...follow}>
        <h2 id={titleId}>Remove participants</h2>
        <button type="button" className="csr-btn csr-btn-icon" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </button>
        <p id={descriptionId}>Select people to remove from this room.</p>
      </div>
      <div className="csr-dialog-body" {...follow}>
        {people.length === 0 ? (
          <p className="text-ink-muted">No other participants in this room</p>
        ) : (
          <ul aria-label="People you can remove" className="csr-picklist">
            {people.map((person, index) => {
              const away = person.connection === 'reconnecting';
              const nameId = `${id}-name-${person.id}`;
              const awayId = `${id}-away-${person.id}`;
              return (
                <li key={person.id}>
                  <label className="csr-pick">
                    <span className="csr-avatar" aria-hidden="true">{initialOf(person.displayName)}</span>
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      <span id={nameId}>{person.displayName}</span>
                      {away && <span id={awayId} className="block type-caption text-issue">Reconnecting…</span>}
                    </span>
                    <span className="csr-tick">
                      <input
                        ref={(node) => {
                          if (node) boxes.current.set(person.id, node);
                          return () => boxes.current.delete(person.id);
                        }}
                        type="checkbox" checked={ticked.has(person.id)} disabled={busy} data-index={index}
                        aria-labelledby={nameId} aria-describedby={away ? awayId : undefined}
                        onChange={(event) => toggle(person.id, event.target.checked)}
                      />
                      <Icon name="check" />
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <p role="status" aria-label="Removal status" className="csr-dialog-note">{message}</p>
      {offline && <p id={`${id}-offline`} className="csr-dialog-note type-caption text-issue">{offline}</p>}
      <div className="csr-dialog-foot" {...follow}>
        <button ref={done} type="button" className="csr-btn csr-btn-secondary" onClick={onClose}>Done</button>
        {/* Busy is not `disabled`, so focus stays on the button while the answer is on its way. */}
        <button
          type="button" className="csr-btn csr-btn-danger" disabled={!busy && (!live || chosen.length === 0)}
          aria-disabled={busy || undefined} aria-busy={busy} aria-describedby={offline ? `${id}-offline` : undefined}
          onClick={remove}
        >
          {busy ? 'Removing…' : `Remove (${chosen.length})`}
        </button>
      </div>
    </>
  );
}

/** The host's dialog for removing several people, one request at a time, for as long as they like. */
export default function RemoveParticipants({ open, onClose, fallbackRef, ...room }) {
  const titleId = useId();
  const descriptionId = useId();
  const dialog = useModal(open, onClose, fallbackRef);
  return (
    <dialog {...dialog} className="csr-dialog csr-dialog-remove" aria-labelledby={titleId} aria-describedby={descriptionId}>
      {open && <Picker {...room} onClose={onClose} titleId={titleId} descriptionId={descriptionId} />}
    </dialog>
  );
}
