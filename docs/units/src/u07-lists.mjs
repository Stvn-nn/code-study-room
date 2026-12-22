import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u7', slug: 'lists-arrays', course: 'Programming Fundamentals', title: 'Lists and arrays',
  concept: 'An array of length n has positions 0 through n - 1, and algorithms keep a promise about the part already visited.',
  keywords: ['list', 'array', 'index', 'largest', 'maximum', 'rotate', 'element', 'position'],
  invariants: [
    ['range', 'The legal positions in a list of length n are 0 through n - 1.', 'The last item is at n - 1, not n. An empty list has no legal position at all.'],
    ['best', 'After visiting some items, the best value stored is the best among exactly those items.', 'Start from a real item, not from a guess such as 0, because every item might be smaller than the guess.'],
    ['wrap', 'Moving past the end continues at the start, so positions repeat every n steps.', 'The remainder after dividing by the length gives the equivalent position. A length of zero has to be handled first.'],
  ],
}, [
  { title: 'Largest value', prompt: 'Read a nonempty list of integers and print the largest.', in: 'Integers on one line.', out: 'The largest value.', fields: { vals: 'ints' },
    ex: [['3 9 2\n', '9']], tests: [['all negative', '-5 -2 -9\n', '-2'], ['one value', '4\n', '4'], ['largest first', '8 1 1\n', '8'], ['largest last', '1 2 3\n', '3']],
    ref: py`
vals = [int(x) for x in input().split()]
best = vals[0]
for v in vals:
    if v > best:
        best = v
print(best)
`,
    bugs: [['starts-zero', 'best', 'The search may start from 0, which is larger than every negative value.', 'Look at your starting value and try a list with only negative numbers.', ['best = vals[0]', 'best = 0']], ['skips-last', 'range', 'The last item may never be compared.', 'Check the final position your loop visits.', ['for v in vals:', 'for v in vals[:-1]:']]],
    hints: ['What is your best value before you have looked at anything?', 'The best value has to come from the list. Starting with the first item makes the promise true from the beginning.', 'Trace -5 -2 -9 and write the best value after each comparison.'] },
  { title: 'Second largest', prompt: 'Read integers and print the second largest distinct value. If there is none, print NONE.', in: 'Integers on one line, possibly none.', out: 'A value or NONE.', fields: { vals: 'ints' },
    ex: [['4 9 9 7\n', '7', '9 counts once.']], tests: [['all the same', '5 5 5\n', 'NONE'], ['an empty list', '\n', 'NONE'], ['largest first', '10 2 8\n', '8'], ['negative values', '-1 -7 -3\n', '-3'], ['two values', '1 2\n', '1']],
    ref: py`
vals = [int(x) for x in input().split()]
distinct = sorted(set(vals))
print(distinct[-2] if len(distinct) > 1 else "NONE")
`,
    bugs: [['duplicates', 'best', 'A repeated largest value may be counted as the second largest.', 'Check what your program does with 4 9 9 7.', ['sorted(set(vals))', 'sorted(vals)']], ['smallest-pair', 'range', 'The value may be taken from the low end of the ordered list.', 'Which end of the ordered list holds the largest values?', ['distinct[-2]', 'distinct[1]']]],
    hints: ['Does the word distinct change the answer when the largest value repeats?', 'Keep two values: the largest, and the largest among everything strictly smaller than it.', 'Trace 9 9 7 and check what happens to both values when the second 9 arrives.'] },
  { title: 'Rotate right', prompt: 'Read k, then a list. Move every item k positions to the right, with items that pass the end returning at the start. k can be larger than the length. Print the rotated list.', in: 'Line 1 is a nonnegative k. Line 2 has the list, possibly empty.', out: 'The items separated by spaces.', fields: { k: 'int', vals: 'ints' },
    ex: [['2\n1 2 3 4 5\n', '4 5 1 2 3']], tests: [['k is zero', '0\n1 2 3\n', '1 2 3'], ['k is the length', '3\n1 2 3\n', '1 2 3'], ['k is larger than the length', '7\n1 2 3\n', '3 1 2'], ['an empty list', '4\n\n', ''], ['one item', '9\n6\n', '6']],
    ref: py`
k = int(input())
vals = [int(x) for x in input().split()]
n = len(vals)
out = [0] * n
for i in range(n):
    out[(i + k) % n] = vals[i]
print(*out)
`,
    bugs: [['left', 'wrap', 'The list may be rotating to the left.', 'Follow the first item. Where should it be after one step?', ['out[(i + k) % n] = vals[i]', 'out[i] = vals[(i + k) % n]']], ['no-wrap', 'wrap', 'A k larger than the length may not be reduced.', 'After n steps, where is every item?', py`
k = int(input())
vals = [int(x) for x in input().split()]
print(*(vals[-k:] + vals[:-k] if k else vals))
`]],
    hints: ['Where does the item at position 0 land after k steps?', 'The new position is the old one plus k, wrapped around the length. Turning n times changes nothing.', 'For 1 2 3 and k = 7, write each old position, the sum, and the wrapped position.'] },
  { title: 'Smallest missing positive', prompt: 'Read integers and print the smallest positive integer that is not in the list. Aim for linear time and constant extra memory. You may reorder the list.', in: 'Integers on one line, possibly none.', out: 'The missing value.', fields: { vals: 'ints' },
    ex: [['3 4 -1 1\n', '2']], tests: [['an empty list', '\n', '1'], ['nothing missing inside', '1 2 3\n', '4'], ['repeated values', '1 1 2 2\n', '3'], ['only large values', '7 8 9\n', '1'], ['zero and negatives', '0 -5 2\n', '1']],
    ref: py`
vals = [int(x) for x in input().split()]
n = len(vals)
for i in range(n):
    while 1 <= vals[i] <= n and vals[vals[i] - 1] != vals[i]:
        home = vals[i] - 1
        vals[i], vals[home] = vals[home], vals[i]
answer = n + 1
for i in range(n):
    if vals[i] != i + 1:
        answer = i + 1
        break
print(answer)
`,
    bugs: [['stops-at-n', 'range', 'A complete list 1 through n may have no answer in your program.', 'What is missing when every value from 1 to n is present?', ['answer = n + 1', 'answer = n']], ['max-plus-one', 'best', 'The answer may always be one more than the largest value.', 'Look for gaps below the largest value.', py`
vals = [int(x) for x in input().split()]
print(max([0] + vals) + 1)
`], ['one-swap', 'range', 'Each position may be corrected only once, even if the value that arrives is also out of place.', 'After a swap, look at the value that is now in the current position.', ['while 1 <=', 'if 1 <=']]],
    hints: ['For a list of length n, how large can the answer be?', 'The answer is between 1 and n + 1. Each value from 1 to n has one home position, so the list itself can record which values are present.', 'Trace 3 4 -1 1. After each swap, write the list and check whether the current value is home.'], rules: ['Aim for linear time and constant extra memory'] },
]);
