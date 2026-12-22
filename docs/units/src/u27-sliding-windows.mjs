import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u27', slug: 'sliding-windows', course: 'Algorithms', title: 'Sliding windows',
  concept: 'A window keeps a running summary, so moving it by one place means one addition and one removal.',
  keywords: ['sliding window', 'window', 'substring', 'subarray', 'consecutive', 'contiguous', 'longest', 'shortest'],
  invariants: [
    ['sum', 'The running sum equals the sum of exactly the items inside the window.', 'When the window moves, add the item that enters and subtract the one that leaves. The window size stays the same.'],
    ['valid', 'After the left end moves, the window meets its rule again and is as long as possible for this right end.', 'The left end never moves back, so each item enters once and leaves once.'],
    ['need', 'The window is complete when the number of each character is at least what the pattern needs.', 'How many of each character matters, not only which ones. A character needed twice has to appear twice.'],
  ],
}, [
  { title: 'Sum of the first k', prompt: 'Read k and a list, with k from 1 through the length. Print the sum of the first k values.', in: 'Line 1 is k. Line 2 has the list.', out: 'The sum.', fields: { k: 'int', vals: 'ints' },
    ex: [['2\n4 5 6\n', '9']], tests: [['one value', '1\n8 1\n', '8'], ['the whole list', '3\n1 2 3\n', '6'], ['negative values', '2\n-4 1 9\n', '-3']],
    ref: py`
k = int(input())
vals = [int(x) for x in input().split()]
total = 0
for i in range(k):
    total += vals[i]
print(total)
`,
    bugs: [['one-more', 'sum', 'One value too many may be added.', 'Which positions belong to the first k values?', ['range(k)', 'range(min(k + 1, len(vals)))']], ['last-k', 'sum', 'The last k values may be added.', 'From which end does the window start?', ['vals[i]', 'vals[-1 - i]']]],
    hints: ['Which positions does a window of size k at the start cover?', 'The first k values are at positions 0 through k - 1.', 'List the positions your loop visits for k = 1.'] },
  { title: 'Largest window sum', prompt: 'Read k and a list, with k from 1 through the length. Print the largest sum of any k consecutive values.', in: 'Line 1 is k. Line 2 has the list.', out: 'The largest sum.', fields: { k: 'int', vals: 'ints' },
    ex: [['2\n1 9 -3 4\n', '10']], tests: [['all negative', '2\n-5 -1 -3\n', '-4'], ['the whole list', '3\n1 2 3\n', '6'], ['windows of one', '1\n3 8 2\n', '8'], ['the best window is last', '2\n1 1 5 6\n', '11']],
    ref: py`
k = int(input())
vals = [int(x) for x in input().split()]
window = sum(vals[:k])
best = window
for i in range(k, len(vals)):
    window += vals[i] - vals[i - k]
    best = max(best, window)
print(best)
`,
    bugs: [['starts-zero', 'sum', 'The best sum may start from 0, which hides negative answers.', 'What is the best sum before the window has moved?', ['best = window\n', 'best = 0\n']], ['never-leaves', 'sum', 'Old values may stay in the running sum.', 'When the window moves, which value leaves it?', ['vals[i] - vals[i - k]', 'vals[i]']], ['misses-last', 'sum', 'The last window may not be checked.', 'Which item enters the last window?', ['range(k, len(vals))', 'range(k, len(vals) - 1)']]],
    hints: ['When the window moves one place, which two values change its sum?', 'Start with the sum of the first window. Each move adds the entering value, subtracts the leaving one, and compares the result with the best.', 'Trace 1 9 -3 4 with k = 2. Write the entering value, the leaving value and the sum.'] },
  { title: 'Longest run without repeats', prompt: 'Read a line and print the length of its longest substring in which no character appears twice. Every character counts, including spaces, and case matters.', in: 'One line of text, possibly empty.', out: 'The length.', fields: { text: 'line' },
    ex: [['abcab\n', '3']], tests: [['an empty line', '\n', '0'], ['one repeated character', 'zzzz\n', '1'], ['a repeat outside the window', 'abba\n', '2'], ['the best part is last', 'aabcd\n', '4'], ['case matters', 'aA\n', '2'], ['a repeat inside', 'dvdf\n', '3'], ['letters in separate blocks', 'aabbcc\n', '2']],
    ref: py`
text = input()
seen = {}
left = best = 0
for right, ch in enumerate(text):
    if ch in seen:
        left = max(left, seen[ch] + 1)
    seen[ch] = right
    best = max(best, right - left + 1)
print(best)
`,
    bugs: [['moves-back', 'valid', 'The left end may move back to an earlier position.', 'Trace abba. Where is the left end when the last a arrives?', ['max(left, seen[ch] + 1)', 'seen[ch] + 1']], ['restarts', 'valid', 'The window may start again at the repeated character and lose useful ones.', 'After the second d in dvdf, can the v stay?', ['        left = max(left, seen[ch] + 1)\n', '        left = right\n        seen = {}\n']], ['distinct', 'valid', 'All different characters may be counted, even if they are not together.', 'Is there one unbroken part of aabbcc that holds all three letters?', py`
print(len(set(input())))
`]],
    hints: ['When a repeated character arrives, where must the window start?', 'The window begins just after the previous copy of that character, but it never moves back. Characters before the window no longer matter.', 'Trace abba. For each character write the left end and the window.'] },
  { title: 'Shortest covering window', prompt: 'Read a text and a pattern. Print the shortest substring of the text that contains every character of the pattern at least as often as the pattern does. If several are equally short, print the leftmost. If there is none, or the pattern is empty, print an empty line.', in: 'Line 1 is the text. Line 2 is the pattern.', out: 'The substring or an empty line.', fields: { text: 'line', pattern: 'line' },
    ex: [['ADOBECODEBANC\nABC\n', 'BANC']], tests: [['not possible', 'abc\nz\n', ''], ['a character needed twice', 'abca\naa\n', 'abca'], ['an empty pattern', 'abc\n\n', ''], ['a tie keeps the leftmost', 'abba\nab\n', 'ab'], ['the text is the answer', 'xy\nyx\n', 'xy'], ['needed more often than it appears', 'a\naa\n', '']],
    ref: py`
from collections import Counter

text = input()
need = Counter(input())
missing = sum(need.values())
left = 0
best = ""
if missing:
    for right, ch in enumerate(text):
        if need[ch] > 0:
            missing -= 1
        need[ch] -= 1
        while missing == 0:
            if not best or right - left + 1 < len(best):
                best = text[left:right + 1]
            need[text[left]] += 1
            if need[text[left]] > 0:
                missing += 1
            left += 1
print(best)
`,
    bugs: [['ignores-counts', 'need', 'A character may be needed only once, even if the pattern repeats it.', 'What does the pattern aa ask for?', ['need = Counter(input())', 'need = Counter(set(input()))']], ['later-tie', 'valid', 'A later substring of the same length may replace the first one.', 'Check the comparison when the lengths are equal.', ['right - left + 1 < len(best)', 'right - left + 1 <= len(best)']], ['no-shrink', 'valid', 'The window may never be made shorter from the left.', 'Once the window is complete, which characters can go?', ['                best = text[left:right + 1]\n', '                best = text[left:right + 1]\n            break\n']]],
    hints: ['Once the window has everything, can it lose a character from the left?', 'Extend the right end until nothing is missing. Then move the left end as far as possible and record each complete window.', 'Trace abca with pattern aa. Write how many characters are still missing after each step.'] },
]);
