import { useId, useRef, useState } from 'react';
import { ACTIVITIES, LIMITS, MODES, SOURCES } from '@codestudy/shared';
import { useModal } from './useModal.js';

const EXAM = 'Exam simulation';
const NUMBERS = {
  count: { label: 'Questions', min: 1, max: LIMITS.sessionCountMax },
  minutes: { label: 'Minutes', min: 0, max: LIMITS.sessionMinutesMax },
};

function problemWith(name, text) {
  const { min, max } = NUMBERS[name];
  const value = Number(text);
  return text.trim() !== '' && Number.isInteger(value) && value >= min && value <= max
    ? null : `Enter a whole number from ${min} to ${max}.`;
}

/** Mounted only while the dialog is open, so it reads the session once per opening. */
function SettingsForm({ session, busy, error, onApply, onClose, titleId }) {
  const id = useId();
  const [form, setForm] = useState(() => ({
    mode: session.mode, activity: session.activity, source: session.source,
    count: String(session.count), minutes: String(session.minutes),
    shuffle: session.shuffle, hints: session.hintsAllowed,
  }));
  // The hint choice from before exam mode turned it off, to give back on leaving.
  const hintsBeforeExam = useRef(null);
  const [submitted, setSubmitted] = useState(false);
  const fields = useRef({});
  const set = (patch) => setForm((current) => ({ ...current, ...patch }));

  const chooseMode = (mode) => {
    if (mode === EXAM && form.mode !== EXAM) {
      hintsBeforeExam.current = form.hints;
      set({ mode, hints: false });
    } else if (mode !== EXAM && hintsBeforeExam.current !== null) {
      set({ mode, hints: hintsBeforeExam.current });
      hintsBeforeExam.current = null;
    } else set({ mode });
  };

  const submit = (event) => {
    event.preventDefault();
    setSubmitted(true);
    const invalid = Object.keys(NUMBERS).find((name) => problemWith(name, form[name]));
    if (invalid) fields.current[invalid].focus();
    else if (!busy) onApply({ ...form, count: Number(form.count), minutes: Number(form.minutes) });
  };

  const select = (name, label, options, onChange) => (
    <label className="csr-label" htmlFor={`${id}-${name}`}>
      {label}
      <select
        id={`${id}-${name}`} className="csr-field" value={form[name]}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </label>
  );

  const number = (name, note) => {
    const { label, min, max } = NUMBERS[name];
    // A range problem shows as soon as it is typed. An empty box waits for Apply.
    const problem = submitted || form[name] !== '' ? problemWith(name, form[name]) : null;
    const describedBy = [note && `${id}-${name}-note`, problem && `${id}-${name}-problem`].filter(Boolean).join(' ');
    return (
      <div className="flex min-w-0 flex-col gap-1">
        <label className="csr-label" htmlFor={`${id}-${name}`}>{label}</label>
        <input
          id={`${id}-${name}`} ref={(node) => { fields.current[name] = node; }} className="csr-field"
          type="number" inputMode="numeric" min={min} max={max} step={1} value={form[name]}
          aria-invalid={Boolean(problem)} aria-describedby={describedBy || undefined}
          onChange={(event) => set({ [name]: event.target.value })}
        />
        {note && <p id={`${id}-${name}-note`} className="type-caption text-ink-muted">{note}</p>}
        {problem && <p id={`${id}-${name}-problem`} className="type-caption text-issue">{problem}</p>}
      </div>
    );
  };

  const check = (name, label) => (
    <label className="csr-check">
      <input type="checkbox" checked={form[name]} onChange={(event) => set({ [name]: event.target.checked })} />
      {label}
    </label>
  );

  const noSets = form.source === 'Custom' && session.host && session.host.sets.length === 0;

  return (
    <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-4">
      <h2 id={titleId} className="type-section">Session options</h2>
      {select('mode', 'Mode', MODES, chooseMode)}
      {form.mode === EXAM && (
        <p className="type-caption text-ink-muted">
          Exam simulation starts with hints off, as in a real exam. You can turn them back on below.
        </p>
      )}
      {select('activity', 'Activity', ACTIVITIES, (activity) => set({ activity }))}
      {select('source', 'Question pool', SOURCES, (source) => set({ source }))}
      {noSets && <p className="csr-notice">You have not shared a custom set yet. Use Custom study to add one.</p>}
      <div className="csr-compare">
        {number('count')}
        {number('minutes', 'Use 0 for no timer.')}
      </div>
      <div>
        {check('shuffle', 'Random order')}
        {check('hints', 'Allow hints')}
      </div>
      <p className="csr-section type-caption text-ink-muted">
        Applying starts the question count and timer again for everyone in the room.
      </p>
      {error && <p role="alert" className="csr-notice">{error.message}</p>}
      <div className="flex flex-wrap justify-end gap-3">
        <button type="button" className="csr-btn csr-btn-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="csr-btn csr-btn-primary" aria-busy={busy}>Apply</button>
      </div>
    </form>
  );
}

export default function SessionBuilder({ open, session, busy = false, error = null, onApply, onClose }) {
  const titleId = useId();
  const dialog = useModal(open, onClose);
  return (
    <dialog {...dialog} className="csr-dialog" aria-labelledby={titleId}>
      {open && (
        <SettingsForm session={session} busy={busy} error={error} onApply={onApply} onClose={onClose} titleId={titleId} />
      )}
    </dialog>
  );
}
