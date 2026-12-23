import { useEffect, useId, useRef, useState } from 'react';
import { ACTIVITIES, LIMITS, MODES, SOURCES } from '@codestudy/shared';
import Icon from '../Icon.jsx';

const EXAM = 'Exam simulation';
const TIMERS = [5, 10, 15, 20, 25, 30, 45, 60, 90, 120];
const NUMBERS = {
  count: { min: 1, max: LIMITS.sessionCountMax },
  minutes: { min: 0, max: LIMITS.sessionMinutesMax },
};

function problemWith(name, text) {
  const { min, max } = NUMBERS[name];
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= min && value <= max
    ? null : `Enter a whole number from ${min} to ${max}.`;
}

const lasting = (minutes) => (minutes === 0 ? 'Off' : `${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`);

/** A number box with its range problem. A problem shows as soon as it is typed; an empty box waits. */
function NumberField({ label, range, value, onChange, submitted, inputRef, note }) {
  const id = useId();
  const { min, max } = NUMBERS[range];
  const problem = submitted || value !== '' ? problemWith(range, value) : null;
  const describedBy = [note && `${id}-note`, problem && `${id}-problem`].filter(Boolean).join(' ');
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label className="csr-label" htmlFor={id}>{label}</label>
      <input
        id={id} ref={inputRef} className="csr-field" type="number" inputMode="numeric" min={min} max={max} step={1}
        value={value} aria-invalid={Boolean(problem)} aria-describedby={describedBy || undefined}
        onChange={(event) => onChange(event.target.value)}
      />
      {note && <p id={`${id}-note`} className="type-caption text-ink-muted">{note}</p>}
      {problem && <p id={`${id}-problem`} className="type-caption text-issue">{problem}</p>}
    </div>
  );
}

/**
 * The timer and hints apply at once, and always show what the server says. A change made while another
 * is being saved is still sent: the client sends them one after another.
 */
function LiveSettings({ session, live, busy, onAdjust }) {
  const id = useId();
  const { minutes, hintsAllowed } = session;
  const exam = session.mode === EXAM;
  const [custom, setCustom] = useState(null); // the typed text, or null while the box is away
  const [submitted, setSubmitted] = useState(false);
  const timer = useRef(null);
  const field = useRef(null);
  const asked = custom !== null;
  useEffect(() => { if (asked) field.current?.focus(); }, [asked]);

  const choose = (value) => {
    if (value === 'custom') {
      setSubmitted(false);
      setCustom('');
    } else {
      setCustom(null);
      onAdjust({ minutes: Number(value) });
    }
  };
  const setTimer = (event) => {
    event.preventDefault();
    setSubmitted(true);
    if (problemWith('minutes', custom)) field.current.focus();
    else if (live) {
      onAdjust({ minutes: Number(custom) });
      setCustom(null);
      timer.current.focus();
    }
  };

  const options = [0, ...TIMERS];
  if (!options.includes(minutes)) options.push(minutes);

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="csr-rows" aria-busy={busy}>
        <div className="csr-row">
          <label className="csr-row-label" htmlFor={`${id}-timer`}>Timer</label>
          <span className="csr-row-value" aria-hidden="true">{lasting(minutes)}</span>
          <Icon name="chevron-right" />
          <select
            id={`${id}-timer`} ref={timer} className="csr-row-select" value={String(minutes)} disabled={!live}
            onChange={(event) => choose(event.target.value)}
          >
            {options.sort((a, b) => a - b).map((value) => (
              <option key={value} value={String(value)}>{lasting(value)}</option>
            ))}
            <option value="custom">Custom…</option>
          </select>
        </div>
        {asked && (
          <form noValidate onSubmit={setTimer} className="flex min-w-0 flex-wrap items-start gap-3 py-3">
            <NumberField
              label="Minutes" range="minutes" value={custom} onChange={setCustom} submitted={submitted}
              inputRef={field} note="Use 0 for no timer."
            />
            <button type="submit" className="csr-btn csr-btn-secondary mt-6" disabled={!live}>Set timer</button>
          </form>
        )}
        <label className="csr-row">
          <span id={`${id}-hints`} className="csr-row-label">Allow hints</span>
          <input
            type="checkbox" role="switch" className="csr-switch" checked={hintsAllowed && !exam} disabled={!live || exam}
            aria-labelledby={`${id}-hints`} aria-describedby={exam ? `${id}-exam` : undefined}
            onChange={(event) => onAdjust({ hints: event.target.checked })}
          />
          {exam && <span id={`${id}-exam`} className="csr-row-note">Hints are off during an exam simulation.</span>}
        </label>
      </div>
    </div>
  );
}

/** The settings that start the set again. Read once, so typing survives a change from the server. */
function MoreOptions({ session, live, busy, onApply }) {
  const id = useId();
  const [form, setForm] = useState(() => ({
    mode: session.mode, activity: session.activity, source: session.source,
    count: String(session.count), shuffle: session.shuffle,
  }));
  const [submitted, setSubmitted] = useState(false);
  const [applied, setApplied] = useState(false);
  const count = useRef(null);
  const set = (patch) => {
    setApplied(false);
    setForm((current) => ({ ...current, ...patch }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSubmitted(true);
    if (problemWith('count', form.count)) {
      count.current.focus();
      return;
    }
    if (busy || !live) return;
    setApplied(false);
    // An exam has no hints, and leaving one turns them on again.
    const hints = form.mode !== EXAM && (session.mode === EXAM || session.hintsAllowed);
    const done = await onApply({ ...form, count: Number(form.count), minutes: session.minutes, hints });
    // Harmless if the dialog closed meanwhile.
    if (done) setApplied(true);
  };

  const select = (name, label, options) => (
    <label className="csr-label" htmlFor={`${id}-${name}`}>
      {label}
      <select
        id={`${id}-${name}`} className="csr-field" value={form[name]}
        onChange={(event) => set({ [name]: event.target.value })}
      >
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );
  const noSets = form.source === 'Custom' && session.host && session.host.sets.length === 0;

  return (
    <details className="min-w-0">
      <summary className="csr-summary">More session options</summary>
      <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4 pt-3">
        {select('mode', 'Mode', MODES)}
        {form.mode === EXAM && (
          <p className="type-caption text-ink-muted">Exam simulation turns hints off, as in a real exam.</p>
        )}
        {select('activity', 'Activity', ACTIVITIES)}
        {select('source', 'Question pool', SOURCES)}
        {noSets && <p className="csr-notice">You have not shared a custom set yet. Use Custom study to add one.</p>}
        <NumberField
          label="Questions" range="count" value={form.count} onChange={(value) => set({ count: value })}
          submitted={submitted} inputRef={count}
        />
        <label className="csr-check">
          <input type="checkbox" checked={form.shuffle} onChange={(event) => set({ shuffle: event.target.checked })} />
          Random order
        </label>
        <p className="type-caption text-ink-muted">
          Applying starts the question count and timer again for everyone in the room.
        </p>
        <div className="flex flex-wrap items-center gap-3">
          <button type="submit" className="csr-btn csr-btn-secondary" disabled={!live} aria-busy={busy}>Apply</button>
          <p role="status" aria-label="Session options status" className="type-caption text-success">
            {applied ? 'Options applied.' : ''}
          </p>
        </div>
      </form>
    </details>
  );
}

/** The session part of Room settings. */
export default function SessionBuilder({ session, live = true, busy = false, onAdjust, onApply }) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <LiveSettings session={session} live={live} busy={busy} onAdjust={onAdjust} />
      <MoreOptions session={session} live={live} busy={busy} onApply={onApply} />
    </div>
  );
}
