// Enforce the closed design system. Only theme.css may define values, and only the approved block.
import { readdir, readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function tokenBlock(text) {
  return text.replace(/\r\n/g, '\n').match(/^:root \{\n[\s\S]*?^\}/m)?.[0] ?? null;
}

const UNIT = String.raw`(?:px|rem|em|ch|pt|vh|vw|ms|s)`;
const COMMON = [
  [/#[0-9a-fA-F]{3,8}\b(?![\w-])/g, 'hex color'],
  [/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\(/g, 'color function'],
  [/\b(?:linear|radial|conic)-gradient\(/g, 'gradient'],
  [/\bbackdrop-(?:filter|blur)/g, 'glass effect'],
];
const SCRIPT = [
  [/(?:^|[\s"'`:])!?-?[a-z][a-z-]*-\[[^\]]+\]/g, 'arbitrary Tailwind value'],
  [/\[[a-z-]+:[^\]]+\](?=[\s"'`])/g, 'arbitrary Tailwind property'],
  [new RegExp(String.raw`["'\`]-?\d*\.?\d+${UNIT}["'\`]`, 'g'), 'literal size or duration'],
  [/style=\{\{[^}]*?:\s*-?\d*\.?\d*[1-9]\d*\s*[,}]/g, 'literal inline style'],
];
const STYLE = [
  [new RegExp(String.raw`(?<![\w-])-?\d*\.?\d+${UNIT}\b`, 'g'), 'literal size or duration'],
  [/(?:color|background|border[\w-]*|outline|fill|stroke)\s*:[^;]*\b(?:white|black|red|blue|green|gray|grey|purple|orange|yellow|pink)\b/g, 'named color'],
  [/font-family\s*:(?!\s*(?:var\(|inherit))/g, 'literal font'],
  [/cubic-bezier\(/g, 'literal easing'],
];

/** Return [{ line, kind, text }] for one file. */
export function findViolations(file, text) {
  let body = text.replace(/\r\n/g, '\n');
  const blank = (m) => m.replace(/[^\n]/g, ' ');
  body = body.replace(/\/\*[\s\S]*?\*\//g, blank);
  const style = file.endsWith('.css');
  if (style) {
    const block = tokenBlock(body);
    if (block && file.replace(/\\/g, '/').endsWith('styles/theme.css')) body = body.replace(block, blank);
    // Structural breakpoints and full-viewport page sizing are allowed.
    body = body.replace(/@(?:media|container)[^{]*\((?:min|max)-width:\s*(?:48|72)rem\)[^{]*\{/g, blank)
      .replace(/@(?:media|container)[^{]*\(width\s*[<>]=?\s*(?:48|72)rem\)[^{]*\{/g, blank)
      .replace(/--breakpoint-(?:md:\s*48|lg:\s*72)rem/g, blank).replace(/\b100d?v[hw]\b/g, blank);
  } else body = body.replace(/(^|\s)\/\/.*$/gm, blank);
  const found = [];
  for (const [pattern, kind] of [...COMMON, ...(style ? STYLE : SCRIPT)]) {
    for (const match of body.matchAll(pattern)) {
      found.push({ line: body.slice(0, match.index).split('\n').length, kind, text: match[0].trim() });
    }
  }
  return found;
}

async function* walk(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else if (/\.(?:css|jsx?|svg)$/.test(entry.name) && !/\.test\.jsx?$/.test(entry.name)) yield full;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const problems = [];
  const approved = tokenBlock(await readFile(path.join(root, 'docs/design.md'), 'utf8'));
  const themes = ['client/src/styles/theme.css', 'tests/fixtures/modules/styles/theme.css'].filter((f) => existsSync(path.join(root, f)));
  for (const theme of themes) {
    if (tokenBlock(await readFile(path.join(root, theme), 'utf8')) !== approved) problems.push(`${theme}: tokens differ from docs/design.md`);
  }
  let count = 0;
  for await (const file of walk(path.join(root, 'client/src'))) {
    count += 1;
    const name = path.relative(root, file).replace(/\\/g, '/');
    for (const v of findViolations(name, await readFile(file, 'utf8'))) problems.push(`${name}:${v.line} ${v.kind}: ${v.text}`);
  }
  if (!count) problems.push('No client files were checked.');
  if (problems.length) { console.error(problems.join('\n')); process.exitCode = 1; }
  console.log(`Token check: ${count} files, ${themes.length} theme files, ${problems.length} problems.`);
}
