import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { findViolations, tokenBlock } from '../../scripts/check-tokens.mjs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');

test('fixture tokens equal the approved block, and the kit keeps its original one', () => {
  const approved = tokenBlock(read('docs/design.md'));
  expect(approved).toContain('--primary: #0071E3;');
  expect(tokenBlock(read('tests/fixtures/modules/styles/theme.css'))).toBe(approved);
  // The kit is a read-only reference, so its palette is pinned to a frozen copy instead.
  const original = tokenBlock(read('tests/fixtures/study-kit/theme.css'));
  expect(original).toContain('--capri: #00BFFF;');
  expect(tokenBlock(read('study-kit/client/theme.css'))).toBe(original);
});
test('every color token is mapped for utilities', () => {
  const css = read('client/src/index.css');
  for (const [, name] of tokenBlock(read('docs/design.md')).matchAll(/--([\w-]+): (?:#|rgb|var\(--(?:ink|link|presence|primary)\))/g)) {
    expect(css).toContain(`--color-${name}: var(--${name});`);
  }
  expect(css).toMatch(/--\*: initial/);
});
test.each([
  ['a.jsx', '<p className="p-[7px]">', 'arbitrary Tailwind value'],
  ['a.jsx', '<p className="md:w-[10rem]">', 'arbitrary Tailwind value'],
  ['a.jsx', '<p style={{ padding: 7 }}>', 'literal inline style'],
  ['a.jsx', 'const c = "#fff";', 'hex color'],
  ['a.jsx', 'const d = "120ms";', 'literal size or duration'],
  ['a.css', '.a { padding: 7px; }', 'literal size or duration'],
  ['a.css', '.a { color: white; }', 'named color'],
  ['a.css', '.a { font-family: Inter; }', 'literal font'],
  ['a.css', '.a { background: linear-gradient(red, blue); }', 'gradient'],
  ['a.css', '@media (min-width: 40rem) { .a { margin: 0; } }', 'literal size or duration'],
])('%s flags %s', (file, text, kind) => {
  expect(findViolations(file, text).map((v) => v.kind)).toContain(kind);
});
test('allows approved patterns', () => {
  expect(findViolations('a.jsx', '<p className="p-4 md:flex" style={{ width: `${size}px` }}>{items[0]}</p>')).toEqual([]);
  expect(findViolations('a.css', '@media (min-width: 48rem) { .a { padding: var(--s4); flex: 1; width: 100%; } }')).toEqual([]);
});
