// Suggestions about an extracted question: concept, level, language, restrictions, and signs that it
// holds an answer or an intentional defect. Nothing here changes the text.
import { fileLanguage, LANGUAGES, LEVELS, LIMITS } from '@codestudy/shared';
import { clearWinner } from './knowledgeRetriever.js';

const FENCES = {
  python: 'Python', py: 'Python', java: 'Java', cpp: 'C++', 'c++': 'C++', cc: 'C++', c: 'C', javascript: 'JavaScript', js: 'JavaScript', csharp: 'C#', cs: 'C#', 'c#': 'C#',
  typescript: 'TypeScript', ts: 'TypeScript', go: 'Go', golang: 'Go', ruby: 'Ruby', rb: 'Ruby', php: 'PHP', kotlin: 'Kotlin', kt: 'Kotlin', swift: 'Swift', rust: 'Rust', rs: 'Rust',
};
const CODE_SIGNS = [
  ['Python', /^\s*(?:def \w+\(.*\)\s*:?|(?:from \w+ )?import \w+\s*$|print\(.*\)$|elif .*:)/m],
  ['Java', /\bpublic\s+static\s+void\s+main\b|System\.out\.print/],
  ['C#', /\bConsole\.(?:Write|Read)|^\s*using System\b/m],
  ['C++', /\bstd::|\bcout\s*<<|#include\s*<(?:iostream|vector|string|map|algorithm)>/],
  ['C', /#include\s*<(?:stdio|stdlib|string)\.h>|\bprintf\s*\(|\bscanf\s*\(/],
  ['JavaScript', /\bconsole\.log\(|\b(?:const|let)\s+\w+\s*=|=>\s*[{(\w]/],
  ['TypeScript', /\b(?:const|let|var)\s+\w+\s*:\s*(?:number|string|boolean)\b|\(\w+\s*:\s*(?:number|string|boolean)\b/],
  ['Go', /^\s*package \w+\s*$|\bfmt\.\w+\(|\b\w+ := /m],
  ['Ruby', /^\s*puts\b|\bgets\.(?:chomp|to_i)|^\s*def \w+[^:\n]*\n[^]*^\s*end\s*$/m],
  ['PHP', /<\?php\b/],
  ['Kotlin', /\bfun \w+\(|\breadln\(\)/],
  ['Swift', /\bfunc \w+\([^)\n]*\)\s*->|\breadLine\(\)|\blet \w+\s*:\s*(?:Int|String|Double|Bool)\b/],
  ['Rust', /\bfn \w+\(|\bprintln!\(|\blet mut \w+/],
];
// Programs in the first language often also look like the second.
const LOOKS_LIKE = { 'C++': ['C'], TypeScript: ['JavaScript'], Rust: ['JavaScript'], Swift: ['JavaScript'], Ruby: ['Python'], Kotlin: ['Python', 'Swift'] };
// Names in prose, such as "in Java" or "a Python program". Some need care: "C", "go" and "Ruby" alone are common.
const PROSE = [
  ['Python', /\bpython\b/i], ['JavaScript', /\bjava\s?script\b/i], ['Java', /\bjava\b(?!\s?script)/i], ['C#', /\bC#|\bC sharp\b/i],
  ['C++', /\bC\+\+/i], ['C', /\b(?:in|using|a|an ANSI)\s+C\b(?![+#])/],
  ['TypeScript', /\btypescript\b/i], ['PHP', /\bPHP\b/], ['Kotlin', /\bkotlin\b/i], ['Go', /\bgolang\b|\b(?:in|using) Go\b(?! to\b)|\ba Go (?:program|function)\b/],
  ['Ruby', /\b(?:in|using|a) Ruby\b/], ['Swift', /\b(?:in|using|a) Swift\b/], ['Rust', /\b(?:in|using|a) Rust\b/],
];

const only = (found) => (new Set(found).size === 1 ? found[0] : null);

/** The one language a question clearly asks for, or null. */
export function languageOf(text, extension) {
  const named = fileLanguage(extension ?? '');
  if (named) return LANGUAGES.includes(named) ? named : null;
  const fences = [...text.matchAll(/^\s*```([a-z+#]+)/gim)].map((m) => FENCES[m[1].toLowerCase()]).filter(Boolean);
  if (fences.length) return only(fences);
  const prose = PROSE.filter(([, pattern]) => pattern.test(text)).map(([language]) => language);
  if (prose.length) return only(prose);
  const signs = CODE_SIGNS.filter(([, pattern]) => pattern.test(text)).map(([language]) => language);
  const others = signs.flatMap((l) => LOOKS_LIKE[l] ?? []);
  return only(signs.filter((l) => !others.includes(l)));
}

const HARD = /\b(?:optimal|efficient(?:ly)?|O\((?:n|log n|1|n log n)\)|worst case|prove|design (?:a|an)|constraints?:|amortized|interview|hard|advanced)\b/i;
const EASY = /\b(?:warm-?up|beginner|easy|first program|introductory)\b/i;

/** A first guess at the level. The host can change it. */
export function levelOf(text) {
  if (EASY.test(text)) return LEVELS[0];
  if (HARD.test(text)) return LEVELS[3];
  const words = text.replace(/```[\s\S]*?```/g, ' ').split(/\s+/).filter(Boolean).length;
  return LEVELS[words < 30 ? 0 : words < 80 ? 1 : words < 160 ? 2 : 3];
}

const RULE = /\b(?:must(?: not)?|only use|use only|do not|don['’]t|may not|cannot|without(?: using)?|forbidden|not allowed|no built-?in)\b/i;

const RULE_START = /^(?:you\s+(?:must|may|can)|must|do not|don['’]t|only|use only|never|without|no)\b/i;
const MARKER = /^\s*(?:\d{1,3}[.)]|\(?[a-z][.)]|[-*•])\s+/i;
const CODE_LINE = new RegExp([
  /[{};]\s*$/, /^\s*(?:\/\/|\/\*|\*\/|>>>|#\s*(?:include|define)\b)/, /^\s*(?:def|class|function|import|from|elif|except|using|public|private|static)\s+[\w.<]+/,
  /^\s*(?:if|for|while|with|else|try|finally)\b.*:\s*$/, /^\s*return\b(?!.*[.!?]\s*$)/, /^\s*[\w.[\]]+(?:\s+\w+)?\s*[-+*/%]?=(?![^"']*[.!?]\s+[A-Z])\s*\S/, /^\s*[\w.]+\(.*\)\s*:?\s*$/,
].map((r) => r.source).join('|'));
const UNFINISHED = /(?:,|\b(?:a|an|the|and|or|not|no|of|to|in|on|by|for|with|without|use|using|only|must|may|any|is|are|be|than|that))\s*$/i;

/** Prose passages of a text. Wrapped lines are joined again. Code is left out and never joined to prose. */
function passages(text) {
  const rows = text.replace(/```[\s\S]*?(?:```|$)/g, '\n\n').split('\n');
  const code = rows.map((row) => CODE_LINE.test(row));
  // A line that starts with # is a comment next to code, and a heading elsewhere.
  const isCode = (i) => code[i] || (/^\s*#/.test(rows[i]) && Boolean(code[i - 1] || code[i + 1]));
  const found = [];
  let open = false;
  rows.forEach((row, i) => {
    const line = row.replace(/^\s*#+\s+/, '').replace(MARKER, '').replace(/\s+/g, ' ').trim();
    if (!line || isCode(i)) { open = false; return; }
    const before = found.at(-1);
    const wrapped = open && !MARKER.test(row) && !/^\s*#/.test(row) && !/[.!?:]$/.test(before)
      && (UNFINISHED.test(before) || (!RULE_START.test(line) && (!/^\p{Lu}/u.test(line) || before.length >= 60)));
    if (wrapped) found[found.length - 1] = `${before} ${line}`;
    else found.push(line);
    open = true;
  });
  return found;
}

/** The sentences that limit how the question may be solved, joined by line breaks. Nothing around them is included. */
export function restrictionsOf(text) {
  const sentences = passages(text).flatMap((passage) => passage.split(/(?<=[.!?])\s+/));
  const found = [];
  let size = 0;
  for (const sentence of [...new Set(sentences.filter((s) => s.length > 5 && RULE.test(s)))]) {
    if (size + sentence.length + 1 > LIMITS.restrictionsLength) break;
    found.push(sentence);
    size += sentence.length + 1;
  }
  return found.join('\n');
}

const SOLUTION = /^[ \t]*(?:#{1,4}[ \t]*|\/\/[ \t]*)?(?:\*\*)?(?:(?:sample|model|reference|suggested|full|correct)[ \t]+)?(?:solutions?|answers?|answer key|expected answer)(?:\*\*)?[ \t]*(?:[:\-–](?:\*\*)?|$)/gim;

/** Where an answer seems to start, or -1. A label followed only by blanks to fill in is not an answer. */
export function solutionStart(text) {
  for (const match of text.matchAll(SOLUTION)) {
    const after = text.slice(match.index + match[0].length);
    if (/[^\s_.…*`-]/.test(after)) return match.index;
  }
  return -1;
}

const DEBUGGING = /\b(?:debug|(?:find|identify|locate|spot|correct|fix|explain)\s+(?:and\s+(?:fix|correct)\s+)?(?:the|any|all|each|every|\w+)?\s*(?:\w+\s+)?(?:errors?|bugs?|mistakes?|defects?|problems?)|syntax errors?|broken (?:code|program)|does not (?:work|compile|run)|doesn['’]t (?:work|compile|run)|what is wrong|what['’]s wrong|contains? (?:an?|\w+) (?:error|bug|mistake)s?)\b/i;
const TRACING = /\bwhat (?:does|will|would|is)\b[^.?\n]{0,60}\b(?:print|output|display|happen)|\btrace\b|\bpredict the output\b/i;

export const asksToDebug = (text) => DEBUGGING.test(text);
/** Defects in these questions may be the point of the exercise, so they are never corrected. */
export const intentionalDefect = (text) => asksToDebug(text) || TRACING.test(text);

export function createConceptExtractor(retriever) {
  return {
    /** The best matching unit, or null when no unit is clearly ahead. */
    topicOf: (text) => clearWinner(retriever.topics(text))?.unitId ?? null,
    describe(text, extension) {
      const language = languageOf(text, extension);
      return {
        unitId: this.topicOf(text), level: levelOf(text), language: LANGUAGES.includes(language) ? language : null, restrictions: restrictionsOf(text),
      };
    },
  };
}
