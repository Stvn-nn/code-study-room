import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u3', slug: 'conditional-logic', course: 'Programming Fundamentals', title: 'Conditional logic',
  concept: 'A chain of conditions sends every possible value to exactly one branch.',
  keywords: ['if', 'else', 'condition', 'boolean', 'compare', 'classify', 'boundary', 'branch'],
  invariants: [
    ['cover', 'Every possible input reaches exactly one branch.', 'If two branches could both apply, the first one written wins. If none applies, nothing happens. Boundary values show which case you have.'],
    ['order', 'A later branch is reached only when every earlier condition was false.', 'More specific checks need to come before more general ones, because a general check would catch those values first.'],
  ],
}, [
  { title: 'Sign of a number', prompt: 'Read an integer. Print positive, zero or negative.', in: 'One integer.', out: 'One word.', fields: { n: 'int' },
    ex: [['5\n', 'positive']], tests: [['zero', '0\n', 'zero'], ['a negative value', '-3\n', 'negative'], ['the smallest positive value', '1\n', 'positive']],
    ref: py`
n = int(input())
if n > 0:
    print("positive")
elif n == 0:
    print("zero")
else:
    print("negative")
`,
    bugs: [['zero-positive', 'cover', 'Zero may be treated as positive.', 'Test the value exactly at the boundary of your first condition.', ['n > 0', 'n >= 0']], ['no-zero', 'cover', 'Zero may be falling into the last branch.', 'List the three groups of values and point to the branch each one reaches.', ['n == 0', 'n == 1 - 1 and n > 0']]],
    hints: ['Which branch does 0 reach?', 'The three outcomes split all integers into groups that do not overlap. Zero sits exactly between the other two.', 'Run -1, 0 and 1 through your conditions by hand and note the branch for each.'] },
  { title: 'Middle of three', prompt: 'Read three integers and print the one in the middle when they are ordered. Values may repeat.', in: 'Three integers on one line.', out: 'The middle value.', fields: { vals: 'ints' },
    ex: [['3 1 2\n', '2']], tests: [['two equal small values', '1 1 5\n', '1'], ['two equal large values', '5 2 5\n', '5'], ['all equal', '4 4 4\n', '4'], ['descending', '9 0 -9\n', '0'], ['middle value first', '2 3 1\n', '2']],
    ref: py`
a, b, c = [int(x) for x in input().split()]
if b <= a <= c or c <= a <= b:
    print(a)
elif a <= b <= c or c <= b <= a:
    print(b)
else:
    print(c)
`,
    bugs: [['strict', 'cover', 'Equal values may not match any of the first conditions.', 'Try an input where two values are the same and see which branch it reaches.', ['b <= a <= c or c <= a <= b', 'b < a < c or c < a < b', 'a <= b <= c or c <= b <= a', 'a < b < c or c < b < a']], ['position', 'order', 'The program may print the value in the middle position, not the middle in size.', 'Compare the example input with its output.', ['if b <= a <= c or c <= a <= b:\n    print(a)\nelif a <= b <= c or c <= b <= a:\n    print(b)\nelse:\n    print(c)', 'print(b)']]],
    hints: ['When two values are equal, which one is the middle?', 'A value is in the middle when one of the others is not larger and the other is not smaller. Allowing equality covers repeats.', 'Test 1 1 5 and 5 2 5. For each condition write true or false and see which branch is chosen.'] },
  { title: 'Kinds of triangle', prompt: 'Read three positive side lengths. If they cannot form a triangle, print invalid. Otherwise print equilateral, isosceles or scalene. In a valid triangle, any two sides together are longer than the third.', in: 'Three positive integers on one line.', out: 'One word.', fields: { sides: 'ints' },
    ex: [['3 4 5\n', 'scalene'], ['1 2 3\n', 'invalid', '1 + 2 is not longer than 3.']], tests: [['all sides equal', '7 7 7\n', 'equilateral'], ['first and last equal', '5 8 5\n', 'isosceles'], ['last two equal', '3 6 6\n', 'isosceles'], ['two equal sides that are too short', '2 2 9\n', 'invalid'], ['longest side first', '9 3 4\n', 'invalid']],
    ref: py`
a, b, c = [int(x) for x in input().split()]
if a + b <= c or a + c <= b or b + c <= a:
    print("invalid")
elif a == b and b == c:
    print("equilateral")
elif a == b or b == c or a == c:
    print("isosceles")
else:
    print("scalene")
`,
    bugs: [['flat', 'cover', 'Sides that lie flat may be accepted as a triangle.', 'Check what your condition does when two sides add up to exactly the third.', ['a + b <= c or a + c <= b or b + c <= a', 'a + b < c or a + c < b or b + c < a']], ['one-order', 'cover', 'Only one arrangement of the longest side may be checked.', 'Put the longest side in each of the three positions.', ['a + b <= c or a + c <= b or b + c <= a', 'a + b <= c']], ['late-check', 'order', 'The side check may come after another branch has already answered.', 'Decide which question has to be answered before the others make sense.', py`
a, b, c = [int(x) for x in input().split()]
if a == b and b == c:
    print("equilateral")
elif a == b or b == c or a == c:
    print("isosceles")
elif a + b <= c or a + c <= b or b + c <= a:
    print("invalid")
else:
    print("scalene")
`]],
    hints: ['Which question must be settled first: is it a triangle, or what kind is it?', 'Once a branch is chosen, the later ones are skipped. An invalid shape that also has two equal sides needs the validity check first.', 'Try 2 2 9 and 1 2 3. Follow the branches in the order your program checks them.'] },
  { title: 'The next date', prompt: `Read a day, a month and a positive year. If the date does not exist in the Gregorian calendar, print INVALID. Otherwise print the day, month and year of the next date.
A year is a leap year if it is divisible by 4, except that years divisible by 100 must also be divisible by 400.`, in: 'Day, month and year on one line.', out: 'Day, month and year separated by spaces, or INVALID.', fields: { date: 'ints' },
    ex: [['28 2 2023\n', '1 3 2023'], ['31 12 1999\n', '1 1 2000']], tests: [['a leap day begins', '28 2 2024\n', '29 2 2024'], ['a century that is not a leap year', '29 2 1900\n', 'INVALID'], ['a century that is a leap year', '29 2 2000\n', '1 3 2000'], ['a 30-day month', '31 4 2020\n', 'INVALID'], ['end of a 30-day month', '30 4 2020\n', '1 5 2020'], ['month 13', '1 13 2020\n', 'INVALID'], ['day zero', '0 5 2020\n', 'INVALID']],
    ref: py`
day, month, year = [int(x) for x in input().split()]
leap = year % 4 == 0 and (year % 100 != 0 or year % 400 == 0)
days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
if year < 1 or not 1 <= month <= 12 or not 1 <= day <= days[month - 1]:
    print("INVALID")
elif day < days[month - 1]:
    print(day + 1, month, year)
elif month < 12:
    print(1, month + 1, year)
else:
    print(1, 1, year + 1)
`,
    bugs: [['simple-leap', 'cover', 'Every year divisible by 4 may be treated as a leap year.', 'Test 1900 and 2000 separately. They follow different rules.', [' and (year % 100 != 0 or year % 400 == 0)', '']], ['no-century', 'cover', 'No century year may ever be treated as a leap year.', 'Read the last part of the leap-year rule again and test 2000.', ['(year % 100 != 0 or year % 400 == 0)', 'year % 100 != 0']], ['year-end', 'order', 'The last day of December may be moving to month 13.', 'Decide what happens to the month and the year when both the day and the month are at their limit.', ['elif month < 12:', 'elif month < 13:']]],
    hints: ['Which dates change the month, and which also change the year?', 'First decide whether the date exists. Only then is one of three cases possible: the next day, the first of the next month, or the first of the next year.', 'Write the number of days in February for 1900, 2000, 2023 and 2024, then check your leap-year condition against that list.'] },
]);
