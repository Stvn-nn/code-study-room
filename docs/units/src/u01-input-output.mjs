import { L, py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u1', slug: 'input-output', course: 'Programming Fundamentals', title: 'Input and output',
  concept: 'A program reads text in a fixed order and prints text in an exact format.',
  keywords: ['input', 'print', 'read', 'output', 'format', 'separator'],
  invariants: [
    ['order', 'Each read takes the next unread piece of input, in the order it was given.', 'Reading does not search for a value by name. If two reads happen in the opposite order, each variable holds the other value.'],
    ['format', 'Printed text must match the requested characters, including spaces, commas and line breaks.', 'A separator is part of the output. The computer does not add or remove one because it looks right to a person.'],
    ['convert', 'Input arrives as text until the program converts it.', 'Text and numbers behave differently. Adding two pieces of text joins them, while adding two numbers gives a total.'],
  ],
}, [
  {
    title: 'Greet by name', prompt: 'Read one name and print Hello, then a space, then the name.',
    in: 'One line with a name.', out: 'Hello followed by one space and the name.', fields: { name: 'line' },
    ex: [[L('Ada'), 'Hello Ada']],
    tests: [['a name with a space', L('Mary Ann'), 'Hello Mary Ann'], ['a one-letter name', L('Q'), 'Hello Q'], ['a lowercase name', L('sam'), 'Hello sam']],
    ref: py`
      name = input()
      print("Hello " + name)
    `,
    bugs: [
      ['joined', 'format', 'The greeting and the name may be joined without anything between them.', 'Look at the piece of text just before the name. Which character should it end with?', py`
        name = input()
        print("Hello" + name)
      `],
      ['first-word', 'order', 'The program may be keeping only the first word of the line.', 'Check how the line is stored. A name can contain a space.', py`
        name = input().split()[0]
        print("Hello " + name)
      `],
    ],
    hints: ['Which exact characters appear between Hello and the name?', 'Printing joins pieces of text exactly as they are. Nothing is inserted unless you include it or your print command adds it.', 'Compare your output with the example one character at a time, then adjust the text that comes before the name.'],
  },
  {
    title: 'Last name first', prompt: 'Read a first name and a last name, each on its own line. Print the last name, a comma, a space, then the first name.',
    in: 'Line 1 is the first name. Line 2 is the last name.', out: 'One line in the form Last, First.', fields: { first: 'line', last: 'line' },
    ex: [[L('Grace', 'Hopper'), 'Hopper, Grace']],
    tests: [['a two-word last name', L('Ludwig', 'van Beethoven'), 'van Beethoven, Ludwig'], ['short names', L('A', 'B'), 'B, A'], ['matching names', L('James', 'James'), 'James, James']],
    ref: py`
      first = input()
      last = input()
      print(last + ", " + first)
    `,
    bugs: [
      ['order', 'order', 'The first line may be treated as the last name.', 'Write down what each variable holds after the first read, then check the order you print them.', py`
        last = input()
        first = input()
        print(last + ", " + first)
      `],
      ['no-space', 'format', 'The comma may be printed without the space that follows it.', 'Check the text between the two names. It has two characters.', py`
        first = input()
        last = input()
        print(last + "," + first)
      `],
    ],
    hints: ['After the first read, which name is stored?', 'Reads happen in input order. Printing can happen in any order you choose, so the two orders do not need to match.', 'Trace the example. Label each variable with its value, then check the order and separator in your print line.'],
  },
  {
    title: 'Name and total', prompt: 'Read a name, then three whole-number scores on one line. Print the name, a space, then the sum of the scores.',
    in: 'Line 1 is a name. Line 2 has three integers separated by spaces.', out: 'The name, one space and the sum.', fields: { name: 'line', scores: 'ints' },
    ex: [[L('Lin', '70 80 90'), 'Lin 240']],
    tests: [['a negative score', L('Ana', '-5 10 20'), 'Ana 25'], ['all zeros', L('Bo', '0 0 0'), 'Bo 0'], ['large scores', L('Kai Lee', '1000 2000 3000'), 'Kai Lee 6000']],
    ref: py`
      name = input()
      scores = [int(x) for x in input().split()]
      print(name, sum(scores))
    `,
    bugs: [
      ['text-sum', 'convert', 'The scores may still be text, so adding them joins the digits.', 'Find where each score is read and check when it becomes a number.', py`
        name = input()
        a, b, c = input().split()
        print(name, a + b + c)
      `],
      ['two-scores', 'order', 'One of the three scores may not be included in the total.', 'Count how many values your addition uses and compare with the input line.', py`
        name = input()
        scores = [int(x) for x in input().split()]
        print(name, scores[0] + scores[1])
      `],
    ],
    hints: ['Are the scores numbers or text when you add them?', 'Input is text first. Convert each score before doing arithmetic, or the program joins characters instead of adding.', 'Print each score and the running total for the example. The step where the total stops matching shows where to look.'],
  },
  {
    title: 'Clean a score list', prompt: `Read lines until a line that says END. A valid line is a name, one comma, then a whole-number score. The name must not be empty. Spaces around the name or score are allowed and removed.
For each valid line print the name, then space, equals sign, space, then the score. After the last line print Rejected: followed by a space and how many lines were not valid.`,
    in: 'Any number of lines, then END.', out: 'One line per valid pair, in input order, then the rejected count.', fields: { rows: 'lines' },
    ex: [[L('Ada,90', 'Bob,', 'Cy, 7', 'END'), L('Ada = 90', 'Cy = 7', 'Rejected: 1').trimEnd(), 'The second line has no score.']],
    tests: [
      ['no lines before END', L('END'), 'Rejected: 0'],
      ['a score with a decimal point', L('Ada,9.5', 'Bo,3', 'END'), 'Bo = 3\nRejected: 1'],
      ['two commas and an empty name', L('A,1,2', ',5', 'D,-4', 'END'), 'D = -4\nRejected: 2'],
      ['lines after END are ignored', L('A,1', 'END', 'B,2'), 'A = 1\nRejected: 0'],
      ['every line rejected', L('hello', 'x,y', 'END'), 'Rejected: 2'],
    ],
    ref: py`
      import re
      import sys

      rejected = 0
      for row in sys.stdin.read().splitlines():
          if row.strip() == "END":
              break
          parts = [p.strip() for p in row.split(",")]
          if len(parts) == 2 and parts[0] and re.fullmatch(r"[+-]?[0-9]+", parts[1]):
              print(parts[0], "=", int(parts[1]))
          else:
              rejected += 1
      print("Rejected:", rejected)
    `,
    bugs: [
      ['counts-end', 'order', 'The END line may be counted as a rejected line.', 'Decide whether you check for END before or after you check that a line is valid.', py`
        import re
        import sys

        rejected = 0
        for row in sys.stdin.read().splitlines():
            parts = [p.strip() for p in row.split(",")]
            if len(parts) == 2 and parts[0] and re.fullmatch(r"[+-]?[0-9]+", parts[1]):
                print(parts[0], "=", int(parts[1]))
            else:
                rejected += 1
            if row.strip() == "END":
                break
        print("Rejected:", rejected)
      `],
      ['decimal', 'convert', 'A decimal score may be accepted and shortened to a whole number.', 'Check which texts your conversion accepts, not only what it returns.', py`
        import sys

        rejected = 0
        for row in sys.stdin.read().splitlines():
            if row.strip() == "END":
                break
            parts = [p.strip() for p in row.split(",")]
            try:
                if len(parts) != 2 or not parts[0]:
                    raise ValueError
                print(parts[0], "=", int(float(parts[1])))
            except ValueError:
                rejected += 1
        print("Rejected:", rejected)
      `],
    ],
    hints: ['What should happen to a line with two commas, and to END itself?', 'Checking and converting are separate steps. Decide that a line is valid first, then convert and print it. The stop marker is neither valid nor rejected.', 'List the checks in the order your program performs them. Run the example through the list and note which check handles each line.'],
  },
]);
