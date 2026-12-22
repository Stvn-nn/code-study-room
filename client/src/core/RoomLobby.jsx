import { useId, useRef, useState } from 'react';
import { LIMITS } from '@codestudy/shared';

export default function RoomLobby({
  unitPicker, joinCode = '', ready, restoring, busy, error, onSolo, onCreate, onJoin,
}) {
  const [name, setName] = useState('');
  const [code, setCode] = useState(() => joinCode.toUpperCase());
  const [problem, setProblem] = useState(null);
  const nameRef = useRef(null);
  const codeRef = useRef(null);
  const id = useId();
  const blocked = !ready || restoring || Boolean(busy);
  const invited = Boolean(joinCode);

  const hasName = () => {
    if (name.trim()) return true;
    setProblem({ field: 'name', message: 'Enter your name first.' });
    nameRef.current.focus();
    return false;
  };

  const start = (action) => () => {
    setProblem(null);
    if (hasName()) action({ name: name.trim() });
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

  const waiting = restoring ? 'Restoring your room…' : 'Connecting…';

  return (
    <div className="mx-auto flex w-full max-w-measure flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="type-title">What are you practicing?</h1>
        <p className="text-ink-muted">Pick a unit, then practice on your own or with classmates.</p>
        <p className="type-caption text-ink-muted" role="status">{ready && !restoring ? '' : waiting}</p>
        {invited && <p className="type-label">You have been invited to a room. Enter your name, then select Join room.</p>}
      </div>

      <div className="flex flex-col gap-1">
        <label className="csr-label" htmlFor={`${id}-name`}>Your name</label>
        <input
          ref={nameRef} id={`${id}-name`} className="csr-field w-full" type="text" autoComplete="nickname"
          maxLength={LIMITS.nameLength} value={name} onChange={(e) => setName(e.target.value)}
          aria-invalid={problem?.field === 'name' || undefined}
          aria-describedby={problem?.field === 'name' ? `${id}-problem` : undefined}
        />
        {problem?.field === 'name' && <p id={`${id}-problem`} role="alert" className="text-issue">{problem.message}</p>}
      </div>

      {unitPicker}

      <div className="flex flex-wrap gap-3">
        <button
          type="button" className={`csr-btn ${invited ? 'csr-btn-secondary' : 'csr-btn-primary'}`}
          disabled={blocked} aria-busy={busy === 'solo'} onClick={start(onSolo)}
        >
          Practice solo
        </button>
        <button
          type="button" className="csr-btn csr-btn-secondary"
          disabled={blocked} aria-busy={busy === 'create'} onClick={start(onCreate)}
        >
          Create a room
        </button>
      </div>

      <form className="csr-section flex flex-col gap-3" aria-label="Join a room" onSubmit={join} noValidate>
        <h2>Join classmates</h2>
        <div className="flex flex-col gap-1">
          <label className="csr-label" htmlFor={`${id}-code`}>Room code</label>
          <input
            ref={codeRef} id={`${id}-code`} className="csr-field type-code w-full" type="text"
            autoComplete="off" autoCapitalize="characters" spellCheck="false" maxLength={12} value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            aria-invalid={problem?.field === 'code' || undefined}
            aria-describedby={problem?.field === 'code' ? `${id}-problem` : undefined}
          />
          {problem?.field === 'code' && <p id={`${id}-problem`} role="alert" className="text-issue">{problem.message}</p>}
        </div>
        <div>
          <button
            type="submit" className={`csr-btn ${invited ? 'csr-btn-primary' : 'csr-btn-secondary'}`}
            disabled={blocked} aria-busy={busy === 'join'}
          >
            Join room
          </button>
        </div>
      </form>

      {error && <p role="alert" className="csr-notice">{error.message}</p>}
    </div>
  );
}
