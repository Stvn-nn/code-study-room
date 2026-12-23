import { useId, useState } from 'react';
import Icon from '../Icon.jsx';
import LanguageOptions from '../LanguageOptions.jsx';

const ICONS = { course: 'book', unit: 'layers', language: 'code', level: 'bars' };

/**
 * One setting as a row, with a select stretched over it, so the whole row is the target. The lobby stacks a small label over the value beside an icon;
 * the settings dialog puts the label on the left and the value on the right.
 */
function Row({ id, lobby, name, label, value, shown, options, onSelect, disabled, note }) {
  const parts = (
    <>
      <label className="csr-row-label" htmlFor={id}>{label}</label>
      <span className="csr-row-value" aria-hidden="true">{shown}</span>
    </>
  );
  const caption = note && <p id={`${id}-note`} className={lobby ? 'type-caption text-ink-muted' : 'csr-row-note'}>{note}</p>;
  return (
    <div className="csr-row">
      {lobby ? (
        <>
          <Icon name={ICONS[name]} />
          <div className="csr-row-stack">{parts}{caption}</div>
        </>
      ) : parts}
      <Icon name="chevron-down" />
      {!lobby && caption}
      <select
        id={id} className="csr-row-select" value={value} disabled={disabled}
        aria-describedby={note ? `${id}-note` : undefined} onChange={(event) => onSelect(event.target.value)}
      >
        {options}
      </select>
    </div>
  );
}

/**
 * Course, unit, language and starting difficulty, in the order of `fields` ("unit" brings the course).
 * value: { unitId, level, language }. onChange receives the whole next value.
 * `runnable` lists the languages that run here, or is null while that is not known.
 * Picking a course only narrows the unit list, except in a setup form (one that also asks for
 * the difficulty), where the first unit of that course is selected so both fields agree.
 */
export default function UnitPicker({
  catalog, value, onChange, fields = ['unit', 'level', 'language'], disabled = false, variant = 'settings', runnable = null,
}) {
  const id = useId();
  const [browsing, setBrowsing] = useState(null);
  const loading = !catalog;
  const lobby = variant === 'lobby';
  const units = catalog?.units ?? [];
  const current = units.find((unit) => unit.id === value.unitId) ?? null;
  const course = (browsing && browsing.unitId === value.unitId ? browsing.course : current?.course)
    ?? catalog?.courses[0] ?? '';
  const inCourse = units.filter((unit) => unit.course === course);
  const listed = inCourse.some((unit) => unit.id === value.unitId);
  const isSetup = fields.includes('level');

  const chooseCourse = (next) => {
    const first = units.find((unit) => unit.course === next);
    if (isSetup && first) {
      setBrowsing(null);
      onChange({ ...value, unitId: first.id });
    } else setBrowsing({ course: next, unitId: value.unitId });
  };
  const chooseUnit = (unitId) => {
    setBrowsing(null);
    if (unitId) onChange({ ...value, unitId });
  };

  const row = (name, label, selected, shown, options, onSelect, note) => (
    <Row
      key={name} id={`${id}-${name}`} lobby={lobby} name={name} label={label} note={note}
      value={selected} shown={loading ? 'Loading…' : shown} disabled={disabled || loading} onSelect={onSelect}
      options={loading ? <option value="">Loading…</option> : options}
    />
  );
  const plain = (list) => list?.map((item) => <option key={item} value={item}>{item}</option>);
  const rows = {
    unit: () => [
      row('course', 'Course', course, course, plain(catalog?.courses), chooseCourse),
      row('unit', 'Unit', listed ? value.unitId : '', listed ? current.title : 'Choose a unit', (
        <>
          {!listed && <option value="">Choose a unit</option>}
          {inCourse.map((unit) => <option key={unit.id} value={unit.id}>{unit.title}</option>)}
        </>
      ), chooseUnit, current && (listed
        ? current.concept : `Current unit: ${current.title}. It changes when you choose a unit.`)),
    ],
    language: () => row('language', 'Language', value.language, value.language,
      <LanguageOptions names={catalog?.languages ?? []} canRun={(name) => !runnable || runnable.includes(name)} />,
      (language) => onChange({ ...value, language })),
    level: () => row('level', 'Difficulty', value.level, value.level, plain(catalog?.levels),
      (level) => onChange({ ...value, level })),
  };

  return (
    <div className="flex min-w-0 flex-col" aria-busy={loading}>
      {loading && <p role="status" className="type-caption text-ink-muted">Loading units…</p>}
      <div className={lobby ? 'csr-rows csr-rows-lobby' : 'csr-rows'}>
        {fields.map((field) => rows[field]())}
      </div>
    </div>
  );
}
