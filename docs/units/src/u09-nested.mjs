import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u9', slug: 'nested-collections', course: 'Programming Fundamentals', title: 'Nested collections',
  concept: 'A matrix is a list of rows, so the first index chooses the row and the second chooses the column.',
  keywords: ['matrix', 'grid', 'nested', 'two-dimensional', '2d', 'row', 'column', 'transpose', 'diagonal', 'spiral'],
  invariants: [
    ['bounds', 'Row positions are limited by the number of rows, and column positions by the length of a row.', 'The two limits are equal only in a square matrix. A test with different numbers of rows and columns shows a mix-up.'],
    ['fresh', 'A total that belongs to one row starts again for the next row.', 'Where the starting value is set decides what the total covers: once per matrix or once per row.'],
    ['edges', 'Each side of the unvisited area moves inward once it has been walked.', 'After two sides are removed, the area may be empty. Check that again before walking the other two.'],
  ],
}, [
  { title: 'Row sums', prompt: 'Read a rectangular matrix and print the sum of each row on its own line.', in: 'One row of integers per line.', out: 'One sum per line.', fields: { grid: 'rows' },
    ex: [['1 2 3\n4 5 6\n', '6\n15']], tests: [['one row', '7 8\n', '15'], ['one column', '1\n2\n3\n', '1\n2\n3'], ['negative values', '-1 1\n-2 -3\n', '0\n-5']],
    ref: py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
for row in grid:
    total = 0
    for v in row:
        total += v
    print(total)
`,
    bugs: [['running', 'fresh', 'The total may be carried from one row into the next.', 'Find the line that sets the total to 0. How often does it run?', ['for row in grid:\n    total = 0\n', 'total = 0\nfor row in grid:\n']], ['columns', 'bounds', 'The program may be adding columns instead of rows.', 'Which index stays the same while you add one row?', ['for row in grid:', 'for row in zip(*grid):']]],
    hints: ['What is the total just before the second row begins?', 'Each row has its own total. It starts at zero when the row starts and is printed when the row ends.', 'Trace a matrix with two short rows and write the total at the start of each row.'] },
  { title: 'Transpose', prompt: 'Read a nonempty rectangular matrix and print its transpose, where rows become columns.', in: 'One row of integers per line.', out: 'The transposed matrix, one row per line, values separated by spaces.', fields: { grid: 'rows' },
    ex: [['1 2 3\n4 5 6\n', '1 4\n2 5\n3 6']], tests: [['one row', '1 2 3\n', '1\n2\n3'], ['one column', '1\n2\n', '1 2'], ['a square matrix', '1 2\n3 4\n', '1 3\n2 4'], ['one value', '5\n', '5']],
    ref: py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
for c in range(len(grid[0])):
    print(*[grid[r][c] for r in range(len(grid))])
`,
    bugs: [['square-only', 'bounds', 'The number of rows may be used as the number of columns.', 'Try a matrix with more columns than rows.', ['range(len(grid[0]))', 'range(len(grid))']], ['unchanged', 'bounds', 'The row and column positions may not be exchanged.', 'For output row 0, which index changes as you move along it?', py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
for r in range(len(grid)):
    print(*[grid[r][c] for c in range(len(grid[0]))])
`]],
    hints: ['How many rows does the output have, compared with the input?', 'Output row c is made of the value at column c from every input row. The outer loop runs over columns.', 'For a 2 by 3 matrix, list the input position used for each output position.'] },
  { title: 'Both diagonals', prompt: 'Read a square matrix. Print the sum of the main diagonal, a space, then the sum of the other diagonal. In an odd-sized matrix, the center value belongs to both.', in: 'One row of integers per line.', out: 'Two sums separated by a space.', fields: { grid: 'rows' },
    ex: [['1 2 3\n4 5 6\n7 8 10\n', '16 15']], tests: [['one value', '4\n', '4 4'], ['an even size', '1 2\n3 4\n', '5 5'], ['different diagonals', '1 0\n9 1\n', '2 9'], ['a 4 by 4 matrix', '1 0 0 2\n0 1 2 0\n0 2 1 0\n2 0 0 1\n', '4 8']],
    ref: py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
n = len(grid)
print(sum(grid[i][i] for i in range(n)), sum(grid[i][n - 1 - i] for i in range(n)))
`,
    bugs: [['same-diagonal', 'bounds', 'Both sums may follow the same diagonal.', 'As the row goes down by one, what should the column of the other diagonal do?', ['grid[i][n - 1 - i]', 'grid[n - 1 - i][n - 1 - i]']], ['center-once', 'fresh', 'The center may be left out of the second sum.', 'Read what the exercise says about the center value.', ['sum(grid[i][n - 1 - i] for i in range(n))', 'sum(grid[i][n - 1 - i] for i in range(n) if i != n - 1 - i)']]],
    hints: ['In row 0, which column is on the second diagonal?', 'On the main diagonal, row and column are equal. On the other one, they always add up to n - 1.', 'List the positions of both diagonals for a 3 by 3 matrix and compare them with your formula.'] },
  { title: 'Spiral order', prompt: 'Read a rectangular matrix. Starting at the top left, visit every value once in a clockwise spiral moving inward. Print the values on one line.', in: 'One row of integers per line, possibly none.', out: 'The values in spiral order.', fields: { grid: 'rows' },
    ex: [['1 2 3\n4 5 6\n7 8 9\n', '1 2 3 6 9 8 7 4 5']], tests: [['one row', '1 2 3\n', '1 2 3'], ['one column', '1\n2\n3\n', '1 2 3'], ['wider than tall', '1 2 3 4\n5 6 7 8\n9 10 11 12\n', '1 2 3 4 8 12 11 10 9 5 6 7'], ['taller than wide', '1 2\n3 4\n5 6\n', '1 2 4 6 5 3'], ['one value', '8\n', '8']],
    ref: py`
import sys

grid = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
out = []
top, bottom = 0, len(grid) - 1
left, right = 0, len(grid[0]) - 1 if grid else -1
while top <= bottom and left <= right:
    out += [grid[top][c] for c in range(left, right + 1)]
    top += 1
    out += [grid[r][right] for r in range(top, bottom + 1)]
    right -= 1
    if top <= bottom:
        out += [grid[bottom][c] for c in range(right, left - 1, -1)]
        bottom -= 1
    if left <= right:
        out += [grid[r][left] for r in range(bottom, top - 1, -1)]
        left += 1
print(*out)
`,
    bugs: [['repeats-row', 'edges', 'A single remaining row may be walked twice.', 'After the top row and right column are removed, is there still a bottom row?', ['    if top <= bottom:', '    if True:']], ['repeats-column', 'edges', 'A single remaining column may be walked twice.', 'Check whether a left column still exists after the right one was removed.', ['    if left <= right:', '    if True:']]],
    hints: ['After walking the top row, is there still a bottom row to walk?', 'Four edges mark the unvisited area. Each walk moves one edge inward, and the area can become empty halfway around.', 'Trace a single row of three values. Write the four edges after each side.'] },
]);
