import { useId, useState } from 'react';

/**
 * Course, unit, starting level and language.
 * value: { unitId, level, language }. onChange receives the whole next value.
 * Picking a course only narrows the unit list, except in a setup form (one that also asks for
 * the starting level), where the first unit of that course is selected so both fields agree.
 */
export default function UnitPicker({ catalog, value, onChange, fields = ['unit', 'level', 'language'], disabled = false }) {
  const id = useId();
  const [browsing, setBrowsing] = useState(null);
  const loading = !catalog;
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

  const select = (name, label, selected, options, onSelect, describedBy) => (
    <label className="csr-label" htmlFor={`${id}-${name}`}>
      {label}
      <select
        id={`${id}-${name}`} className="csr-field" value={selected} disabled={disabled || loading}
        aria-describedby={describedBy} onChange={(event) => onSelect(event.target.value)}
      >
        {loading ? <option value="">Loading…</option> : options}
      </select>
    </label>
  );
  const plain = (list) => list?.map((item) => <option key={item} value={item}>{item}</option>);

  return (
    <div className="flex min-w-0 flex-col gap-3" aria-busy={loading}>
      {loading && <p role="status" className="type-caption text-ink-muted">Loading units…</p>}
      {fields.includes('unit') && (
        <>
          {select('course', 'Course', course, plain(catalog?.courses), chooseCourse)}
          <div className="flex min-w-0 flex-col gap-1">
            {select('unit', 'Unit', listed ? value.unitId : '', (
              <>
                {!listed && <option value="">Choose a unit</option>}
                {inCourse.map((unit) => <option key={unit.id} value={unit.id}>{unit.title}</option>)}
              </>
            ), chooseUnit, current ? `${id}-concept` : undefined)}
            {current && (
              <p id={`${id}-concept`} className="type-caption text-ink-muted">
                {listed ? current.concept : `Current unit: ${current.title}. It changes when you choose a unit.`}
              </p>
            )}
          </div>
        </>
      )}
      {fields.includes('level') && select('level', 'Starting level', value.level, plain(catalog?.levels),
        (level) => onChange({ ...value, level }))}
      {fields.includes('language') && select('language', 'Language', value.language, plain(catalog?.languages),
        (language) => onChange({ ...value, language }))}
    </div>
  );
}
