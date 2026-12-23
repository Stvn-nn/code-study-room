// Session rules as a pure reducer. The same state, command and context always give the same result.
//
// context: {
//   content,   from createContent
//   now,       milliseconds
//   newId,     () => string
//   random,    () => number in [0, 1)
//   needs,     Map of unit ID to how many active participants want to review it
// }
import { LEVELS, LIMITS, normalizeOutput, RoomError } from '@codestudy/shared';

const DEFAULTS = Object.freeze({
  mode: 'Practice', activity: 'Implementation', source: 'Mixed', count: 10, minutes: 0, shuffle: false, hints: true,
});

const TRACE_TEXT = 'This program may not do what the exercise asks. Type exactly what it prints for this input.';
const INSTRUCTIONS = Object.freeze({
  Implementation: '',
  'Concept practice': 'Before you write code, add three comments: the main concept, one invariant that stays true while your program runs, and one boundary example. Then solve the exercise.',
  // Used only when no prepared program exists, for example on a question written by the host.
  'Code tracing': 'Choose a short input. In comments, list each step and the value of every variable, then predict the output before you run your program.',
  Debugging: 'Write a solution, then test it with a boundary value. In a comment, name the smallest input that shows an unexpected result and what you changed.',
  Challenge: 'Solve the exercise. In comments, list three edge cases, explain the time and memory your approach uses, and describe one alternative.',
  'Mock exam': 'Work on your own until the timer ends. Before you submit, check one boundary case by hand.',
});
const DEBUG_TEXT = 'This program runs, but it does not always do what the exercise asks. Find the cause, change it and check your version.';

const topicKey = ({ unitId, setId }) => (setId ? `set:${setId}` : `unit:${unitId}`);
const pick = (list, random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))];
const findSet = (state, setId) => state.sets.find((s) => s.id === setId) ?? null;

const SHOWN_STATUS = { ready: 'ready', 'needs-review': 'preparing', unavailable: 'unavailable' };

function levelStatus(state, content, level) {
  if (!state.setId) return content.exercise(state.unitId, level) ? 'ready' : 'unavailable';
  return SHOWN_STATUS[findSet(state, state.setId)?.variants[level]?.status] ?? 'unavailable';
}

function currentExercise(state, content) {
  return state.setId
    ? findSet(state, state.setId)?.variants[state.level]?.exercise ?? null
    : content.exercise(state.unitId, state.level);
}

/* --------------------------------------------------------------------- tasks */

const plainTask = (activity) => ({ kind: 'code', instructions: INSTRUCTIONS[activity], snippet: null, input: null });

/** Known-bug programs whose recorded output on a public example is usable as an answer. */
function traceOptions(exercise) {
  const options = [];
  for (const bug of exercise.commonBugs) {
    for (const example of exercise.cases) {
      if (example.visibility !== 'example') continue;
      const output = bug.outputs[example.id];
      // null means the program stopped with an error, so there is nothing definite to type.
      if (typeof output !== 'string' || !normalizeOutput(output)) continue;
      options.push({ bug, example, output, differs: normalizeOutput(output) !== normalizeOutput(example.output) });
    }
  }
  const differing = options.filter((o) => o.differs);
  // The example's own output is printed beside the question, so prefer an answer that differs.
  return differing.length ? differing : options;
}

function buildTask(activity, exercise, random) {
  if (activity === 'Code tracing') {
    const options = traceOptions(exercise);
    if (options.length) {
      const { bug, example, output } = pick(options, random);
      return {
        task: { kind: 'trace', instructions: TRACE_TEXT, snippet: { language: 'Python', source: bug.source }, input: example.input },
        secret: { bugId: bug.id, caseId: example.id, answer: output },
      };
    }
  }
  if (activity === 'Debugging' && exercise.commonBugs.length) {
    const visible = exercise.commonBugs.filter((bug) => exercise.cases.some((c) => c.visibility === 'example'
      && typeof bug.outputs[c.id] === 'string' && normalizeOutput(bug.outputs[c.id]) !== normalizeOutput(c.output)));
    const bug = pick(visible.length ? visible : exercise.commonBugs, random);
    return {
      task: { kind: 'debug', instructions: DEBUG_TEXT, snippet: { language: 'Python', source: bug.source }, input: null },
      secret: { bugId: bug.id, caseId: null, answer: null },
    };
  }
  return { task: plainTask(activity), secret: null };
}

function openRound(state, context) {
  const exercise = currentExercise(state, context.content);
  if (!exercise || levelStatus(state, context.content, state.level) !== 'ready') throw new RoomError('LEVEL_NOT_READY');
  const { task, secret } = buildTask(state.activity, exercise, context.random);
  const number = state.roundNumber + 1;
  return {
    ...state,
    roundNumber: number,
    round: Object.freeze({
      id: context.newId(), number, startedAt: context.now,
      unitId: state.unitId, setId: state.setId, level: state.level, title: exercise.public.title,
      exercise, task: Object.freeze(task), secret,
    }),
  };
}

/* ------------------------------------------------------------------ commands */

function pool(state, content) {
  const units = content.units.map((unit) => ({ unitId: unit.id, setId: null }));
  const sets = state.sets.map((set) => ({ unitId: set.unitId, setId: set.id }));
  if (state.source === 'Curriculum') return units;
  return state.source === 'Custom' ? sets : [...units, ...sets];
}

function chooseNext(state, { content, needs, random }) {
  const all = pool(state, content);
  const current = topicKey(state);
  const eligible = all.filter((topic) => topicKey(topic) !== current);
  if (!eligible.length) throw new RoomError('NOT_FOUND', 'Add another reviewed set or change the question pool.');
  if (state.mode === 'Targeted review') {
    const most = Math.max(...eligible.map((topic) => needs?.get(topic.unitId) ?? 0));
    if (most > 0) return eligible.find((topic) => (needs.get(topic.unitId) ?? 0) === most);
  }
  if (state.shuffle) {
    // Every topic comes up once before any repeats.
    const fresh = eligible.filter((topic) => !state.visited.includes(topicKey(topic)));
    return pick(fresh.length ? fresh : eligible, random);
  }
  return all[(all.findIndex((topic) => topicKey(topic) === current) + 1) % all.length];
}

function visit(state, topic) {
  const key = topicKey(topic);
  return { ...state, ...topic, visited: state.visited.includes(key) ? state.visited : [...state.visited, key] };
}

function publishSet(state, { set }) {
  const existing = state.sets.find((s) => s.packId === set.packId);
  if (existing?.fingerprint === set.fingerprint) return visit(state, { unitId: existing.unitId, setId: existing.id });
  if (!existing && state.sets.length >= LIMITS.setsPerRoom) {
    throw new RoomError('PAYLOAD_TOO_LARGE', 'Remove an older set before sharing another one.');
  }
  const version = (existing?.version ?? 0) + 1;
  const id = existing?.id ?? set.id;
  const variants = Object.fromEntries(Object.entries(set.variants).map(([level, variant]) => [level, {
    ...variant,
    exercise: variant.exercise && !variant.curated
      ? { ...variant.exercise, public: { ...variant.exercise.public, id: `${id}.${level.toLowerCase()}`, version } }
      : variant.exercise,
  }]));
  const stored = Object.freeze({ ...set, id, version, variants });
  const sets = existing ? state.sets.map((s) => (s === existing ? stored : s)) : [...state.sets, stored];
  return { ...visit({ ...state, sets }, { unitId: set.unitId, setId: id }), replaced: true };
}

const HANDLERS = {
  'session.setDifficulty': (state, { level }, { content }) => {
    if (level === state.level) return state;
    if (levelStatus(state, content, level) !== 'ready') throw new RoomError('LEVEL_NOT_READY');
    return { ...state, level };
  },
  'session.select': (state, { unitId, setId }, { content }) => {
    const topic = setId ? findSet(state, setId) : content.unit(unitId);
    if (!topic) throw new RoomError('NOT_FOUND');
    const next = setId ? { unitId: topic.unitId, setId } : { unitId, setId: null };
    return topicKey(next) === topicKey(state) ? state : visit(state, next);
  },
  'session.next': (state, _payload, context) => {
    if (state.position >= state.count) throw new RoomError('SESSION_COMPLETE');
    return { ...visit(state, chooseNext(state, context)), position: state.position + 1 };
  },
  // Applying options starts the set again. Changing the level never does.
  'session.configure': (state, settings, { now }) => ({
    ...state, ...settings, position: 1, visited: [topicKey(state)],
    timerEndsAt: settings.minutes ? now + settings.minutes * 60_000 : null,
  }),
  // For a set that is already running. Only a new number of minutes starts the timer again.
  'session.adjust': (state, { minutes = state.minutes, hints = state.hints }, { now }) => ({
    ...state, hints, ...(minutes === state.minutes ? {} : { minutes, timerEndsAt: minutes ? now + minutes * 60_000 : null }),
  }),
  'session.publishSet': publishSet,
  'session.removeSet': (state, { setId }) => {
    const set = findSet(state, setId);
    if (!set) throw new RoomError('NOT_FOUND');
    const next = { ...state, sets: state.sets.filter((s) => s !== set) };
    return state.setId === setId ? visit(next, { unitId: set.unitId, setId: null }) : next;
  },
};

export function createSession({ unitId, level = 'Foundation' }, context) {
  const unit = unitId ? context.content.unit(unitId) : context.content.units[0];
  if (!unit) throw new RoomError('NOT_FOUND');
  const topic = { unitId: unit.id, setId: null };
  return Object.freeze(openRound({
    ...DEFAULTS, ...topic, level, revision: 1, position: 1, timerEndsAt: null, sets: [], visited: [topicKey(topic)],
    roundNumber: 0, round: null,
  }, context));
}

/** Returns the same object when nothing changed. Throws RoomError when the command is not possible. */
export function reduceSession(state, { type, payload }, context) {
  if (!Object.hasOwn(HANDLERS, type)) throw new RoomError('PAYLOAD_INVALID');
  const { replaced = false, ...next } = HANDLERS[type](state, payload, context);
  if (!replaced && Object.keys(next).every((key) => next[key] === state[key])) return state;
  const newTask = replaced || topicKey(next) !== topicKey(state) || next.level !== state.level || next.activity !== state.activity;
  const committed = newTask ? openRound(next, context) : next;
  return Object.freeze({ ...committed, revision: state.revision + 1 });
}

export const hintsAllowed = (state) => state.hints && state.mode !== 'Exam simulation';

/** The shared view. `host` adds what only the owner may see. */
export function viewSession(state, { content, host = null }) {
  const { round } = state;
  return {
    revision: state.revision, unitId: state.unitId, setId: state.setId, level: state.level,
    levels: LEVELS.map((level) => ({ level, status: levelStatus(state, content, level) })),
    position: state.position, count: state.count, mode: state.mode, activity: state.activity,
    source: state.source, shuffle: state.shuffle, hintsAllowed: hintsAllowed(state),
    minutes: state.minutes, timerEndsAt: state.timerEndsAt,
    round: { id: round.id, number: round.number, startedAt: round.startedAt, exercise: round.exercise.public, task: round.task },
    ...(host ? {
      host: {
        sets: state.sets.map(({ id, title, checks }) => ({ id, title, checks })),
        reviewSuggested: host.reviewSuggested,
      },
    } : {}),
  };
}
