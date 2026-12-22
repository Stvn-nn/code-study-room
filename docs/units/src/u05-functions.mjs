import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u5', slug: 'functions', course: 'Programming Fundamentals', title: 'Functions',
  concept: 'A function turns its arguments into a return value and leaves everything else alone unless it says so.',
  keywords: ['function', 'def', 'return', 'argument', 'parameter', 'method', 'call', 'compose'],
  invariants: [
    ['return', 'A call is replaced by the value the function returns.', 'Printing inside a function shows a value but does not hand it back. The caller can only use what is returned.'],
    ['args', 'Arguments match parameters by position, and each call gets its own copies of simple values.', 'The names at the call do not matter. The first argument goes to the first parameter, the second to the second.'],
    ['sequence', 'When one function feeds another, the result of the first is the input of the second.', 'The order of the calls is part of the meaning. Swapping them usually gives a different result.'],
  ],
}, [
  { title: 'Square', prompt: 'Write a function that returns the square of an integer. Read an integer, call the function and print the result.', in: 'One integer.', out: 'Its square.', fields: { n: 'int' },
    ex: [['4\n', '16']], tests: [['a negative number', '-3\n', '9'], ['zero', '0\n', '0'], ['one', '1\n', '1'], ['a larger number', '1000\n', '1000000']],
    ref: py`
def square(x):
    return x * x


n = int(input())
print(square(n))
`,
    bugs: [['doubles', 'args', 'The function may be doubling its argument.', 'Compare squaring and doubling for 3. They agree only for 0 and 2.', ['x * x', 'x * 2']], ['no-return', 'return', 'The function may be printing its result without returning it.', 'Check what the call itself is worth. What does the outer print receive?', ['return x * x', 'print(x * x)']]],
    hints: ['What value does your function hand back to the line that called it?', 'A function call stands for its return value. If nothing is returned, the caller receives an empty value.', 'Call your function with 3 and with -3, and follow the returned value to the print.'], rules: ['Use a function that returns the result'] },
  { title: 'Clamp', prompt: 'Write a function that keeps x between low and high. If x is below low return low, if it is above high return high, otherwise return x. low is never greater than high.', in: 'x, low and high on one line.', out: 'The clamped value.', fields: { vals: 'ints' },
    ex: [['12 0 10\n', '10'], ['5 0 10\n', '5']], tests: [['below the range', '-4 0 10\n', '0'], ['on the lower edge', '0 0 10\n', '0'], ['on the upper edge', '10 0 10\n', '10'], ['a range of one value', '7 3 3\n', '3']],
    ref: py`
def clamp(x, low, high):
    if x < low:
        return low
    if x > high:
        return high
    return x


x, low, high = [int(v) for v in input().split()]
print(clamp(x, low, high))
`,
    bugs: [['one-side', 'return', 'Only one end of the range may be enforced.', 'Try one value under the range and one value over it.', ['    if x < low:\n        return low\n', '']], ['swapped', 'args', 'The limits may arrive in a different order than the function expects.', 'Match each argument in the call with the parameter in the same position.', ['print(clamp(x, low, high))', 'print(clamp(x, high, low))']]],
    hints: ['Which of the three parameters receives the first number you read?', 'There are three cases: under, over and inside. Each one returns a value and ends the function.', 'List one test for each case, plus one on each edge, and check what your function returns.'], rules: ['Use a function'] },
  { title: 'Discounted total', prompt: 'Write one function that adds item prices in cents and another that applies a whole-number percentage discount to an amount. Use both to print the discounted total. Round the final total down to whole cents.', in: 'Line 1 is the discount percentage from 0 to 100. Line 2 has the prices in cents.', out: 'The discounted total in cents.', fields: { percent: 'int', prices: 'ints' },
    ex: [['10\n200 350\n', '495', '550 minus 10 percent.']], tests: [['a total that needs rounding', '15\n99\n', '84'], ['no discount', '0\n120 80\n', '200'], ['everything free', '100\n120 80\n', '0'], ['no items', '20\n\n', '0'], ['rounding once, not per item', '50\n1 1 1\n', '1']],
    ref: py`
def subtotal(prices):
    return sum(prices)


def discounted(amount, percent):
    return amount * (100 - percent) // 100


percent = int(input())
prices = [int(x) for x in input().split()]
print(discounted(subtotal(prices), percent))
`,
    bugs: [['per-item', 'sequence', 'The discount may be rounded for every item instead of once at the end.', 'Check how many times rounding happens in your program.', ['print(discounted(subtotal(prices), percent))', 'print(subtotal([discounted(p, percent) for p in prices]))']], ['discount-only', 'return', 'The program may print the amount saved instead of the amount to pay.', 'Try a 0 percent discount. What should the customer pay?', ['(100 - percent)', 'percent']]],
    hints: ['Which function runs first, and what does it hand to the other?', 'Composing means one result becomes the next input. Add first, then discount once, so rounding also happens once.', 'Trace three items of 1 cent with a 50 percent discount. Note the value passed between your functions.'], rules: ['Use two functions'] },
  { title: 'Operation pipeline', prompt: `Read a starting integer, then operations, one per line, in order:
add V, multiply V, or clamp LOW HIGH.
Write a function that applies the operations and returns every intermediate value without changing the list of operations. Print the value after each operation on one line, separated by spaces, then the final value on the next line. With no operations, print an empty line, then the starting value.`, in: 'Line 1 is the starting integer. Each later line is one operation.', out: 'The intermediate values, then the final value.', fields: { start: 'int', ops: 'lines' },
    ex: [['3\nadd 4\nmultiply 2\nclamp 0 10\n', '7 14 10\n10']], tests: [['no operations', '5\n', '\n5'], ['order matters', '3\nmultiply 2\nadd 4\n', '6 10\n10'], ['clamp raises a value', '-5\nclamp 0 9\nadd 1\n', '0 1\n1'], ['negative values', '2\nmultiply -3\nadd -1\n', '-6 -7\n-7']],
    ref: py`
import sys


def run(value, ops):
    steps = []
    for op in ops:
        name, *args = op.split()
        args = [int(a) for a in args]
        if name == "add":
            value += args[0]
        elif name == "multiply":
            value *= args[0]
        else:
            value = max(args[0], min(args[1], value))
        steps.append(value)
    return value, steps


start = int(input())
final, steps = run(start, sys.stdin.read().splitlines())
print(*steps)
print(final)
`,
    bugs: [['from-start', 'sequence', 'Each operation may be using the starting value instead of the latest result.', 'For the second operation, which value should it work on?', ['value += args[0]', 'value = start + args[0]', 'value *= args[0]', 'value = start * args[0]']], ['clamp-low', 'args', 'The clamp may ignore its lower limit.', 'Test a clamp on a value below LOW.', ['max(args[0], min(args[1], value))', 'min(args[1], value)']]],
    hints: ['What does the second operation receive as its input?', 'One variable carries the value through the pipeline. Each operation replaces it, and a separate list records every step.', 'Write the value after each line of the example. The first mismatch names the operation to check.'], rules: ['Use a function', 'Do not change the list of operations'] },
]);
