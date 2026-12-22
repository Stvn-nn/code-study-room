// Starter programs read the input so beginners can concentrate on the exercise.
// Every line is visible in the editor, so compiler line numbers always match.
//
// Field types, each on its own input line unless noted:
//   int    one integer
//   ints   zero or more integers separated by spaces (a blank line is an empty list)
//   line   one line of text
//   lines  every remaining line of text
//   rows   every remaining line, each a list of integers
export const FIELD_TYPES = ['int', 'ints', 'line', 'lines', 'rows'];

// Names the starters use themselves, or that are reserved in at least one language.
export const RESERVED_FIELD_NAMES = [
  'line', 'input', 'in', 'numbers', 'row', 'part', 'parts', 'args', 'main', 'count', 'list', 'string', 'int', 'long',
  'char', 'float', 'double', 'short', 'class', 'new', 'max', 'min', 'sum', 'map', 'set', 'next', 'end', 'left', 'right',
  'vector', 'string', 'object', 'params', 'ref', 'out', 'base', 'event', 'lock', 'checked', 'fixed', 'index', 'y',
  'time', 'swap', 'move', 'plus', 'minus', 'data', 'size', 'empty', 'begin', 'find', 'sort', 'queue', 'stack', 'array',
];

const TODO = 'Write your solution here, then print the result.';

function python(fields) {
  const read = {
    int: (n) => `${n} = int(input())`,
    ints: (n) => `${n} = [int(x) for x in input().split()]`,
    line: (n) => `${n} = input()`,
    lines: (n) => `${n} = sys.stdin.read().splitlines()`,
    rows: (n) => `${n} = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]`,
  };
  const needsSys = fields.some((f) => f.type === 'lines' || f.type === 'rows');
  return [...(needsSys ? ['import sys', ''] : []), ...fields.map((f) => read[f.type](f.name)), '', `# ${TODO}`, ''].join('\n');
}

function javascript(fields) {
  const read = {
    int: (n) => `const ${n} = Number(input.shift());`,
    ints: (n) => `const ${n} = (input.shift() ?? "").split(" ").filter(Boolean).map(Number);`,
    line: (n) => `const ${n} = input.shift() ?? "";`,
    lines: (n) => `const ${n} = input;`,
    rows: (n) => `const ${n} = input.map((row) => row.split(" ").filter(Boolean).map(Number));`,
  };
  return [
    'const input = require("fs").readFileSync(0, "utf8").split(/\\r?\\n/);',
    'if (input.at(-1) === "") input.pop();',
    ...fields.map((f) => read[f.type](f.name)), '', `// ${TODO}`, '',
  ].join('\n');
}

function java(fields) {
  const read = {
    int: (n) => [`long ${n} = Long.parseLong(in.readLine().trim());`],
    ints: (n) => [`long[] ${n} = numbers(in.readLine());`],
    line: (n) => [`String ${n} = in.readLine();`, `if (${n} == null) ${n} = "";`],
    lines: (n) => [`List<String> ${n} = in.lines().toList();`],
    rows: (n) => [`List<long[]> ${n} = in.lines().map(Main::numbers).toList();`],
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    '    static long[] numbers(String line) {',
    '        if (line == null || line.isBlank()) return new long[0];',
    '        return Arrays.stream(line.trim().split("\\\\s+")).mapToLong(Long::parseLong).toArray();',
    '    }', '',
  ] : [];
  return [
    'import java.io.*;', 'import java.util.*;', '', 'public class Main {', ...helper,
    '    public static void main(String[] args) throws IOException {',
    '        BufferedReader in = new BufferedReader(new InputStreamReader(System.in));',
    ...fields.flatMap((f) => read[f.type](f.name)).map((l) => `        ${l}`), '',
    `        // ${TODO}`, '    }', '}', '',
  ].join('\n');
}

function cpp(fields) {
  const read = {
    int: (n) => [`long long ${n};`, `cin >> ${n};`, 'cin.ignore(numeric_limits<streamsize>::max(), \'\\n\');'],
    ints: (n) => [`vector<long long> ${n} = numbers();`],
    line: (n) => [`string ${n};`, `getline(cin, ${n});`],
    lines: (n) => [`vector<string> ${n};`, `for (string row; getline(cin, row);) ${n}.push_back(row);`],
    rows: (n) => [`vector<vector<long long>> ${n};`, `while (cin.peek() != EOF) ${n}.push_back(numbers());`],
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    'vector<long long> numbers() {', '    string line;', '    getline(cin, line);', '    stringstream parts(line);',
    '    vector<long long> values;', '    for (long long x; parts >> x;) values.push_back(x);', '    return values;', '}', '',
  ] : [];
  return [
    '#include <algorithm>', '#include <cstdio>', '#include <iostream>', '#include <limits>', '#include <sstream>',
    '#include <string>', '#include <vector>', 'using namespace std;', '', ...helper, 'int main() {',
    ...fields.flatMap((f) => read[f.type](f.name)).map((l) => `    ${l}`), '', `    // ${TODO}`, '    return 0;', '}', '',
  ].join('\n');
}

function c(fields) {
  const has = (...types) => fields.some((f) => types.includes(f.type));
  const read = {
    int: (n) => [`long long ${n} = 0;`, `if (fgets(line, sizeof line, stdin)) ${n} = atoll(line);`],
    ints: (n) => [`static long long ${n}[MAX_ITEMS];`, `int ${n}_count = 0;`, `if (fgets(line, sizeof line, stdin)) ${n}_count = numbers(line, ${n});`],
    line: (n) => [`static char ${n}[MAX_LINE];`, `if (fgets(${n}, sizeof ${n}, stdin)) ${n}[strcspn(${n}, "\\r\\n")] = 0;`],
    lines: (n) => [
      `static char ${n}[MAX_ROWS][MAX_TEXT];`, `int ${n}_count = 0;`,
      `while (${n}_count < MAX_ROWS && fgets(${n}[${n}_count], MAX_TEXT, stdin)) {`,
      `    ${n}[${n}_count][strcspn(${n}[${n}_count], "\\r\\n")] = 0;`, `    ${n}_count++;`, '}',
    ],
    rows: (n) => [
      `static long long ${n}[MAX_ROWS][MAX_COLS];`, `static int ${n}_size[MAX_ROWS];`, `int ${n}_count = 0;`,
      `while (${n}_count < MAX_ROWS && fgets(line, sizeof line, stdin)) {`,
      `    ${n}_size[${n}_count] = numbers(line, ${n}[${n}_count]);`, `    ${n}_count++;`, '}',
    ],
  };
  const defines = [
    ...(has('int', 'ints', 'line', 'rows') ? ['#define MAX_LINE 65536'] : []),
    ...(has('ints') ? ['#define MAX_ITEMS 10000'] : []),
    ...(has('lines', 'rows') ? ['#define MAX_ROWS 1000'] : []),
    ...(has('lines') ? ['#define MAX_TEXT 256'] : []),
    ...(has('rows') ? ['#define MAX_COLS 256'] : []),
  ];
  const helper = has('ints', 'rows') ? [
    'int numbers(char *line, long long *values) {', '    int count = 0;',
    '    for (char *part = strtok(line, " \\r\\n"); part; part = strtok(NULL, " \\r\\n")) values[count++] = atoll(part);',
    '    return count;', '}', '',
  ] : [];
  return [
    '#include <stdio.h>', '#include <stdlib.h>', '#include <string.h>', '', ...defines, '', ...helper, 'int main(void) {',
    ...(has('int', 'ints', 'rows') ? ['    static char line[MAX_LINE];'] : []),
    ...fields.flatMap((f) => read[f.type](f.name)).map((l) => `    ${l}`), '', `    // ${TODO}`, '    return 0;', '}', '',
  ].join('\n');
}

function csharp(fields) {
  const read = {
    int: (n) => [`long ${n} = long.Parse(Console.ReadLine());`],
    ints: (n) => [`long[] ${n} = Numbers(Console.ReadLine());`],
    line: (n) => [`string ${n} = Console.ReadLine() ?? "";`],
    lines: (n) => [`var ${n} = new List<string>();`, `for (string row; (row = Console.ReadLine()) != null;) ${n}.Add(row);`],
    rows: (n) => [`var ${n} = new List<long[]>();`, `for (string row; (row = Console.ReadLine()) != null;) ${n}.Add(Numbers(row));`],
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    '    static long[] Numbers(string line)', '    {',
    '        return (line ?? "").Split(new[] { \' \' }, StringSplitOptions.RemoveEmptyEntries).Select(long.Parse).ToArray();',
    '    }', '',
  ] : [];
  return [
    'using System;', 'using System.Collections.Generic;', 'using System.Linq;', '', 'class Program', '{', ...helper,
    '    static void Main()', '    {', ...fields.flatMap((f) => read[f.type](f.name)).map((l) => `        ${l}`), '',
    `        // ${TODO}`, '    }', '}', '',
  ].join('\n');
}

const BUILDERS = { Python: python, Java: java, 'C++': cpp, C: c, JavaScript: javascript, 'C#': csharp };

export function buildStarter(language, fields) {
  if (!Object.hasOwn(BUILDERS, language)) throw new Error(`No starter for ${language}`);
  const last = fields.at(-1);
  fields.forEach((f) => {
    if (!FIELD_TYPES.includes(f.type)) throw new Error(`Unknown field type ${f.type}`);
    if (RESERVED_FIELD_NAMES.includes(f.name)) throw new Error(`Field name ${f.name} is reserved`);
    if ((f.type === 'lines' || f.type === 'rows') && f !== last) throw new Error(`${f.type} must be the last field`);
  });
  return BUILDERS[language](fields);
}
