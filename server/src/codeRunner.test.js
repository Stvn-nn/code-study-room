// Provider behavior here is fixture-only: a loopback fake and scripted replies. No live sandbox is used.
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { SANDBOX_LIMITS } from '@codestudy/shared';
import { LANGUAGE_IDS, startFakeJudge0 } from '../../tests/fakes/judge0.mjs';
import { browserResult, cleanMessage, createCodeRunner, normalizeOutcome, readRunnerConfig, relevantLine, shorten } from './codeRunner.js';

const FAST = { pollMs: 10, pollMaxMs: 40 };
const b64 = (v) => Buffer.from(v).toString('base64');
const codeOf = (fn) => { try { fn(); } catch (error) { return error.code; } return null; };

let fake;
beforeAll(async () => { fake = await startFakeJudge0(); });
afterAll(() => fake.close());
const runner = (options = {}, env = {}) => createCodeRunner({ env: { ...fake.env, ...env }, options: { ...FAST, ...options } });

/** A runner whose sandbox gives the scripted final entries. */
function scripted(entries, { post, onPost } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), init });
    if (init.method === 'POST') { onPost?.(init); return post ? post() : Response.json(entries.map((_, i) => ({ token: `t${i}` })), { status: 201 }); }
    const tokens = new URL(url).searchParams.get('tokens').split(',');
    return Response.json({ submissions: tokens.map((t) => ({ token: t, ...entries[Number(t.slice(1))] })) });
  };
  return { calls, fetchImpl, runner: createCodeRunner({ env: fake.env, fetchImpl, options: FAST }) };
}

describe('configuration', () => {
  test('without credentials nothing is offered', () => {
    const none = createCodeRunner({ env: {} });
    expect([none.configured, none.languages]).toEqual([false, []]);
    expect(codeOf(() => none.run({ language: 'Python', source: '', inputs: [''] }))).toBe('RUNNER_UNAVAILABLE');
    expect(createCodeRunner({ env: { JUDGE0_URL: 'https://box.example' } }).configured).toBe(false);
  });
  test('remote sandboxes need HTTPS, this computer does not', () => {
    const ids = { JUDGE0_LANGUAGE_IDS: '{"Python":71}' };
    expect(() => readRunnerConfig({ JUDGE0_URL: 'http://box.example', ...ids })).toThrow(/HTTPS/);
    expect(() => readRunnerConfig({ JUDGE0_URL: 'http://127.0.0.1.evil.example', ...ids })).toThrow(/HTTPS/);
    expect(() => readRunnerConfig({ JUDGE0_URL: 'https://user:pw@box.example', ...ids })).toThrow(/credentials/);
    expect(readRunnerConfig({ JUDGE0_URL: 'https://box.example/judge/', ...ids }).url).toBe('https://box.example/judge');
    expect(readRunnerConfig({ JUDGE0_URL: 'http://127.0.0.1:9', ...ids })).toBeTruthy();
  });
  test.each([['not json', '{'], ['an array', '[]'], ['an unknown language', '{"Rust":73}'], ['a text ID', '{"Python":"71"}']])('refuses a language map that is %s', (_, value) => {
    expect(() => readRunnerConfig({ JUDGE0_URL: 'https://box.example', JUDGE0_LANGUAGE_IDS: value })).toThrow(/JUDGE0_LANGUAGE_IDS/);
  });
  test('header names and extra headers are configurable and checked', () => {
    const env = { JUDGE0_URL: 'https://box.example', JUDGE0_LANGUAGE_IDS: '{"C":50}', JUDGE0_AUTH_TOKEN: 'k' };
    expect(readRunnerConfig({ ...env, JUDGE0_AUTH_HEADER: 'X-RapidAPI-Key', JUDGE0_EXTRA_HEADERS: '{"X-RapidAPI-Host":"h"}' }).headers)
      .toEqual({ 'X-RapidAPI-Key': 'k', 'X-RapidAPI-Host': 'h' });
    expect(readRunnerConfig(env).headers).toEqual({ 'X-Auth-Token': 'k' });
    expect(() => readRunnerConfig({ ...env, JUDGE0_EXTRA_HEADERS: '{"bad header":"x"}' })).toThrow(/unusable/);
    expect(() => readRunnerConfig({ ...env, JUDGE0_AUTH_TOKEN: 'a\r\nb: c' })).toThrow(/not usable/);
  });
});

describe('against the loopback fake', () => {
  test('runs a program once per input, in order, with limits and no network', async () => {
    const result = await runner().run({ language: 'Python', source: 'print(int(input()) * 2)', inputs: ['21\n', '4\n', '0\n'] });
    expect(result.status).toBe('ok');
    expect(result.cases.map((c) => [c.status, c.stdout.trim()])).toEqual([['completed', '42'], ['completed', '8'], ['completed', '0']]);
    const { submissions } = fake.requests.findLast((r) => r.method === 'POST').body;
    expect(submissions).toHaveLength(3);
    for (const s of submissions) {
      expect(s).toMatchObject({
        language_id: LANGUAGE_IDS.Python, enable_network: false, cpu_time_limit: SANDBOX_LIMITS.default.cpu,
        wall_time_limit: SANDBOX_LIMITS.default.wall, memory_limit: SANDBOX_LIMITS.default.memory,
      });
      expect(s).not.toHaveProperty('expected_output');
    }
  });
  test('slower languages get their own limits', async () => {
    await runner().run({ language: 'Java', source: '// fake:prints hi', inputs: [''] });
    expect(fake.requests.findLast((r) => r.method === 'POST').body.submissions[0]).toMatchObject({ cpu_time_limit: 4, wall_time_limit: 10, memory_limit: 524_288 });
  });
  test('a Python syntax problem counts as a compile error, with its line', async () => {
    const result = await runner().run({ language: 'Python', source: 'n = 1\nif n > 0\n    print(n)\n', inputs: ['', ''] });
    expect(result).toMatchObject({ status: 'compile_error', line: 2 });
    expect(result.compilerOutput).toMatch(/SyntaxError/);
  });
  test('a JavaScript syntax problem counts as a compile error', async () => {
    expect(await runner().run({ language: 'JavaScript', source: 'const = 3;', inputs: [''] })).toMatchObject({ status: 'compile_error', line: 1 });
  });
  test('an error while running keeps its type and line, without this computer\'s paths', async () => {
    const python = await runner().run({ language: 'Python', source: 'def f(x):\n    return 1 / x\n\nprint(f(0))\n', inputs: [''] });
    expect(python.cases[0]).toMatchObject({ status: 'runtime_error', line: 2 });
    expect(python.cases[0].stderr).toMatch(/ZeroDivisionError/);
    const js = await runner().run({ language: 'JavaScript', source: 'const a = 1;\nJSON.parse("{");', inputs: [''] });
    expect(js.cases[0]).toMatchObject({ status: 'runtime_error', line: 2 });
    expect(js.cases[0].stderr).not.toMatch(/[A-Z]:\\/);
  });
  test('compiled languages report the compiler\'s message and line', async () => {
    const result = await runner().run({ language: 'C++', source: 'int main() {\n  int x = 1\n  return 0; // fake:compile-error\n}', inputs: ['', ''] });
    expect(result).toMatchObject({ status: 'compile_error', line: 3 });
    expect(result.compilerOutput).toContain("expected ';'");
  });
  test('a time limit is not an outage, and a sandbox failure is not a time limit', async () => {
    expect((await runner().run({ language: 'C', source: 'fake:timeout', inputs: [''] })).cases[0].status).toBe('timeout');
    expect(await runner().run({ language: 'C', source: 'fake:internal', inputs: [''] })).toEqual({ status: 'provider_error' });
  });
  test('an unavailable, slow or refusing sandbox is a provider error', async () => {
    const job = { language: 'C', source: 'fake:prints 1', inputs: [''] };
    fake.behavior.mode = 'down';
    expect(await runner().run(job)).toEqual({ status: 'provider_error' });
    fake.behavior.mode = 'slow';
    expect(await runner({ requestTimeoutMs: 50 }).run(job)).toEqual({ status: 'provider_error' });
    fake.behavior.mode = 'ok';
    expect(await runner({}, { JUDGE0_AUTH_TOKEN: 'other' }).run(job)).toEqual({ status: 'provider_error' });
    expect((await runner().run(job)).status).toBe('ok');
  });
});

describe('provider replies', () => {
  const one = { language: 'Python', source: 'print(1)', inputs: [''] };
  test.each([
    [3, 'completed'], [5, 'timeout'], [7, 'runtime_error'], [8, 'output_limit'], [9, 'runtime_error'],
    [10, 'runtime_error'], [11, 'runtime_error'], [12, 'runtime_error'],
  ])('status %i becomes %s', async (id, status) => {
    const { cases } = await scripted([{ status: { id }, stdout: b64('x') }]).runner.run(one);
    expect(cases[0].status).toBe(status);
  });
  test.each([[13], [14], [99], ['3'], [null]])('status %j is a provider error', async (id) => {
    expect(await scripted([{ status: { id } }]).runner.run(one)).toEqual({ status: 'provider_error' });
  });
  test('Python reports an oversized file as an ordinary error, which still means too much output', () => {
    const reply = { status: { id: 11 }, stderr: b64('Traceback (most recent call last):\nOSError: [Errno 27] File too large') };
    expect(normalizeOutcome('Python', 'x', reply).status).toBe('output_limit');
  });
  test.each([
    ['too few receipts', () => Response.json([], { status: 201 })],
    ['an error instead of a receipt', () => Response.json([{ language_id: ['is not valid'] }], { status: 201 })],
    ['a receipt with unsafe characters', () => Response.json([{ token: '../admin?x=' }], { status: 201 })],
    ['text that is not JSON', () => new Response('<html>', { status: 200 })],
    ['a server error', () => new Response('no', { status: 502 })],
    ['a network failure', () => { throw new TypeError('fetch failed'); }],
  ])('%s is a provider error', async (_, post) => {
    expect(await scripted([{ status: { id: 3 } }], { post }).runner.run(one)).toEqual({ status: 'provider_error' });
  });
  test('redirects are refused and credentials stay in headers', async () => {
    const sandbox = scripted([{ status: { id: 3 } }]);
    await sandbox.runner.run(one);
    for (const { url, init } of sandbox.calls) {
      expect(init.redirect).toBe('error');
      expect(init.headers['X-Auth-Token']).toBe('test-token');
      expect(url).not.toContain('test-token');
    }
  });
  test('stops waiting for the other cases after a compile error', async () => {
    const sandbox = scripted([{ status: { id: 6 }, compile_output: b64('main.cpp:1:1: error: nope') }, { status: { id: 1 } }]);
    expect(await sandbox.runner.run({ ...one, language: 'C++', inputs: ['', ''] })).toMatchObject({ status: 'compile_error', line: 1 });
    expect(sandbox.calls).toHaveLength(2);
  });
  test('gives up when the sandbox never finishes', async () => {
    const { fetchImpl } = scripted([{ status: { id: 2 } }]);
    const slow = createCodeRunner({ env: fake.env, fetchImpl, options: { ...FAST, jobTimeoutMs: 80 } });
    expect(await slow.run(one)).toEqual({ status: 'provider_error' });
  });
  test('logs a reason without the program, input or token', async () => {
    const logger = { warn: vi.fn() };
    const { fetchImpl } = scripted([{ status: { id: 13 } }]);
    await createCodeRunner({ env: fake.env, fetchImpl, logger, options: FAST }).run({ language: 'Python', source: 'SECRET_SOURCE', inputs: ['SECRET_INPUT'] });
    expect(logger.warn).toHaveBeenCalledOnce();
    expect(JSON.stringify(logger.warn.mock.calls)).not.toMatch(/SECRET|test-token/);
  });
});

test('runs a bounded number at once and refuses work when the queue is full', async () => {
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  let running = 0; let most = 0;
  const { fetchImpl } = scripted([{ status: { id: 3 } }]);
  const gated = async (url, init) => {
    if (init.method === 'POST') { running += 1; most = Math.max(most, running); await gate; running -= 1; }
    return fetchImpl(url, init);
  };
  const busy = createCodeRunner({ env: fake.env, fetchImpl: gated, options: { ...FAST, concurrency: 2, queueLimit: 2 } });
  const job = { language: 'Python', source: '', inputs: [''] };
  const accepted = [1, 2, 3, 4].map(() => busy.run(job));
  expect(codeOf(() => busy.run(job))).toBe('RUNNER_UNAVAILABLE');
  release();
  expect((await Promise.all(accepted)).every((r) => r.status === 'ok')).toBe(true);
  expect(most).toBe(2);
});
test('closing settles running and waiting jobs', async () => {
  const { fetchImpl } = scripted([{ status: { id: 2 } }]);
  const stopping = createCodeRunner({ env: fake.env, fetchImpl, options: { ...FAST, concurrency: 1 } });
  const jobs = [1, 2].map(() => stopping.run({ language: 'Python', source: '', inputs: [''] }));
  stopping.close();
  expect(await Promise.all(jobs)).toEqual([{ status: 'provider_error' }, { status: 'provider_error' }]);
  expect(codeOf(() => stopping.run({ language: 'Python', source: '', inputs: [''] }))).toBe('RUNNER_UNAVAILABLE');
});

describe('reports from a browser', () => {
  const source = 'line\n'.repeat(10);
  const ended = (exit, stdout = '', stderr = '') => ({ exit, stdout, stderr });
  const read = (language, ...cases) => browserResult(language, source, { status: 'ok', cases });
  const python = (rest) => `Traceback (most recent call last):\n  File "main.py", line 7, in <module>\n    f()\n  File "main.py", line 3, in f\n${rest}\n`;

  test('no report and a browser that cannot run are outages', () => {
    expect(browserResult('Python', source, { status: 'unavailable' })).toEqual({ status: 'provider_error' });
  });
  test('every way to end keeps its own meaning, in the order of the cases', () => {
    const { status, cases } = read('Python', ended('ok', 'a\n', 'note'), ended('error', 'b', python('KeyError: 1')), ended('timeout', 'c'), ended('output_limit', 'd'));
    expect(status).toBe('ok');
    expect(cases).toMatchObject([
      { status: 'completed', stdout: 'a\n', stderr: 'note', line: null }, { status: 'runtime_error', stdout: 'b', line: 3, stderr: expect.stringContaining('KeyError: 1') },
      { status: 'timeout', stdout: 'c', line: null }, { status: 'output_limit', stdout: 'd', line: null },
    ]);
  });
  test.each([
    ['Python', '  File "main.py", line 4\n    if x\n        ^\nSyntaxError: expected \':\'\n', 4],
    ['Python', '  File "main.py", line 2\n    x = 1\nIndentationError: unexpected indent\n', 2],
    ['Python', '  File "main.py", line 2\n    \tx\nTabError: inconsistent use of tabs and spaces in indentation', 2],
    ['JavaScript', 'main.js:5\nSyntaxError: Unexpected token \')\'\n', 5],
    ['JavaScript', 'main.js:5\nSyntaxError: Unexpected token \')\'\n    at new AsyncFunction (<anonymous>)\n', 5],
    ['JavaScript', 'main.js:5\nSyntaxError: missing ) after argument list\nrun@https://study.example/assets/runner/work.js:9:12\n', 5],
  ])('%s that cannot start decides the whole run: %j', (language, stderr, line) => {
    const result = read(language, ended('ok', 'x'), ended('error', '', stderr));
    expect(result).toEqual({ status: 'compile_error', compilerOutput: expect.stringMatching(/(?:Syntax|Indentation|Tab)Error: /), line });
  });
  test.each([
    ['Python', python('SyntaxError: raised while running'), 3],
    ['Python', python('ValueError: text\nSyntaxError: only looks like one'), 3],
    ['JavaScript', 'main.js:4\nSyntaxError: Unexpected token \'x\', "x" is not valid JSON\n    at JSON.parse (<anonymous>)\n    at main.js:4:6\n', 4],
    ['JavaScript', 'main.js:4\nSyntaxError: JSON.parse: unexpected character\nread@main.js:4:6\n@main.js:9:1\n', 4],
    ['JavaScript', 'main.js:4\nSyntaxError: Invalid regular expression: /(/: Unterminated group\n    at new RegExp (<anonymous>)\n', 4],
    ['JavaScript', 'main.js:2\nTypeError: x is not a function\n    at main.js:2:1\n', 2],
    ['JavaScript', 'main.js:900\nError: made up\n', null],
    ['JavaScript', 'Error: without a line\n', null],
  ])('%s that stopped while running is not a syntax problem: %j', (language, stderr, line) => {
    expect(read(language, ended('error', '', stderr))).toMatchObject({ status: 'ok', cases: [{ status: 'runtime_error', line, signal: null }] });
  });
  test('halves of characters are replaced, so every reply can be sent', () => {
    const [outcome] = read('Python', ended('error', 'a\ud800b', `\udc00${python('E: \ud83d')}`)).cases;
    expect(outcome.stdout).toBe('a\ufffdb');
    expect(outcome.stderr.isWellFormed()).toBe(true);
    expect(read('Python', ended('ok', 'fine \ud83d\ude00')).cases[0].stdout).toBe('fine \ud83d\ude00');
  });
  test('text made to be slow is read quickly', () => {
    const pieces = ['\n', ' ', '\t', '/a', 'internal/', 'main.js:1', 'at ', '    at main', '@', '(', '\\', 'File "', ' File "main.py", line 1', 'SyntaxError: ', '\u001b[', '\u001b[1;', ':1', '\r', '\n    at x', '\n@'];
    const heads = ['', 'SyntaxError: ', 'main.js:1\nSyntaxError: x\n', 'Traceback (most recent call last):\n'];
    const slowest = { ms: 0 };
    for (const language of ['Python', 'JavaScript']) for (const head of heads) for (const piece of pieces) {
      const stderr = (head + piece.repeat(60_000)).slice(0, 60_000);
      const from = performance.now();
      read(language, ended('error', '', stderr));
      const ms = performance.now() - from;
      if (ms > slowest.ms) Object.assign(slowest, { ms, language, head, piece });
    }
    // A pattern that scans the text again from every position needs seconds here.
    expect(slowest.ms, JSON.stringify(slowest)).toBeLessThan(500);
  });
});

describe('messages', () => {
  test('sandbox folders disappear and file names stay', () => {
    expect(cleanMessage('/box/main.cpp:3:5: error: x\nIn file included from /usr/include/c++/9/iostream:39,')).toBe('main.cpp:3:5: error: x\nIn file included from iostream:39,');
    expect(cleanMessage('  File "/tmp/ab-1/script.py", line 3, in <module>')).toBe('  File "script.py", line 3, in <module>');
    expect(cleanMessage('\u001b[31merror\u001b[0m 6 / 2 https://docs.example/a/b')).toBe('error 6 / 2 https://docs.example/a/b');
  });
  test.each([
    ['Python', 'Traceback (most recent call last):\n  File "/box/script.py", line 6, in <module>\n    f()\n  File "/box/script.py", line 2, in f\n  File "/usr/lib/python3.8/json/decoder.py", line 9, in decode\nValueError', 2],
    ['Java', 'Exception in thread "main" java.lang.ArrayIndexOutOfBoundsException\n\tat java.base/java.util.Arrays.get(Arrays.java:9)\n\tat Main.pick(Main.java:4)\n\tat Main.main(Main.java:8)', 4],
    ['C', 'main.c:2:3: warning: unused\nmain.c:5:1: error: expected', 5],
    ['C#', 'main.cs(7,21): error CS1002: ; expected', 7],
    ['JavaScript', '/box/script.js:3\nfoo();\n^\nReferenceError: foo is not defined\n    at Object.<anonymous> (/box/script.js:3:1)\n    at Module._compile (internal/modules/cjs/loader.js:9:30)', 3],
    ['JavaScript', 'internal/fs/utils.js:2\n    throw err;', null],
    ['Python', 'File "script.py", line 900', null],
  ])('finds the relevant %s line', (language, text, line) => {
    expect(relevantLine(language, text, 'x\n'.repeat(10))).toBe(line);
  });
  test('long output is shortened visibly', () => {
    expect(shorten('a'.repeat(50), 40)).toMatch(/^a+\n… output shortened$/);
    expect(shorten('a'.repeat(50), 40)).toHaveLength(40);
    expect(shorten('short', 40)).toBe('short');
  });
});
