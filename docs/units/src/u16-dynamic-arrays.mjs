import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u16', slug: 'dynamic-arrays', course: 'Data Structures', title: 'Dynamic arrays',
  concept: 'A dynamic array tracks how many items it holds separately from how many it has room for.',
  keywords: ['dynamic array', 'resize', 'capacity', 'arraylist', 'vector', 'append', 'push', 'amortized'],
  invariants: [
    ['size', 'The size counts stored items and the capacity counts available slots, so size is never greater than capacity.', 'Adding an item changes the size every time but the capacity only when there is no room.'],
    ['shift', 'Inserting at a position moves every later item one place without changing their order.', 'Move the last item first. Moving from the front would overwrite items that have not been moved yet.'],
    ['copies', 'A resize copies exactly the items stored at that moment.', 'Doubling keeps resizes rare, so the total copying stays proportional to the number of pushes.'],
  ],
}, [
  { title: 'Sizes after appending', prompt: 'Start with an empty dynamic array. Read integers and append them one at a time. Print the size after each append on one line.', in: 'Integers on one line, possibly none.', out: 'The sizes separated by spaces.', fields: { vals: 'ints' },
    ex: [['5 5 9\n', '1 2 3']], tests: [['nothing to append', '\n', ''], ['one value', '4\n', '1'], ['four values', '0 0 0 0\n', '1 2 3 4']],
    ref: py`
items = []
sizes = []
for v in input().split():
    items.append(int(v))
    sizes.append(len(items))
print(*sizes)
`,
    bugs: [['before', 'size', 'The size may be recorded before the append.', 'Is the size printed before or after the new item is stored?', ['    items.append(int(v))\n    sizes.append(len(items))', '    sizes.append(len(items))\n    items.append(int(v))']], ['distinct', 'size', 'Repeated values may be counted once.', 'Does storing an equal value take another slot?', ['len(items)', 'len(set(items))']]],
    hints: ['What is the size just after the first append?', 'Every append uses one more slot, whether or not the value is already there.', 'Trace 5 5 9 and write the contents and the size after each step.'] },
  { title: 'Insert at a position', prompt: 'Read a position, a value and a list. Insert the value so that it ends up at that position, keeping the order of the other items. The position is from 0 through the length. Print the new list.', in: 'Line 1 has the position and the value. Line 2 has the list, possibly empty.', out: 'The new list on one line.', fields: { spot: 'ints', vals: 'ints' },
    ex: [['1 9\n4 5 6\n', '4 9 5 6']], tests: [['at the start', '0 1\n2 3\n', '1 2 3'], ['at the end', '2 7\n5 6\n', '5 6 7'], ['into an empty list', '0 3\n\n', '3'], ['a repeated value', '1 4\n4 4\n', '4 4 4']],
    ref: py`
position, value = [int(x) for x in input().split()]
vals = [int(x) for x in input().split()]
vals.append(value)
for i in range(len(vals) - 1, position, -1):
    vals[i] = vals[i - 1]
vals[position] = value
print(*vals)
`,
    bugs: [['forward-shift', 'shift', 'Items may be moved from the front, so one value is copied over the rest.', 'When you move an item right, was the next one already moved?', ['range(len(vals) - 1, position, -1)', 'range(position + 1, len(vals))']], ['replaces', 'shift', 'The value may replace an item instead of making room.', 'Compare the length before and after.', ['for i in range(len(vals) - 1, position, -1):\n    vals[i] = vals[i - 1]\nvals[position] = value\n', 'vals[position] = value\nif position < len(vals) - 1:\n    vals.pop()\n']]],
    hints: ['Which item should move first to make room?', 'Everything from the position onward moves one place right. Starting at the end keeps each item safe until it has been copied.', 'Trace inserting at position 0 in 2 3. Write the whole array after each move.'], rules: ['Move the items yourself instead of calling an insert function'] },
  { title: 'Doubling capacity', prompt: 'An array starts empty with capacity 1. Read commands, one per line: push V or pop. A push into a full array first doubles the capacity. A pop removes the last item and never changes the capacity. After each command print the capacity. For a pop on an empty array print EMPTY instead.', in: 'One command per line.', out: 'One line per command.', fields: { ops: 'lines' },
    ex: [['push 1\npush 2\npush 3\npop\n', '1\n2\n4\n4']], tests: [['pop on an empty array', 'pop\npush 1\n', 'EMPTY\n1'], ['reusing a free slot', 'push 1\npush 2\npop\npush 3\n', '1\n2\n2\n2'], ['five pushes', 'push 1\npush 1\npush 1\npush 1\npush 1\n', '1\n2\n4\n4\n8']],
    ref: py`
import sys

size, capacity = 0, 1
for op in sys.stdin.read().splitlines():
    if op.startswith("push"):
        if size == capacity:
            capacity *= 2
        size += 1
    elif size == 0:
        print("EMPTY")
        continue
    else:
        size -= 1
    print(capacity)
`,
    bugs: [['early', 'size', 'The capacity may double as soon as the array becomes full.', 'Does the first push need more room than one slot?', ['        if size == capacity:\n            capacity *= 2\n        size += 1', '        size += 1\n        if size == capacity:\n            capacity *= 2']], ['prints-size', 'size', 'The number of items may be printed instead of the capacity.', 'Which of the two values changes on every push?', ['print(capacity)', 'print(size)']], ['plus-one', 'copies', 'The capacity may grow by one slot at a time.', 'Compare the capacity after three pushes with the example.', ['capacity *= 2', 'capacity += 1']]],
    hints: ['When exactly does a push need more room?', 'A push checks for a free slot first. Only if size equals capacity does the capacity double, and then the item is stored.', 'Make a table with size and capacity before and after each command.'] },
  { title: 'Count the copies', prompt: `An array starts empty with capacity 1. A push into a full array doubles the capacity first. After a pop, if the size is exactly one quarter of the capacity, the capacity is halved. It never goes below 1. Each capacity change copies every item stored at that moment.
Read commands, one per line: push V or pop, where every pop is legal. Print the total number of items copied, a space, then the final capacity.`, in: 'One command per line, possibly none.', out: 'Two integers.', fields: { ops: 'lines' },
    ex: [['push 1\npush 2\npush 3\n', '3 4', 'The second push copies 1 item and the third copies 2.']], tests: [['no commands', '', '0 1'], ['one push', 'push 5\n', '0 1'], ['shrinking', 'push 1\npush 2\npush 3\npop\npop\n', '4 2'], ['shrinking to empty', 'push 1\npush 2\npop\npop\n', '1 2'], ['growing again', 'push 1\npush 2\npush 3\npop\npop\npush 4\npush 5\n', '6 4']],
    ref: py`
import sys

size, capacity, copied = 0, 1, 0
for op in sys.stdin.read().splitlines():
    if op.startswith("push"):
        if size == capacity:
            copied += size
            capacity *= 2
        size += 1
    else:
        size -= 1
        if capacity > 1 and size * 4 == capacity:
            copied += size
            capacity //= 2
print(copied, capacity)
`,
    bugs: [['half-full', 'copies', 'The array may shrink when it is half full instead of one quarter full.', 'Compare size with capacity at the moment your program shrinks.', ['size * 4 == capacity', 'size * 2 == capacity']], ['copies-capacity', 'copies', 'The number of slots may be counted instead of the number of items.', 'How many items exist when the shrink happens?', ['            capacity //= 2', '            copied += capacity // 2 - size\n            capacity //= 2']], ['ignores-shrink', 'copies', 'Copies made while shrinking may not be counted.', 'Which kinds of resize copy items?', ['            copied += size\n            capacity //= 2', '            capacity //= 2']]],
    hints: ['How many items are stored at the moment of each resize?', 'Both kinds of resize copy the current items. Track size, capacity and copies, and update them in that order.', 'Trace three pushes and two pops. Write size, capacity and copies after each command.'] },
]);
