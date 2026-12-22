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
