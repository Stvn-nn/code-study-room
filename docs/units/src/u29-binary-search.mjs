import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u29', slug: 'binary-search', course: 'Algorithms', title: 'Binary search',
  concept: 'Each comparison removes the half that cannot hold the answer.',
  keywords: ['binary search', 'sorted', 'lower bound', 'midpoint', 'logarithmic', 'interval', 'first position'],
  invariants: [
    ['inside', 'If the answer exists, it lies inside the remaining interval.', 'Decide whether both ends are included, and keep that meaning in the loop condition and in every update.'],
    ['shrink', 'Every step makes the interval smaller.', 'If an update can leave both ends unchanged, the loop never finishes. Moving past the middle avoids this when the middle has been ruled out.'],
    ['border', 'For a yes or no question that changes once along the line, the search finds the place where it changes.', 'This finds the first position that qualifies, and also the smallest limit that works, even when there is no list to search.'],
  ],
}, [
  { title: 'Find a value', prompt: 'Read a target and a sorted list of different integers. Print the position of the target, or -1. Use binary search.', in: 'Line 1 is the target. Line 2 has the sorted list, possibly empty.', out: 'A position or -1.', fields: { target: 'int', vals: 'ints' },
    ex: [['7\n1 4 7 9\n', '2']], tests: [['an empty list', '1\n\n', '-1'], ['the first item', '1\n1 4 7\n', '0'], ['the last item', '9\n1 4 7 9\n', '3'], ['one item', '5\n5\n', '0'], ['between two items', '5\n1 4 7\n', '-1'], ['larger than all', '99\n1 2\n', '-1']],
    ref: py`
target = int(input())
vals = [int(x) for x in input().split()]
low, high = 0, len(vals) - 1
answer = -1
while low <= high:
    mid = (low + high) // 2
    if vals[mid] == target:
        answer = mid
        break
    if vals[mid] < target:
        low = mid + 1
    else:
        high = mid - 1
print(answer)
`,
    bugs: [['stops-early', 'inside', 'The search may stop while one item is still unchecked.', 'What does your loop do when both ends point to the same item?', ['while low <= high', 'while low < high']], ['other-half', 'inside', 'The half that holds the target may be thrown away.', 'If the middle value is too small, on which side is the target?', ['vals[mid] < target', 'vals[mid] > target']]],
    hints: ['When the interval has one item left, does your loop still check it?', 'With both ends included, the interval is empty only when low is greater than high. After each comparison the middle is ruled out too.', 'Trace a list with one item. Write low, high and the middle, then the reason the loop ends.'], rules: ['Use binary search'] },
  { title: 'First value at least x', prompt: 'Read x and a sorted list that may repeat values. Print the first position whose value is at least x. If there is none, print the length of the list. Use binary search.', in: 'Line 1 is x. Line 2 has the sorted list, possibly empty.', out: 'A position.', fields: { x: 'int', vals: 'ints' },
    ex: [['4\n1 4 4 8\n', '1']], tests: [['larger than all', '9\n1 2 3\n', '3'], ['smaller than all', '0\n1 2 3\n', '0'], ['an empty list', '5\n\n', '0'], ['between values', '5\n1 4 8 9\n', '2'], ['all equal', '3\n3 3 3 3\n', '0']],
    ref: py`
x = int(input())
vals = [int(v) for v in input().split()]
low, high = 0, len(vals)
while low < high:
    mid = (low + high) // 2
    if vals[mid] < x:
        low = mid + 1
    else:
        high = mid
print(low)
`,
    bugs: [['after-equal', 'border', 'Values equal to x may be skipped.', 'Does an equal value qualify as at least x?', ['vals[mid] < x', 'vals[mid] <= x']], ['short-interval', 'inside', 'The position after the last item may never be an answer.', 'What should be printed when every value is too small?', ['low, high = 0, len(vals)', 'low, high = 0, max(0, len(vals) - 1)']]],
    hints: ['When the middle value equals x, can the answer be further left?', 'Everything before low is too small and everything from high on qualifies. When they meet, that is the border.', 'Trace x = 4 with 1 4 4 8. After each step, mark the positions known to be too small and those known to qualify.'], rules: ['Use binary search'] },
  { title: 'First and last position', prompt: 'Read a target and a sorted list that may repeat values. Print the first and last positions of the target, or -1 -1 if it is missing. Use logarithmic time.', in: 'Line 1 is the target. Line 2 has the sorted list, possibly empty.', out: 'Two positions.', fields: { target: 'int', vals: 'ints' },
    ex: [['4\n1 4 4 4 9\n', '1 3']], tests: [['missing', '5\n1 4 9\n', '-1 -1'], ['an empty list', '5\n\n', '-1 -1'], ['appears once', '9\n1 4 9\n', '2 2'], ['the whole list', '2\n2 2\n', '0 1'], ['larger than all', '10\n1 2\n', '-1 -1']],
    ref: py`
target = int(input())
vals = [int(x) for x in input().split()]


def border(x):
    low, high = 0, len(vals)
    while low < high:
        mid = (low + high) // 2
        if vals[mid] < x:
            low = mid + 1
        else:
            high = mid
    return low


first = border(target)
last = border(target + 1) - 1
print(first, last) if first <= last else print(-1, -1)
`,
    bugs: [['one-past', 'border', 'The last position may be one too far.', 'What does the border after the target point to?', ['border(target + 1) - 1', 'min(border(target + 1), len(vals) - 1)']], ['no-missing', 'inside', 'A missing target may still give positions.', 'How can you tell from the two borders that the target is not there?', ['print(first, last) if first <= last else print(-1, -1)', 'print(first, last)']]],
    hints: ['Which question finds the end of the block of equal values?', 'The block begins at the first value that is at least the target. It ends just before the first value that is greater.', 'For 1 4 4 4 9, write the answer to both border questions, then turn them into two positions.'], rules: ['Use logarithmic time'] },
  { title: 'Balance the parts', prompt: 'Read k and a list of positive integers, with k from 1 through the length. Split the list into exactly k contiguous nonempty parts so that the largest part sum is as small as possible. Print that sum.', in: 'Line 1 is k. Line 2 has the list.', out: 'The smallest possible largest sum.', fields: { k: 'int', vals: 'ints' },
    ex: [['2\n7 2 5 10 8\n', '18', '7 + 2 + 5 and 10 + 8.']], tests: [['one part', '1\n1 2 3\n', '6'], ['every item alone', '3\n4 9 2\n', '9'], ['one large item', '2\n1 1 50 1\n', '51'], ['equal items', '3\n2 2 2 2\n', '4'], ['more parts than needed', '4\n10 1 1 1 1\n', '10']],
    ref: py`
k = int(input())
vals = [int(x) for x in input().split()]


def parts(limit):
    used, room = 1, limit
    for v in vals:
        if v > room:
            used += 1
            room = limit
        room -= v
    return used


low, high = max(vals), sum(vals)
while low < high:
    mid = (low + high) // 2
    if parts(mid) <= k:
        high = mid
    else:
        low = mid + 1
print(low)
`,
    bugs: [['average', 'border', 'The total may simply be divided by k.', 'Can the list always be cut into parts with equal sums?', ['print(low)', 'print(-(-sum(vals) // k))']], ['exact-only', 'border', 'A limit that needs fewer than k parts may be rejected.', 'If a limit works with fewer parts, can you split one of them further?', ['parts(mid) <= k', 'parts(mid) < k']], ['from-one', 'inside', 'Limits smaller than the largest item may be tried.', 'Can an item be cut into pieces?', ['low, high = max(vals), sum(vals)', 'low, high = 1, sum(vals)']]],
    hints: ['For a given limit, how many parts do you need?', 'If a limit works, every larger limit works too. Search for the smallest one, between the largest item and the total, by filling parts from left to right.', 'Check the limits 17 and 18 on the example. Write the parts you get for each.'] },
]);
