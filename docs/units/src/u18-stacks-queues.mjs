import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u18', slug: 'stacks-queues', course: 'Data Structures', title: 'Stacks and queues',
  concept: 'A stack returns the newest item first, and a queue returns the oldest first.',
  keywords: ['stack', 'queue', 'push', 'pop', 'enqueue', 'dequeue', 'lifo', 'fifo', 'parentheses', 'balanced'],
  invariants: [
    ['lifo', 'The top of a stack is always the most recent item that has not been removed.', 'The first item in is the last one out, so a stack reverses the order of whatever passes through it.'],
    ['pending', 'The stack holds exactly the items still waiting for a partner or an answer.', 'When the partner arrives, the waiting item is on top. Anything left at the end never found a partner.'],
    ['two', 'With two stacks, the queue order is the outgoing stack from the top, then the incoming stack from the bottom.', 'Items move across only when the outgoing stack is empty. Each item moves once, so the average cost stays constant.'],
  ],
}, [
  { title: 'Pop order', prompt: 'Push the integers onto a stack in the order given. Then pop until the stack is empty and print the values in the order they come off.', in: 'Integers on one line, possibly none.', out: 'The values in pop order.', fields: { vals: 'ints' },
    ex: [['1 2 3\n', '3 2 1']], tests: [['an empty stack', '\n', ''], ['one value', '6\n', '6'], ['not sorted', '5 1 4\n', '4 1 5']],
    ref: py`
pile = [int(x) for x in input().split()]
out = []
while pile:
    out.append(pile.pop())
print(*out)
`,
    bugs: [['queue-order', 'lifo', 'Items may be removed from the bottom of the stack.', 'Which item was added last, and is it the first to leave?', ['pile.pop()', 'pile.pop(0)']], ['leaves-one', 'lifo', 'One item may be left on the stack.', 'What is true about the stack when your loop stops?', ['while pile:', 'while len(pile) > 1:']]],
    hints: ['Which value is on top after the last push?', 'Pushing and popping both happen at the top, so the newest value leaves first.', 'Trace 5 1 4 and write the stack after each pop.'] },
  { title: 'Balanced parentheses', prompt: 'Read a line. Ignore every character except ( and ). Print true if each closing parenthesis matches an earlier opening one and none are left open. Otherwise print false.', in: 'One line of text, possibly empty.', out: 'true or false.', fields: { text: 'line' },
    ex: [['f(a, (b))\n', 'true']], tests: [['closing first', ')(\n', 'false'], ['left open', '((x)\n', 'false'], ['no parentheses', 'abc\n', 'true'], ['an empty line', '\n', 'true'], ['one too many', '())\n', 'false']],
    ref: py`
open_count = 0
ok = True
for ch in input():
    if ch == "(":
        open_count += 1
    elif ch == ")":
        open_count -= 1
        if open_count < 0:
            ok = False
            break
print("true" if ok and open_count == 0 else "false")
`,
    bugs: [['totals-only', 'pending', 'Only the totals may be compared, so the order is ignored.', 'Try a closing parenthesis before an opening one.', ['        if open_count < 0:\n            ok = False\n            break\n', '']], ['ignores-open', 'pending', 'Parentheses that are never closed may be accepted.', 'What should be left waiting at the end of the line?', ['ok and open_count == 0', 'ok']]],
    hints: ['What does it mean if a closing parenthesis arrives and nothing is waiting?', 'Opening parentheses wait for a partner. A closing one takes the most recent, and nothing may be waiting at the end.', 'Trace )( and write how many are waiting after each character.'] },
  { title: 'Queue from two stacks', prompt: 'Implement a queue using only two stacks. Commands, one per line: enqueue V or dequeue. For each dequeue print the value removed, or EMPTY if there is none. Each operation should take constant time on average.', in: 'One command per line.', out: 'One line per dequeue.', fields: { ops: 'lines' },
    ex: [['enqueue 1\nenqueue 2\ndequeue\nenqueue 3\ndequeue\ndequeue\n', '1\n2\n3']], tests: [['dequeue when empty', 'dequeue\nenqueue 4\ndequeue\ndequeue\n', 'EMPTY\n4\nEMPTY'], ['adding while items wait', 'enqueue 1\nenqueue 2\nenqueue 3\ndequeue\nenqueue 4\ndequeue\ndequeue\ndequeue\n', '1\n2\n3\n4'], ['no dequeues', 'enqueue 9\n', '']],
    ref: py`
import sys

incoming = []
outgoing = []
for op in sys.stdin.read().splitlines():
    if op.startswith("enqueue"):
        incoming.append(int(op.split()[1]))
        continue
    if not outgoing:
        while incoming:
            outgoing.append(incoming.pop())
    print(outgoing.pop() if outgoing else "EMPTY")
`,
    bugs: [['stack-order', 'lifo', 'The newest item may be removed first.', 'After two enqueues, which value should leave first?', ['    if not outgoing:\n        while incoming:\n            outgoing.append(incoming.pop())\n    print(outgoing.pop() if outgoing else "EMPTY")', '    print(incoming.pop() if incoming else "EMPTY")']], ['moves-early', 'two', 'Items may be moved across while older ones are still waiting there.', 'Is the outgoing stack always empty before you move items onto it?', ['    if not outgoing:\n', '    if True:\n']]],
    hints: ['When is it safe to move items from one stack to the other?', 'Moving a stack onto another reverses it, which turns newest first into oldest first. Move only when the outgoing stack is empty.', 'Trace three enqueues, a dequeue, an enqueue and a dequeue. Draw both stacks after each command.'], rules: ['Use only stack operations'] },
  { title: 'Next greater value', prompt: 'For each integer in a list, find the first strictly greater value to its right. Print the answers in order on one line, using NONE where there is no such value. Aim for linear time.', in: 'Integers on one line, possibly none.', out: 'One answer per item, separated by spaces.', fields: { vals: 'ints' },
    ex: [['2 1 3 2\n', '3 3 NONE NONE']], tests: [['an empty list', '\n', ''], ['equal values', '4 4 5\n', '5 5 NONE'], ['always decreasing', '3 2 1\n', 'NONE NONE NONE'], ['the nearest, not the largest', '1 2 9\n', '2 9 NONE'], ['negative values', '-5 -7 -6 0\n', '0 -6 0 NONE']],
    ref: py`
vals = [int(x) for x in input().split()]
answer = ["NONE"] * len(vals)
waiting = []
for i, v in enumerate(vals):
    while waiting and vals[waiting[-1]] < v:
        answer[waiting.pop()] = v
    waiting.append(i)
print(*answer)
`,
    bugs: [['equal-counts', 'pending', 'An equal value may be accepted as greater.', 'Read the word strictly again and test 4 4 5.', ['vals[waiting[-1]] < v', 'vals[waiting[-1]] <= v']], ['one-answer', 'pending', 'Only one waiting item may receive an answer from each new value.', 'Can one large value answer several earlier items?', ['while waiting and', 'if waiting and']], ['largest', 'pending', 'The largest value to the right may be used instead of the nearest greater one.', 'Test 1 2 9 and check the first answer.', py`
vals = [int(x) for x in input().split()]
print(*[max(vals[i + 1:]) if vals[i + 1:] and max(vals[i + 1:]) > v else "NONE" for i, v in enumerate(vals)])
`]],
    hints: ['When a large value arrives, which earlier items has it just answered?', 'Keep the positions that still have no answer. Their values never increase from bottom to top, so a new value answers items from the top until one is not smaller.', 'Trace 2 1 3 2 and write the waiting positions after each value.'], rules: ['Aim for linear time'] },
]);
