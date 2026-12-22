// A scripted stand-in for the Claude API. It never leaves this process, so tests that use it say
// nothing about the live service.
export const AI_ENV = { ANTHROPIC_API_KEY: 'test-key-not-real', STUDY_MODEL: 'test-model' };

/** `replies` are used in order. Each is a reply object, a function of the request body, or { status } / { stop_reason } / { raw }. */
export function scriptedAi(replies, passThrough = fetch) {
  const requests = [];
  const queue = [...replies];
  async function fetchImpl(url, options) {
    if (!String(url).startsWith('https://api.anthropic.com/')) return passThrough(url, options);
    options.signal?.throwIfAborted();
    const body = JSON.parse(options.body);
    requests.push({ url, headers: options.headers, body, data: JSON.parse(body.messages[0].content.at(-1).text) });
    let next = queue.shift();
    if (typeof next === 'function') next = await next(body, options);
    options.signal?.throwIfAborted();
    if (!next) throw new Error('The test did not expect another request.');
    if (next.status) return new Response('{"error":{"message":"private provider detail"}}', { status: next.status });
    const text = next.raw ?? JSON.stringify(next.reply ?? next);
    return Response.json({ stop_reason: next.stop_reason ?? 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text }] });
  }
  return { fetchImpl, requests, push: (...more) => queue.push(...more), left: () => queue.length };
}

const TASKS = {
  Foundation: ['Doubled reading', 'Read one integer from a sensor and print twice its value on one line.', 'n = int(input())\nresult = n * 2\nprint(result)', 'const n = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log(n * 2);', (n) => n * 2],
  Practice: ['Shifted reading', 'Read one integer from a sensor and print the value that is three larger.', 'n = int(input())\nresult = n + 3\nprint(result)', 'const n = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log(n + 3);', (n) => n + 3],
  Application: ['Heating check', 'A heater turns on below 18 degrees. Read the temperature and print ON or OFF.', 'n = int(input())\nstate = "ON" if n < 18 else "OFF"\nprint(state)', 'const n = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log(n < 18 ? "ON" : "OFF");', (n) => (n < 18 ? 'ON' : 'OFF')],
  Challenge: ['Squared distance', 'Read one integer position and print the square of its distance from ten.', 'n = int(input())\ngap = n - 10\nprint(gap * gap)', 'const n = Number(require("fs").readFileSync(0, "utf8"));\nconsole.log((n - 10) ** 2);', (n) => (n - 10) ** 2],
};

/** A generated question that passes every check in the fake sandbox. */
export function candidate(level, overrides = {}) {
  const [title, prompt, python, javascript, solve] = TASKS[level];
  const make = (n) => ({ input: `${n}\n`, output: String(solve(n)) });
  return {
    level, title, prompt, inputDescription: 'One integer.', outputDescription: 'One line with the result.', fields: [{ name: 'reading', type: 'int' }],
    hint: 'What changes between the value you read and the value you print?', examples: [make(4)],
    tests: [{ ...make(0), boundary: true }, { ...make(17), boundary: false }, { ...make(18), boundary: false }, { ...make(-25), boundary: true }],
    references: [{ language: 'Python', source: python }, { language: 'JavaScript', source: javascript }], ...overrides,
  };
}
export const approval = (levels) => ({ reviews: levels.map((level) => ({ level, approved: true, issues: [] })) });
