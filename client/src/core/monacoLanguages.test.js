import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { MONACO_LANGUAGE } from './monacoLoader.js';
import { registerLanguages } from './monacoLanguages.js';

// The real definitions need the whole editor. Only how they are registered matters here.
const definition = vi.hoisted(() => (name) => ({ conf: { name }, language: { name } }));
vi.mock('monaco-editor/languages/definitions/cpp/cpp.js', () => definition('cpp'));
vi.mock('monaco-editor/languages/definitions/csharp/csharp.js', () => definition('csharp'));
vi.mock('monaco-editor/languages/definitions/java/java.js', () => definition('java'));
vi.mock('monaco-editor/languages/definitions/go/go.js', () => definition('go'));
vi.mock('monaco-editor/languages/definitions/kotlin/kotlin.js', () => definition('kotlin'));
vi.mock('monaco-editor/languages/definitions/php/php.js', () => definition('php'));
vi.mock('monaco-editor/languages/definitions/ruby/ruby.js', () => definition('ruby'));
vi.mock('monaco-editor/languages/definitions/rust/rust.js', () => definition('rust'));
vi.mock('monaco-editor/languages/definitions/swift/swift.js', () => definition('swift'));
vi.mock('monaco-editor/languages/definitions/typescript/typescript.js', () => definition('typescript'));
vi.mock('monaco-editor/languages/definitions/javascript/javascript.js', () => definition('javascript'));
vi.mock('monaco-editor/languages/definitions/python/python.js', () => definition('python'));

describe('practice languages', () => {
  test('every one is coloured the moment it is registered, with nothing left to fetch', () => {
    const languages = { register: vi.fn(), setMonarchTokensProvider: vi.fn(), setLanguageConfiguration: vi.fn() };
    registerLanguages(languages);
    const wanted = Object.values(MONACO_LANGUAGE).filter((id) => id !== 'plaintext').sort();
    expect(languages.register.mock.calls.map(([{ id }]) => id).sort()).toEqual(wanted);
    for (const id of wanted) {
      // A grammar object, not a promise or a loader.
      const grammar = id === 'c' ? 'cpp' : id;
      expect(languages.setMonarchTokensProvider).toHaveBeenCalledWith(id, { name: grammar });
      expect(languages.setLanguageConfiguration).toHaveBeenCalledWith(id, { name: grammar });
    }
  });

  test('the editor setup never imports a registration that loads its grammar later', () => {
    const setup = readFileSync(path.resolve('client/src/core/monacoSetup.js'), 'utf8');
    expect(setup).toContain('registerLanguages(monaco.languages)');
    expect(setup).not.toMatch(/languages\/(definitions|features)\//);
  });
});
