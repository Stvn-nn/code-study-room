// The grammars for the practice languages, registered up front. Monaco's own register files fetch a
// grammar the first time its language is used, which fails if the connection has dropped by then.
import * as cpp from 'monaco-editor/languages/definitions/cpp/cpp.js'; // C and C++
import * as csharp from 'monaco-editor/languages/definitions/csharp/csharp.js';
import * as java from 'monaco-editor/languages/definitions/java/java.js';
import * as javascript from 'monaco-editor/languages/definitions/javascript/javascript.js';
import * as python from 'monaco-editor/languages/definitions/python/python.js';

const DEFINITIONS = { c: cpp, cpp, csharp, java, javascript, python };

export function registerLanguages(languages) {
  for (const [id, { conf, language }] of Object.entries(DEFINITIONS)) {
    languages.register({ id });
    languages.setMonarchTokensProvider(id, language);
    languages.setLanguageConfiguration(id, conf);
  }
}
