import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u15', slug: 'comprehensive-programming', course: 'Programming Fundamentals', title: 'Comprehensive programming',
  concept: 'A larger program separates reading, storing and reporting, so each part can be checked alone.',
  keywords: ['gradebook', 'project', 'menu', 'record', 'average', 'undo', 'history', 'comprehensive'],
  invariants: [
    ['separate', 'Reading a line, changing the data and printing a report are separate steps.', 'If the parsed values are right, look at the update. If the stored data is right, look at the report.'],
    ['history', 'The stored records always equal the accepted changes, applied in order.', 'A refused change leaves no trace, and undo removes exactly the most recent accepted change.'],
    ['empty', 'A report has to say what it does when there is nothing to report.', 'An average divides by the number of scores, so a count of zero needs its own answer.'],
  ],
}, [
  { title: 'Quiz total', prompt: 'Read quiz results, one integer per line, and print their total.', in: 'One integer per line, possibly none.', out: 'The total.', fields: { rows: 'lines' },
    ex: [['8\n9\n7\n', '24']], tests: [['no results', '', '0'], ['one result', '10\n', '10'], ['a penalty', '5\n-2\n', '3']],
    ref: py`
import sys

print(sum(int(row) for row in sys.stdin.read().splitlines()))
`,
    bugs: [['skips-first', 'separate', 'The first result may be read and then not used.', 'Is the first line a result or a count?', ['.splitlines()', '.splitlines()[1:]']], ['counts', 'separate', 'The number of results may be printed instead of their total.', 'What does each line add to your running value?', ['sum(int(row) for', 'sum(1 for']]],
    hints: ['Does your program use every line, including the first?', 'Read each line, convert it, and add it to a total that begins at 0.', 'Trace the example and write the total after each line.'] },
  { title: 'Best quiz score', prompt: 'Read lines with a student and an integer score. Print each student with their best score, ordered by name.', in: 'One student and score per line.', out: 'One line per student.', fields: { rows: 'lines' },
    ex: [['mia 7\nlee 9\nmia 8\n', 'lee 9\nmia 8']], tests: [['no records', '', ''], ['a lower score later', 'a 10\na 3\n', 'a 10'], ['negative scores', 'b -2\nb -8\n', 'b -2'], ['several students', 'c 3\nb 2\na 1\n', 'a 1\nb 2\nc 3']],
    ref: py`
import sys

best = {}
for row in sys.stdin.read().splitlines():
    student, score = row.split()
    best[student] = max(int(score), best.get(student, int(score)))
for student in sorted(best):
    print(student, best[student])
`,
    bugs: [['latest', 'history', 'The most recent score may replace a better one.', 'What should happen when the new score is lower?', ['max(int(score), best.get(student, int(score)))', 'int(score)']], ['by-score', 'separate', 'The report may be ordered by score instead of by name.', 'Compare the first line of your report with the example.', ['sorted(best)', 'sorted(best, key=lambda s: -best[s])']]],
    hints: ['What is stored for a student after a lower second score?', 'Store one best value for each student while reading. Order the names only when you print the report.', 'Check the stored values first, then the order of the report.'] },
  { title: 'Gradebook', prompt: `Support these commands, one per line:
add ID SCORE stores a score.
remove ID SCORE removes one matching score, and does nothing if there is none.
average ID prints the average rounded down to a whole number, or NONE if the student is unknown or has no scores. Scores are not negative.`, in: 'One command per line.', out: 'One line per average command.', fields: { ops: 'lines' },
    ex: [['add s1 80\nadd s1 91\naverage s1\naverage s2\n', '85\nNONE']], tests: [['every score removed', 'add a 5\nremove a 5\naverage a\n', 'NONE'], ['only one copy is removed', 'add a 6\nadd a 6\nadd a 0\nremove a 6\naverage a\n', '3'], ['removing a missing score', 'add a 4\nremove a 9\nremove b 1\naverage a\n', '4'], ['no average commands', 'add a 1\n', ''], ['a zero score counts', 'add a 0\naverage a\n', '0']],
    ref: py`
import sys

scores = {}
for op in sys.stdin.read().splitlines():
    name, student, *rest = op.split()
    held = scores.setdefault(student, [])
    if name == "add":
        held.append(int(rest[0]))
    elif name == "remove":
        if int(rest[0]) in held:
            held.remove(int(rest[0]))
    else:
        print(sum(held) // len(held) if held else "NONE")
`,
    bugs: [['removes-all', 'history', 'Every matching score may be removed at once.', 'How many scores should one remove command take away?', ['            held.remove(int(rest[0]))', '            scores[student] = [v for v in held if v != int(rest[0])]']], ['zero-none', 'empty', 'An average of 0 may be reported as NONE.', 'Does your check ask about the number of scores or about the average?', ['if held else "NONE"', 'if sum(held) else "NONE"']], ['no-empty', 'empty', 'A student without scores may cause a division by zero.', 'What is divided when every score has been removed?', ['sum(held) // len(held) if held else "NONE"', 'sum(held) // len(held)']]],
    hints: ['What does the average divide by when no scores are left?', 'Keep a list of scores for each student. Commands change the list, and the average only reads it.', 'After each command, write the list for that student. Then work out the average from the list alone.'] },
  { title: 'Gradebook with undo', prompt: `Support these commands, one per line:
append ID SCORE stores a score from 0 to 100.
undo removes the most recent score that was stored and not yet undone.
summary prints, for each student with scores, in order of ID: ID, best score and average rounded down. If nobody has scores it prints EMPTY.
Print REJECTED and change nothing for an append without exactly two values, a score that is not an integer from 0 to 100, or an undo with nothing left to undo.`, in: 'One command per line.', out: 'The rejections and summaries in order.', fields: { ops: 'lines' },
    ex: [['append b 70\nappend a 90\nappend a 81\nsummary\nundo\nsummary\n', 'a 90 85\nb 70 70\na 90 90\nb 70 70']], tests: [['undo with no history', 'undo\nsummary\n', 'REJECTED\nEMPTY'], ['a rejected append is not in the history', 'append a 50\nappend a 101\nundo\nsummary\n', 'REJECTED\nEMPTY'], ['a malformed append', 'append a\nappend a x\n', 'REJECTED\nREJECTED'], ['undo twice across students', 'append a 1\nappend b 2\nundo\nundo\nsummary\n', 'EMPTY'], ['edge scores', 'append a 0\nappend a 100\nsummary\n', 'a 100 50'], ['append after undo', 'append a 10\nundo\nappend a 30\nsummary\n', 'a 30 30']],
    ref: py`
import re
import sys

history = []
for op in sys.stdin.read().splitlines():
    name, *rest = op.split()
    if name == "append":
        if len(rest) == 2 and re.fullmatch(r"[0-9]+", rest[1]) and int(rest[1]) <= 100:
            history.append((rest[0], int(rest[1])))
        else:
            print("REJECTED")
    elif name == "undo":
        if history:
            history.pop()
        else:
            print("REJECTED")
    else:
        for student in sorted({s for s, _ in history}):
            held = [v for s, v in history if s == student]
            print(student, max(held), sum(held) // len(held))
        if not history:
            print("EMPTY")
`,
    bugs: [['undo-first', 'history', 'Undo may remove the oldest score instead of the newest.', 'Which end of the history holds the latest change?', ['history.pop()', 'history.pop(0)']], ['no-limit', 'history', 'Scores above 100 may be stored.', 'Check both ends of the allowed range.', [' and int(rest[1]) <= 100', '']], ['undo-clears', 'history', 'Undo may remove more than one change.', 'After two appends and one undo, how many scores remain?', ['history.pop()', 'history.clear()']]],
    hints: ['After a rejected append, what should undo remove?', 'If the history holds only accepted changes in order, undo removes its last entry and every report can be worked out from what remains.', 'Write the history after each command in the example. Then derive the summary from it by hand.'] },
]);
