import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { applyMonacoTheme, baseEditorOptions, buildTheme, editorFont, parseFont, THEME_NAME, toHex } from './monacoTheme.js';

// The approved token block is the source of every expected value here.
const approved = readFileSync(path.resolve(process.cwd(), 'docs/design.md'), 'utf8').replace(/\r\n/g, '\n')
  .match(/^:root \{\n[\s\S]*?^\}/m)[0];
const token = (name) => approved.match(new RegExp(`--${name}: ([^;]+);`))[1];

let style;
beforeEach(() => {
  style = document.createElement('style');
  style.textContent = approved;
  document.head.append(style);
});
afterEach(() => style.remove());

test.each([
  ['rgb(16 32 51 / 28%)', '#10203347'],
  ['rgb(16, 32, 51)', '#102033'],
  ['rgba(16, 32, 51, 0.5)', '#10203380'],
  ['rgb(100% 0% 0% / 1)', '#ff0000'],
  [' #ABC ', '#aabbcc'],
  ['#10203347', '#10203347'],
])('toHex converts %s', (input, expected) => expect(toHex(input)).toBe(expected));

test.each(['', 'var(--x)', 'papayawhip', 'rgb(1 2)', 'rgb(a b c)', '#12345'])('toHex refuses %j', (input) => {
  expect(toHex(input)).toBeNull();
});

test('parseFont reads the code shorthand', () => {
  expect(parseFont('400 0.9375rem/1.6 "SFMono-Regular", Consolas, monospace')).toEqual({
    fontWeight: '400', fontSize: 15, lineHeight: 24, fontFamily: '"SFMono-Regular", Consolas, monospace',
  });
  expect(parseFont('700 18px mono')).toEqual({ fontWeight: '700', fontSize: 18, lineHeight: null, fontFamily: 'mono' });
  expect(parseFont('nonsense')).toBeNull();
});

describe('with the approved tokens applied', () => {
  test('editor colors and syntax colors come from the tokens', () => {
    const theme = buildTheme();
    expect(theme.inherit).toBe(false);
    expect(theme.colors['editor.background']).toBe(token('surface').toLowerCase());
    expect(theme.colors['editor.foreground']).toBe(token('ink').toLowerCase());
    expect(theme.colors['diffEditor.insertedLineBackground']).toBe(token('diff-add').toLowerCase());
    expect(theme.colors['diffEditor.removedLineBackground']).toBe(token('diff-remove').toLowerCase());
    // --focus is a var() reference to --primary.
    expect(theme.colors.focusBorder).toBe(token('primary').toLowerCase());
    expect(theme.rules).toContainEqual({ token: 'keyword', foreground: token('link').slice(1).toLowerCase() });
    expect(theme.rules).toContainEqual({ token: 'comment', foreground: token('presence').slice(1).toLowerCase() });
    expect(theme.rules).toContainEqual({ token: 'string', foreground: token('issue').slice(1).toLowerCase() });
    expect(theme.rules).toContainEqual({ token: 'number', foreground: token('link').slice(1).toLowerCase() });
    expect(theme.colors['editor.lineHighlightBackground']).toBe(token('surface-muted').toLowerCase());
    expect(theme.colors['editor.lineHighlightBorder']).toBe(token('surface-muted').toLowerCase());
  });

  test('no theme color is anything but a token value or fully transparent', () => {
    const allowed = new Set([...approved.matchAll(/#[0-9A-F]{6}/g)].map((m) => m[0].toLowerCase()));
    const theme = buildTheme();
    for (const value of Object.values(theme.colors)) expect(allowed.has(value) || /^#0{8}$/.test(value)).toBe(true);
    for (const rule of theme.rules) expect(allowed.has(`#${rule.foreground}`)).toBe(true);
  });

  test('the font follows --code with the mono stack resolved', () => {
    expect(editorFont()).toEqual({ fontFamily: token('mono'), fontSize: 15, lineHeight: 24, fontWeight: '400' });
  });

  test('applying defines and selects one theme', () => {
    const monaco = { editor: { defineTheme: vi.fn(), setTheme: vi.fn() } };
    expect(applyMonacoTheme(monaco).fontSize).toBe(15);
    expect(monaco.editor.defineTheme).toHaveBeenCalledWith(THEME_NAME, expect.objectContaining({ base: 'vs' }));
    expect(monaco.editor.setTheme).toHaveBeenCalledWith(THEME_NAME);
  });
});

test('missing tokens are left out, so no second palette can appear', () => {
  style.remove();
  const theme = buildTheme();
  expect(theme.rules).toEqual([]);
  expect(Object.values(theme.colors).every((v) => /^#0{8}$/.test(v))).toBe(true);
  expect(editorFont()).toEqual({});
});

test('reduced motion stops the blinking cursor', () => {
  const original = window.matchMedia;
  window.matchMedia = () => ({ matches: true });
  expect(baseEditorOptions().cursorBlinking).toBe('solid');
  window.matchMedia = original;
  expect(baseEditorOptions().cursorBlinking).toBe('blink');
});
