import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u26', slug: 'two-pointers', course: 'Algorithms', title: 'Two pointers',
  concept: 'Two positions move toward an answer, and each move rules out positions that can no longer matter.',
  keywords: ['two pointers', 'pair', 'sorted array', 'in place', 'left and right', 'duplicates'],
  invariants: [
    ['outside', 'Everything outside the two positions is finished.', 'The loop ends when the positions meet. If they pass each other and keep going, finished work is changed again.'],
    ['discard', 'In sorted data, moving one end skips only pairs that cannot reach the target.', 'If the sum is too small, the smallest value cannot work with anything that is left. The same holds for the largest value when the sum is too large.'],
    ['prefix', 'The items before the write position are the finished result.', 'The read position looks at every item. The write position moves only when an item is kept.'],
  ],
}, [
  { title: 'Reverse in place', prompt: 'Read a list and reverse it in place by exchanging items from both ends. Print the list.', in: 'Integers on one line, possibly none.', out: 'The reversed list.', fields: { vals: 'ints' },
    ex: [['1 2 3 4\n', '4 3 2 1']], tests: [['an empty list', '\n', ''], ['one item', '7\n', '7'], ['an odd length', '1 2 3\n', '3 2 1'], ['two items', '5 6\n', '6 5']],
    ref: py`
vals = [int(x) for x in input().split()]
i, j = 0, len(vals) - 1
while i < j:
    vals[i], vals[j] = vals[j], vals[i]
    i += 1
    j -= 1
print(*vals)
`,
    bugs: [['twice', 'outside', 'Items may be exchanged a second time after the positions meet.', 'What is the last exchange that is needed for four items?', ['while i < j:\n    vals[i], vals[j] = vals[j], vals[i]\n    i += 1\n    j -= 1\n', 'for i in range(len(vals)):\n    j = len(vals) - 1 - i\n    vals[i], vals[j] = vals[j], vals[i]\n']], ['overwrites', 'outside', 'One value may be lost during the exchange.', 'After the first assignment, where is the old left value?', ['    vals[i], vals[j] = vals[j], vals[i]\n', '    vals[i] = vals[j]\n    vals[j] = vals[i]\n']]],
    hints: ['When should the exchanges stop?', 'Each exchange finishes one item at each end. When the positions meet, every item is in place.', 'Trace four items and write both positions and the list after each exchange.'], rules: ['Change the list in place'] },
  { title: 'Pair with a sum', prompt: 'Read a target, then a sorted list. Print true if two items at different positions add up to the target, otherwise false.', in: 'Line 1 is the target. Line 2 has the sorted list, possibly empty.', out: 'true or false.', fields: { target: 'int', vals: 'ints' },
    ex: [['9\n1 3 6 8\n', 'true']], tests: [['one item cannot be used twice', '6\n1 3 4\n', 'false'], ['two equal items', '6\n3 3\n', 'true'], ['an empty list', '0\n\n', 'false'], ['negative values', '-1\n-4 -1 3 9\n', 'true'], ['no pair', '100\n1 2 3\n', 'false']],
    ref: py`
target = int(input())
vals = [int(x) for x in input().split()]
i, j = 0, len(vals) - 1
while i < j and vals[i] + vals[j] != target:
    if vals[i] + vals[j] < target:
        i += 1
    else:
        j -= 1
print("true" if i < j else "false")
`,
    bugs: [['same-item', 'outside', 'One item may be used twice.', 'What happens when both positions point to the same item?', ['i < j and vals', 'i <= j and vals', 'if i < j else', 'if i <= j and vals else']], ['neighbors', 'discard', 'Only neighboring items may be tried.', 'Which two items make 9 in the example?', py`
target = int(input())
vals = [int(x) for x in input().split()]
print("true" if any(a + b == target for a, b in zip(vals, vals[1:])) else "false")
`]],
    hints: ['If the smallest and largest items add up to too little, which one can be ruled out?', 'The left position moves when the sum is too small and the right one when it is too large. They must stay on different items.', 'Trace target 6 with 1 3 4 and check what happens when the positions meet.'] },
  { title: 'Remove duplicates in place', prompt: 'Read a sorted list. In place, move the different values to the front in order. Print how many there are, then those values on the next line.', in: 'A sorted list on one line, possibly empty.', out: 'The count, then the values.', fields: { vals: 'ints' },
    ex: [['1 1 2 3 3\n', '3\n1 2 3']], tests: [['an empty list', '\n', '0\n'], ['all the same', '4 4 4\n', '1\n4'], ['all different', '1 2 3\n', '3\n1 2 3'], ['zeros at the start', '0 0 1\n', '2\n0 1']],
    ref: py`
vals = [int(x) for x in input().split()]
kept = 0
for v in vals:
    if kept == 0 or v != vals[kept - 1]:
        vals[kept] = v
        kept += 1
print(kept)
print(*vals[:kept])
`,
    bugs: [['off-by-one', 'prefix', 'The count may be the last position instead of the number of items.', 'How many items are there when the last position is 0?', ['print(kept)', 'print(max(0, kept - 1))']], ['whole-list', 'prefix', 'The leftover items after the result may be printed too.', 'Which part of the list is the finished result?', ['vals[:kept]', 'vals']], ['drops-first', 'prefix', 'A value of 0 at the start may be skipped.', 'What do you compare the first item with?', ['kept == 0 or v != vals[kept - 1]', 'v != (vals[kept - 1] if kept else 0)']]],
    hints: ['Which item should each new value be compared with?', 'One position reads every item and another marks where the next kept item goes. Compare each value with the last one that was kept.', 'Trace 1 1 2 3 3 and write the kept part after each item.'], rules: ['Change the list in place'] },
  { title: 'Count all pairs', prompt: 'Read a target, then a sorted list that may repeat values. Print how many pairs of positions i less than j have items that add up to the target. Aim for linear time.', in: 'Line 1 is the target. Line 2 has the sorted list, possibly empty.', out: 'The number of pairs.', fields: { target: 'int', vals: 'ints' },
    ex: [['5\n1 1 4 4 4\n', '6', '2 ones times 3 fours.']], tests: [['all equal', '4\n2 2 2 2\n', '6'], ['no pairs', '10\n1 2 3\n', '0'], ['an empty list', '0\n\n', '0'], ['a repeated middle value', '6\n1 3 3 3 5\n', '4'], ['different values', '5\n1 2 3 4\n', '2']],
    ref: py`
target = int(input())
vals = [int(x) for x in input().split()]
i, j = 0, len(vals) - 1
pairs = 0
while i < j:
    total = vals[i] + vals[j]
    if total < target:
        i += 1
    elif total > target:
        j -= 1
    elif vals[i] == vals[j]:
        n = j - i + 1
        pairs += n * (n - 1) // 2
        break
    else:
        a = b = 1
        while vals[i + a] == vals[i]:
            a += 1
        while vals[j - b] == vals[j]:
            b += 1
        pairs += a * b
        i += a
        j -= b
print(pairs)
`,
    bugs: [['distinct', 'discard', 'Repeated values may be counted only once.', 'How many pairs of positions can two ones and three fours make?', ['pairs += a * b', 'pairs += 1']], ['equal-block', 'outside', 'A block of equal values may be counted incorrectly.', 'How many pairs can be chosen from four equal items?', ['pairs += n * (n - 1) // 2', 'pairs += n - 1']], ['both-orders', 'outside', 'Pairs inside an equal block may be counted in both orders.', 'Read which position has to come first.', ['pairs += n * (n - 1) // 2', 'pairs += n * (n - 1)']]],
    hints: ['With 2 equal items on the left and 3 on the right, how many pairs match?', 'Count the size of each block of equal values and multiply. If both ends hold the same value, choose 2 positions from the whole block.', 'Trace 1 3 3 3 5 with target 6. Write the pairs added by the outer values and then by the block of threes.'], rules: ['Aim for linear time'] },
]);
