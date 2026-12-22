// The real JavaScript worker, run in Node worker threads and driven by the real page side.
import { BrowserOutcomeSchema, buildStarter } from '@codestudy/shared';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { createBrowserRunner } from './browserRunner.js';
import { createNodeWorker } from './testing/nodeWorker.js';

const limits = { caseMs: 1500, graceMs: 800, jobMs: 75_000, printedBytes: 4000, reportBytes: 60_000 };
const runner = createBrowserRunner({ createWorker: createNodeWorker, limits });
beforeAll(() => runner.prepare('JavaScript'));
afterAll(() => runner.close());

const lines = (...text) => text.map((line) => `${line}\n`).join('');

async function run(source, input = '') {
  const outcome = await runner.execute({ language: 'JavaScript', source: Array.isArray(source) ? source.join('\n') : source, inputs: [input] });
  expect(BrowserOutcomeSchema.safeParse(outcome).success).toBe(true);
  expect(outcome.status).toBe('ok');
  return outcome.cases[0];
}

describe('reading input the way Node programs do', () => {
  test('the starter program reads every field', async () => {
    const starter = buildStarter('JavaScript', [{ name: 'n', type: 'int' }, { name: 'values', type: 'ints' }]);
    const result = await run(`${starter}console.log(n, values);`, '2\n4 5\n');
    expect(result).toEqual({ exit: 'ok', stdout: '2 [ 4, 5 ]\n', stderr: '' });
  });

  test.each([
    ['readFileSync of /dev/stdin', 'console.log(require("node:fs").readFileSync("/dev/stdin", "utf-8").trim())'],
    ['a Buffer turned into text', 'console.log(require("fs").readFileSync(0).toString().trim())'],
    ['data and end events', ['let text = "";', 'process.stdin.on("data", (chunk) => { text += chunk; });', 'process.stdin.on("end", () => console.log(text.trim()));']],
    ['the readable event', ['let text = "";', 'process.stdin.on("readable", () => { let c; while ((c = process.stdin.read()) !== null) text += c; });', 'process.stdin.on("end", () => console.log(text.trim()));']],
    ['async iteration', ['async function main() {', '  let text = "";', '  for await (const chunk of process.stdin) text += chunk;', '  console.log(text.trim());', '}', 'main();']],
    ['readline line and close events', ['const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });', 'const all = [];', 'rl.on("line", (line) => all.push(line));', 'rl.on("close", () => console.log(all.join("\\n")));']],
    ['for await over readline', ['const rl = require("node:readline").createInterface({ input: process.stdin });', '(async () => {', '  for await (const line of rl) {', '    await new Promise((resolve) => setTimeout(resolve, 1));', '    console.log(line);', '  }', '})();']],
  ])('%s', async (_name, source) => {
    expect(await run(source, 'one\ntwo\n')).toEqual({ exit: 'ok', stdout: lines('one', 'two'), stderr: '' });
  });

  test('question asks for one line at a time, with callbacks or promises', async () => {
    const callbacks = await run([
      'const rl = require("readline").createInterface({ input: process.stdin, output: process.stdout });',
      'rl.question("a? ", (a) => rl.question("b? ", (b) => { console.log(Number(a) + Number(b)); rl.close(); }));',
    ], '2\n3\n');
    expect(callbacks.stdout).toBe('a? b? 5\n');
    const promises = await run([
      'const readline = require("readline/promises");',
      '(async () => {',
      '  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });',
      '  const a = await rl.question("");',
      '  const b = await rl.question("");',
      '  console.log(a + b);',
      '  rl.close();',
      '})();',
    ], '2\n3\n');
    expect(promises.stdout).toBe('23\n');
  });

  test('asking for more lines than there are ends the program instead of hanging', async () => {
    const result = await run([
      'const rl = require("readline").createInterface({ input: process.stdin });',
      'rl.on("close", () => console.log("closed"));',
      'rl.question("", () => rl.question("", () => console.log("never")));',
    ], 'only\n');
    expect(result).toEqual({ exit: 'ok', stdout: 'closed\n', stderr: '' });
  });
});

describe('printing', () => {
  test('console formats values as Node does, on the right stream', async () => {
    const result = await run([
      'console.log([1, 2], { a: "b" }, "%s=%d", "n", 5);',
      'console.log(new Map([[1, 2]]));',
      'console.info("i"); console.debug("d"); console.log();',
      'console.error("oops %s", 1); console.warn("careful");',
      'console.group("g"); console.log("in\\nside"); console.groupEnd();',
      'console.count(); console.count();',
      'console.assert(false, "bad");',
      'process.stdout.write("a"); process.stdout.write("b\\n", () => console.log("flushed"));',
      'require("fs").writeFileSync(1, "file descriptor\\n");',
    ]);
    expect(result).toEqual({
      exit: 'ok',
      stdout: lines("[ 1, 2 ] { a: 'b' } %s=%d n 5", 'Map(1) { 1 => 2 }', 'i', 'd', '', 'g', '  in', '  side', 'default: 1', 'default: 2', 'ab', 'file descriptor', 'flushed'),
      stderr: lines('oops 1', 'careful', 'Assertion failed: bad'),
    });
  });

  test('too much output ends the program', async () => {
    const result = await run('while (true) console.log("y".repeat(50));');
    expect(result.exit).toBe('output_limit');
    expect(result.stdout).toHaveLength(limits.printedBytes);
  });
});

describe('errors read like the command line, with the line in the program', () => {
  test.each([
    ['a runtime error', ['const list = [1, 2];', 'console.log(list.length);', 'null.size;'], 3, "TypeError: Cannot read properties of null (reading 'size')"],
    ['an unknown name on line 1', 'undefinedName;', 1, 'ReferenceError: undefinedName is not defined'],
    ['an error inside a function', ['function add(a) {', '  return a.b.c;', '}', 'add({});'], 2, 'TypeError: Cannot read properties of undefined'],
    ['an error in a timer', ['setTimeout(() => {', '  null.x;', '}, 5);'], 2, 'TypeError: Cannot read properties of null'],
    ['a rejected promise nobody handles', ['async function main() {', '  throw new Error("later");', '}', 'main();'], 2, 'Error: later'],
    ['an unknown module', 'const _ = require("lodash");', 1, "Error: Cannot find module 'lodash'"],
  ])('%s', async (_name, source, line, title) => {
    const result = await run(source);
    expect(result.exit).toBe('error');
    expect(result.stderr.startsWith(`main.js:${line}\n\n${title}`)).toBe(true);
    expect(result.stderr).toMatch(new RegExp(`\\n {4}at [^\\n]*main\\.js:${line}:\\d+`));
    expect(result.stderr).not.toContain('nodeProgram');
  });

  // Written the way Firefox and Safari write stacks, which this test run cannot produce by itself.
  test('stacks in other browsers\' formats are read the same way', async () => {
    const result = await run([
      'const error = new TypeError("x is not a function");',
      'error.stack = "add@main.js:2:9\\n@main.js:4:1\\nglobal code@main.js:4:1\\neval code@[native code]\\n@http://host/runner.js:9:9";',
      'throw error;',
    ]);
    expect(result.stderr).toBe(lines('main.js:2', '', 'TypeError: x is not a function', '    at add (main.js:2:9)', '    at main.js:4:1', '    at main.js:4:1'));
  });

  test('a syntax error names its line and has no stack, so it is not taken for a runtime one', async () => {
    const result = await run(['const a = 1;', 'for (let i = 0; i < 3 i++) {}']);
    expect(result).toEqual({ exit: 'error', stdout: '', stderr: "main.js:2\n\nSyntaxError: Unexpected identifier 'i'\n" });
  });

  test('a syntax error thrown while running keeps its stack', async () => {
    const result = await run(['const x = 1;', 'JSON.parse("{");']);
    expect(result.stderr).toMatch(/^main\.js:2\n\nSyntaxError: .*\n {4}at main\.js:2:\d+\n$/s);
  });

  test('a thrown value that is not an error is shown as it is', async () => {
    const result = await run(['console.log("first");', 'throw "boom";']);
    expect(result).toEqual({ exit: 'error', stdout: 'first\n', stderr: "Uncaught 'boom'\n" });
  });

  test('assert reports the two values', async () => {
    const result = await run(['const assert = require("assert");', 'assert.deepStrictEqual({ a: [1] }, { a: [1] });', 'assert.strictEqual(1, 2);']);
    expect(result.stderr).toContain('AssertionError [ERR_ASSERTION]: Expected values to be strictly equal:\n\n1 !== 2');
  });

  test('endless recursion is a range error', async () => {
    const result = await run('function f() { return f(); }\nf();');
    expect(result.stderr).toContain('RangeError: Maximum call stack size exceeded');
  });
});

describe('how a program ends', () => {
  test('process.exit stops at once, even if the program tries to carry on', async () => {
    expect(await run('console.log(1); process.exit(0); console.log(2);')).toEqual({ exit: 'ok', stdout: '1\n', stderr: '' });
    expect(await run('try { process.exit(0); } catch (e) {}\nconsole.log("after");\nwhile (true) {}')).toEqual({ exit: 'ok', stdout: '', stderr: '' });
    expect((await run('process.exit(2);')).exit).toBe('error');
    expect((await run('process.exitCode = 3; console.log("x");')).exit).toBe('error');
  });

  test('it waits for timers and promises, and runs exit handlers', async () => {
    const result = await run([
      'const sleep = require("util").promisify(setTimeout);',
      'process.on("exit", (code) => console.log("exit", code));',
      'setTimeout(() => console.log("b"), 30);',
      'setTimeout(() => console.log("a"), 10);',
      'const i = setInterval(() => { console.log("tick"); clearInterval(i); }, 1);',
      'require("timers/promises").setTimeout(50).then(() => sleep(1)).then(() => console.log("slept"));',
      'process.nextTick(() => console.log("next"));',
      'console.log("start");',
    ]);
    expect(result.stdout).toBe(lines('start', 'next', 'tick', 'a', 'b', 'slept', 'exit 0'));
  });

  test('a program that never finishes waiting is out of time', async () => {
    expect((await run('setInterval(() => {}, 10);')).exit).toBe('timeout');
  });

  test('an endless loop is ended from outside, keeping what it had printed', async () => {
    expect(await run('console.log("before");\nwhile (true) {}')).toEqual({ exit: 'timeout', stdout: 'before\n', stderr: '' });
    expect((await run('console.log("next program");')).stdout).toBe('next program\n');
  });

  test('each case starts clean, with no browser names in reach', async () => {
    const source = 'console.log(typeof leaked, typeof window, typeof document, typeof localStorage, typeof postMessage, typeof close); leaked = 1;';
    const outcome = await runner.execute({ language: 'JavaScript', source, inputs: ['', ''] });
    expect(outcome.cases.map((c) => c.stdout)).toEqual(['undefined undefined undefined undefined undefined undefined\n', 'undefined undefined undefined undefined undefined undefined\n']);
  });

  test('a refused socket, which never closes, does not keep the program waiting', async () => {
    const result = await run('new WebSocket("ws://example.invalid").addEventListener("error", () => console.log("refused"));');
    expect(result).toEqual({ exit: 'ok', stdout: 'refused\n', stderr: '' });
  });

  test('a refused connection is seen before the program counts as finished', async () => {
    const result = await run('fetch("http://127.0.0.1:1/x").then(() => console.log("reached"), () => console.log("refused"));');
    expect(result.stdout).toBe('refused\n');
  });
});
