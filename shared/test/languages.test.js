import { describe, expect, test } from 'vitest';
import {
  CODE_EXTENSIONS, extensionOf, fileLanguage, IMAGE_EXTENSIONS, LANGUAGE_EXTENSIONS, LANGUAGES, MATERIAL_EXTENSIONS, otherLanguage, SANDBOX_LANGUAGES,
} from '../src/index.js';

test('every language people can type in has its own extension, and a file with it counts as that language', () => {
  expect(Object.keys(LANGUAGE_EXTENSIONS)).toEqual([...LANGUAGES]);
  for (const language of LANGUAGES) {
    expect(fileLanguage(`a${LANGUAGE_EXTENSIONS[language]}`)).toBe(language);
    expect(otherLanguage(`a${LANGUAGE_EXTENSIONS[language]}`)).toBeNull();
  }
  for (const language of SANDBOX_LANGUAGES) expect(LANGUAGES).toContain(language);
});

describe('files that can be added', () => {
  test('no extension is listed twice, and all are lower case', () => {
    expect(new Set(MATERIAL_EXTENSIONS).size).toBe(MATERIAL_EXTENSIONS.length);
    for (const extension of MATERIAL_EXTENSIONS) expect(extension).toMatch(/^\.[a-z0-9]+$/);
  });
  test.each(['.pdf', '.docx', '.pptx', '.txt', '.md', '.py', '.java', '.js', '.cpp', '.h', '.lua', '.sql', '.html'])('%s is one of them', (extension) => {
    expect(MATERIAL_EXTENSIONS).toContain(extension);
  });
  test.each(['.exe', '.zip', '.doc', '.docm', '.env', ''])('%j is not', (extension) => { expect(MATERIAL_EXTENSIONS).not.toContain(extension); });
});

describe('the language of a file', () => {
  test.each([
    ['Main.JAVA', 'Java', null], ['a.tsx', 'TypeScript', null], ['a.hpp', 'C++', null], ['sort.lua', 'Lua', 'Lua'], ['q.R', 'R', 'R'], ['a.b.sql', 'SQL', 'SQL'],
    ['a.h', null, null], ['notes.md', null, null], ['exam.pdf', null, null], ['photo.png', null, null], ['Makefile', null, null], ['.constructor', null, null], ['a.', null, null],
  ])('%s', (name, language, other) => {
    expect(fileLanguage(name)).toBe(language);
    expect(otherLanguage(name)).toBe(other);
  });
  test('pictures and code never overlap', () => { for (const extension of IMAGE_EXTENSIONS) expect(CODE_EXTENSIONS).not.toContain(extension); });
});

test('an extension is the last part of a name in lower case', () => {
  expect(['a.B.PY', 'none', 'end.', '.md'].map(extensionOf)).toEqual(['.py', '', '.', '.md']);
});
