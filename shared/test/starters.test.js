import { spawnSync } from 'node:child_process';
import { describe, expect, test } from 'vitest';
import { buildStarter, FIELD_TYPES, LANGUAGES } from '../src/index.js';
import { findPython } from '../../scripts/python.mjs';

const input = { int: '7\n', ints: '3 -4 5\n', line: 'hi there\n', lines: 'a b\n\nc\n', rows: '1 2\n3 4 5\n' };
const value = { int: 7, ints: [3, -4, 5], line: 'hi there', lines: ['a b', '', 'c'], rows: [[1, 2], [3, 4, 5]] };
const run = (command, args, stdin) => {
  const r = spawnSync(command, args, { input: stdin, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  return JSON.parse(r.stdout);
};
const python = (source, stdin) => run(findPython(), ['-I', '-c', `${source}\nimport json\nprint(json.dumps(value))`], stdin);
const node = (source, stdin) => run(process.execPath, ['-e', `${source}\nconsole.log(JSON.stringify(value))`], stdin);

describe.each(FIELD_TYPES)('%s input', (type) => {
  const fields = [{ name: 'value', type }];
  test('is read by the Python starter', () => expect(python(buildStarter('Python', fields), input[type])).toEqual(value[type]));
  test('is read by the JavaScript starter', () => expect(node(buildStarter('JavaScript', fields), input[type])).toEqual(value[type]));
  test('has a starter in all six languages', () => {
    for (const language of LANGUAGES) expect(buildStarter(language, fields)).toContain('Write your solution here');
  });
});
test('a blank line is an empty list', () => {
  const fields = [{ name: 'value', type: 'ints' }, { name: 'after', type: 'line' }];
  expect(python(buildStarter('Python', fields), '\nx\n')).toEqual([]);
  expect(node(buildStarter('JavaScript', fields), '\nx\n')).toEqual([]);
});
test('rejects reserved names, unknown types and a rest field before the end', () => {
  expect(() => buildStarter('C', [{ name: 'line', type: 'int' }])).toThrow(/reserved/);
  expect(() => buildStarter('C', [{ name: 'n', type: 'float' }])).toThrow(/Unknown field/);
  expect(() => buildStarter('C', [{ name: 'a', type: 'lines' }, { name: 'b', type: 'int' }])).toThrow(/last field/);
  expect(() => buildStarter('Ruby', [{ name: 'n', type: 'int' }])).toThrow(/No starter/);
});
