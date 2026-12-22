import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u24', slug: 'complexity', course: 'Algorithms', title: 'Time and space complexity',
  concept: 'Count how often the main step runs, and see how that count grows with the input.',
  keywords: ['complexity', 'big o', 'time', 'space', 'growth', 'operations', 'logarithm', 'quadratic', 'efficient'],
  invariants: [
    ['steps', 'The number of passes depends on the start, the end and the step of the loop.', 'A step of two gives about half as many passes. Whether it is rounded up depends on whether the first position is always visited.'],
    ['doubling', 'Doubling reaches n after about log2(n) steps.', 'Each step multiplies the value by two, so large targets need surprisingly few steps. A value already at the target needs none.'],
    ['closed', 'A regular count can be replaced by a formula that gives the same total.', 'For pairs, each of n items meets n - 1 others and each pair is seen twice, so the total is n(n - 1) / 2.'],
  ],
}, [
  { title: 'Every second index', prompt: 'A loop starts at index 0 and moves up by 2 while the index is less than n. Read n and print how many times its body runs.', in: 'One nonnegative integer.', out: 'The number of passes.', fields: { n: 'int' },
    ex: [['5\n', '3', 'Indices 0, 2 and 4.']], tests: [['zero', '0\n', '0'], ['one', '1\n', '1'], ['an even n', '6\n', '3'], ['a large n', '1000000000\n', '500000000']],
    ref: py`
n = int(input())
print((n + 1) // 2)
`,
    bugs: [['rounds-down', 'steps', 'The count may be rounded down for odd n.', 'List the visited indices for n = 1.', ['(n + 1) // 2', 'n // 2']], ['includes-n', 'steps', 'Index n may be counted.', 'For an even n, is index n visited?', ['(n + 1) // 2', 'n // 2 + 1']]],
    hints: ['Which indices are visited when n is 1?', 'Index 0 is visited whenever n is positive, and then every second one. That is half of n, rounded up.', 'Write the visited indices for n from 0 to 6 and count them.'] },
  { title: 'Doublings to reach n', prompt: 'Start with 1 and double it until it is at least n. Read n, which is at least 1, and print how many doublings are needed.', in: 'One positive integer.', out: 'The number of doublings.', fields: { n: 'int' },
    ex: [['5\n', '3', '1, 2, 4, 8']], tests: [['already there', '1\n', '0'], ['a power of two', '8\n', '3'], ['just past a power of two', '9\n', '4'], ['a large n', '1000000000\n', '30']],
    ref: py`
n = int(input())
value = 1
steps = 0
while value < n:
    value *= 2
    steps += 1
print(steps)
`,
    bugs: [['past-n', 'doubling', 'The loop may continue when the value already equals n.', 'What should happen when the value is exactly n?', ['value < n', 'value <= n']], ['counts-values', 'doubling', 'The values may be counted instead of the doublings.', 'How many doublings does n = 1 need?', ['steps = 0', 'steps = 1']]],
    hints: ['How many doublings are needed when n is 1?', 'Count a step only when a doubling happens. The loop stops as soon as the value is at least n.', 'Write the value and the count for n = 8 and for n = 9.'] },
  { title: 'Count index pairs', prompt: 'Read n and print how many pairs of positions i and j in a list of length n have i less than j. Do not go through the pairs one by one.', in: 'One nonnegative integer.', out: 'The number of pairs.', fields: { n: 'int' },
    ex: [['4\n', '6']], tests: [['no items', '0\n', '0'], ['one item', '1\n', '0'], ['two items', '2\n', '1'], ['a large n', '1000000000\n', '499999999500000000']],
    ref: py`
n = int(input())
print(n * (n - 1) // 2)
`,
    bugs: [['ordered', 'closed', 'Each pair may be counted in both orders.', 'Are 0, 1 and 1, 0 two pairs here?', [' // 2', '']], ['with-self', 'closed', 'A position may be paired with itself.', 'How many pairs does a single item have?', ['(n - 1)', '(n + 1)']]],
    hints: ['How many later positions can follow position 0?', 'The first position has n - 1 partners, the next has n - 2, and so on down to 0. That sum has a short formula.', 'List the pairs for n = 3 and compare the count with your formula.'], rules: ['Do not go through the pairs one by one'] },
  { title: 'Sum of quotients', prompt: 'Read n and print the sum of n divided by i, rounded down, for every i from 1 through n. n can be as large as 1000000000, so going through every i is too slow. Many neighboring values of i give the same quotient.', in: 'One positive integer.', out: 'The sum.', fields: { n: 'int' },
    ex: [['5\n', '10', '5 + 2 + 1 + 1 + 1']], tests: [['one', '1\n', '1'], ['a perfect square', '16\n', '50'], ['just below a square', '15\n', '45'], ['a larger n', '1000000\n', '13970034']],
    ref: py`
n = int(input())
total = 0
i = 1
while i <= n:
    q = n // i
    last = n // q
    total += q * (last - i + 1)
    i = last + 1
print(total)
`,
    bugs: [['short-group', 'closed', 'Each group may be counted with one value too few.', 'How many values lie from i through last, including both ends?', ['(last - i + 1)', 'max(1, last - i)']], ['stops-half', 'steps', 'The last group, where the quotient is 1, may be left out.', 'Which values of i give a quotient of 1, and does your loop reach them?', ['while i <= n:', 'while i * 2 <= n:']]],
    hints: ['For n = 16, which values of i give a quotient of 1?', 'If the quotient is q, the last i with that quotient is n divided by q, rounded down. One step can handle the whole group.', 'List every quotient for n = 16, circle the equal neighbors, and compare the group ends with n divided by q.'], rules: ['Do not go through every i'] },
]);
