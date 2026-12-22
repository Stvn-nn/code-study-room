import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u30', slug: 'backtracking', course: 'Algorithms', title: 'Backtracking',
  concept: 'Build an answer one choice at a time, and undo each choice before trying the next.',
  keywords: ['backtracking', 'permutation', 'combination', 'binary strings', 'queens', 'generate all', 'choices'],
  invariants: [
    ['undo', 'After a branch has been explored, the state is exactly what it was before the choice.', 'Everything a choice changes has to be put back. A leftover change blocks or damages the next branch.'],
    ['prune', 'A partial answer is extended only if it still follows every rule.', 'Checking early skips whole branches. It must never skip a branch that could still be completed.'],
    ['distinct', 'At each position, each different value is tried once.', 'With repeated letters, trying equal copies separately builds the same answer again.'],
  ],
}, [
  { title: 'Binary strings', prompt: 'Read n and print every string of n characters made of 0 and 1, in alphabetical order, one per line. If n is 0, print one empty line.', in: 'One integer from 0 to 10.', out: 'One string per line.', fields: { n: 'int' },
    ex: [['2\n', '00\n01\n10\n11']], tests: [['length one', '1\n', '0\n1'], ['length zero', '0\n', ''], ['length three', '3\n', '000\n001\n010\n011\n100\n101\n110\n111']],
    ref: py`
def build(text, n):
    if len(text) == n:
        print(text)
        return
    for ch in "01":
        build(text + ch, n)


build("", int(input()))
`,
    bugs: [['reverse', 'undo', 'The choice 1 may be tried before 0.', 'Which string comes first in alphabetical order?', ['"01"', '"10"']], ['prints-partial', 'prune', 'Unfinished strings may be printed too.', 'How long must a string be before it is an answer?', ['    if len(text) == n:\n        print(text)\n        return\n', '    if text:\n        print(text)\n    if len(text) == n:\n        return\n']]],
    hints: ['When is a string complete?', 'Each position has two choices. Trying 0 first everywhere gives alphabetical order.', 'Draw the tree of choices for n = 2 and read the ends from left to right.'] },
  { title: 'No neighboring ones', prompt: 'Read n and print every string of n characters made of 0 and 1 that never has two ones next to each other, in alphabetical order, one per line. If n is 0, print one empty line.', in: 'One integer from 0 to 12.', out: 'One string per line.', fields: { n: 'int' },
    ex: [['3\n', '000\n001\n010\n100\n101']], tests: [['length one', '1\n', '0\n1'], ['length two', '2\n', '00\n01\n10'], ['length zero', '0\n', ''], ['length four', '4\n', '0000\n0001\n0010\n0100\n0101\n1000\n1001\n1010']],
    ref: py`
def build(text, n):
    if len(text) == n:
        print(text)
        return
    build(text + "0", n)
    if not text.endswith("1"):
        build(text + "1", n)


build("", int(input()))
`,
    bugs: [['no-rule', 'prune', 'The rule about neighboring ones may never be checked.', 'What is the last character before you add another 1?', ['    if not text.endswith("1"):\n        build(text + "1", n)', '    build(text + "1", n)']], ['one-only', 'prune', 'Only one 1 may be allowed in the whole string.', 'Is 101 allowed?', ['not text.endswith("1")', '"1" not in text']]],
    hints: ['When is it allowed to add a 1?', 'A 0 can always be added. A 1 can be added only if the string does not already end in 1, so forbidden strings are never built.', 'Draw the tree of choices for n = 3 and cross out the branches your check stops.'] },
  { title: 'Distinct permutations', prompt: 'Read a word that may repeat letters. Print each different arrangement of its letters exactly once, in alphabetical order, one per line.', in: 'One word of 1 to 6 lowercase letters.', out: 'One arrangement per line.', fields: { word: 'line' },
    ex: [['aab\n', 'aab\naba\nbaa']], tests: [['one letter', 'z\n', 'z'], ['all different', 'cab\n', 'abc\nacb\nbac\nbca\ncab\ncba'], ['all the same', 'ooo\n', 'ooo'], ['two pairs', 'abab\n', 'aabb\nabab\nabba\nbaab\nbaba\nbbaa']],
    ref: py`
from collections import Counter

word = input()
left = Counter(word)


def build(text):
    if len(text) == len(word):
        print(text)
        return
    for ch in sorted(left):
        if left[ch] > 0:
            left[ch] -= 1
            build(text + ch)
            left[ch] += 1


build("")
`,
    bugs: [['repeats', 'distinct', 'Equal letters may be treated as different, so answers repeat.', 'Does swapping the two a letters give a new word?', py`
from itertools import permutations

for p in permutations(sorted(input())):
    print("".join(p))
`], ['no-undo', 'undo', 'A used letter may not become available again.', 'After a branch ends, how many of each letter are left?', ['            left[ch] += 1\n', '']], ['unsorted', 'distinct', 'Letters may be tried in the order of the word.', 'Which letter should be tried first at every position?', ['sorted(left)', 'list(left)']]],
    hints: ['After trying one a in the first place, is it useful to try the other a there?', 'Keep a count for each letter. At each position try each available letter once, lower its count, continue, and raise it again.', 'Trace aab. Write the counts before and after each branch and check that they match.'] },
  { title: 'Queens with blocked squares', prompt: 'Read n, then the blocked squares, one row and column pair per line, counted from 0. Print how many ways there are to place n queens on an n by n board so that none is on a blocked square and no two share a row, column or diagonal.', in: 'Line 1 is n from 1 to 7. Each later line has a row and a column.', out: 'The number of ways.', fields: { n: 'int', blocked: 'rows' },
    ex: [['4\n', '2'], ['4\n0 1\n', '1']], tests: [['one square', '1\n', '1'], ['one blocked square', '1\n0 0\n', '0'], ['no solution', '3\n', '0'], ['five queens', '5\n', '10'], ['blocked squares that matter', '5\n0 0\n2 2\n', '6'], ['both solutions blocked', '4\n0 1\n0 2\n', '0']],
    ref: py`
import sys

n = int(input())
blocked = {tuple(int(x) for x in row.split()) for row in sys.stdin.read().splitlines()}
columns, down, up = set(), set(), set()


def place(r):
    if r == n:
        return 1
    ways = 0
    for c in range(n):
        if (r, c) in blocked or c in columns or r - c in down or r + c in up:
            continue
        columns.add(c)
        down.add(r - c)
        up.add(r + c)
        ways += place(r + 1)
        columns.remove(c)
        down.discard(r - c)
        up.discard(r + c)
    return ways


print(place(0))
`,
    bugs: [['one-diagonal', 'prune', 'Only one of the two diagonal directions may be checked.', 'Which number stays the same along each kind of diagonal?', [' or r + c in up', '']], ['ignores-blocked', 'prune', 'Blocked squares may be used.', 'Where does your program use the list of blocked squares?', ['(r, c) in blocked or ', '']], ['no-diagonal', 'prune', 'Queens may be allowed to share diagonals.', 'Place two queens on neighboring corners of a 2 by 2 square. Do they attack each other?', [' or r - c in down or r + c in up', '']]],
    hints: ['Along one kind of diagonal, what stays the same about the row and the column?', 'Place one queen per row. Row minus column names one diagonal and row plus column names the other. Mark all three lines, continue, then clear the marks.', 'Place queens by hand on a 4 by 4 board. After stepping back one row, check that every mark from the removed queen is gone.'] },
]);
