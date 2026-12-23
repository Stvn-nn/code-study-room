// Which language a file is written in, by its extension. The languages people can type in come first.
import { LANGUAGES } from './constants.js';

/** The extension shown beside each language in menus. */
export const LANGUAGE_EXTENSIONS = Object.freeze({
  Python: '.py', JavaScript: '.js', Java: '.java', 'C++': '.cpp', C: '.c', 'C#': '.cs',
  TypeScript: '.ts', Go: '.go', Ruby: '.rb', PHP: '.php', Kotlin: '.kt', Swift: '.swift', Rust: '.rs',
});

const ALSO = {
  JavaScript: ['.mjs', '.cjs', '.jsx'], TypeScript: ['.mts', '.cts', '.tsx'], 'C++': ['.cc', '.cxx', '.hpp', '.hh'], Kotlin: ['.kts'],
};
// Files people can bring but not type in here. The host picks a language to answer in instead.
const OTHER = {
  Assembly: ['.asm', '.s'], Clojure: ['.clj'], CSS: ['.css'], Dart: ['.dart'], Elixir: ['.ex', '.exs'], Erlang: ['.erl'],
  'F#': ['.fs'], Fortran: ['.f90'], Groovy: ['.groovy'], Haskell: ['.hs'], HTML: ['.html', '.htm'], Julia: ['.jl'], Lisp: ['.lisp', '.scm'],
  Lua: ['.lua'], MATLAB: ['.m'], OCaml: ['.ml'], Pascal: ['.pas'], Perl: ['.pl'], PowerShell: ['.ps1'], R: ['.r'], Scala: ['.scala'],
  'Shell script': ['.sh', '.bash'], SQL: ['.sql'], 'Visual Basic': ['.vb'], Zig: ['.zig'],
};

const BY_EXTENSION = new Map([
  ...LANGUAGES.map((language) => [LANGUAGE_EXTENSIONS[language], language]),
  ...[ALSO, OTHER].flatMap((group) => Object.entries(group).flatMap(([language, list]) => list.map((extension) => [extension, language]))),
]);

/** Code files. A .h file can be C or C++, so its language is not known from its name. */
export const CODE_EXTENSIONS = Object.freeze([...BY_EXTENSION.keys(), '.h']);
export const TEXT_EXTENSIONS = Object.freeze(['.txt', '.md', '.json', '.csv']);
export const IMAGE_EXTENSIONS = Object.freeze(['.jpg', '.jpeg', '.png', '.webp']);
export const MATERIAL_EXTENSIONS = Object.freeze(['.pdf', '.docx', '.pptx', ...IMAGE_EXTENSIONS, ...TEXT_EXTENSIONS, ...CODE_EXTENSIONS]);

export function extensionOf(name) {
  const dot = name.lastIndexOf('.');
  return dot < 0 ? '' : name.slice(dot).toLowerCase();
}
/** The language a code file is written in, or null. It may be one that nobody can type in here. */
export const fileLanguage = (name) => BY_EXTENSION.get(extensionOf(name)) ?? null;
/** The same, but only for a language that people cannot type in here. */
export function otherLanguage(name) {
  const language = fileLanguage(name);
  return language && !LANGUAGES.includes(language) ? language : null;
}
