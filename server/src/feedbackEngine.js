// Three pipeline stages: diagnose from real evidence, retrieve the matching invariant, then explain.
// Three learner levels: hint, concept, repair. One level opens per request, in that order.
// Attempt history is private to the participant and only steers which topic comes up for review.
import { FEEDBACK_LEVELS, normalizeOutput, RoomError } from '@codestudy/shared';
import { explainCompile, explainStop } from './diagnosis.js';
import { clearWinner } from './materials/knowledgeRetriever.js';

const squash = (text) => normalizeOutput(text).replace(/\s+/g, '').toLowerCase();
/** Coaching copy never calls an attempt "wrong", even in text supplied by a host or a model. */
export const coach = (text) => text.replace(/\bwrong\b/gi, 'unexpected');

/* ----------------------------------------------------------- stage 1: diagnose */

/**
 * The one known bug whose recorded output equals the learner's output on every case, or null.
 * A null output means the program stopped. Stopping in the same place is consistent with a bug but
 * never counts as support, and neither does printing nothing, because both have many causes.
 */
function matchBug(exercise, outputs) {
  const fits = exercise.commonBugs.filter((bug) => {
    let support = false;
    for (const c of exercise.cases) {
      const known = bug.outputs[c.id] === null ? null : normalizeOutput(bug.outputs[c.id]);
      const observed = outputs[c.id];
      if (observed !== known) return false;
      if (observed && observed !== normalizeOutput(c.output)) support = true;
    }
    return support;
  });
  return fits.length === 1 ? fits[0] : null;
}

function outputShape(exercise, outputs) {
  const pairs = exercise.cases.map((c) => ({ expected: normalizeOutput(c.output), observed: outputs[c.id] }));
  if (pairs.some((p) => p.observed === null)) return null;
  const differing = pairs.filter((p) => p.observed !== p.expected);
  if (pairs.every((p) => p.observed === '') && differing.length) return 'no-output';
  if (differing.every((p) => squash(p.observed) === squash(p.expected))) return 'format';
  const [first] = pairs;
  const prefix = first.observed.endsWith(first.expected) ? first.observed.slice(0, first.observed.length - first.expected.length) : '';
  if (prefix.trim() && pairs.every((p) => p.observed === normalizeOutput(prefix + p.expected))) return 'extra-text';
  return null;
}

const SHAPES = {
  'no-output': {
    hint: 'Your program finished without printing anything. Which line should show the result, and does it run?',
    concept: 'Calculating a value does not show it. Only a print statement that runs adds to the output.',
    repair: 'Find where the final value is ready. Check that a print comes after it and is not inside a block that was skipped.',
  },
  format: {
    hint: 'The characters match, but the spacing, line breaks or capital letters do not. Where is the first difference?',
    concept: 'Output is compared character by character. A space, a line break and a capital letter each count.',
    repair: 'Put your output beside the expected output and move along both until they differ. Then look at the print that made that character.',
  },
  'extra-text': {
    hint: 'Your result is there, with extra text before it. Which line prints that text?',
    concept: 'A message that asks for input is part of the output too. Checks compare everything your program prints.',
    repair: 'Look at the text you pass when you read input, and at any print you added while testing.',
  },
};
const TRACE = {
  hint: 'What value does each variable hold just before the first line is printed?',
  concept: 'Tracing follows the lines that are really there, in order, one change at a time. The goal of the exercise does not matter.',
  repair: 'Make a table with one row per step and one column per variable. Copy the printed values from the rows where a print runs.',
};
const UNCHECKED = {
  hint: 'What should your program print for the smallest input that still makes sense?',
  concept: 'This question has no automatic checks, so choose inputs yourself. A normal case, the smallest case and an empty case cover most surprises.',
  repair: 'Write down the output you expect for one input, run it, and look at the first place where the two differ.',
};

/**
 * Decide what the evidence supports. Returns { category, confident, bug, texts }.
 * When the evidence does not point to one cause the result is not confident, and the text asks.
 */
export function diagnose({ kind, status, observed, round }) {
  const { exercise } = round;
  if (status === 'compile_error') return { bug: null, ...explainCompile(observed) };
  if (kind === 'trace') {
    const goal = exercise.cases.find((c) => c.id === round.secret.caseId).output;
    if (observed.answer === normalizeOutput(goal)) {
      return {
        category: 'traced-the-goal', confident: true, bug: null,
        texts: { ...TRACE, hint: `Your answer is what the exercise asks for. This program may do something else. ${TRACE.hint}` },
      };
    }
    return { category: 'trace', confident: false, bug: null, texts: TRACE };
  }
  if (observed?.outputs) {
    const bug = matchBug(exercise, observed.outputs);
    if (bug) return { category: 'known-bug', confident: true, bug, texts: null };
  }
  if (observed?.first && observed.first.status !== 'completed') {
    const stop = explainStop(observed.first);
    if (stop) return { bug: null, ...stop };
  } else if (observed?.outputs) {
    const shape = outputShape(exercise, observed.outputs);
    if (shape) return { category: shape, confident: true, bug: null, texts: SHAPES[shape] };
  }
  return { category: kind === 'unchecked' ? 'unchecked' : 'unclear', confident: false, bug: null, texts: null };
}

/* ----------------------------------------------------------- stage 2: retrieve */

/** The curated invariant for a diagnosis. Null when nothing matches clearly. */
export function retrieveInvariant(diagnosis, round, retriever) {
  const { unit, commonBugs, hints } = round.exercise;
  const byId = (id) => unit.invariants.find((i) => i.id === id) ?? null;
  if (diagnosis.bug) return byId(diagnosis.bug.invariantId);
  if (diagnosis.category === 'traced-the-goal' || diagnosis.category === 'trace') {
    return byId(commonBugs.find((b) => b.id === round.secret?.bugId)?.invariantId);
  }
  const query = diagnosis.texts ? diagnosis.texts.concept : `${hints.concept} ${round.exercise.public.prompt}`;
  // General advice needs a clearer match than text written for this exercise.
  const best = clearWinner(retriever.invariants(query, { unitId: unit.id }), diagnosis.texts ? 1.5 : 1.1);
  return best && (!diagnosis.texts || best.score > 1) ? byId(best.invariantId) : null;
}

/* ------------------------------------------------------------ stage 3: explain */

const asQuestion = (text, question) => (text.includes('?') ? text : `${text} ${question}`.trim());
const pointer = (first) => {
  if (!first?.label) return '';
  return first.visible ? `Look at ${first.label}. ` : `The examples match, so think about this case: ${first.label}. `;
};

/** Text for all three levels. It uses no private input, expected value, reference or bug program. */
export function explain(diagnosis, invariant, { round, observed }) {
  const { hints } = round.exercise;
  let texts = diagnosis.texts;
  if (diagnosis.bug) {
    texts = {
      hint: `${pointer(observed.first)}${asQuestion(hints.hint, 'What does your program do there?')}`,
      concept: `${diagnosis.bug.misconception} ${invariant.explanation}`,
      repair: diagnosis.bug.repair,
    };
  } else if (!texts) {
    texts = {
      hint: `${pointer(observed?.first)}${asQuestion(hints.hint || UNCHECKED.hint, 'What did you expect your program to do here?')}`,
      concept: asQuestion(hints.concept || invariant?.explanation || UNCHECKED.concept, 'Which step of your program depends on this?'),
      repair: asQuestion(hints.repair || UNCHECKED.repair, 'Where do your values first differ from what you expected?'),
    };
  }
  return Object.fromEntries(FEEDBACK_LEVELS.map((level) => [level, coach(texts[level])]));
}

/* -------------------------------------------------------------------- attempts */

export function createFeedbackEngine({ retriever, newId }) {
  // roomId -> { attempts: Map(attemptId -> attempt), history: Map(participantId -> Map(unitId -> entries)) }
  const rooms = new Map();
  const roomOf = (roomId) => {
    if (!rooms.has(roomId)) rooms.set(roomId, { attempts: new Map(), history: new Map() });
    return rooms.get(roomId);
  };

  return {
    /**
     * Work out private help for a finished run and keep only that. The evidence itself is not stored.
     * Outages and custom input create nothing, so they can never look like difficulty.
     */
    record({ roomId, participantId, round, kind, status, observed }) {
      if (status === 'provider_error' || kind === 'custom') return { attemptId: null, nextFeedback: null };
      const room = roomOf(roomId);
      const attemptId = newId();
      let help = null;
      if (status !== 'passed') {
        const diagnosis = diagnose({ kind, status, observed, round });
        const invariant = retrieveInvariant(diagnosis, round, retriever);
        help = {
          texts: explain(diagnosis, invariant, { round, observed }), confident: diagnosis.confident,
          invariant: invariant?.statement ?? null, source: round.exercise.source,
        };
      }
      room.attempts.set(attemptId, { participantId, help, opened: 0 });
      if (kind !== 'unchecked') {
        if (!room.history.has(participantId)) room.history.set(participantId, new Map());
        const units = room.history.get(participantId);
        const entries = units.get(round.unitId) ?? [];
        units.set(round.unitId, [...entries.slice(-19), { exerciseId: round.exercise.public.id, passed: status === 'passed' }]);
      }
      return { attemptId, nextFeedback: status === 'passed' ? null : FEEDBACK_LEVELS[0] };
    },

    /** Open the next level, or repeat one that is already open. */
    reveal({ roomId, participantId, attemptId, level, allowed }) {
      const attempt = rooms.get(roomId)?.attempts.get(attemptId);
      if (!attempt?.help || attempt.participantId !== participantId) throw new RoomError('NOT_FOUND');
      if (!allowed) throw new RoomError('HINTS_DISABLED');
      const index = FEEDBACK_LEVELS.indexOf(level);
      if (index < 0 || index > attempt.opened) throw new RoomError('PAYLOAD_INVALID', 'Open the earlier help first.');
      attempt.opened = Math.max(attempt.opened, index + 1);
      const { texts, confident, invariant, source } = attempt.help;
      return {
        attemptId, level, text: texts[level], confident,
        ...(level === 'concept' && invariant ? { invariant } : {}),
        ...(level === 'concept' ? { source: { ...source } } : {}),
        next: FEEDBACK_LEVELS[index + 1] ?? null,
      };
    },

    /** Units where the participant's most recent checked attempt did not pass yet. */
    openUnits(roomId, participantId) {
      const units = rooms.get(roomId)?.history.get(participantId) ?? new Map();
      return new Set([...units].filter(([, entries]) => !entries.at(-1).passed).map(([unitId]) => unitId));
    },

    /** The same person under a new public ID keeps their private help and history. */
    transfer(roomId, fromId, toId) {
      const { attempts, history } = roomOf(roomId);
      for (const attempt of attempts.values()) if (attempt.participantId === fromId) attempt.participantId = toId;
      if (history.has(fromId)) history.set(toId, history.get(fromId));
      history.delete(fromId);
    },

    deleteRoom: (roomId) => rooms.delete(roomId),
    size: () => rooms.size,
  };
}
