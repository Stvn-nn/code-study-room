import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u14', slug: 'recursion', course: 'Programming Fundamentals', title: 'Recursion',
  concept: 'A recursive function answers a small case directly and builds every larger answer from a smaller one.',
  keywords: ['recursion', 'recursive', 'base case', 'call stack', 'nested', 'depth', 'flatten'],
  invariants: [
    ['base', 'Every chain of calls reaches a case that is answered without another call.', 'If a call can skip past the stopping case, the chain never ends. Check the smallest inputs, including zero and empty.'],
    ['smaller', 'Each call works on a strictly smaller problem and trusts its answer.', 'You do not need to follow every level. Assume the smaller call is right and check that this level combines it properly.'],
    ['path', 'What a call needs to know about its position is passed down, and results are passed back up.', 'Depth and path grow by one step per level. Each call works with its own values, so sibling calls do not affect each other.'],
  ],
}, [
  { title: 'Sum down to one', prompt: 'Write a recursive function that returns the sum of the integers from 1 through n, for n at least 0. Print the result.', in: 'One integer from 0 to 500.', out: 'The sum.', fields: { n: 'int' },
    ex: [['4\n', '10']], tests: [['zero', '0\n', '0'], ['one', '1\n', '1'], ['a larger n', '500\n', '125250']],
    ref: py`
def total(n):
    if n == 0:
        return 0
    return n + total(n - 1)


print(total(int(input())))
`,
    bugs: [['base-one', 'base', 'The stopping case may return 1 instead of the sum of nothing.', 'What is the sum when n is 0?', ['return 0', 'return 1']], ['misses-zero', 'base', 'An input of 0 may skip past the stopping case.', 'Follow the calls when n starts at 0.', ['if n == 0:\n        return 0', 'if n == 1:\n        return 1']], ['no-add', 'smaller', 'The current value may not be added to the smaller answer.', 'What does this call add to the result it receives?', ['return n + total(n - 1)', 'return total(n - 1)']]],
    hints: ['Which value of n can be answered without another call?', 'The sum through n is n added to the sum through n - 1. Repeating that reaches 0, whose sum is known.', 'Write the calls for n = 2, then fill in the return values from the last call back to the first.'], rules: ['Use recursion'] },
  { title: 'Sum of digits', prompt: 'Write a recursive function that adds the decimal digits of a nonnegative integer. Print the result.', in: 'One nonnegative integer.', out: 'The sum of its digits.', fields: { n: 'int' },
    ex: [['507\n', '12']], tests: [['zero', '0\n', '0'], ['one digit', '9\n', '9'], ['zeros at the end', '1000\n', '1'], ['many digits', '999999999\n', '81']],
    ref: py`
def digits(n):
    if n < 10:
        return n
    return n % 10 + digits(n // 10)


print(digits(int(input())))
`,
    bugs: [['stops-early', 'base', 'The last remaining digit may be dropped.', 'What should the function return for a one-digit number?', ['        return n\n', '        return 0\n']], ['counts', 'smaller', 'The function may count digits instead of adding them.', 'What does each call add to the smaller answer?', ['return n % 10 + digits', 'return 1 + digits', '        return n\n', '        return 1\n']]],
    hints: ['Which numbers already equal the sum of their digits?', 'The last digit is the remainder after dividing by 10, and the rest of the number is the quotient. The quotient has one digit fewer.', 'Trace 507. For each call write the last digit and the number that is passed on.'], rules: ['Use recursion'] },
  { title: 'Flatten a nested list', prompt: 'Read a list of integers that may contain lists inside lists, written with square brackets and commas, such as [1,[2,[3]],4]. Use recursion to print the integers from left to right on one line.', in: 'One line with a nested list. There are no spaces.', out: 'The integers separated by spaces.', fields: { text: 'line' },
    ex: [['[1,[2,[3]],4]\n', '1 2 3 4']], tests: [['an empty list', '[]\n', ''], ['empty lists inside', '[[],[5],[]]\n', '5'], ['deep nesting', '[[[[7]]]]\n', '7'], ['negative and long numbers', '[-10,[20,-3]]\n', '-10 20 -3'], ['a flat list', '[3,1,2]\n', '3 1 2']],
    ref: py`
import json


def flatten(item):
    if isinstance(item, int):
        return [item]
    out = []
    for part in item:
        out += flatten(part)
    return out


print(*flatten(json.loads(input())))
`,
    bugs: [['one-level', 'smaller', 'Only the first level of inner lists may be opened.', 'What happens to a list that is inside an inner list?', ['        out += flatten(part)', '        out += [part] if isinstance(part, int) else [p for p in part if isinstance(p, int)]']], ['skips-lists', 'smaller', 'Inner lists may be skipped.', 'Which items does your loop handle, and which does it ignore?', ['        out += flatten(part)', '        out += [part] if isinstance(part, int) else []']]],
    hints: ['What should your function return for a single integer?', 'An item is either an integer, which is already flat, or a list, whose parts are flattened and joined in order.', 'Trace [1,[2]] and write what each call returns to the one above it.'], rules: ['Use recursion'] },
  { title: 'Deepest integer', prompt: `Read a nested list of integers written with square brackets, commas and no spaces. Find the integer at the greatest depth. If several share that depth, choose the leftmost.
Print the integer, then its path: the zero-based positions to follow from the outer list. Print NONE if there are no integers.`, in: 'One line with a nested list.', out: 'The integer and its path separated by spaces, or NONE.', fields: { text: 'line' },
    ex: [['[4,[7,[9]],2]\n', '9 1 1 0']], tests: [['no integers', '[[],[[]]]\n', 'NONE'], ['a flat list keeps the leftmost', '[5,6]\n', '5 0'], ['a tie between branches', '[[1],[2]]\n', '1 0 0'], ['an empty deep list does not count', '[3,[[[]]]]\n', '3 0'], ['the deepest is last', '[1,[2],[[8]]]\n', '8 2 0 0'], ['a larger value is not deeper', '[9,[1]]\n', '1 1 0']],
    ref: py`
import json


def deepest(item, path):
    if isinstance(item, int):
        return (len(path), item, path)
    best = None
    for i, part in enumerate(item):
        found = deepest(part, path + [i])
        if found and (best is None or found[0] > best[0]):
            best = found
    return best


answer = deepest(json.loads(input()), [])
print(answer[1], *answer[2]) if answer else print("NONE")
`,
    bugs: [['rightmost', 'path', 'A later integer at the same depth may replace the earlier one.', 'Check your comparison when two depths are equal.', ['found[0] > best[0]', 'found[0] >= best[0]']], ['largest', 'path', 'The largest integer may be chosen instead of the deepest.', 'Which value should be compared, the depth or the integer?', ['found[0] > best[0]', 'found[1] > best[1]']], ['first', 'smaller', 'The search may stop at the first integer it finds.', 'Could a later part be deeper?', ['(best is None or found[0] > best[0])', 'best is None']]],
    hints: ['What does a call need to know about where it is?', 'Pass the path down and return the best result up. A list compares the results from its parts and keeps the first deepest one.', 'Trace [[1],[2]]. Write the path given to each call and the result it returns.'], rules: ['Use recursion'] },
]);
