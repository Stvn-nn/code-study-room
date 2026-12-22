import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u10', slug: 'files-streams', course: 'Programming Fundamentals', title: 'Files and streams',
  concept: 'A stream is read once from start to end, so each piece is used when it arrives.',
  keywords: ['file', 'stream', 'read', 'write', 'lines', 'merge', 'open', 'close', 'csv', 'eof'],
  invariants: [
    ['once', 'A stream moves forward only. Text that has been read is not read again.', 'If you need a line twice, keep it in a variable. Reading again gives the next line, or nothing at the end.'],
    ['malformed', 'Every line is either used or skipped, and skipping one does not affect the others.', 'Check the shape of a line before using its parts, and continue with the next line either way.'],
    ['front', 'In a merge, the smallest unread value is at the front of one of the streams.', 'Only the two front values need to be compared. The one that is used is replaced by the next from the same stream.'],
  ],
}, [
  { title: 'Count nonblank lines', prompt: 'Read all of the input and print how many lines are not blank. A line with only spaces is blank.', in: 'Any number of lines.', out: 'The count.', fields: { rows: 'lines' },
    ex: [['first\n\nsecond\n', '2']], tests: [['empty input', '', '0'], ['a line of spaces', 'a\n   \nb\n', '2'], ['only blank lines', '\n\n', '0'], ['no blank lines', 'x\ny\nz\n', '3']],
    ref: py`
import sys

print(sum(1 for row in sys.stdin.read().splitlines() if row.strip()))
`,
    bugs: [['all-lines', 'malformed', 'Blank lines may be included in the count.', 'Compare the number of lines in the example with the expected answer.', [' if row.strip()', '']], ['spaces', 'malformed', 'A line of spaces may be treated as text.', 'What is left of the line after the spaces are removed?', ['row.strip()', 'row']]],
    hints: ['Is a line with three spaces blank?', 'Read each line once, remove the surrounding spaces, and count it only if something is left.', 'Mark each line of your test as blank or not, then compare with your condition.'] },
  { title: 'Copy the even values', prompt: 'Read integers, one per line, and print the even ones in the same order, one per line.', in: 'One integer per line, possibly none.', out: 'The even values.', fields: { rows: 'lines' },
    ex: [['3\n4\n7\n10\n', '4\n10']], tests: [['empty input', '', ''], ['no even values', '1\n3\n', ''], ['zero and negatives', '0\n-2\n-3\n', '0\n-2'], ['repeats are kept', '2\n2\n', '2\n2']],
    ref: py`
import sys

for row in sys.stdin.read().splitlines():
    if int(row) % 2 == 0:
        print(int(row))
`,
    bugs: [['skips-lines', 'once', 'Two lines may be read for each check, so some values are never tested.', 'Count how many times your loop reads from the stream in one pass.', ['.splitlines():', '.splitlines()[::2]:']], ['odd', 'malformed', 'The odd values may be the ones that are kept.', 'Test your condition on 3 and on 4.', ['% 2 == 0', '% 2 != 0']]],
    hints: ['How many lines does one pass of your loop read?', 'Keep the line you read in a variable, test it, then print that same variable.', 'Trace 2 and 2. Both should be printed.'] },
  { title: 'Highest score file', prompt: 'Read lines of the form name,score. Skip any line that does not have exactly two parts, has an empty name, or has a score that is not an integer. Print each name with its highest score, in alphabetical order, as name,score.', in: 'One record per line.', out: 'One line per name.', fields: { rows: 'lines' },
    ex: [['ben,70\nana,88\nben,91\nbroken\n', 'ana,88\nben,91']], tests: [['every line is malformed', 'a\n,5\nb,x\n', ''], ['empty input', '', ''], ['negative scores', 'cy,-9\ncy,-4\n', 'cy,-4'], ['a malformed line between records', 'a,1\na,b,c\na,3\n', 'a,3'], ['a lower score later', 'a,9\na,10\na,2\n', 'a,10']],
    ref: py`
import re
import sys

best = {}
for row in sys.stdin.read().splitlines():
    parts = row.split(",")
    if len(parts) != 2 or not parts[0] or not re.fullmatch(r"-?[0-9]+", parts[1]):
        continue
    name, score = parts[0], int(parts[1])
    if name not in best or score > best[name]:
        best[name] = score
for name in sorted(best):
    print(f"{name},{best[name]}")
`,
    bugs: [['stops', 'malformed', 'Reading may stop at the first malformed line.', 'What should happen to the lines that come after a bad one?', ['        continue', '        break']], ['last', 'once', 'The latest score may replace a higher one.', 'Compare before you store.', ['name not in best or score > best[name]', 'True']], ['unsorted', 'once', 'Names may be printed in the order they were read.', 'Compare the order of your output with the example.', ['sorted(best)', 'best']]],
    hints: ['After a malformed line, does your program still read the next one?', 'Check the shape first and move on if it does not fit. Valid lines update the best score for their name.', 'Trace a,1 then a,b,c then a,3 and write what is stored after each line.'] },
  { title: 'Merge two sorted streams', prompt: 'Read two sorted lists of integers. Merge them into one sorted list in which each value appears once, even if it repeats within a list. Print the result on one line. Work as if the lists were too large to store: compare only the values at the front.', in: 'Each line has one sorted list, possibly empty.', out: 'The merged values separated by spaces.', fields: { a: 'ints', b: 'ints' },
    ex: [['1 3 3 8\n2 3 9\n', '1 2 3 8 9']], tests: [['the first list is empty', '\n4 5\n', '4 5'], ['both empty', '\n\n', ''], ['one list ends early', '1\n2 3 4\n', '1 2 3 4'], ['only repeats', '5 5\n5\n', '5'], ['negative values', '-3 0\n-3 -1\n', '-3 -1 0']],
    ref: py`
a = [int(x) for x in input().split()]
b = [int(x) for x in input().split()]
i = j = 0
last = None
out = []
while i < len(a) or j < len(b):
    if j == len(b) or (i < len(a) and a[i] <= b[j]):
        v = a[i]
        i += 1
    else:
        v = b[j]
        j += 1
    if v != last:
        out.append(v)
        last = v
print(*out)
`,
    bugs: [['drops-rest', 'front', 'The rest of the longer list may be lost when the other one ends.', 'What does your loop do when only one list still has values?', ['while i < len(a) or j < len(b):', 'while i < len(a) and j < len(b):']], ['keeps-repeats', 'front', 'Repeated values may be printed again.', 'Compare each value with the last one you wrote.', ['if v != last:', 'if True:']]],
    hints: ['When one list runs out, what happens to the other?', 'The next output is the smaller of the two front values. Remember the last value written so repeats can be skipped.', 'Trace 1 and 2 3 4. Write both front values after each step until both lists are finished.'], rules: ['Compare only the values at the front of each list'] },
]);
