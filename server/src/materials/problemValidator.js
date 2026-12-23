// Decides whether a generated question may be offered as a checked exercise. Every check must pass.
// A check that cannot run counts as failed. Reference programs only ever run in the hosted sandbox.
import {
  buildStarter, LANGUAGES, LIMITS, normalizeOutput, RoomError, SANDBOX_LANGUAGES,
} from '@codestudy/shared';
import { solutionStart } from './conceptExtractor.js';

const BOUNDS = { tests: [2, 6], examples: [1, 2], text: 3000, source: 8000 };
const MAX_MUTANTS = 4;

export const promptKey = (prompt) => prompt.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

const text = (value, max, min = 1) => typeof value === 'string' && value.length <= max && value.trim().length >= min;
const between = (list, [min, max]) => Array.isArray(list) && list.length >= min && list.length <= max;
const caseShape = (c) => c !== null && typeof c === 'object' && text(c.input, BOUNDS.text, 0) && text(c.output, BOUNDS.text, 0);

/** The reason a candidate is incomplete, or null. */
export function shapeProblem(candidate, level) {
  const c = candidate;
  if (c === null || typeof c !== 'object' || c.level !== level) return 'The question is incomplete.';
  if (!text(c.title, 100) || !text(c.prompt, LIMITS.promptLength, 20) || !text(c.hint, LIMITS.hintLength, 5)
    || !text(c.inputDescription, 500) || !text(c.outputDescription, 500)) return 'The question is incomplete.';
  if (!between(c.examples, BOUNDS.examples) || !c.examples.every(caseShape)) return 'It has no usable example.';
  if (!between(c.tests, BOUNDS.tests) || !c.tests.every((t) => caseShape(t) && typeof t.boundary === 'boolean')) return 'It has too few test cases.';
  if (!between(c.references, [1, SANDBOX_LANGUAGES.length]) || !c.references.every((r) => SANDBOX_LANGUAGES.includes(r?.language) && text(r.source, BOUNDS.source))) return 'It has no reference program.';
  return null;
}

/** Lines long enough to give an approach away, compared without spacing. */
const tellingLines = (source) => source.split('\n').map((l) => l.replace(/\s+/g, '')).filter((l) => l.length >= 12 && !/^(?:#|\/\/|import|using|#include|public|class|def|const\w*=require)/.test(l));

export function leaksAnswer({ prompt, hint, title }, references) {
  const shown = `${title}\n${prompt}\n${hint}`;
  if (solutionStart(shown) >= 0) return true;
  const compact = shown.replace(/\s+/g, '');
  return references.some((r) => tellingLines(r.source).some((line) => compact.includes(line)));
}

/** Functions that the restrictions name as off limits, for example sum in "Do not use sum()". */
export function forbiddenNames(restrictions) {
  const names = new Set();
  for (const line of restrictions.split('\n')) {
    const rule = /\b(?:do not|don['’]t|must not|may not|cannot|without|no|never|forbidden)\b(.*)/i.exec(line)?.[1] ?? '';
    for (const match of rule.matchAll(/`([\w.]+)(?:\(\))?`|\b([\w.]+)\(\)/g)) names.add((match[1] ?? match[2]).replace(/^\.+/, ''));
  }
  return [...names].filter(Boolean);
}
const breaksRestriction = (source, names) => names.some((name) => new RegExp(`(?<![\\w])${name.replace(/[.]/g, '\\.')}\\s*\\(`).test(source));

/** True when a program that ignores the task would pass: constant output, no output, or an echo. */
export function trivialProgramPasses(cases) {
  const out = cases.map((c) => normalizeOutput(c.output));
  const echoes = [(c) => c.input, (c) => c.input.split('\n')[0], (c) => c.input.trim().split('\n').at(-1)];
  return out.every((o) => o === '') || new Set(out).size === 1 || echoes.some((echo) => cases.every((c, i) => normalizeOutput(echo(c)) === out[i]));
}

const SWAPS = [
  [/<=/g, '<'], [/>=/g, '>'], [/(?<![<=>!-])<(?![<=])/g, '<='], [/(?<![<=>-])>(?![>=])/g, '>='], [/==/g, '!='], [/\+ 1\b/g, ''], [/ \+ /g, ' - '], [/ \* /g, ' + '], [/\b0\b/g, '1'], [/\b1\b/g, '2'],
];
/** Copies of a program with one operator or constant changed. Tests that notice none of them are too weak. */
export function mutantsOf(source, limit = MAX_MUTANTS) {
  const found = new Set();
  for (const [pattern, replacement] of SWAPS) {
    // The last match is more likely to be in the algorithm than in the input code at the top.
    const last = [...source.matchAll(pattern)].at(-1);
    if (last && !/^\s*(?:#include|using|import)/.test(source.slice(source.lastIndexOf('\n', last.index) + 1))) {
      found.add(source.slice(0, last.index) + replacement + source.slice(last.index + last[0].length));
    }
    if (found.size >= limit) break;
  }
  return [...found];
}

/** Starter fields only when they really describe every input. Otherwise the starter reads nothing. */
export function usableFields(fields, inputs) {
  if (!Array.isArray(fields) || !fields.length || fields.length > 6) return [];
  const clean = fields.map((f) => ({ name: f?.name, type: f?.type }));
  if (!clean.every((f) => typeof f.name === 'string' && /^[a-z]{1,12}$/.test(f.name)) || new Set(clean.map((f) => f.name)).size !== clean.length) return [];
  try { for (const language of LANGUAGES) buildStarter(language, clean); } catch { return []; }
  const integers = (line) => /^\s*(?:-?\d+(?:\s+-?\d+)*)?\s*$/.test(line);
  const fits = inputs.every((input) => {
    const lines = input.replace(/\n$/, '').split('\n');
    const open = ['lines', 'rows'].includes(clean.at(-1).type);
    if (!open && lines.length > clean.length) return false;
    return clean.every((f, i) => {
      if (f.type === 'int') return /^\s*-?\d+\s*$/.test(lines[i] ?? '');
      if (f.type === 'ints') return integers(lines[i] ?? '');
      if (f.type === 'rows') return lines.slice(i).every(integers);
      return true;
    });
  });
  return fits ? clean : [];
}

export function createProblemValidator({ runner }) {
  /** 'solves', 'differs' or 'broken' (it does not compile). A provider outage throws. */
  async function attempt(language, source, cases, signal) {
    const result = await runner.run({ language, source, inputs: cases.map((c) => c.input), signal });
    signal?.throwIfAborted();
    if (result.status === 'provider_error') throw new RoomError('RUNNER_UNAVAILABLE');
    if (result.status !== 'ok') return 'broken';
    return result.cases.every((r, i) => r.status === 'completed' && normalizeOutput(r.stdout) === normalizeOutput(cases[i].output)) ? 'solves' : 'differs';
  }

  return {
    available: runner.configured,
    languages: runner.languages,
    /**
     * Resolves to { ok: true, exercise } or { ok: false, note }. `language` must pass. Other
     * languages stay only when their own reference passes too.
     */
    async validate(candidate, { unit, level, language, languages, restrictions, avoid = [], signal }) {
      const no = (note) => ({ ok: false, note });
      const shape = shapeProblem(candidate, level);
      if (shape) return no(shape);
      if (avoid.some((prompt) => promptKey(prompt) === promptKey(candidate.prompt))) return no('It repeats another question.');
      const references = new Map(candidate.references.filter((r) => languages.includes(r.language)).map((r) => [r.language, r.source]));
      if (!references.has(language)) return no(`It has no reference program in ${language}.`);
      if (leaksAnswer(candidate, candidate.references)) return no('The text gives the answer away.');
      const cases = [
        ...candidate.examples.map((e, i) => ({ id: `e${i + 1}`, visibility: 'example', label: `Example ${i + 1}`, input: e.input, output: e.output })),
        // Neutral labels, because learners see them and a written label could describe the answer.
        ...candidate.tests.map((t, i) => ({ id: `t${i + 1}`, visibility: 'private', label: `${t.boundary ? 'Boundary' : 'Further'} case ${i + 1}`, input: t.input, output: t.output })),
      ];
      if (new Set(cases.map((c) => normalizeOutput(c.input))).size !== cases.length) return no('Its test cases repeat each other.');
      if (!candidate.tests.some((t) => t.boundary)) return no('It has no boundary case.');
      if (trivialProgramPasses(cases)) return no('A program that ignores the input would pass its tests.');
      const forbidden = forbiddenNames(restrictions);
      if ([...references.values()].some((source) => breaksRestriction(source, forbidden))) return no('Its solution breaks a restriction of the original question.');

      if (!runner.configured) return no('The sandbox is not available, so the question could not be checked.');
      const passed = [];
      try {
        if (await attempt(language, references.get(language), cases, signal) !== 'solves') return no('Its reference program does not produce the expected output.');
        passed.push(language);
        // A copy that no longer compiles says nothing about the tests, so only running copies count.
        const changed = await Promise.all(mutantsOf(references.get(language)).map((source) => attempt(language, source, cases, signal)));
        if (changed.includes('solves') && !changed.includes('differs')) return no('Its test cases do not notice a changed program.');
        for (const other of references.keys()) {
          if (other !== language && runner.languages.includes(other) && await attempt(other, references.get(other), cases, signal) === 'solves') passed.push(other);
        }
      } catch (error) {
        signal?.throwIfAborted();
        if (error instanceof RoomError) return no('The sandbox was not available, so the question could not be checked.');
        throw error;
      }

      const offered = LANGUAGES.filter((l) => passed.includes(l));
      const fields = usableFields(candidate.fields, cases.map((c) => c.input));
      return {
        ok: true,
        exercise: {
          public: {
            id: 'generated', version: 1, unitId: unit.id, unitTitle: unit.title, course: unit.course, level, title: candidate.title.trim(), prompt: candidate.prompt.trim(),
            inputDescription: candidate.inputDescription.trim(), outputDescription: candidate.outputDescription.trim(),
            examples: candidate.examples.map(({ input, output }) => ({ input, output })), restrictions: [], provenance: 'generated', checks: 'verified',
            languages: Object.fromEntries(offered.map((l) => [l, unit.adaptations[l] ? { status: 'adapted', note: unit.adaptations[l] } : { status: 'supported' }])),
            starters: Object.fromEntries(offered.map((l) => [l, buildStarter(l, fields)])),
          },
          unit, checks: 'verified', cases, commonBugs: [], hints: { hint: candidate.hint.trim(), concept: '', repair: '' }, source: { label: `${unit.title}, ${unit.course}` },
        },
      };
    },
  };
}
