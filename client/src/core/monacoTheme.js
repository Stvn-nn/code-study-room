// The one place where design tokens become Monaco settings. Nothing here defines a color or a font:
// every value is read from the resolved CSS variables, and a missing token is simply left out.
export const THEME_NAME = 'csr';

const clamp = (value) => Math.min(255, Math.max(0, Math.round(value)));
const pair = (value) => clamp(value).toString(16).padStart(2, '0');

/** Convert a resolved CSS color to #rrggbb or #rrggbbaa. Returns null when it cannot. */
export function toHex(value) {
  const text = String(value ?? '').trim().toLowerCase();
  const hex = /^#([0-9a-f]{3,8})$/.exec(text)?.[1];
  if (hex) {
    if (hex.length === 3 || hex.length === 4) return `#${[...hex].map((c) => c + c).join('')}`;
    return hex.length === 6 || hex.length === 8 ? text : null;
  }
  const inner = /^rgba?\(([^)]*)\)$/.exec(text)?.[1];
  if (inner === undefined) return null;
  const parts = inner.split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.length > 4) return null;
  const channel = (part, full) => (part.endsWith('%') ? (parseFloat(part) / 100) * full : parseFloat(part));
  const rgb = parts.slice(0, 3).map((part) => channel(part, 255));
  const alpha = parts[3] === undefined ? null : channel(parts[3], 1);
  if (rgb.some(Number.isNaN) || Number.isNaN(alpha)) return null;
  return `#${rgb.map(pair).join('')}${alpha === null || alpha >= 1 ? '' : pair(alpha * 255)}`;
}

/** Read one custom property, following var() references the browser left in place. */
export function readToken(style, name, depth = 0) {
  const raw = style.getPropertyValue(`--${name}`).trim();
  if (depth > 5) return raw;
  return raw.replace(/var\(--([\w-]+)\)/g, (match, inner) => readToken(style, inner, depth + 1) || match);
}

/** Parse a `font` shorthand such as the --code token. */
export function parseFont(value, rootSize = 16) {
  const match = /^(?:(?:normal|italic|oblique)\s+)?(\d{3}|normal|bold)\s+([\d.]+)(rem|px)(?:\s*\/\s*([\d.]+)(rem|px)?)?\s+(.+)$/.exec(String(value ?? '').trim());
  if (!match) return null;
  const [, weight, size, unit, height, heightUnit, family] = match;
  const fontSize = parseFloat(size) * (unit === 'rem' ? rootSize : 1);
  let lineHeight = null;
  if (height) {
    const factor = heightUnit === 'rem' ? rootSize : heightUnit === 'px' ? 1 : fontSize;
    lineHeight = Math.round(parseFloat(height) * factor);
  }
  return { fontWeight: weight, fontSize, lineHeight, fontFamily: family.trim() };
}

const stylesOf = (element) => getComputedStyle(element);

/** Editor font options taken from the --code token. */
export function editorFont(element = document.documentElement) {
  const style = stylesOf(element);
  const font = parseFont(readToken(style, 'code'), parseFloat(style.fontSize) || 16);
  if (!font) return {};
  const { fontFamily, fontSize, lineHeight, fontWeight } = font;
  return { fontFamily, fontSize, fontWeight, ...(lineHeight ? { lineHeight } : {}) };
}

const COLORS = {
  surface: ['editor.background', 'editorGutter.background', 'editorWidget.background', 'editorHoverWidget.background',
    'editorSuggestWidget.background', 'input.background', 'menu.background', 'dropdown.background',
    'peekViewEditor.background', 'diffEditor.unchangedRegionBackground'],
  // The line with the cursor is a quiet band: its border has the same color as its fill.
  'surface-muted': ['editor.lineHighlightBackground', 'editor.lineHighlightBorder', 'diffEditor.diagonalFill', 'list.hoverBackground'],
  'surface-selected': ['editor.selectionBackground', 'editor.inactiveSelectionBackground', 'editor.selectionHighlightBackground',
    'editor.wordHighlightBackground', 'editor.wordHighlightStrongBackground', 'editor.findMatchBackground',
    'editor.findMatchHighlightBackground', 'list.activeSelectionBackground', 'list.focusBackground',
    'editorSuggestWidget.selectedBackground', 'menu.selectionBackground', 'inputOption.activeBackground',
    'editorBracketMatch.background'],
  ink: ['editor.foreground', 'editorWidget.foreground', 'input.foreground', 'menu.foreground', 'menu.selectionForeground',
    'editorLineNumber.activeForeground', 'editorSuggestWidget.foreground', 'list.activeSelectionForeground',
    'editorCursor.foreground', 'editorBracketHighlight.foreground1', 'editorBracketHighlight.foreground2',
    'editorBracketHighlight.foreground3', 'editorBracketHighlight.foreground4', 'editorBracketHighlight.foreground5',
    'editorBracketHighlight.foreground6'],
  'ink-muted': ['editorLineNumber.foreground', 'editorWhitespace.foreground', 'editorCodeLens.foreground'],
  line: ['editorIndentGuide.background1', 'editorWidget.border', 'editorOverviewRuler.border', 'menu.separatorBackground',
    'diffEditor.border', 'scrollbarSlider.background'],
  'control-line': ['editorIndentGuide.activeBackground1', 'input.border', 'editorBracketMatch.border',
    'scrollbarSlider.hoverBackground', 'scrollbarSlider.activeBackground'],
  focus: ['focusBorder', 'inputOption.activeBorder'],
  link: ['textLink.foreground', 'editorLink.activeForeground', 'editor.findMatchBorder'],
  issue: ['editorError.foreground', 'editorWarning.foreground', 'inputValidation.errorBorder'],
  'diff-add': ['diffEditor.insertedLineBackground', 'diffEditorGutter.insertedLineBackground'],
  'diff-remove': ['diffEditor.removedLineBackground', 'diffEditorGutter.removedLineBackground'],
};

// Monarch token prefixes and the token that colors them.
const SYNTAX = [
  ['', 'ink'], ['identifier', 'ink'], ['delimiter', 'ink'], ['comment', 'presence'], ['keyword', 'link'],
  ['type', 'link'], ['string', 'issue'], ['regexp', 'issue'], ['number', 'link'], ['annotation', 'ink-muted'],
  ['metatag', 'ink-muted'], ['invalid', 'issue'],
];

export function buildTheme(element = document.documentElement) {
  const style = stylesOf(element);
  const color = (name) => toHex(readToken(style, name));
  const colors = {};
  for (const [token, keys] of Object.entries(COLORS)) {
    const value = color(token);
    if (value) for (const key of keys) colors[key] = value;
  }
  // Changed lines are marked by their background and the +/- gutter. A fully transparent character
  // layer keeps the text underneath at full contrast.
  const clear = `#${'0'.repeat(8)}`;
  for (const key of ['diffEditor.insertedTextBackground', 'diffEditor.removedTextBackground', 'scrollbar.shadow', 'widget.shadow']) {
    colors[key] = clear;
  }
  const rules = SYNTAX.flatMap(([scope, token]) => {
    const value = color(token);
    return value ? [{ token: scope, foreground: value.slice(1, 7) }] : [];
  });
  return { base: 'vs', inherit: false, rules, colors };
}

/** Define and select the theme, and return the matching font options. */
export function applyMonacoTheme(monaco, element = document.documentElement) {
  monaco.editor.defineTheme(THEME_NAME, buildTheme(element));
  monaco.editor.setTheme(THEME_NAME);
  return editorFont(element);
}

export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

/** Options every editor in the app shares. */
export function baseEditorOptions() {
  const still = prefersReducedMotion();
  return {
    theme: THEME_NAME, automaticLayout: true, minimap: { enabled: false }, scrollBeyondLastLine: false,
    bracketPairColorization: { enabled: false }, fixedOverflowWidgets: true, renderLineHighlight: 'line',
    cursorBlinking: still ? 'solid' : 'blink', cursorSmoothCaretAnimation: 'off', smoothScrolling: false,
    stickyScroll: { enabled: false }, unicodeHighlight: { ambiguousCharacters: false },
    glyphMargin: false, lineNumbersMinChars: 3, overviewRulerLanes: 0, hideCursorInOverviewRuler: true,
  };
}
