// Suggestions about an extracted question: concept, level, language, restrictions, and signs that it
// holds an answer or an intentional defect. Nothing here changes the text.
import { LANGUAGES, LEVELS, LIMITS } from '@codestudy/shared';
import { clearWinner } from './knowledgeRetriever.js';

const BY_EXTENSION = { '.py': 'Python', '.java': 'Java', '.c': 'C', '.cc': 'C++', '.cpp': 'C++', '.cs': 'C#', '.js': 'JavaScript' };
const FENCES = {
  python: 'Python', py: 'Python', java: 'Java', cpp: 'C++', 'c++': 'C++', cc: 'C++', c: 'C', javascript: 'JavaScript', js: 'JavaScript', csharp: 'C#', cs: 'C#', 'c#': 'C#',
};
const CODE_SIGNS = [
  ['Python', /^\s*(?:def \w+\(.*\)\s*:?|(?:from \w+ )?import \w+\s*$|print\(.*\)$|elif .*:)/m],
  ['Java', /\bpublic\s+static\s+void\s+main\b|System\.out\.print/],
  ['C#', /\bConsole\.(?:Write|Read)|^\s*using System\b/m],
  ['C++', /\bstd::|\bcout\s*<<|#include\s*<(?:iostream|vector|string|map|algorithm)>/],
  ['C', /#include\s*<(?:stdio|stdlib|string)\.h>|\bprintf\s*\(|\bscanf\s*\(/],
  ['JavaScript', /\bconsole\.log\(|\b(?:const|let)\s+\w+\s*=|=>\s*[{(\w]/],
];
// Names in prose, such as "in Java" or "a Python program". C and C# need care: "C" alone is common.
const PROSE = [
  ['Python', /\bpython\b/i], ['JavaScript', /\bjava\s?script\b/i], ['Java', /\bjava\b(?!\s?script)/i], ['C#', /\bC#|\bC sharp\b/i],
  ['C++', /\bC\+\+/i], ['C', /\b(?:in|using|a|an ANSI)\s+C\b(?![+#])/],
];

const only = (found) => (new Set(found).size === 1 ? found[0] : null);

/** The one language a question clearly asks for, or null. */
export function languageOf(text, extension) {
  if (Object.hasOwn(BY_EXTENSION, extension ?? '')) return BY_EXTENSION[extension];
  const fences = [...text.matchAll(/^\s*```([a-z+#]+)/gim)].map((m) => FENCES[m[1].toLowerCase()]).filter(Boolean);
  if (fences.length) return only(fences);
  const prose = PROSE.filter(([, pattern]) => pattern.test(text)).map(([language]) => language);
  if (prose.length) return only(prose);
  const signs = CODE_SIGNS.filter(([, pattern]) => pattern.test(text)).map(([language]) => language);
  // C++ programs often use printf as well.
  return only(signs.includes('C++') ? signs.filter((l) => l !== 'C') : signs);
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

/** The sentences that limit how the question may be solved, joined by line breaks. */
export function restrictionsOf(text) {
  const prose = text.replace(/```[\s\S]*?```/g, '\n');
  const sentences = prose.split(/\n\s*\n|(?<=[.!?])\s+/).map((s) => s.replace(/\s+/g, ' ').replace(/^\s*(?:\d{1,3}[.)]|[-*•])\s*/, '').trim());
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
