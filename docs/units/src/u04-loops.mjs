import { L, py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u4', slug: 'loops', course: 'Programming Fundamentals', title: 'Loops',
  concept: 'A loop repeats steps while keeping one statement about its variables true.',
  keywords: ['loop', 'while', 'for', 'repeat', 'iteration', 'counter', 'sentinel', 'accumulator'],
  invariants: [
    ['bounds', 'The loop body runs once for each value from the first to the last included value, and for no others.', 'Two choices decide the count: where the counter starts and whether the end value is included. Many range commands stop just before their end value.'],
    ['accumulator', 'Before each iteration, the accumulator holds the result for every value already processed.', 'That includes the time before the first iteration, when nothing has been processed. The starting value has to be the result for no values at all.'],
    ['reset', 'A run counter describes only the run that is still in progress.', 'When a run ends, the counter goes back to its starting value. The best run seen so far is a separate variable and is updated as the run grows.'],
  ],
}, [
  {
    title: 'Count up', prompt: 'Read n and print the integers from 1 through n, one per line. If n is less than 1, print nothing.',
    in: 'One integer n.', out: 'n lines with the integers from 1 through n.', fields: { n: 'int' },
    ex: [[L('3'), '1\n2\n3']],
    tests: [['one value', L('1'), '1'], ['n is zero', L('0'), ''], ['a longer range', L('6'), '1\n2\n3\n4\n5\n6'], ['a negative n', L('-2'), '']],
    ref: py`
      n = int(input())
      for i in range(1, n + 1):
          print(i)
    `,
    bugs: [
      ['stops-early', 'bounds', 'The loop may stop just before n.', 'Check whether the end of your range is included. Try n equal to 1 by hand.', py`
        n = int(input())
        for i in range(1, n):
            print(i)
      `],
      ['starts-zero', 'bounds', 'The counter may start at 0.', 'Look at the value your counter has the first time the body runs.', py`
        n = int(input())
        for i in range(n):
            print(i)
      `],
    ],
    hints: ['What is the counter before the first iteration, and what is it in the last one?', 'A loop range has a start and an end. Some range commands leave out the end value, so the last value printed is one less than the end you wrote.', 'Trace n = 1. Write the first value, the check that ends the loop, and how many lines are printed. Then adjust one end of the range.'],
  },
  {
    title: 'Sum of evens', prompt: 'Read n and use a loop to print the sum of the even integers from 1 through n. If there are none, print 0.',
    in: 'One integer n.', out: 'The sum.', fields: { n: 'int' },
    ex: [[L('6'), '12', '2 + 4 + 6 = 12'], [L('5'), '6']],
    tests: [['nothing to add', L('1'), '0'], ['the smallest even value', L('2'), '2'], ['a larger even n', L('100'), '2550'], ['n is zero', L('0'), '0']],
    ref: py`
      n = int(input())
      total = 0
      for i in range(1, n + 1):
          if i % 2 == 0:
              total += i
      print(total)
    `,
    bugs: [
      ['excludes-n', 'bounds', 'The last value, n, may be left out when it is even.', 'Compare an even n with the odd n just below it. Should the two sums match?', py`
        n = int(input())
        total = 0
        for i in range(1, n):
            if i % 2 == 0:
                total += i
        print(total)
      `],
      ['overwrites', 'accumulator', 'The total may be replaced on each pass instead of increased.', 'Look at the line that changes the total. Does the new value depend on the old one?', py`
        n = int(input())
        total = 0
        for i in range(1, n + 1):
            if i % 2 == 0:
                total = i
        print(total)
      `],
      ['odds', 'accumulator', 'The condition may be choosing the odd values.', 'Test your condition on 1 and on 2 by hand.', py`
        n = int(input())
        total = 0
        for i in range(1, n + 1):
            if i % 2 == 1:
                total += i
        print(total)
      `],
    ],
    hints: ['What should the total be before the loop has added anything?', 'The total stands for the sum of the even values already visited. Each pass either leaves it alone or adds one more value to it.', 'Make a table with the counter, whether it is even, and the total. Fill it in for n = 6 and find the first row that does not match your program.'],
    rules: ['Use a loop'],
  },
  {
    title: 'Longest positive run', prompt: 'Read integers, one per line, until the value -1. Print the length of the longest run of consecutive positive values before the -1. Zero and other negative values end a run.',
    in: 'One integer per line, ending with -1.', out: 'The length of the longest run, or 0.', fields: { rows: 'lines' },
    ex: [[L('4', '2', '0', '5', '-1'), '2']],
    tests: [['only the sentinel', L('-1'), '0'], ['the longest run is last', L('1', '0', '3', '4', '5', '-1'), '3'], ['a negative value splits a run', L('1', '2', '-7', '3', '-1'), '2'], ['no positive values', L('0', '-4', '0', '-1'), '0'], ['values after the sentinel', L('1', '-1', '2', '3', '4'), '1']],
    ref: py`
      import sys

      best = run = 0
      for row in sys.stdin.read().splitlines():
          value = int(row)
          if value == -1:
              break
          run = run + 1 if value > 0 else 0
          best = max(best, run)
      print(best)
    `,
    bugs: [
      ['no-reset', 'reset', 'The program may be counting all positive values, not one unbroken run.', 'Decide what should happen to the current run when a zero appears.', py`
        import sys

        count = 0
        for row in sys.stdin.read().splitlines():
            value = int(row)
            if value == -1:
                break
            if value > 0:
                count += 1
        print(count)
      `],
      ['last-run-lost', 'reset', 'A run that reaches the sentinel may never be compared with the best run.', 'Check when the best value is updated. Is it updated if no zero follows the run?', py`
        import sys

        best = run = 0
        for row in sys.stdin.read().splitlines():
            value = int(row)
            if value == -1:
                break
            if value > 0:
                run += 1
            else:
                best = max(best, run)
                run = 0
        print(best)
      `],
    ],
    hints: ['What does your run counter mean right after a zero is read?', 'Two ideas need two variables. One describes the run in progress and goes back to 0 when it is broken. The other remembers the best length so far.', 'Trace 1, 0, 3, 4, 5, -1 with both variables. Check the best value at the moment the loop stops.'],
  },
  {
    title: 'Longest increasing run', prompt: `Read integers, one per line, until a line that says END. In one pass, find the longest contiguous run in which every value is strictly greater than the one before it.
Print its length, a space, then the zero-based position where it starts. If several runs tie, choose the first. If there are no integers, print 0 -1.`,
    in: 'One integer per line, ending with END.', out: 'The length and the start position.', fields: { rows: 'lines' },
    ex: [[L('5', '1', '2', '3', '2', 'END'), '3 1']],
    tests: [['no integers', L('END'), '0 -1'], ['one integer', L('9', 'END'), '1 0'], ['a tie keeps the first run', L('1', '2', '0', '5', 'END'), '2 0'], ['equal neighbors break a run', L('3', '3', '4', '4', 'END'), '2 1'], ['the best run is last', L('9', '1', '2', '3', '4', 'END'), '4 1'], ['always decreasing', L('3', '2', '1', 'END'), '1 0']],
    ref: py`
      import sys

      best, best_start = 0, -1
      run = start = 0
      previous = None
      for i, row in enumerate(sys.stdin.read().splitlines()):
          if row.strip() == "END":
              break
          value = int(row)
          if previous is not None and value > previous:
              run += 1
          else:
              run, start = 1, i
          if run > best:
              best, best_start = run, start
          previous = value
      print(best, best_start)
    `,
    bugs: [
      ['last-tie', 'reset', 'A later run of the same length may be replacing the first one.', 'Look at the comparison that updates the best run. What does it do when the lengths are equal?', py`
        import sys

        best, best_start = 0, -1
        run = start = 0
        previous = None
        for i, row in enumerate(sys.stdin.read().splitlines()):
            if row.strip() == "END":
                break
            value = int(row)
            if previous is not None and value > previous:
                run += 1
            else:
                run, start = 1, i
            if run >= best:
                best, best_start = run, start
            previous = value
        print(best, best_start)
      `],
      ['not-strict', 'reset', 'Equal neighbors may be continuing the run.', 'Read the word strictly again, then test two equal values.', py`
        import sys

        best, best_start = 0, -1
        run = start = 0
        previous = None
        for i, row in enumerate(sys.stdin.read().splitlines()):
            if row.strip() == "END":
                break
            value = int(row)
            if previous is not None and value >= previous:
                run += 1
            else:
                run, start = 1, i
            if run > best:
                best, best_start = run, start
            previous = value
        print(best, best_start)
      `],
      ['reset-zero', 'reset', 'A new run may be starting with a length of 0, before its first value is counted.', 'When a value breaks a run, it also begins the next one. How long is that new run already?', py`
        import sys

        best, best_start = 0, -1
        run = start = 0
        previous = None
        for i, row in enumerate(sys.stdin.read().splitlines()):
            if row.strip() == "END":
                break
            value = int(row)
            if previous is not None and value > previous:
                run += 1
            else:
                run, start = 0, i
            if run > best:
                best, best_start = run, start
            previous = value
        print(best, best_start)
      `],
    ],
    hints: ['When a value does not continue the run, how long is the run that starts there?', 'After each value, the current run ends exactly at that value. The best run changes only when the current one is strictly longer, which also keeps the first of any tie.', 'Trace 1, 2, 0, 5 with the run length, its start and the best pair. Check the row where the second run reaches length 2.'],
    rules: ['Read the values in one pass'],
  },
]);
