import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u2', slug: 'types-arithmetic', course: 'Programming Fundamentals', title: 'Types and arithmetic',
  concept: 'Whole-number division splits a quantity into full groups and a remainder.',
  keywords: ['integer', 'division', 'remainder', 'modulo', 'arithmetic', 'convert', 'units', 'cents'],
  invariants: [
    ['units', 'Every value in a calculation has a unit, and only matching units can be added.', 'Multiplying hours by minutes per hour gives minutes. Writing the unit beside each variable shows which operation is needed.'],
    ['divmod', 'The full groups times the group size, plus the remainder, equals the original amount.', 'Integer division gives the full groups and the remainder operator gives what is left. The remainder is always smaller than the group size.'],
    ['conserve', 'When an amount is split, the parts add up to the original amount.', 'Rounding each part down loses small pieces. Those pieces have to be handed out again so that nothing disappears.'],
  ],
}, [
  { title: 'Hours to minutes', prompt: 'Read a whole number of hours and print the same time in minutes.', in: 'One integer.', out: 'The number of minutes.', fields: { hours: 'int' },
    ex: [['2\n', '120']], tests: [['zero hours', '0\n', '0'], ['one hour', '1\n', '60'], ['a full day', '24\n', '1440']],
    ref: py`
hours = int(input())
print(hours * 60)
`,
    bugs: [['seconds', 'units', 'The conversion may be producing seconds.', 'Write the unit of the result next to your multiplication.', ['* 60', '* 3600']], ['adds', 'units', 'The conversion may be adding 60 instead of scaling by it.', 'Try zero hours. How many minutes should that be?', ['* 60', '+ 60']]],
    hints: ['How many minutes are in one hour, and in two?', 'Each hour contributes the same number of minutes, so the total grows by a fixed factor.', 'Check your operation with 0 and 1 hours before you try larger values.'] },
  { title: 'Minutes and seconds', prompt: 'Read a nonnegative number of seconds. Print the whole minutes, a space, then the seconds left over.', in: 'One nonnegative integer.', out: 'Two integers separated by a space.', fields: { seconds: 'int' },
    ex: [['125\n', '2 5']], tests: [['less than a minute', '59\n', '0 59'], ['exactly one minute', '60\n', '1 0'], ['zero', '0\n', '0 0'], ['more than an hour', '3725\n', '62 5']],
    ref: py`
seconds = int(input())
print(seconds // 60, seconds % 60)
`,
    bugs: [['decimal', 'divmod', 'The division may be keeping the fractional part.', 'Check which division your language used. Whole minutes have no decimal part.', ['//', '/']], ['swapped', 'divmod', 'The quotient and the remainder may be in each other’s place.', 'Try 59 by hand and label both results.', ['seconds // 60, seconds % 60', 'seconds % 60, seconds // 60']]],
    hints: ['For 59 seconds, how many whole minutes have passed?', 'Integer division counts full groups of 60. The remainder is what is left after those groups are removed.', 'Check that minutes times 60, plus the second number you print, gives back the input.'] },
  { title: 'Fewest coins', prompt: 'Read a nonnegative number of cents. Using coins worth 25, 10, 5 and 1, make the amount with the fewest coins. Print the four counts in that order, separated by spaces.', in: 'One nonnegative integer.', out: 'Counts of 25, 10, 5 and 1 cent coins.', fields: { cents: 'int' },
    ex: [['68\n', '2 1 1 3']], tests: [['zero', '0\n', '0 0 0 0'], ['no quarters', '24\n', '0 2 0 4'], ['only quarters', '100\n', '4 0 0 0'], ['one of each', '41\n', '1 1 1 1']],
    ref: py`
cents = int(input())
counts = []
for coin in (25, 10, 5, 1):
    counts.append(cents // coin)
    cents %= coin
print(*counts)
`,
    bugs: [['not-reduced', 'divmod', 'Each coin may be counted from the full amount instead of what is left.', 'After choosing the 25 cent coins, how much remains for the next coin?', ['    cents %= coin\n', '']], ['smallest-first', 'divmod', 'The smallest coin may be used first, which leaves nothing for the others.', 'Think about which coin removes the most cents at once.', py`
cents = int(input())
counts = []
for coin in (1, 5, 10, 25):
    counts.append(cents // coin)
    cents %= coin
print(*reversed(counts))
`]],
    hints: ['After you take the 25 cent coins, how many cents are left?', 'Each coin works on the remainder left by the larger coins. The remainder is always smaller than the coin just used.', 'Trace 68 with one row per coin: the amount before, the count, and the amount after.'] },
  { title: 'Split a bill by weight', prompt: `Read a nonnegative total in cents, then a line of positive integer weights. Each person's share is the total times their weight, divided by the sum of the weights, rounded down.
Some cents are then left over. Give one extra cent to the people with the largest dropped fractions, one each, choosing the earlier person when fractions tie. Print the shares in input order.`, in: 'Line 1 is the total. Line 2 has the weights.', out: 'The shares separated by spaces.', fields: { total: 'int', weights: 'ints' },
    ex: [['100\n1 1 1\n', '34 33 33', 'One spare cent goes to the first of three equal fractions.']], tests: [['one person', '99\n7\n', '99'], ['no spare cents', '100\n1 3\n', '25 75'], ['the largest fraction is not first', '10\n3 1 2\n', '5 2 3'], ['nothing to split', '0\n2 5\n', '0 0'], ['two spare cents', '5\n1 1 1\n', '2 2 1']],
    ref: py`
total = int(input())
weights = [int(x) for x in input().split()]
whole = sum(weights)
shares = [total * w // whole for w in weights]
spare = total - sum(shares)
order = sorted(range(len(weights)), key=lambda i: (-(total * weights[i] % whole), i))
for i in order[:spare]:
    shares[i] += 1
print(*shares)
`,
    bugs: [['loses-cents', 'conserve', 'The spare cents may never be handed out.', 'Add up the shares you print and compare with the total.', ['    shares[i] += 1', '    pass']], ['first-people', 'conserve', 'Spare cents may always go to the first people, whatever fraction was dropped.', 'Work out what was rounded away for each person before choosing.', ['(-(total * weights[i] % whole), i)', 'i']]],
    hints: ['After rounding down, do the shares still add up to the total?', 'Rounding down drops a fraction from each share. The dropped fractions add up to a whole number of cents, which is how many are left to give out.', 'Make a table with each person’s rounded share and remainder. Sort by remainder, then by position, and check who gets a cent.'] },
]);
