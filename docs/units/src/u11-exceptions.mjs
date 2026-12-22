import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u11', slug: 'exceptions', course: 'Programming Fundamentals', title: 'Exceptions and error handling',
  concept: 'Bad input has different causes, and each cause needs its own check and its own answer.',
  keywords: ['exception', 'error', 'try', 'except', 'catch', 'raise', 'throw', 'invalid', 'validate'],
  adaptations: { C: 'C has no exceptions. Check return values instead, for example the end pointer from strtoll.' },
  invariants: [
    ['parse', 'A value can be checked only after the text has been converted successfully.', 'First ask whether the text is a number at all. Then ask whether that number is allowed. Mixing the two hides which problem occurred.'],
    ['atomic', 'A rejected operation leaves every stored value exactly as it was.', 'Do all the checks before the first change. Then there is nothing to undo.'],
    ['distinct', 'Different problems lead to different outcomes.', 'A handler that catches everything reports the same message for unrelated problems. Handle each case as close to its cause as possible.'],
  ],
}, [
  { title: 'Parse or INVALID', prompt: 'Read a line. If it is a whole number, with an optional + or - sign, print it as a number. Otherwise print INVALID. Spaces around it are allowed.', in: 'One line of text, possibly empty.', out: 'The integer or INVALID.', fields: { text: 'line' },
    ex: [['42\n', '42'], ['4x\n', 'INVALID']], tests: [['a negative number', '-7\n', '-7'], ['an empty line', '\n', 'INVALID'], ['a decimal number', '3.5\n', 'INVALID'], ['zero is valid', '0\n', '0'], ['surrounding spaces', '  12 \n', '12']],
    ref: py`
text = input()
try:
    print(int(text))
except ValueError:
    print("INVALID")
`,
    bugs: [['zero', 'distinct', 'Zero may be treated as a failed conversion.', 'Does your check look at whether conversion failed, or at the value it produced?', ['    print(int(text))', '    print(int(text) or "INVALID")']], ['decimal', 'parse', 'A decimal number may be shortened instead of rejected.', 'Which texts does your conversion accept?', ['int(text)', 'int(float(text))']], ['no-handler', 'parse', 'The program may stop when the text is not a number.', 'What happens on the line that converts the text when it holds 4x?', py`
text = input()
print(int(text))
`]],
    hints: ['What does your program do when conversion is not possible?', 'Conversion either gives a number or reports a problem. Handle the problem where it happens, and do not judge the number itself.', 'Try 0, an empty line and 4x. Each should reach a branch you can point to.'] },
  { title: 'Careful division', prompt: 'Read two lines. If either is not an integer, print INVALID INPUT. Otherwise, if the second is 0, print DIVISION BY ZERO. Otherwise print the whole quotient of the two nonnegative numbers.', in: 'Two lines of text. Valid numbers are nonnegative.', out: 'A message or the quotient.', fields: { a: 'line', b: 'line' },
    ex: [['17\n5\n', '3'], ['8\n0\n', 'DIVISION BY ZERO']], tests: [['the first is text', 'x\n2\n', 'INVALID INPUT'], ['text and zero', 'x\n0\n', 'INVALID INPUT'], ['the second is text', '4\ny\n', 'INVALID INPUT'], ['zero divided', '0\n3\n', '0']],
    ref: py`
a = input()
b = input()
try:
    print(int(a) // int(b))
except ValueError:
    print("INVALID INPUT")
except ZeroDivisionError:
    print("DIVISION BY ZERO")
`,
    bugs: [['same-message', 'distinct', 'Both problems may produce the same message.', 'Which handler runs when the second number is zero?', ['except ValueError:\n    print("INVALID INPUT")\nexcept ZeroDivisionError:\n    print("DIVISION BY ZERO")', 'except Exception:\n    print("INVALID INPUT")']], ['zero-first', 'parse', 'The zero check may happen before both values are known to be numbers.', 'Try x and 0 together. Which problem should be reported?', ['try:\n', 'try:\n    if b == "0":\n        raise ZeroDivisionError\n']]],
    hints: ['If the first line is text and the second is 0, which message is right?', 'Converting comes first for both values. Only then does it make sense to ask whether the second number is zero.', 'Test the four combinations: number or text, with zero or not. Write the expected message beside each.'] },
  { title: 'Check a booking', prompt: `Read a guest count and a number of nights, each on its own line. If either is not an integer, print INVALID INPUT. If guests is not 1 to 4, print INVALID GUESTS. If nights is less than 1, print INVALID STAY. Check in that order.
Otherwise print the price: 89 per night, plus 15 per night for each guest after the first.`, in: 'Two lines of text.', out: 'A message or the price.', fields: { guests: 'line', nights: 'line' },
    ex: [['2\n3\n', '312', '(89 + 15) times 3.']], tests: [['one guest pays no extra', '1\n1\n', '89'], ['four guests', '4\n2\n', '268'], ['five guests', '5\n2\n', 'INVALID GUESTS'], ['zero nights', '2\n0\n', 'INVALID STAY'], ['both out of range', '0\n0\n', 'INVALID GUESTS'], ['text for nights', '9\ntwo\n', 'INVALID INPUT']],
    ref: py`
guests = input()
nights = input()
try:
    guests, nights = int(guests), int(nights)
except ValueError:
    print("INVALID INPUT")
else:
    if not 1 <= guests <= 4:
        print("INVALID GUESTS")
    elif nights < 1:
        print("INVALID STAY")
    else:
        print((89 + 15 * (guests - 1)) * nights)
`,
    bugs: [['all-extra', 'distinct', 'The first guest may be charged as an extra guest.', 'Price a booking for one guest by hand.', ['(guests - 1)', 'guests']], ['extra-once', 'distinct', 'The charge for extra guests may be added once instead of every night.', 'Compare one night with three nights.', ['(89 + 15 * (guests - 1)) * nights', '89 * nights + 15 * (guests - 1)']], ['stay-first', 'parse', 'The stay may be checked before the guest count.', 'When both values are out of range, which message comes first?', ['    if not 1 <= guests <= 4:\n        print("INVALID GUESTS")\n    elif nights < 1:\n        print("INVALID STAY")', '    if nights < 1:\n        print("INVALID STAY")\n    elif not 1 <= guests <= 4:\n        print("INVALID GUESTS")']]],
    hints: ['Which check has to come first, and why?', 'Conversion comes before range checks, and the range checks follow the order in the text. The price is calculated only when all of them pass.', 'List inputs that break one rule each, then one that breaks two. Check which message your program gives.'] },
  { title: 'Safe transfers', prompt: `Read two starting balances on one line, for accounts A and B. Each later line is a transfer: FROM TO AMOUNT, where FROM and TO are A and B in either order.
Reject a line if it does not have that form, if the amount is not a positive integer, or if the sender has too little money. A rejected line changes nothing. Print the final balances of A and B, then the line numbers of the rejected transfers, counting the first transfer as 1. If none were rejected, print NONE.`, in: 'Balances on line 1, then transfers.', out: 'Balances on line 1, rejected numbers on line 2.', fields: { funds: 'ints', rows: 'lines' },
    ex: [['100 50\nA B 30\nB A 500\nA B x\n', '70 80\n2 3']], tests: [['no transfers', '5 5\n', '5 5\nNONE'], ['the whole balance', '10 0\nA B 10\n', '0 10\nNONE'], ['zero and negative amounts', '10 10\nA B 0\nA B -5\n', '10 10\n1 2'], ['the same account twice', '10 10\nA A 5\nA B 1 1\n', '10 10\n1 2'], ['a later transfer uses received money', '0 20\nB A 15\nA B 15\n', '0 20\nNONE'], ['unknown account', '9 9\nA C 1\n', '9 9\n1']],
    ref: py`
import re
import sys

a, b = [int(x) for x in input().split()]
balance = {"A": a, "B": b}
rejected = []
for number, row in enumerate(sys.stdin.read().splitlines(), 1):
    parts = row.split()
    ok = len(parts) == 3 and {parts[0], parts[1]} == {"A", "B"} and re.fullmatch(r"[0-9]+", parts[2])
    amount = int(parts[2]) if ok else 0
    if amount < 1 or balance[parts[0]] < amount:
        rejected.append(number)
        continue
    balance[parts[0]] -= amount
    balance[parts[1]] += amount
print(balance["A"], balance["B"])
print(*rejected or ["NONE"])
`,
    bugs: [['exact-balance', 'distinct', 'Sending the whole balance may be rejected.', 'Is an account with exactly the amount able to send it?', ['balance[parts[0]] < amount', 'balance[parts[0]] <= amount']], ['partial', 'atomic', 'Money may leave one account before the transfer is known to be valid.', 'Look for a change that happens above the last check.', ['    if amount < 1 or balance[parts[0]] < amount:\n        rejected.append(number)\n        continue\n    balance[parts[0]] -= amount\n', '    if amount < 1:\n        rejected.append(number)\n        continue\n    balance[parts[0]] -= amount\n    if balance[parts[0]] < 0:\n        rejected.append(number)\n        continue\n']], ['from-zero', 'distinct', 'The line numbers may start at 0.', 'Read which number the first transfer has.', ['.splitlines(), 1)', '.splitlines(), 0)']]],
    hints: ['Have all the checks passed before the first balance changes?', 'Validate the whole line, then change both balances together. The total of the two balances never changes.', 'Add the two balances after each line. If the total moves, that line changed something it should not have.'] },
]);
