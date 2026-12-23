import { useEffect, useId, useRef, useState } from 'react';
import { LIMITS } from '@codestudy/shared';
import Icon from '../Icon.jsx';

const MODES = [
  { id: 'solo', label: 'Practice solo', icon: 'laptop', start: 'Start practice', busy: 'solo' },
  { id: 'host', label: 'Host a room', icon: 'users', start: 'Create room', busy: 'create' },
];

export default function RoomLobby({
  unitPicker, joining = false, onJoiningChange, joinCode = '', ready, restoring, busy, error,
  onSolo, onCreate, onStudy, onJoin,
}) {
  const [mode, setMode] = useState('solo');
  const [name, setName] = useState('');
  const [code, setCode] = useState(() => joinCode.toUpperCase());
  const [problem, setProblem] = useState(null);
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const panelRef = useRef(null);
  const wasJoining = useRef(joining);
  const id = useId();
  const blocked = !ready || restoring || Boolean(busy);
  const invited = Boolean(joinCode);
  const chosen = MODES.find((m) => m.id === mode);

  // A code offered after the first render, for example by a link, still reaches the field.
  const [seenCode, setSeenCode] = useState(joinCode);
  if (seenCode !== joinCode) {
    setSeenCode(joinCode);
    if (joinCode) setCode(joinCode.toUpperCase());
  }
  // A message about one view has no place on the other.
  const [seenView, setSeenView] = useState(joining);
  if (seenView !== joining) {
    setSeenView(joining);
    setProblem(null);
  }

  // Changing views moves to where typing continues. The first page load leaves focus alone.
  useEffect(() => {
    if (joining === wasJoining.current) return;
    wasJoining.current = joining;
    if (joining) (nameRef.current.value.trim() ? codeRef : nameRef).current.focus();
    // Going back removes the focused button. Focus anywhere else stays where it is.
    else if (document.activeElement === document.body) panelRef.current.querySelector('input:checked')?.focus();
  }, [joining]);

  const hasName = () => {
    if (name.trim()) return true;
    setProblem({ field: 'name', message: 'Enter your name first.' });
    nameRef.current.focus();
    return false;
  };

  const start = (event) => {
    event.preventDefault();
    setProblem(null);
    if (blocked || !hasName()) return;
    (mode === 'solo' ? onSolo : onCreate)({ name: name.trim() });
  };

  const study = () => {
    setProblem(null);
    if (hasName()) onStudy({ name: name.trim(), solo: mode === 'solo' });
  };

  const join = (event) => {
    event.preventDefault();
    setProblem(null);
    if (blocked || !hasName()) return;
    if (!code.trim()) {
      setProblem({ field: 'code', message: 'Enter the room code from your host.' });
      codeRef.current.focus();
      return;
    }
    onJoin({ name: name.trim(), code: code.trim().toUpperCase() });
  };

  const described = (field) => ({
    'aria-invalid': problem?.field === field || undefined,
    'aria-describedby': problem?.field === field ? `${id}-problem` : undefined,
  });
  const complaint = (field) => problem?.field === field
    && <p id={`${id}-problem`} role="alert" className="text-issue">{problem.message}</p>;

  const nameField = (
    <div className="flex flex-col gap-1">
      <label className="csr-label" htmlFor={`${id}-name`}>Your name</label>
      <input
        ref={nameRef} id={`${id}-name`} className="csr-field w-full" type="text" autoComplete="nickname"
        maxLength={LIMITS.nameLength} value={name} onChange={(e) => setName(e.target.value)} {...described('name')}
      />
      {complaint('name')}
    </div>
  );

  const waiting = restoring ? 'Restoring your room…' : 'Connecting…';

  return (
    <div className="csr-lobby">
      <div className="csr-lobby-intro">
        <h1 className="type-display">
          <span className="block whitespace-nowrap">CodeStudy</span>{' '}
          <span className="block whitespace-nowrap">Room</span>
        </h1>
        <p className="type-lead text-ink-muted">Let’s get started.</p>
      </div>

      <div ref={panelRef} className="csr-lobby-panel">
        {joining ? (
          <form className="csr-lobby-view" aria-labelledby={`${id}-join`} onSubmit={join} noValidate>
            <h2 id={`${id}-join`}>Join a room</h2>
            {invited && <p>You have been invited to a room. Enter your name, then select Join room.</p>}
            {nameField}
            <div className="flex flex-col gap-1">
              <label className="csr-label" htmlFor={`${id}-code`}>Room code</label>
              <input
                ref={codeRef} id={`${id}-code`} className="csr-field csr-field-code w-full" type="text"
                autoComplete="off" autoCapitalize="characters" spellCheck="false" maxLength={12} value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())} {...described('code')}
              />
              {complaint('code')}
            </div>
            <button
              type="submit" className="csr-btn csr-btn-primary csr-btn-wide csr-lobby-start"
              disabled={blocked} aria-busy={busy === 'join'}
            >
              Join room
            </button>
            <button type="button" className="csr-btn csr-btn-quiet csr-lobby-study" onClick={() => onJoiningChange(false)}>
              Back
            </button>
          </form>
        ) : (
          <form className="csr-lobby-view" aria-label="Start studying" onSubmit={start} noValidate>
            <div role="radiogroup" aria-label="How to start" className="csr-segments csr-segments-quiet">
              {MODES.map((option) => (
                <label key={option.id} className="csr-segment">
                  <input
                    type="radio" className="sr-only" name={`${id}-mode`} value={option.id}
                    checked={mode === option.id} onChange={() => setMode(option.id)}
                  />
                  <Icon name={option.icon} />
                  <span>{option.label}</span>
                </label>
              ))}
            </div>
            {unitPicker}
            {nameField}
            <button
              type="submit" className="csr-btn csr-btn-primary csr-btn-wide csr-lobby-start"
              disabled={blocked} aria-busy={busy === chosen.busy}
            >
              {chosen.start} <Icon name="arrow-right" />
            </button>
            {onStudy && (
              <button type="button" className="csr-btn csr-btn-quiet csr-lobby-study" disabled={blocked} onClick={study}>
                <Icon name="upload" /> Use my own study material
              </button>
            )}
          </form>
        )}

        <p className="type-caption text-ink-muted" role="status">{ready && !restoring ? '' : waiting}</p>
        {error && <p role="alert" className="csr-notice">{error.message}</p>}
      </div>
    </div>
  );
}
