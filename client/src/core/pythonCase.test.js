// Real CPython, the same WebAssembly build the browser loads, from the installed package.
import { BrowserOutcomeSchema, buildStarter } from '@codestudy/shared';
import { loadPyodide } from 'pyodide';
import { beforeAll, describe, expect, test } from 'vitest';
import { createPythonCases } from './pythonCase.js';

let cases;
beforeAll(async () => { cases = createPythonCases(await loadPyodide()); }, 60_000);

const limits = { caseMs: 1000, printedBytes: 4000 };
const py = (...source) => source.join('\n');
function run(source, input = '') {
  const { recycle, ...result } = cases.run(source, input, limits);
  expect(BrowserOutcomeSchema.safeParse({ status: 'ok', cases: [result] }).success).toBe(true);
  return { ...result, recycle };
}
const ok = (stdout) => ({ exit: 'ok', stdout, stderr: '', recycle: false });

describe('input and output', () => {
  test('the starter program reads every field', () => {
    const starter = buildStarter('Python', [{ name: 'n', type: 'int' }, { name: 'rest', type: 'lines' }]);
    expect(run(`${starter}print(__name__, n, rest)`, '2\na\nb\n')).toEqual(ok("__main__ 2 ['a', 'b']\n"));
  });

  test.each([
    ['lines of sys.stdin', py('import sys', 'for line in sys.stdin:', '    print(line.strip())'), '1\n2\n'],
    ['sys.stdin.read', py('import sys', 'print(*sys.stdin.read().split(), sep="\\n")'), '1\r\n2'],
    ['open(0)', 'print(*open(0).read().split(), sep="\\n")', '1 2\n'],
    ['/dev/stdin', 'print(open("/dev/stdin").read(), end="")', '1\n2\n'],
  ])('%s', (_name, source, input) => {
    expect(run(source, input)).toEqual(ok('1\n2\n'));
  });

  test('input() writes its prompt and ends with EOFError when there is nothing left', () => {
    const result = run(py('print(input("name? "))', 'input()'), 'é ✓ 😀\n');
    expect(result.stdout).toBe('name? é ✓ 😀\n');
    expect(result.exit).toBe('error');
    expect(result.stderr).toMatch(/^Traceback \(most recent call last\):\n {2}File "main\.py", line 2, in <module>\n[^]*EOFError: EOF when reading a line\n$/);
  });

  test('standard error is kept apart', () => {
    expect(run(py('import sys', 'print("e", file=sys.stderr)'))).toEqual({ exit: 'ok', stdout: '', stderr: 'e\n', recycle: false });
  });
});

describe('errors look like ordinary command line Python', () => {
  test('a traceback names main.py and shows only the program', () => {
    const result = run(py('n = int(input())', 'def pick(a):', '    return a[n]', 'print(pick([1]))'), '5');
    expect(result.exit).toBe('error');
    expect(result.stderr).toBe([
      'Traceback (most recent call last):',
      '  File "main.py", line 4, in <module>',
      '    print(pick([1]))',
      '          ~~~~^^^^^',
      '  File "main.py", line 3, in pick',
      '    return a[n]',
      '           ~^^^',
      'IndexError: list index out of range',
      '',
    ].join('\n'));
  });

  test.each([
    ['SyntaxError', py('n = 1', 'for i in range(n)', '    print(i)'), 2],
    ['IndentationError', py('def f():', 'return 1'), 2],
  ])('%s has no traceback header', (name, source, line) => {
    const result = run(source);
    expect(result.stderr.startsWith(`  File "main.py", line ${line}\n`)).toBe(true);
    expect(result.stderr.trimEnd().split('\n').at(-1)).toMatch(new RegExp(`^${name}: `));
    expect(result.stderr).not.toContain('Traceback');
  });

  test('sys.exit with zero is success, and anything else is an error', () => {
    expect(run(py('import sys', 'print(1)', 'sys.exit(0)'))).toEqual(ok('1\n'));
    expect(run(py('import sys', 'sys.exit(3)'))).toEqual({ exit: 'error', stdout: '', stderr: '', recycle: false });
    expect(run(py('import sys', 'sys.exit("bad input")')).stderr).toBe('bad input\n');
  });

  test.each(['exit', 'quit'])('%s() ends the program as it does on the command line', (name) => {
    expect(run(py('print(1)', `${name}()`, 'print(2)'))).toEqual(ok('1\n'));
  });

  test('endless recursion is a RecursionError', () => {
    const result = run(py('def f(n):', '    return f(n + 1)', 'f(0)'));
    expect(result.stderr).toContain('RecursionError: maximum recursion depth exceeded');
    expect(result.stderr).toContain('[Previous line repeated');
  });
});

describe('limits', () => {
  test('an endless loop is stopped without losing the runtime', () => {
    expect(run(py('print("before")', 'while True:', '    pass'))).toEqual({ exit: 'timeout', stdout: 'before\n', stderr: '', recycle: false });
    expect(run('print("after")')).toEqual(ok('after\n'));
  });

  test('a swallowed interrupt comes again, and the case still counts as out of time', () => {
    const result = run(py(
      'caught = 0', 'while caught < 3:', '    try:', '        while True:', '            pass',
      '    except:', '        caught += 1', '        print("caught", caught)',
    ));
    expect(result).toEqual({ exit: 'timeout', stdout: 'caught 1\ncaught 2\ncaught 3\n', stderr: '', recycle: false });
  });

  test('error handling after the limit is not interrupted again straight away', () => {
    const result = run(py('try:', '    while True:', '        pass', 'except KeyboardInterrupt:', '    total = sum(i for i in range(1000))', '    print(total)'));
    expect(result).toMatchObject({ exit: 'timeout', stdout: '499500\n' });
  });

  test.each([
    ['printing in a loop', py('while True:', '    print("x" * 100)')],
    ['one huge print', 'print("x" * 100000)'],
  ])('too much output: %s', (_name, source) => {
    const result = run(source);
    expect(result.exit).toBe('output_limit');
    expect(result.stdout).toHaveLength(limits.printedBytes);
    expect(result.stderr).toBe('');
  });

  test('too much memory is a MemoryError and asks for a fresh runtime', () => {
    const result = run('x = [0] * (10**9)');
    expect(result).toMatchObject({ exit: 'error', recycle: true });
    expect(result.stderr).toContain('MemoryError');
  });
});

describe('nothing is left over for the next case', () => {
  test('names, builtins, modules, settings and files', () => {
    expect(run(py(
      'import builtins, math, sys, os, random', 'x = 1', 'math.tau_copy = 1', 'builtins.print = None', 'builtins.len = None',
      'sys.setrecursionlimit(60)', 'sys.argv.append("z")', 'os.environ["LEFT"] = "1"', 'open("made.txt", "w").write("1")',
    )).exit).toBe('ok');
    const after = run(py(
      'import sys, os', 'print(len([1]), "x" in globals(), sys.getrecursionlimit(), sys.argv, "LEFT" in os.environ, os.listdir())',
    ));
    expect(after).toEqual(ok("1 False 1000 ['main.py'] False []\n"));
  });

  test('a replaced stdout is flushed for its own case only', () => {
    expect(run(py('import sys, io', 'sys.stdout = io.TextIOWrapper(sys.stdout.buffer)', 'print("buffered")'))).toEqual(ok('buffered\n'));
    expect(run('print("plain")')).toEqual(ok('plain\n'));
  });

  test('a program that replaces builtins still gets a proper traceback', () => {
    const result = run(py('import builtins', 'builtins.str = None', 'builtins.isinstance = None', 'raise ValueError("x")'));
    expect(result.stderr).toContain('File "main.py", line 4, in <module>');
    expect(result.stderr).toContain('ValueError: x');
  });

  test('common modules work, and can be imported again', () => {
    const source = py(
      'from dataclasses import dataclass', 'from collections import Counter', 'import decimal, json, heapq, itertools, functools, re',
      '@dataclass', 'class P:', '    a: int', 'print(P(1), decimal.Decimal("1.5"), json.dumps([1]), Counter("aa")["a"])',
    );
    expect(run(source)).toEqual(ok('P(a=1) 1.5 [1] 2\n'));
    expect(run(source)).toEqual(ok('P(a=1) 1.5 [1] 2\n'));
  });
});

describe('asyncio', () => {
  test('asyncio.run finishes inside its own case', () => {
    const source = py(
      'import asyncio', 'async def work(n):', '    await asyncio.sleep(0.01)', '    return n',
      'async def main():', '    print(await asyncio.gather(work(1), work(2)))', 'asyncio.run(main())',
    );
    expect(run(source)).toEqual(ok('[1, 2]\n'));
    expect(run(source)).toEqual(ok('[1, 2]\n'));
  });

  test('a long wait is stopped by the time limit', () => {
    expect(run(py('import asyncio', 'asyncio.run(asyncio.sleep(100))')).exit).toBe('timeout');
  });
});
