import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u28', slug: 'prefix-sums', course: 'Algorithms', title: 'Prefix sums',
  concept: 'The sum of any range is the difference between two running totals.',
  keywords: ['prefix sum', 'running total', 'cumulative', 'range sum', 'subarray sum', 'submatrix'],
  invariants: [
    ['empty', 'The prefix of length 0 has the sum 0, and prefix k covers the first k items.', 'Including the empty prefix means ranges that begin at the first item need no special case.'],
    ['difference', 'The sum from position a through b is prefix b + 1 minus prefix a.', 'The subtraction removes exactly what comes before a. Being off by one here includes or drops an item at the edge.'],
    ['equal', 'Two equal prefix sums mark a range between them that adds up to zero.', 'Counting how often each prefix sum has appeared counts all such ranges, including those that start at the beginning.'],
  ],
}, [
  { title: 'Running totals', prompt: 'Read a list and print its running totals: the sum of the first item, the first two, and so on.', in: 'Integers on one line, possibly none.', out: 'The totals on one line.', fields: { vals: 'ints' },
    ex: [['3 1 4\n', '3 4 8']], tests: [['an empty list', '\n', ''], ['one item', '5\n', '5'], ['negative values', '2 -2 7\n', '2 0 7'], ['zeros', '0 0\n', '0 0']],
    ref: py`
total = 0
out = []
for x in input().split():
    total += int(x)
    out.append(total)
print(*out)
`,
    bugs: [['before-adding', 'empty', 'Each total may be recorded before the current item is added.', 'What should the first number be: 0 or the first item?', ['    total += int(x)\n    out.append(total)', '    out.append(total)\n    total += int(x)']], ['pairs', 'empty', 'Only the last two items may be added each time.', 'How many items are included in the third total?', ['    total += int(x)\n    out.append(total)', '    out.append(total + int(x))\n    total = int(x)']]],
    hints: ['Does the first total include the first item?', 'Each total is the previous total plus the current item. Update first, then record.', 'Trace 3 1 4 and write the total before and after each item.'] },
  { title: 'Range sums', prompt: 'Read a list, then lines with two positions a and b, with a at most b. For each line print the sum of the items from position a through b, including both ends. Prepare once so that each answer takes constant time.', in: 'Line 1 has the list. Each later line has a and b.', out: 'One sum per line.', fields: { vals: 'ints', asks: 'rows' },
    ex: [['5 2 7 1\n1 2\n0 3\n', '9\n15']], tests: [['a single item', '4 6\n1 1\n', '6'], ['from the first item', '4 6 1\n0 1\n', '10'], ['nothing asked', '1 2 3\n', ''], ['negative values', '-1 -2 5\n0 2\n1 2\n', '2\n3']],
    ref: py`
import sys

vals = [int(x) for x in input().split()]
prefix = [0]
for v in vals:
    prefix.append(prefix[-1] + v)
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    print(prefix[b + 1] - prefix[a])
`,
    bugs: [['drops-end', 'difference', 'The item at position b may be left out.', 'How many items are in the range from 1 through 1?', ['prefix[b + 1]', 'prefix[b]']], ['drops-start', 'difference', 'The item at position a may be left out.', 'Which prefix ends just before position a?', ['- prefix[a]', '- prefix[a + 1]']]],
    hints: ['Which running total ends exactly before position a?', 'With an empty prefix at the front, prefix k covers the first k items. The range from a through b is what prefix b + 1 has beyond prefix a.', 'Write the prefix list for 5 2 7 1 and find the two entries for the range 1 through 2.'], rules: ['Answer each request in constant time'] },
  { title: 'Zero-sum ranges', prompt: 'Read a list and print how many contiguous nonempty ranges have a sum of zero. Aim for linear time.', in: 'Integers on one line, possibly none.', out: 'The number of ranges.', fields: { vals: 'ints' },
    ex: [['1 -1 2 -2\n', '3', 'The first two, the last two, and all four.']], tests: [['an empty list', '\n', '0'], ['zeros', '0 0 0\n', '6'], ['none', '1 2 3\n', '0'], ['a range in the middle', '4 3 -3 5\n', '1'], ['the whole list only', '2 3 -5\n', '1'], ['overlapping ranges', '5 1 -1 1 -1\n', '4']],
    ref: py`
seen = {0: 1}
total = found = 0
for x in input().split():
    total += int(x)
    found += seen.get(total, 0)
    seen[total] = seen.get(total, 0) + 1
print(found)
`,
    bugs: [['no-empty', 'empty', 'Ranges that begin at the first item may be missed.', 'Which prefix sum exists before any item has been read?', ['seen = {0: 1}', 'seen = {}']], ['once-each', 'equal', 'Each prefix sum may be remembered only once.', 'How many earlier prefixes match when the list has several zeros?', ['seen[total] = seen.get(total, 0) + 1', 'seen[total] = 1']], ['resets', 'equal', 'Ranges that overlap may be missed.', 'After a zero-sum range is found, can a longer one still include it?', ['    seen[total] = seen.get(total, 0) + 1\n', '    seen[total] = seen.get(total, 0) + 1\n    if total == 0:\n        seen = {0: 1}\n']]],
    hints: ['What does it mean if the running total has the same value at two places?', 'The items between two equal totals add up to zero. Count how many earlier totals match, including the empty one, before you store the current one.', 'Trace 0 0 0. Write the total, the number of earlier matches and the counts.'], rules: ['Aim for linear time'] },
  { title: 'Largest zero-sum rectangle', prompt: 'Read a rectangular matrix and print the number of cells in the largest rectangular part whose values add up to zero, or 0 if there is none. Do better than checking every rectangle.', in: 'One row of integers per line, possibly none.', out: 'The number of cells.', fields: { grid: 'rows' },
    ex: [['1 2 3\n-1 -2 4\n5 6 7\n', '4', 'The top left 2 by 2 part.']], tests: [['no rows', '', '0'], ['no such part', '1 2\n3 4\n', '0'], ['the whole matrix', '1 -1\n-1 1\n', '4'], ['one zero cell', '5 0\n6 7\n', '1'], ['one row', '3 1 -1 0 9\n', '3'], ['one column', '2\n-2\n8\n', '2'], ['not from the first row', '9 9 9\n1 -3 2\n-1 3 -2\n', '6']],
    ref: py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
best = 0
for top in range(len(grid)):
    columns = [0] * len(grid[0])
    for bottom in range(top, len(grid)):
        first = {0: 0}
        total = 0
        for c, v in enumerate(grid[bottom]):
            columns[c] += v
            total += columns[c]
            if total in first:
                best = max(best, (c + 1 - first[total]) * (bottom - top + 1))
            else:
                first[total] = c + 1
print(best)
`,
    bugs: [['latest-position', 'equal', 'The latest matching total may be kept instead of the earliest.', 'Which of two equal totals gives the wider rectangle?', ['            else:\n                first[total] = c + 1', '            first[total] = c + 1']], ['no-empty', 'empty', 'Rectangles that begin in the first column may be missed.', 'Which total belongs to the position before the first column?', ['first = {0: 0}', 'first = {}']], ['top-only', 'difference', 'Only rectangles that begin in the first row may be checked.', 'Can the best rectangle start lower down?', ['for top in range(len(grid)):', 'for top in range(min(1, len(grid))):']]],
    hints: ['If you fix the top and bottom rows, what simpler problem is left?', 'Adding the rows between them gives one number per column. The question becomes the widest range of columns that adds up to zero.', 'For the first two rows of the example, write the column sums and their running totals. Look for two equal totals.'], rules: ['Do better than checking every rectangle'] },
]);
