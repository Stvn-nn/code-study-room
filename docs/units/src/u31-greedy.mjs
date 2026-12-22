import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u31', slug: 'greedy', course: 'Algorithms', title: 'Greedy algorithms',
  concept: 'A greedy choice is safe when some best answer also makes it.',
  keywords: ['greedy', 'interval', 'schedule', 'meeting', 'deadline', 'budget', 'activity selection'],
  invariants: [
    ['cheapest', 'Taking the cheapest item first leaves at least as much money for the others as any other choice.', 'Exchanging an expensive item for a cheaper one never lowers the number of items.'],
    ['finish', 'Choosing the interval that ends first leaves the most room for the rest.', 'Half-open intervals include their start and not their end, so one can begin exactly when another ends.'],
    ['overlap', 'The number of rooms needed is the largest number of meetings going on at the same time.', 'At equal times, a meeting that ends frees its room before another one starts.'],
    ['swap', 'When the chosen jobs no longer fit, dropping the longest one keeps the most time for later jobs.', 'The number of jobs stays the same as before the new one was added, and the total time does not go up.'],
  ],
}, [
  { title: 'Most items for a budget', prompt: 'Read a budget and a list of positive prices. Each item can be bought once. Print the largest number of items the budget can buy.', in: 'Line 1 is the budget, at least 0. Line 2 has the prices, possibly none.', out: 'The number of items.', fields: { budget: 'int', prices: 'ints' },
    ex: [['10\n7 2 4 3\n', '3', '2 + 3 + 4 = 9']], tests: [['no money', '0\n1 2\n', '0'], ['no items', '9\n\n', '0'], ['exactly enough', '6\n1 2 3\n', '3'], ['nothing affordable', '3\n5 4\n', '0'], ['equal prices', '7\n3 3 3\n', '2']],
    ref: py`
budget = int(input())
bought = 0
for price in sorted(int(x) for x in input().split()):
    if price > budget:
        break
    budget -= price
    bought += 1
print(bought)
`,
    bugs: [['input-order', 'cheapest', 'Items may be bought in the order they are listed.', 'What happens if the first item uses most of the budget?', ['in sorted(int(x) for x in input().split()):', 'in [int(x) for x in input().split()]:']], ['exact-left', 'cheapest', 'An item that costs exactly the remaining money may be refused.', 'Can you spend the last coin?', ['price > budget', 'price >= budget']]],
    hints: ['Which item leaves the most money for the others?', 'Buying from cheapest to most expensive keeps as much money as possible after every purchase. Stop at the first price that does not fit.', 'Sort the example prices and write the money left after each purchase.'] },
  { title: 'Most non-overlapping intervals', prompt: 'Read intervals, one per line, each with a start and an end, where start is less than end. An interval includes its start but not its end, so one may begin when another ends. Print the largest number of intervals that can be chosen without overlaps.', in: 'One start and end per line, possibly none.', out: 'The number of intervals.', fields: { spans: 'rows' },
    ex: [['1 4\n2 3\n3 5\n', '2']], tests: [['no intervals', '', '0'], ['touching intervals', '1 2\n2 3\n3 4\n', '3'], ['one long interval', '0 100\n1 2\n3 4\n', '2'], ['a short one in the middle', '1 10\n9 12\n11 20\n', '2'], ['the same interval twice', '1 2\n1 2\n', '1'], ['an early start is a trap', '0 6\n1 3\n3 5\n5 7\n', '3']],
    ref: py`
import sys

spans = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
spans.sort(key=lambda s: s[1])
chosen = 0
free = None
for start, end in spans:
    if free is None or start >= free:
        chosen += 1
        free = end
print(chosen)
`,
    bugs: [['by-start', 'finish', 'Intervals may be chosen by their start.', 'Can an interval that starts first also block many others?', ['key=lambda s: s[1]', 'key=lambda s: s[0]']], ['no-touching', 'finish', 'Intervals that only touch may be treated as overlapping.', 'Is the end point part of the interval?', ['start >= free', 'start > free']], ['by-length', 'finish', 'The shortest intervals may be chosen first.', 'Can a short interval in the middle block one on each side?', ['key=lambda s: s[1])\nchosen = 0\nfree = None\nfor start, end in spans:\n    if free is None or start >= free:\n        chosen += 1\n        free = end\n', 'key=lambda s: s[1] - s[0])\nchosen = 0\ntaken = []\nfor start, end in spans:\n    if all(end <= a or start >= b for a, b in taken):\n        chosen += 1\n        taken.append((start, end))\n']]],
    hints: ['Which first choice leaves the most room for later intervals?', 'Sort by end. Take an interval if it starts at or after the end of the last one you took.', 'Trace 0 6, 1 3, 3 5, 5 7. Write the time from which you are free after each choice.'] },
  { title: 'Meeting rooms', prompt: 'Read meetings, one per line, each with a start and an end, where start is less than end. A room is free again at the moment a meeting ends. Print the smallest number of rooms needed.', in: 'One start and end per line, possibly none.', out: 'The number of rooms.', fields: { spans: 'rows' },
    ex: [['1 4\n2 5\n4 6\n', '2']], tests: [['no meetings', '', '0'], ['one after another', '1 2\n2 3\n', '1'], ['all at once', '1 9\n2 8\n3 7\n', '3'], ['the same meeting twice', '5 6\n5 6\n', '2'], ['one long meeting', '0 10\n1 2\n3 4\n', '2'], ['a busy middle', '1 5\n4 8\n4 6\n7 9\n', '3']],
    ref: py`
import sys

changes = []
for row in sys.stdin.read().splitlines():
    start, end = [int(x) for x in row.split()]
    changes += [(start, 1), (end, -1)]
rooms = busy = 0
for _, change in sorted(changes):
    busy += change
    rooms = max(rooms, busy)
print(rooms)
`,
    bugs: [['starts-first', 'overlap', 'A meeting may start before another one has freed its room at the same time.', 'At time 4 in the example, what happens first?', ['sorted(changes)', 'sorted(changes, key=lambda c: (c[0], -c[1]))']], ['neighbors', 'overlap', 'Each meeting may be compared only with the one before it.', 'Can an older meeting still be running?', py`
import sys

spans = sorted([int(x) for x in row.split()] for row in sys.stdin.read().splitlines())
rooms = 1 if spans else 0
run = 1
for (_, a), (b, _) in zip(spans, spans[1:]):
    run = run + 1 if b < a else 1
    rooms = max(rooms, run)
print(rooms)
`]],
    hints: ['At one moment in time, how do you know how many rooms are in use?', 'Each start adds a room in use and each end frees one. Go through all these moments in order, with ends before starts when times are equal.', 'List every start and end of the example in time order and write how many rooms are in use after each.'] },
  { title: 'Jobs before deadlines', prompt: 'One machine does one job at a time, starting at time 0. Read jobs, one per line, each with a positive duration and a deadline. Choose jobs and an order so that every chosen job finishes at or before its deadline. Print the largest number of jobs.', in: 'One duration and deadline per line, possibly none.', out: 'The number of jobs.', fields: { jobs: 'rows' },
    ex: [['5 5\n2 6\n3 7\n', '2', 'The jobs of 2 and 3 take 5.']], tests: [['no jobs', '', '0'], ['a job that cannot fit', '9 3\n', '0'], ['finishing exactly on time', '2 2\n3 5\n', '2'], ['replacing a long job', '10 10\n1 11\n1 12\n1 13\n', '4'], ['a long early job is dropped', '10 10\n4 11\n4 12\n', '2'], ['replacing it twice', '6 6\n5 7\n1 7\n1 7\n', '3']],
    ref: py`
import heapq
import sys

jobs = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
jobs.sort(key=lambda j: j[1])
kept = []
time = 0
for length, deadline in jobs:
    heapq.heappush(kept, -length)
    time += length
    if time > deadline:
        time += heapq.heappop(kept)
print(len(kept))
`,
    bugs: [['never-drops', 'swap', 'A job that was chosen early may never be replaced.', 'When a new job does not fit, is it always the one to leave out?', ['    heapq.heappush(kept, -length)\n    time += length\n    if time > deadline:\n        time += heapq.heappop(kept)\n', '    if time + length <= deadline:\n        kept.append(length)\n        time += length\n']], ['shortest-first', 'swap', 'Jobs may be done from shortest to longest, whatever their deadlines.', 'Which of two jobs has to be done first if both are chosen?', ['jobs.sort(key=lambda j: j[1])\n', 'jobs.sort()\n', '    heapq.heappush(kept, -length)\n    time += length\n    if time > deadline:\n        time += heapq.heappop(kept)\n', '    if time + length <= deadline:\n        kept.append(length)\n        time += length\n']], ['strict', 'finish', 'A job that finishes exactly at its deadline may be refused.', 'Read what at or before means here.', ['time > deadline', 'time >= deadline']]],
    hints: ['When the chosen jobs run late, which one is it best to remove?', 'Consider jobs by deadline. Add each one, and if the total time passes the deadline, drop the longest job chosen so far.', 'Trace 10 10, 4 11, 4 12. Write the chosen jobs and the total time after each line.'] },
]);
