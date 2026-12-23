// The grammars for the practice languages, registered up front. Monaco's own register files fetch a
// grammar the first time its language is used, which fails if the connection has dropped by then.
import * as cpp from 'monaco-editor/languages/definitions/cpp/cpp.js'; // C and C++
import * as csharp from 'monaco-editor/languages/definitions/csharp/csharp.js';
import * as go from 'monaco-editor/languages/definitions/go/go.js';
import * as java from 'monaco-editor/languages/definitions/java/java.js';
import * as javascript from 'monaco-editor/languages/definitions/javascript/javascript.js';
import * as kotlin from 'monaco-editor/languages/definitions/kotlin/kotlin.js';
import * as php from 'monaco-editor/languages/definitions/php/php.js';
import * as python from 'monaco-editor/languages/definitions/python/python.js';
import * as ruby from 'monaco-editor/languages/definitions/ruby/ruby.js';
import * as rust from 'monaco-editor/languages/definitions/rust/rust.js';
import * as swift from 'monaco-editor/languages/definitions/swift/swift.js';
import * as typescript from 'monaco-editor/languages/definitions/typescript/typescript.js';

const DEFINITIONS = {
  c: cpp, cpp, csharp, go, java, javascript, kotlin, php, python, ruby, rust, swift, typescript,
};

export function registerLanguages(languages) {
  for (const [id, { conf, language }] of Object.entries(DEFINITIONS)) {
    languages.register({ id });
    languages.setMonarchTokensProvider(id, language);
    languages.setLanguageConfiguration(id, conf);
  }
}
