import { describe, expect, test } from 'vitest';
import { LIMITS } from '@codestudy/shared';
import { units } from '../testing/content.js';
import { asksToDebug, createConceptExtractor, intentionalDefect, languageOf, levelOf, restrictionsOf, solutionStart } from './conceptExtractor.js';
import { createRetriever } from './knowledgeRetriever.js';

const concepts = createConceptExtractor(createRetriever(units));

describe('language', () => {
  test.each([
    ['Print n.', '.cpp', 'C++'], ['```java\nint x;\n```', '.md', 'Java'], ['Write a Python program that counts words.', '.pdf', 'Python'], ['Solve this in C.', '.txt', 'C'],
    ['Solve this in C++.', '.txt', 'C++'], ['Use JavaScript to print n.', '.txt', 'JavaScript'], ['Use C# to print n.', '.txt', 'C#'], ['#include <stdio.h>\nint main() { printf("x"); }', '.txt', 'C'],
    ['#include <iostream>\nint main() { std::cout << 1; printf("x"); }', '.txt', 'C++'], ['What does print(3) show?\nprint(3)', '.txt', 'Python'],
    ['Use Java or Python.', '.txt', null], ['Read n and print n doubled.', '.txt', null], ['Vitamin C is healthy. Count the letters.', '.txt', null],
    ['```python\nx=1\n```\n```java\nint x;\n```', '.md', null],
    ['Print n.', '.kt', 'Kotlin'], ['Print n.', '.rs', 'Rust'], ['Print n.', '.h', null], ['```go\nx := 1\n```', '.md', 'Go'], ['```rust\nlet x = 1;\n```', '.md', 'Rust'],
    ['Write a Kotlin program that counts words.', '.txt', 'Kotlin'], ['Use TypeScript to print n.', '.txt', 'TypeScript'], ['Solve this in Ruby.', '.txt', 'Ruby'], ['Write this function in PHP.', '.txt', 'PHP'],
    ['Go to the next line, then print n.', '.txt', null], ['A swift bird found a ruby and some rust. Count the words.', '.txt', null], ['Let the user go again.', '.txt', null],
    ['package main\nimport "fmt"\nfunc main() {\n  fmt.Println(1)\n}', '.txt', 'Go'], ['fn main() {\n    println!("{}", 1);\n}', '.txt', 'Rust'],
    ['fun main() {\n    println(1)\n}', '.txt', 'Kotlin'], ['<?php\necho 1;', '.txt', 'PHP'],
  ])('%j as %s gives %s', (text, extension, language) => { expect(languageOf(text, extension)).toBe(language); });
});

describe('answers', () => {
  test.each([
    'Read n.\nSolution: print(n)', 'Read n.\n**Answer:** 4', 'Read n.\nSample solution\nprint(n)', 'Read n.\n# Solution\nprint(n)', 'Read n.\n  Answer - loop twice', 'Solutions:\nuse max',
  ])('%j holds one', (text) => { expect(solutionStart(text)).toBeGreaterThanOrEqual(0); });
  test.each([
    'Read n.\nAnswer: ________', 'Read n.\nAnswer:', 'Print the solution of the equation.', 'Print Answer: followed by the value.', 'Your answer must be one line.', 'The solutions are printed in order.',
  ])('%j does not', (text) => { expect(solutionStart(text)).toBe(-1); });
});

describe('intentional defects', () => {
  test.each(['Find the error in this program.', 'Debug the code below.', 'Fix the bug.', 'This program contains a mistake. Which one?', 'What is wrong with this loop?', 'The code does not compile. Explain why.'])('%j asks to debug', (text) => {
    expect(asksToDebug(text)).toBe(true);
  });
  test.each(['What does this program print?', 'Trace the loop.', 'What would the function display for 3?'])('%j is left alone as tracing', (text) => {
    expect(asksToDebug(text)).toBe(false);
    expect(intentionalDefect(text)).toBe(true);
  });
  test.each(['Print the largest number.', 'Read a word and print it.', 'Count the words in a sentence.'])('%j is an ordinary task', (text) => { expect(intentionalDefect(text)).toBe(false); });
});

test('restrictions are copied word for word, without code and within the limit', () => {
  const text = '1. Print the largest value.\nYou must not use `max()`. Only use one loop.\n```python\n# do not touch\n```\nDon\'t sort the list.';
  expect(restrictionsOf(text).split('\n')).toEqual(['You must not use `max()`.', 'Only use one loop.', "Don't sort the list."]);
  expect(restrictionsOf('Read n and print it.')).toBe('');
  expect(restrictionsOf(Array.from({ length: 80 }, (_, i) => `You must keep rule ${i}.`).join(' ')).length).toBeLessThanOrEqual(LIMITS.restrictionsLength);
});

describe('restrictions hold only the rule itself', () => {
  test.each([
    ['code between the task and the rule', '1. Complete this function so that it returns the total. [host-only-marker]\ndef total(values)\n    return 0\nDo not use sum().\n', ['Do not use sum().']],
    ['a private note on its own line', 'For week 3, room 12\nDo not use sum()\nAsk Dana for the key', ['Do not use sum()']],
    ['lines without full stops', 'Print the total of all the values that are given on the one input line\nDo not use sum()\nUse only one loop', ['Do not use sum()', 'Use only one loop']],
    ['a rule wrapped over two lines', 'Read n. You must not use the\nPython sorted function or\nany other helper. Print n.', ['You must not use the Python sorted function or any other helper.']],
    ['a long rule wrapped before a capital', 'You must not call any function that sorts the values, such as those in\nJava or Python. Print n.', ['You must not call any function that sorts the values, such as those in Java or Python.']],
    ['list items', 'Rules:\n- Do not use max()\n- Must run once\n2) No built-in sort', ['Do not use max()', 'Must run once', 'No built-in sort']],
    ['a rule under a heading', '## Rules\nDo not use max().', ['Do not use max().']],
    ['a rule inside a comment', 'Fix it.\nx = 1\n# do not touch Dana\'s part\nprint(x)', []],
    ['program text that reads like a rule', 'What is printed?\nprint("you must not pass")\nString s = "do not enter";', []],
    ['a definition followed by a rule', 'n = number of values. You must not sort them.', ['You must not sort them.']],
    ['a fence that never closes', 'Read n.\n```python\n# you must not share this', []],
    ['words in other scripts', 'Lösung für Übung 3\nDo not use sum().', ['Do not use sum().']],
  ])('%s', (_, text, rules) => { expect(restrictionsOf(text).split('\n').filter(Boolean)).toEqual(rules); });
});

test('levels follow length and explicit words', () => {
  expect(levelOf('Print n.')).toBe('Foundation');
  expect(levelOf('Warm-up: '.concat('word '.repeat(90)))).toBe('Foundation');
  expect(levelOf('word '.repeat(50))).toBe('Practice');
  expect(levelOf('word '.repeat(120))).toBe('Application');
  expect(levelOf('Find an efficient way.')).toBe('Challenge');
});

test('a concept is suggested only when one unit is clearly ahead', () => {
  const unit = units[0];
  expect(concepts.topicOf(`${unit.title} ${unit.keywords.join(' ')}`)).toBe(unit.id);
  expect(concepts.topicOf('Bake a cake with sugar and butter.')).toBeNull();
  expect(concepts.describe('', '.png')).toEqual({ unitId: null, level: 'Foundation', language: null, restrictions: '' });
});
