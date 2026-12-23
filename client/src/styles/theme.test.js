import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, test } from 'vitest';
import { findViolations, tokenBlock } from '../../../scripts/check-tokens.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const read = (relative) => readFileSync(path.resolve(here, relative), 'utf8').replace(/\r\n/g, '\n');
const theme = read('./theme.css');
const block = tokenBlock(theme);
const rules = theme.replace(block, '').replace(/\/\*[\s\S]*?\*\//g, '');

const declared = Object.fromEntries([...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
const resolve = (name) => {
  const value = declared[name];
  const alias = value.match(/^var\(--([\w-]+)\)$/);
  return alias ? resolve(alias[1]) : value;
};
const luminance = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a, b) => {
  const [high, low] = [luminance(resolve(a)), luminance(resolve(b))].sort((x, y) => y - x);
  return (high + 0.05) / (low + 0.05);
};

describe('closed tokens', () => {
  test('the token block equals the one in docs/design.md', () => {
    expect(block).toBe(tokenBlock(read('../../../docs/design.md')));
  });
  test('the token block is outside every layer and there are no Tailwind directives', () => {
    expect(theme.indexOf(':root {')).toBeLessThan(theme.indexOf('@layer'));
    expect(rules).not.toMatch(/@(?:tailwind|apply|theme|utility|source|import)\b/);
  });
  test('rules outside the block author no values of their own', () => {
    expect(findViolations('client/src/styles/theme.css', theme)).toEqual([]);
  });
  test('every variable a rule reads is an approved token', () => {
    const used = [...rules.matchAll(/var\(--([\w-]+)\)/g)].map((m) => m[1]);
    expect(used.filter((name) => !(name in declared))).toEqual([]);
  });
});

describe('contrast', () => {
  test.each([
    ['ink', 'surface'], ['ink', 'surface-muted'], ['ink', 'surface-selected'], ['ink', 'diff-add'], ['ink', 'diff-remove'],
    ['ink-muted', 'surface'], ['ink-muted', 'surface-muted'], ['ink-muted', 'surface-selected'],
    ['link', 'surface'], ['link', 'surface-muted'], ['link', 'surface-selected'],
    ['on-primary', 'primary'], ['on-primary', 'primary-hover'], ['on-primary', 'primary-pressed'],
    ['on-primary', 'danger'], ['on-primary', 'danger-hover'], ['danger', 'diff-remove'],
    ['issue', 'surface'], ['presence', 'surface'],
    ['ink', 'line'], ['surface', 'ink-muted'],
  ])('text %s on %s meets 4.5:1', (foreground, background) => {
    expect(contrast(foreground, background)).toBeGreaterThanOrEqual(4.5);
  });
  test.each([
    ['control-line', 'surface'], ['control-line', 'surface-muted'], ['link', 'surface'],
    ['accent', 'surface'], ['primary', 'surface'], ['primary', 'surface-muted'],
    ['focus', 'surface'], ['focus', 'surface-muted'], ['presence', 'surface'], ['ink-muted', 'surface'],
  ])('control edge %s against %s meets 3:1', (edge, background) => {
    expect(contrast(edge, background)).toBeGreaterThanOrEqual(3);
  });
});

describe('shared classes', () => {
  test.each([
    'csr-btn', 'csr-btn-primary', 'csr-btn-secondary', 'csr-btn-quiet', 'csr-field', 'csr-label', 'csr-section',
    'csr-notice', 'csr-evidence', 'csr-dialog', 'csr-dot', 'csr-dot-active', 'csr-dot-stale', 'csr-skip',
    'csr-btn-plain', 'csr-btn-danger', 'csr-btn-danger-soft', 'csr-btn-icon', 'csr-btn-wide', 'csr-btn-row',
    'csr-segments', 'csr-segment', 'csr-segments-quiet', 'csr-rows', 'csr-row', 'csr-row-label', 'csr-switch',
    'csr-tabs', 'csr-tab', 'csr-avatar', 'csr-tag', 'csr-field-code', 'csr-field-compact', 'csr-check',
    'csr-dialog-wide', 'csr-dialog-head', 'csr-dialog-body', 'csr-dialog-foot', 'csr-compare', 'csr-summary',
  ])('.%s is defined', (name) => {
    expect(rules).toMatch(new RegExp(`\\.${name}(?![\\w-])`));
  });
  test('buttons have hover, press, focus, disabled, busy and selected states', () => {
    for (const selector of ['.csr-btn:hover', '.csr-btn:active', ':focus-visible', '.csr-btn:disabled',
      '.csr-btn[aria-busy="true"]', '.csr-btn[aria-pressed="true"]::before']) {
      expect(rules).toContain(selector);
    }
    expect(rules).toMatch(/\.csr-btn:active \{[^}]*var\(--press\)/);
    expect(rules).toMatch(/min-height: var\(--hit\)/);
  });
  test('no button or segment fades its colors, so enabling swaps label and background together', () => {
    const fading = [...rules.matchAll(/([^{}]*\.csr-(?:btn|segment|tab)[^{}]*)\{[^{}]*?transition(?:-property)?:([^;}]*)/g)]
      .filter(([, , value]) => /\b(?:all|color|background(?:-color)?)\b/.test(value))
      .map(([, selector]) => selector.trim());
    expect(fading).toEqual([]);
    expect(rules).toMatch(/\.csr-btn \{[^}]*transition: box-shadow[^;]*transform/);
  });
  test('the removal check box is filled with the primary color', () => {
    expect(rules).toMatch(/\.csr-tick > input\[type="checkbox"\] \{[^}]*appearance: none/);
    expect(rules).toMatch(/\.csr-tick > input:checked \{[^}]*background: var\(--primary\)/);
  });
  test('a flush button is pulled out by exactly its padding and edge', () => {
    expect(rules).toMatch(/\.csr-btn-quiet \{[^}]*padding-inline: var\(--s2\)/);
    expect(rules).toMatch(/\.csr-btn-flush \{ margin-inline-start: calc\(\(var\(--s2\) \+ var\(--hairline\)\) \* -1\); \}/);
  });
  test('motion and forced colors are handled', () => {
    expect(rules).toContain('@media (prefers-reduced-motion: reduce)');
    expect(rules).toContain('@media (forced-colors: active)');
  });
  test('a closed dialog is never forced to display', () => {
    expect(rules.match(/\.csr-dialog(?:-wide)? \{[^}]*\}/g).join()).not.toMatch(/[{;]\s*display:/);
    // Every rule that does display a dialog is limited to an open one.
    for (const [selector] of rules.matchAll(/\.csr-dialog(?![\w-])[^,{}]*\{[^}]*[{;]\s*display:/g)) {
      expect(selector).toContain('[open]');
    }
  });
  test('a hidden element stays hidden whatever its class displays', () => {
    expect(rules).toMatch(/\[hidden\][^{]*\{\s*display: none !important;/);
  });
  test('buttons use the field radius, and only the removal launcher is a pill', () => {
    expect(rules).toMatch(/\.csr-btn \{[^}]*border-radius: var\(--radius-field\)/);
    const pills = [...rules.matchAll(/(\.csr-btn[\w-]*) \{[^}]*border-radius: var\(--radius-pill\)/g)].map((m) => m[1]);
    expect(pills).toEqual(['.csr-btn-danger-soft']);
  });
  test('the only page breakpoints are the structural ones', () => {
    for (const [, width] of rules.matchAll(/@media \((?:min|max)-width: ([^)]+)\)/g)) expect(['48rem', '72rem']).toContain(width);
  });
});
