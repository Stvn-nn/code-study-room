import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u21', slug: 'heaps', course: 'Data Structures', title: 'Heaps and priority queues',
  concept: 'A min-heap keeps every parent no larger than its children, so the smallest item is always at the top.',
  keywords: ['heap', 'priority queue', 'heapify', 'min-heap', 'sift', 'extract', 'parent', 'child'],
  invariants: [
    ['index', 'The children of position i are 2i + 1 and 2i + 2, when those positions exist.', 'Counting from 0 gives these formulas. Check each child against the length on its own, because a node can have a left child only.'],
    ['order', 'Each parent is no larger than its children, but siblings can be in any order.', 'The array does not have to be sorted. Only pairs of parent and child are compared.'],
    ['restore', 'After an insert or a removal, at most one path between the top and a leaf is out of order.', 'Move the item up after an insert or down after a removal. On the way down, swap with the smaller child, or the other child would be out of order.'],
  ],
}, [
  { title: 'Children of a position', prompt: 'A heap is stored in an array of length n, with positions from 0. Read n and a position i, and print the positions of the children of i that exist, in increasing order. If there are none, print NONE.', in: 'n and i on one line, with 0 at most i and i less than n.', out: 'One or two positions, or NONE.', fields: { vals: 'ints' },
    ex: [['6 2\n', '5', 'Position 6 is outside the array.']], tests: [['two children', '10 1\n', '3 4'], ['a leaf', '7 3\n', 'NONE'], ['the root of a single item', '1 0\n', 'NONE'], ['the root', '3 0\n', '1 2']],
    ref: py`
n, i = [int(x) for x in input().split()]
children = [c for c in (2 * i + 1, 2 * i + 2) if c < n]
print(*children or ["NONE"])
`,
    bugs: [['from-one', 'index', 'The formula may be the one for arrays that count from 1.', 'Use your formula on position 0. Are its children 1 and 2?', ['(2 * i + 1, 2 * i + 2)', '(2 * i, 2 * i + 1)']], ['past-end', 'index', 'A position just past the end may be accepted.', 'What is the last legal position in an array of length n?', ['if c < n', 'if c <= n']]],
    hints: ['What are the children of position 0?', 'The two children sit next to each other, at 2i + 1 and 2i + 2. Each must be smaller than n to exist.', 'Draw a tree with 6 nodes numbered from 0 and read the children of each one.'] },
  { title: 'Is it a min-heap?', prompt: 'Read an array and print true if it is a min-heap stored from position 0, otherwise false. Equal values are allowed.', in: 'Integers on one line, possibly none.', out: 'true or false.', fields: { vals: 'ints' },
    ex: [['1 3 2 7\n', 'true']], tests: [['an empty array', '\n', 'true'], ['a right child is too small', '2 3 1\n', 'false'], ['equal values', '4 4 4\n', 'true'], ['a deep left child is too small', '1 5 2 4\n', 'false'], ['the last item is too small', '1 2 3 4 1\n', 'false']],
    ref: py`
vals = [int(x) for x in input().split()]
print("true" if all(vals[(i - 1) // 2] <= vals[i] for i in range(1, len(vals))) else "false")
`,
    bugs: [['sorted-only', 'order', 'The array may be expected to be fully sorted.', 'Is 1 3 2 a heap? Compare only parents with children.', ['vals[(i - 1) // 2] <= vals[i]', 'vals[i - 1] <= vals[i]']], ['no-equal', 'order', 'Equal parents and children may be rejected.', 'Read what the exercise says about equal values.', ['<= vals[i]', '< vals[i]']], ['left-only', 'index', 'Only left children may be checked.', 'Which positions hold right children, and are they compared?', ['range(1, len(vals))', 'range(1, len(vals), 2)']]],
    hints: ['Which pairs of positions have to be compared?', 'Every position after the first has one parent, at (i - 1) divided by 2 and rounded down. Checking each item against its parent covers everything.', 'List each position with its parent for five items, then compare the values.'] },
  { title: 'Binary heap', prompt: 'Implement a min-heap in an array. Commands, one per line: insert V, or extract, which removes and prints the smallest value, or prints EMPTY. After all commands, print the values left, in the order extract would give them, on one line.', in: 'One command per line.', out: 'One line per extract, then the remaining values.', fields: { ops: 'lines' },
    ex: [['insert 5\ninsert 2\ninsert 8\nextract\ninsert 1\nextract\n', '2\n1\n5 8']], tests: [['extract when empty', 'extract\n', 'EMPTY\n'], ['repeated values', 'insert 3\ninsert 3\ninsert 1\nextract\nextract\n', '1\n3\n3'], ['inserted in descending order', 'insert 9\ninsert 7\ninsert 5\ninsert 3\ninsert 1\nextract\nextract\n', '1\n3\n5 7 9'], ['nothing left', 'insert -4\nextract\n', '-4\n'], ['the smaller child is on the right', 'insert 1\ninsert 6\ninsert 2\ninsert 7\ninsert 8\ninsert 3\nextract\nextract\nextract\n', '1\n2\n3\n6 7 8']],
    ref: py`
import sys

heap = []


def insert(v):
    heap.append(v)
    i = len(heap) - 1
    while i > 0 and heap[i] < heap[(i - 1) // 2]:
        parent = (i - 1) // 2
        heap[i], heap[parent] = heap[parent], heap[i]
        i = parent


def extract():
    top = heap[0]
    last = heap.pop()
    if heap:
        heap[0] = last
        i = 0
        while True:
            small = i
            for c in (2 * i + 1, 2 * i + 2):
                if c < len(heap) and heap[c] < heap[small]:
                    small = c
            if small == i:
                break
            heap[i], heap[small] = heap[small], heap[i]
            i = small
    return top


for op in sys.stdin.read().splitlines():
    if op.startswith("insert"):
        insert(int(op.split()[1]))
    else:
        print(extract() if heap else "EMPTY")
print(*[extract() for _ in range(len(heap))])
`,
    bugs: [['left-child', 'restore', 'The moving item may always be swapped with its left child.', 'When both children are smaller, which one can become their parent?', ['for c in (2 * i + 1, 2 * i + 2):', 'for c in (2 * i + 1,):']], ['no-sift-up', 'restore', 'A new item may stay at the end of the array.', 'After adding a small value, compare it with its parent.', ['while i > 0 and heap[i]', 'while i > len(heap) and heap[i]']], ['one-step', 'restore', 'A new item may move up only once.', 'After one swap, is the item in order with its new parent?', ['        i = parent\n', '        break\n']]],
    hints: ['After the top is removed, which child may take its place?', 'Move the last item to the top, then keep swapping it with its smaller child until neither child is smaller. Inserting does the same in the other direction.', 'Draw the tree after each command. Mark the one pair that is out of order and follow it.'], rules: ['Build the heap yourself instead of using a library'] },
  { title: 'Merge k streams', prompt: `Read k sorted lists, one per line. Merge them into one sorted list, keeping repeats. When values are equal, take the one from the earlier list first. Print each value as value:list, where list is the zero-based number of the list it came from. Hold at most one pending item per list in your heap.`, in: 'One sorted list per line. A list can be blank.', out: 'The merged items on one line.', fields: { rows: 'rows' },
    ex: [['1 4\n1 3\n2\n', '1:0 1:1 2:2 3:1 4:0']], tests: [['no lists', '', ''], ['a blank list', '\n5\n', '5:1'], ['one list', '1 1 2\n', '1:0 1:0 2:0'], ['all equal', '7\n7\n7\n', '7:0 7:1 7:2'], ['repeats within the first list', '2 2\n2\n', '2:0 2:0 2:1'], ['negative values', '-1 3\n-5 9\n', '-5:1 -1:0 3:0 9:1']],
    ref: py`
import heapq
import sys

lists = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
heap = [(vals[0], k, 0) for k, vals in enumerate(lists) if vals]
heapq.heapify(heap)
out = []
while heap:
    value, k, i = heapq.heappop(heap)
    out.append(f"{value}:{k}")
    if i + 1 < len(lists[k]):
        heapq.heappush(heap, (lists[k][i + 1], k, i + 1))
print(*out)
`,
    bugs: [['tie-later', 'order', 'Equal values may come out with the later list first.', 'What does your heap compare after the values?', ['[(vals[0], k, 0) for k, vals', '[(vals[0], -k, 0) for k, vals', 'value, k, i = heapq.heappop(heap)\n', 'value, k, i = heapq.heappop(heap)\n    k = -k\n', '(lists[k][i + 1], k, i + 1)', '(lists[k][i + 1], -k, i + 1)']], ['first-only', 'restore', 'Only the first item of each list may be used.', 'After an item is taken, what replaces it in the heap?', ['    if i + 1 < len(lists[k]):\n        heapq.heappush(heap, (lists[k][i + 1], k, i + 1))\n', '']]],
    hints: ['After taking an item, which list does the next pending item come from?', 'The smallest unread item is at the front of some list. Keep those fronts in a heap, and replace each one you take with the next from the same list.', 'Trace the example. Write the heap contents before each removal, including the list numbers.'], rules: ['Hold at most one pending item per list in the heap'] },
]);
