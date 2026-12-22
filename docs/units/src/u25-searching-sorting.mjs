import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u25', slug: 'searching-sorting', course: 'Algorithms', title: 'Searching and sorting',
  concept: 'A sort makes part of the data orderly with each step and never disturbs what is already right.',
  keywords: ['sort', 'search', 'insertion sort', 'merge sort', 'stable', 'inversion', 'linear search', 'ordering'],
  invariants: [
    ['first', 'When a scan stops at the first match, everything before it has been checked and does not match.', 'Stopping matters. A scan that continues ends with the last match instead.'],
    ['sorted-part', 'Before each step, the part on the left is sorted and holds the same items as before.', 'Inserting the next item shifts larger ones to the right. Nothing may be lost or overwritten on the way.'],
    ['merge', 'When two sorted halves are merged, an item from the left goes first if the two are equal.', 'That rule keeps equal items in their original order. It also shows how many left items are still waiting when a right item goes ahead.'],
  ],
}, [
  { title: 'First match', prompt: 'Read a target, then a list. Print the position of the first item equal to the target, or -1 if there is none. Positions start at 0.', in: 'Line 1 is the target. Line 2 has the list, possibly empty.', out: 'A position or -1.', fields: { target: 'int', vals: 'ints' },
    ex: [['7\n4 7 9 7\n', '1']], tests: [['not in the list', '5\n1 2\n', '-1'], ['an empty list', '5\n\n', '-1'], ['the first item', '3\n3 3\n', '0'], ['the last item', '8\n1 2 8\n', '2']],
    ref: py`
target = int(input())
vals = [int(x) for x in input().split()]
answer = -1
for i, v in enumerate(vals):
    if v == target:
        answer = i
        break
print(answer)
`,
    bugs: [['last-match', 'first', 'The scan may continue after a match, so the last one is reported.', 'What does your loop do right after it finds the target?', ['        break\n', '']], ['from-one', 'first', 'Positions may be counted from 1.', 'Which position does the first item have?', ['        answer = i\n', '        answer = i + 1\n']], ['one-look', 'first', 'The search may give up after the first item.', 'When can you be sure that the target is missing?', ['        answer = i\n        break\n', '        answer = i\n    break\n']]],
    hints: ['After the first match, should the scan go on?', 'Being missing is known only after the last item. Being found is known at the first match.', 'Trace 4 7 9 7 and write the answer after each item.'] },
  { title: 'Insertion sort', prompt: 'Sort a list of integers in increasing order with insertion sort. Print the whole list after each insertion, starting with the second item. If there are fewer than two items, print the list once.', in: 'Integers on one line, possibly none.', out: 'One line per insertion.', fields: { vals: 'ints' },
    ex: [['3 1 2\n', '1 3 2\n1 2 3']], tests: [['an empty list', '\n', ''], ['one item', '5\n', '5'], ['already sorted', '1 2 3\n', '1 2 3\n1 2 3'], ['repeated values', '2 2 1\n', '2 2 1\n1 2 2'], ['reversed', '4 3 2 1\n', '3 4 2 1\n2 3 4 1\n1 2 3 4']],
    ref: py`
vals = [int(x) for x in input().split()]
for i in range(1, len(vals)):
    v = vals[i]
    j = i
    while j > 0 and vals[j - 1] > v:
        vals[j] = vals[j - 1]
        j -= 1
    vals[j] = v
    print(*vals)
if len(vals) < 2:
    print(*vals)
`,
    bugs: [['stops-at-one', 'sorted-part', 'An item may never be moved into the first position.', 'Can the smallest item reach position 0 in your loop?', ['while j > 0', 'while j > 1']], ['one-swap', 'sorted-part', 'Each item may move left only once.', 'After one move, is the item to its left still larger?', ['    while j > 0 and vals[j - 1] > v:', '    if j > 0 and vals[j - 1] > v:']], ['selection', 'sorted-part', 'The smallest remaining item may be chosen instead of inserting the next one.', 'Compare your first printed line with the example.', py`
vals = [int(x) for x in input().split()]
for i in range(len(vals) - 1):
    low = min(range(i, len(vals)), key=lambda p: vals[p])
    vals[i], vals[low] = vals[low], vals[i]
    print(*vals)
if len(vals) < 2:
    print(*vals)
`]],
    hints: ['Before inserting the third item, what is true about the first two?', 'Lift out the next item, shift larger items one place to the right, and put it in the gap. The left part is then sorted again.', 'Trace 4 3 2 1 and compare each line with your output. The first difference shows which insertion to check.'], rules: ['Use insertion sort'] },
  { title: 'Stable ranking', prompt: 'Read lines with a name and an integer score. Use merge sort to order them by score from high to low, keeping the input order for equal scores. Print the ordered lines.', in: 'One name and score per line, possibly none.', out: 'The lines in order.', fields: { rows: 'lines' },
    ex: [['ana 5\nben 9\ncy 5\n', 'ben 9\nana 5\ncy 5']], tests: [['no lines', '', ''], ['all equal', 'c 1\nb 1\na 1\n', 'c 1\nb 1\na 1'], ['scores with different lengths', 'a 9\nb 10\n', 'b 10\na 9'], ['negative scores', 'a -3\nb 0\nc -1\n', 'b 0\nc -1\na -3'], ['ties across the middle', 'd 2\nc 3\nb 2\na 3\n', 'c 3\na 3\nd 2\nb 2']],
    ref: py`
import sys


def merge_sort(items):
    if len(items) < 2:
        return items
    mid = len(items) // 2
    left, right = merge_sort(items[:mid]), merge_sort(items[mid:])
    out = []
    i = j = 0
    while i < len(left) and j < len(right):
        if left[i][1] >= right[j][1]:
            out.append(left[i])
            i += 1
        else:
            out.append(right[j])
            j += 1
    return out + left[i:] + right[j:]


items = []
for row in sys.stdin.read().splitlines():
    name, score = row.split()
    items.append((name, int(score)))
for name, score in merge_sort(items):
    print(name, score)
`,
    bugs: [['ties-right', 'merge', 'Equal scores may take the item from the right half first.', 'When two scores are equal, which half holds the earlier line?', ['left[i][1] >= right[j][1]', 'left[i][1] > right[j][1]']], ['ascending', 'merge', 'The order may go from low to high.', 'Which score should be printed first?', ['left[i][1] >= right[j][1]', 'left[i][1] <= right[j][1]']], ['text-scores', 'merge', 'Scores may be compared as text.', 'Is 9 greater than 10 when they are compared letter by letter?', ['items.append((name, int(score)))', 'items.append((name, score))']]],
    hints: ['If two scores are equal, which line should be printed first?', 'While merging, take the larger score. On a tie, take from the left half, because its lines came earlier.', 'Trace c 1, b 1, a 1 and watch which half is chosen at each tie.'], rules: ['Use merge sort and keep ties in input order'] },
  { title: 'Count inversions', prompt: 'An inversion is a pair of positions i less than j where the item at i is greater than the item at j. Read a list and print how many inversions it has. Aim for O(n log n) time.', in: 'Integers on one line, possibly none.', out: 'The number of inversions.', fields: { vals: 'ints' },
    ex: [['3 1 2\n', '2', '3 is before both 1 and 2.']], tests: [['an empty list', '\n', '0'], ['sorted', '1 2 3\n', '0'], ['equal values', '2 2 2\n', '0'], ['reversed', '5 4 3 2 1\n', '10'], ['mixed', '2 4 1 3 5 1\n', '7']],
    ref: py`
def sort_count(vals):
    if len(vals) < 2:
        return vals, 0
    mid = len(vals) // 2
    left, a = sort_count(vals[:mid])
    right, b = sort_count(vals[mid:])
    out = []
    found = a + b
    i = j = 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            out.append(left[i])
            i += 1
        else:
            out.append(right[j])
            found += len(left) - i
            j += 1
    return out + left[i:] + right[j:], found


print(sort_count([int(x) for x in input().split()])[1])
`,
    bugs: [['one-each', 'merge', 'Only one inversion may be added when a right item goes first.', 'How many left items are still waiting at that moment, and are they all larger?', ['found += len(left) - i', 'found += 1']], ['equal-pairs', 'merge', 'Equal values may be counted as inversions.', 'Does the definition say greater, or greater or equal?', ['left[i] <= right[j]', 'left[i] < right[j]']], ['neighbors', 'merge', 'Only neighboring items may be compared.', 'Can an inversion have other items in between?', py`
vals = [int(x) for x in input().split()]
print(sum(1 for a, b in zip(vals, vals[1:]) if a > b))
`]],
    hints: ['When an item from the right half goes first, how many left items is it smaller than?', 'Both halves are sorted, so every left item still waiting is greater than the right item that goes ahead. Add all of them at once.', 'Merge 2 3 with 1 4. Write how many left items are waiting each time a right item is taken.'], rules: ['Aim for O(n log n) time'] },
]);
