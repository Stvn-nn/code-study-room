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
  // Also taken in TypeScript, Go, Ruby, PHP, Kotlin, Swift or Rust.
  'func', 'type', 'var', 'let', 'const', 'fn', 'match', 'mod', 'use', 'val', 'fun', 'when', 'then', 'range', 'self', 'nil', 'do',
  'def', 'loop', 'impl', 'trait', 'enum', 'struct', 'where', 'case', 'super', 'err', 'gets', 'puts', 'len', 'fmt', 'io',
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

function typescript(fields) {
  const read = {
    int: (n) => `const ${n}: number = Number(input.shift());`,
    ints: (n) => `const ${n}: number[] = (input.shift() ?? "").split(" ").filter(Boolean).map(Number);`,
    line: (n) => `const ${n}: string = input.shift() ?? "";`,
    lines: (n) => `const ${n}: string[] = input;`,
    rows: (n) => `const ${n}: number[][] = input.map((row) => row.split(" ").filter(Boolean).map(Number));`,
  };
  return [
    'import { readFileSync } from "node:fs";', '',
    'const input: string[] = readFileSync(0, "utf8").split(/\\r?\\n/);',
    'if (input[input.length - 1] === "") input.pop();',
    ...fields.map((f) => read[f.type](f.name)), '', `// ${TODO}`, '',
  ].join('\n');
}

function go(fields) {
  const has = (...types) => fields.some((f) => types.includes(f.type));
  const read = {
    int: (n) => [`${n}, _ := strconv.Atoi(strings.TrimSpace(readLine()))`],
    ints: (n) => [`${n} := numbers(readLine())`],
    line: (n) => [`${n} := readLine()`],
    lines: (n) => [`${n} := readLines()`],
    rows: (n) => [`${n} := [][]int{}`, 'for _, row := range readLines() {', `\t${n} = append(${n}, numbers(row))`, '}'],
  };
  const imports = [
    ...(fields.length ? ['bufio'] : []), 'fmt', ...(fields.length ? ['os'] : []), ...(has('int', 'ints', 'rows') ? ['strconv'] : []),
    ...(fields.length ? ['strings'] : []),
  ];
  const helpers = [
    ...(fields.length ? ['var in = bufio.NewReader(os.Stdin)', ''] : []),
    ...(has('int', 'ints', 'line') ? [
      'func readLine() string {', "\tline, _ := in.ReadString('\\n')", '\treturn strings.TrimRight(line, "\\r\\n")', '}', '',
    ] : []),
    ...(has('lines', 'rows') ? [
      'func readLines() []string {', '\tall := []string{}', '\tfor {', "\t\tline, err := in.ReadString('\\n')", '\t\tif line != "" {',
      '\t\t\tall = append(all, strings.TrimRight(line, "\\r\\n"))', '\t\t}', '\t\tif err != nil {', '\t\t\treturn all', '\t\t}', '\t}', '}', '',
    ] : []),
    ...(has('ints', 'rows') ? [
      'func numbers(line string) []int {', '\tall := []int{}', '\tfor _, part := range strings.Fields(line) {',
      '\t\tvalue, _ := strconv.Atoi(part)', '\t\tall = append(all, value)', '\t}', '\treturn all', '}', '',
    ] : []),
  ];
  return [
    'package main', '', 'import (', ...imports.map((name) => `\t"${name}"`), ')', '', ...helpers, 'func main() {',
    ...fields.flatMap((f) => read[f.type](f.name)).map((l) => `\t${l}`), '', `\t// ${TODO}`, '\tfmt.Println()', '}', '',
  ].join('\n');
}

function ruby(fields) {
  const read = {
    int: (n) => `${n} = gets.to_i`,
    ints: (n) => `${n} = gets.to_s.split.map(&:to_i)`,
    line: (n) => `${n} = gets.to_s.chomp`,
    lines: (n) => `${n} = $stdin.readlines(chomp: true)`,
    rows: (n) => `${n} = $stdin.readlines.map { |row| row.split.map(&:to_i) }`,
  };
  return [...fields.map((f) => read[f.type](f.name)), '', `# ${TODO}`, ''].join('\n');
}

function php(fields) {
  const read = {
    int: (n) => [`$${n} = (int) fgets(STDIN);`],
    ints: (n) => [`$${n} = numbers((string) fgets(STDIN));`],
    line: (n) => [`$${n} = rtrim((string) fgets(STDIN), "\\r\\n");`],
    lines: (n) => [`$${n} = [];`, `while (($row = fgets(STDIN)) !== false) $${n}[] = rtrim($row, "\\r\\n");`],
    rows: (n) => [`$${n} = [];`, `while (($row = fgets(STDIN)) !== false) $${n}[] = numbers($row);`],
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    'function numbers(string $line): array {', "    return array_map('intval', preg_split('/\\s+/', $line, -1, PREG_SPLIT_NO_EMPTY));", '}', '',
  ] : [];
  return ['<?php', ...helper, ...fields.flatMap((f) => read[f.type](f.name)), '', `// ${TODO}`, ''].join('\n');
}

function kotlin(fields) {
  const read = {
    int: (n) => `val ${n} = readln().trim().toLong()`,
    ints: (n) => `val ${n} = numbers(readLine() ?: "")`,
    line: (n) => `val ${n} = readLine() ?: ""`,
    lines: (n) => `val ${n} = generateSequence(::readLine).toList()`,
    rows: (n) => `val ${n} = generateSequence(::readLine).map { numbers(it) }.toList()`,
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    'fun numbers(line: String): List<Long> = line.split(" ").filter { it.isNotBlank() }.map { it.trim().toLong() }', '',
  ] : [];
  return [...helper, 'fun main() {', ...fields.map((f) => `    ${read[f.type](f.name)}`), '', `    // ${TODO}`, '}', ''].join('\n');
}

function swift(fields) {
  const read = {
    int: (n) => [`let ${n} = Int(readLine() ?? "") ?? 0`],
    ints: (n) => [`let ${n} = numbers(readLine() ?? "")`],
    line: (n) => [`let ${n} = readLine() ?? ""`],
    lines: (n) => [`var ${n}: [String] = []`, `while let row = readLine() { ${n}.append(row) }`],
    rows: (n) => [`var ${n}: [[Int]] = []`, `while let row = readLine() { ${n}.append(numbers(row)) }`],
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    'func numbers(_ line: String) -> [Int] {', '    return line.split(separator: " ").compactMap { Int($0) }', '}', '',
  ] : [];
  return [...helper, ...fields.flatMap((f) => read[f.type](f.name)), '', `// ${TODO}`, ''].join('\n');
}

function rust(fields) {
  const read = {
    int: (n) => `let ${n}: i64 = input.next().unwrap().trim().parse().unwrap();`,
    ints: (n) => `let ${n}: Vec<i64> = numbers(&input.next().unwrap_or_default());`,
    line: (n) => `let ${n}: String = input.next().unwrap_or_default();`,
    lines: (n) => `let ${n}: Vec<String> = input.collect();`,
    rows: (n) => `let ${n}: Vec<Vec<i64>> = input.map(|row| numbers(&row)).collect();`,
  };
  const helper = fields.some((f) => f.type === 'ints' || f.type === 'rows') ? [
    'fn numbers(line: &str) -> Vec<i64> {', '    line.split_whitespace().map(|part| part.parse().unwrap()).collect()', '}', '',
  ] : [];
  const mutable = fields.some((f) => f.type !== 'lines' && f.type !== 'rows') ? 'mut ' : '';
  return [
    ...(fields.length ? ['use std::io::{self, BufRead};', ''] : []), ...helper, 'fn main() {',
    ...(fields.length ? [`    let ${mutable}input = io::stdin().lock().lines().map(|line| line.unwrap());`] : []),
    ...fields.map((f) => `    ${read[f.type](f.name)}`), '', `    // ${TODO}`, '}', '',
  ].join('\n');
}

const BUILDERS = {
  Python: python, JavaScript: javascript, Java: java, 'C++': cpp, C: c, 'C#': csharp,
  TypeScript: typescript, Go: go, Ruby: ruby, PHP: php, Kotlin: kotlin, Swift: swift, Rust: rust,
};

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
