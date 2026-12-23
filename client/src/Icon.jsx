// One set of monochrome line icons. An icon is always decoration: the control around it carries the name.
const PATHS = {
  code: ['m8 7-5 5 5 5', 'm16 7 5 5-5 5', 'm13.5 4-3 16'],
  laptop: ['M5 5h14v11H5z', 'M2 19h20'],
  users: ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20c0-3.5 2.8-5.5 6.5-5.5s6.5 2 6.5 5.5', 'M16 4.4a3.5 3.5 0 0 1 0 6.3', 'M18 14.9c2.2.7 3.5 2.4 3.5 5.1'],
  'user-minus': ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20c0-3.5 2.8-5.5 6.5-5.5s6.5 2 6.5 5.5', 'M16.5 10H22'],
  'user-plus': ['M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z', 'M2.5 20c0-3.5 2.8-5.5 6.5-5.5s6.5 2 6.5 5.5', 'M16.5 10H22', 'M19.25 7.25v5.5'],
  book: ['M12 6.5C10 5 7 4.5 3 4.5v14c4 0 7 .5 9 2 2-1.5 5-2 9-2v-14c-4 0-7 .5-9 2Z', 'M12 6.5v14'],
  layers: ['m12 3 9 5-9 5-9-5 9-5Z', 'm3 12.5 9 5 9-5', 'm3 16.5 9 5 9-5'],
  bars: ['M5 20v-4', 'M10 20v-7', 'M15 20V9', 'M20 20V4'],
  sliders: ['M3 6h9', 'M17 6h4', 'M14.5 8.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', 'M3 12h2', 'M10 12h11', 'M7.5 14.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z', 'M3 18h10', 'M18 18h3', 'M15.5 20.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5Z'],
  upload: ['M12 15V3', 'm7.5 7.5 4.5-4.5 4.5 4.5', 'M4 15v5h16v-5'],
  copy: ['M9 8h11v13H9z', 'M15 8V3H4v13h5'],
  leave: ['M10 4H4v16h6', 'M9 12h12', 'm17 8 4 4-4 4'],
  close: ['m5 5 14 14', 'M19 5 5 19'],
  file: ['M6 3h8l5 5v13H6z', 'M14 3v5h5'],
  expand: ['M14 4h6v6', 'm20 4-7 7', 'M10 20H4v-6', 'm4 20 7-7'],
  shrink: ['M20 10h-6V4', 'm14 10 7-7', 'M4 14h6v6', 'm10 14-7 7'],
  play: ['M7 4.5v15l12-7.5-12-7.5Z'],
  bookmark: ['M6 3h12v18l-6-4.5L6 21V3Z'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  'check-circle': ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'm8 12.5 2.8 2.8L16 9.5'],
  alert: ['M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z', 'M12 7.5v5.5', 'M12 16.4v.1'],
  terminal: ['m5 7 5 5-5 5', 'M12.5 17H19'],
  compare: ['M4 4h7v16H4z', 'M13 4h7v16h-7z'],
  'arrow-right': ['M4 12h16', 'm14 6 6 6-6 6'],
  'arrow-left': ['M20 12H4', 'm10 6-6 6 6 6'],
  'chevron-right': ['m9 5 7 7-7 7'],
  'chevron-down': ['m5 9 7 7 7-7'],
  'chevron-up': ['m5 15 7-7 7 7'],
};
export const ICON_NAMES = Object.keys(PATHS);

export default function Icon({ name, className = '' }) {
  return (
    <svg
      className={`csr-icon ${className}`.trim()} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
      fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round"
    >
      {PATHS[name].map((d) => <path key={d} d={d} />)}
    </svg>
  );
}
