import { py, unit } from '../../../scripts/units/author.mjs';

const EDGE = 'The first line has the number of vertices n. The vertices are 0 through n - 1. Each later line is an edge with two different vertices.';
export default unit({
  id: 'u22', slug: 'graph-representations', course: 'Data Structures', title: 'Graph representations',
  concept: 'A graph can be stored as neighbor lists or as a table, and an undirected edge belongs to both of its ends.',
  keywords: ['graph', 'vertex', 'edge', 'adjacency', 'neighbor', 'degree', 'directed', 'undirected', 'matrix'],
  invariants: [
    ['both', 'An undirected edge appears at both ends, and a directed edge only at its start.', 'Adding up all degrees in an undirected graph gives twice the number of edges, because each edge is counted at two vertices.'],
    ['isolated', 'Every vertex has an entry, even when it has no edges.', 'Vertices come from n, not from the edge list. A vertex that appears in no edge still exists.'],
    ['simple', 'In a simple graph, each pair of different vertices is connected or not, never twice.', 'Adding an edge again changes nothing, and removing it once removes it completely.'],
  ],
}, [
  { title: 'Degrees', prompt: `Read an undirected graph and print the degree of each vertex, from 0 through n - 1. ${EDGE}`, in: 'n, then one edge per line.', out: 'The degrees separated by spaces.', fields: { n: 'int', edges: 'rows' },
    ex: [['3\n0 1\n1 2\n', '1 2 1']], tests: [['no edges', '3\n', '0 0 0'], ['an isolated vertex', '4\n0 1\n', '1 1 0 0'], ['every pair connected', '3\n0 1\n1 2\n0 2\n', '2 2 2'], ['one vertex', '1\n', '0']],
    ref: py`
import sys

n = int(input())
degree = [0] * n
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    degree[a] += 1
    degree[b] += 1
print(*degree)
`,
    bugs: [['one-end', 'both', 'Each edge may be counted at only one of its ends.', 'Add up your degrees. The sum should be twice the number of edges.', ['    degree[b] += 1\n', '']], ['drops-isolated', 'isolated', 'Vertices without edges may be missing from the output.', 'How many numbers should be printed for n vertices?', ['print(*degree)', 'print(*[d for d in degree if d])']]],
    hints: ['Which vertices does the edge 0 1 affect?', 'Every edge adds one to both of its ends. All n vertices start at 0, so isolated ones are already right.', 'Compare the sum of your output with twice the number of edges.'] },
  { title: 'Adjacency lists', prompt: `Read a directed graph. For each vertex in order, print the vertex, a colon, and its outgoing neighbors in increasing order, each after a space. ${EDGE} An edge a b goes from a to b.`, in: 'n, then one directed edge per line, without repeats.', out: 'One line per vertex.', fields: { n: 'int', edges: 'rows' },
    ex: [['3\n0 2\n0 1\n2 0\n', '0: 1 2\n1:\n2: 0']], tests: [['no edges', '2\n', '0:\n1:'], ['edges in both directions', '2\n0 1\n1 0\n', '0: 1\n1: 0'], ['only incoming edges', '3\n0 2\n1 2\n', '0: 2\n1: 2\n2:'], ['neighbors above 9', '12\n0 10\n0 2\n0 9\n0 11\n', '0: 2 9 10 11\n1:\n2:\n3:\n4:\n5:\n6:\n7:\n8:\n9:\n10:\n11:']],
    ref: py`
import sys

n = int(input())
out = [[] for _ in range(n)]
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    out[a].append(b)
for v in range(n):
    print(" ".join([f"{v}:"] + [str(w) for w in sorted(out[v])]))
`,
    bugs: [['undirected', 'both', 'Each edge may be stored in both directions.', 'If there is an edge from 0 to 2, is there also one from 2 to 0?', ['    out[a].append(b)\n', '    out[a].append(b)\n    out[b].append(a)\n']], ['unsorted', 'simple', 'Neighbors may be printed in input order.', 'Compare the first line of the example with the input.', ['sorted(out[v])', 'out[v]']], ['text-sort', 'simple', 'Neighbors may be sorted as text, which puts 10 before 9.', 'Try a graph with more than ten vertices.', ['sorted(out[v])', 'sorted(out[v], key=str)']]],
    hints: ['Does the edge 0 2 add anything to the line for vertex 2?', 'Start with an empty list for every vertex. A directed edge adds its end to the list of its start, and nothing else.', 'Write the lists after each edge in the example, then sort each one.'] },
  { title: 'Adjacency matrix queries', prompt: 'Read n and m on one line, then m undirected edges, then vertex pairs to look up. Build an adjacency matrix. For each pair print yes if an edge connects the two vertices, otherwise no. Vertices are 0 through n - 1. There are no edges from a vertex to itself.', in: 'n and m, then m edges, then one pair per line.', out: 'yes or no per pair.', fields: { shape: 'ints', rows: 'rows' },
    ex: [['3 2\n0 1\n1 2\n1 0\n0 2\n', 'yes\nno']], tests: [['no pairs to look up', '2 1\n0 1\n', ''], ['no edges', '2 0\n0 1\n', 'no'], ['a vertex with itself', '2 1\n0 1\n1 1\n', 'no'], ['both directions', '4 1\n3 0\n0 3\n3 0\n', 'yes\nyes']],
    ref: py`
import sys

n, m = [int(x) for x in input().split()]
rows = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
table = [[False] * n for _ in range(n)]
for a, b in rows[:m]:
    table[a][b] = True
    table[b][a] = True
for a, b in rows[m:]:
    print("yes" if table[a][b] else "no")
`,
    bugs: [['one-direction', 'both', 'The table may be filled for only one direction.', 'After reading 0 1, look up 1 0.', ['    table[b][a] = True\n', '']], ['shared-rows', 'simple', 'All rows of the table may be the same list.', 'Change one cell, then print the whole table.', ['[[False] * n for _ in range(n)]', '[[False] * n] * n']]],
    hints: ['After storing the edge 0 1, what does the table say about 1 0?', 'An undirected edge fills two cells, one on each side of the diagonal. Each row must be its own list.', 'Draw the 3 by 3 table for the example and mark the cells after each edge.'] },
  { title: 'A changing graph', prompt: `Read n, then commands, one per line, for a simple undirected graph with vertices 0 through n - 1:
add A B, remove A B, common A B.
Ignore an add that repeats an edge or connects a vertex to itself, and a remove for an edge that is not there. common prints how many vertices are neighbors of both A and B.`, in: 'n, then one command per line.', out: 'One line per common command.', fields: { n: 'int', ops: 'lines' },
    ex: [['4\nadd 0 1\nadd 2 1\nadd 0 3\nadd 2 3\ncommon 0 2\n', '2']], tests: [['a repeated edge is removed once', '3\nadd 0 1\nadd 1 0\nadd 2 1\nremove 1 0\ncommon 0 2\n', '0'], ['an edge to itself', '3\nadd 0 0\nadd 0 1\ncommon 0 1\n', '0'], ['removing a missing edge', '3\nremove 0 1\nadd 0 1\nadd 1 2\ncommon 0 2\n', '1'], ['the same vertex twice', '3\nadd 0 1\nadd 0 2\ncommon 0 0\n', '2'], ['no edges', '2\ncommon 0 1\n', '0']],
    ref: py`
import sys

n = int(input())
near = [set() for _ in range(n)]
for op in sys.stdin.read().splitlines():
    name, a, b = op.split()
    a, b = int(a), int(b)
    if name == "common":
        print(len(near[a] & near[b]))
    elif a == b:
        continue
    elif name == "add":
        near[a].add(b)
        near[b].add(a)
    else:
        near[a].discard(b)
        near[b].discard(a)
`,
    bugs: [['half-removed', 'both', 'An edge may be removed from only one of its ends.', 'After a remove, check the neighbors of both vertices.', ['        near[b].discard(a)\n', '']], ['either', 'simple', 'Vertices next to either one may be counted, not only those next to both.', 'Which vertices are neighbors of 0 and also of 2?', ['near[a] & near[b]', 'near[a] | near[b]']], ['self-edge', 'simple', 'A vertex may be stored as its own neighbor.', 'What should add 0 0 change?', ['a == b', 'a != a']]],
    hints: ['Which two sets change when an edge is added or removed?', 'Store each neighborhood as a set. Repeats then disappear on their own, and the common neighbors are the overlap of two sets.', 'Write the neighbor sets after each command, then compare the two sets named by common.'] },
]);
