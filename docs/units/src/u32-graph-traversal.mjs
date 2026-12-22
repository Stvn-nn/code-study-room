import { py, unit } from '../../../scripts/units/author.mjs';

const EDGE = 'The vertices are 0 through n - 1. Each edge line has two different vertices, and no edge repeats.';
export default unit({
  id: 'u32', slug: 'graph-traversal', course: 'Algorithms', title: 'Graph traversal',
  concept: 'A traversal marks each vertex when it is discovered, so nothing is visited twice.',
  keywords: ['bfs', 'dfs', 'breadth-first', 'depth-first', 'traversal', 'connected', 'component', 'topological', 'visited'],
  invariants: [
    ['mark', 'A vertex is marked at the moment it is discovered, before it waits in the queue.', 'Marking only when it leaves the queue lets the same vertex be added several times.'],
    ['layers', 'The queue holds vertices in order of their distance from the start.', 'Everything one step away is handled before anything two steps away.'],
    ['restart', 'One traversal reaches exactly one connected component.', 'If an unmarked vertex remains, it belongs to another component. Isolated vertices are components too.'],
    ['ready', 'A vertex can be output when every edge into it comes from a vertex that is already output.', 'If no vertex is ready and some remain, they depend on each other in a cycle.'],
  ],
}, [
  { title: 'Direct neighbors', prompt: `Read n and a vertex v, then the edges of an undirected graph. Print the neighbors of v in increasing order, or NONE. ${EDGE}`, in: 'Line 1 has n and v. Each later line is an edge.', out: 'The neighbors separated by spaces, or NONE.', fields: { ask: 'ints', edges: 'rows' },
    ex: [['4 1\n1 3\n0 1\n2 3\n', '0 3']], tests: [['no neighbors', '3 2\n0 1\n', 'NONE'], ['no edges', '1 0\n', 'NONE'], ['numeric order', '12 0\n0 10\n9 0\n0 2\n', '2 9 10'], ['v is second in every edge', '3 2\n0 2\n1 2\n', '0 1']],
    ref: py`
import sys

n, v = [int(x) for x in input().split()]
near = []
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    if a == v:
        near.append(b)
    elif b == v:
        near.append(a)
print(*sorted(near) or ["NONE"])
`,
    bugs: [['one-way', 'mark', 'Only edges that list v first may be used.', 'Does the edge 0 1 make 0 a neighbor of 1?', ['    elif b == v:\n        near.append(a)\n', '']], ['unsorted', 'layers', 'Neighbors may be printed in input order.', 'Compare your output with the example.', ['sorted(near) or', 'near or']]],
    hints: ['In the edge 0 1, which vertex is a neighbor of 1?', 'In an undirected graph, v can be at either end of an edge. The neighbor is the other end.', 'Go through the example edges and write what each one adds for v = 1.'] },
  { title: 'Breadth-first order', prompt: `Read n and a start vertex, then the edges of an undirected graph. Print the vertices in breadth-first order from the start. When a vertex is visited, its undiscovered neighbors join the queue in increasing order. ${EDGE}`, in: 'Line 1 has n and the start. Each later line is an edge.', out: 'The reached vertices in order.', fields: { ask: 'ints', edges: 'rows' },
    ex: [['5 0\n0 2\n0 1\n1 3\n2 3\n', '0 1 2 3', 'Vertex 4 cannot be reached.']], tests: [['no edges', '2 1\n', '1'], ['a cycle', '4 0\n0 1\n1 2\n2 3\n3 0\n', '0 1 3 2'], ['start in the middle', '5 2\n2 1\n2 3\n1 0\n3 4\n', '2 1 3 0 4'], ['depth differs from breadth', '6 0\n0 1\n0 2\n1 5\n2 3\n5 4\n', '0 1 2 5 3 4']],
    ref: py`
import sys
from collections import deque

n, start = [int(x) for x in input().split()]
near = [[] for _ in range(n)]
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    near[a].append(b)
    near[b].append(a)
seen = {start}
queue = deque([start])
order = []
while queue:
    v = queue.popleft()
    order.append(v)
    for w in sorted(near[v]):
        if w not in seen:
            seen.add(w)
            queue.append(w)
print(*order)
`,
    bugs: [['late-mark', 'mark', 'A vertex may join the queue twice before it is marked.', 'When two vertices share a neighbor, who marks it first?', ['    order.append(v)\n', '    order.append(v)\n    seen.add(v)\n', '            seen.add(w)\n', '']], ['stack', 'layers', 'The newest vertex may be handled first.', 'Which vertex should leave the queue: the oldest or the newest?', ['queue.popleft()', 'queue.pop()']], ['unsorted', 'layers', 'Neighbors may be added in input order.', 'Which neighbor of 0 should be visited first?', ['sorted(near[v])', 'near[v]']]],
    hints: ['Vertex 3 can be reached from 1 and from 2. How many times should it join the queue?', 'Take the oldest vertex from the queue. Mark each new neighbor right away, then add it to the end.', 'Trace the example and write the queue and the marked vertices after each step.'] },
  { title: 'Connected components', prompt: `Read an undirected graph and print how many connected components it has. A vertex without edges is a component. ${EDGE}`, in: 'Line 1 is n. Each later line is an edge.', out: 'The number of components.', fields: { n: 'int', edges: 'rows' },
    ex: [['5\n0 1\n3 4\n', '3']], tests: [['no edges', '4\n', '4'], ['no vertices', '0\n', '0'], ['a cycle', '3\n0 1\n1 2\n2 0\n', '1'], ['a long chain', '5\n4 3\n3 2\n2 1\n1 0\n', '1'], ['a cycle and a single vertex', '5\n0 1\n1 2\n2 0\n3 0\n', '2']],
    ref: py`
import sys

n = int(input())
near = [[] for _ in range(n)]
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    near[a].append(b)
    near[b].append(a)
seen = set()
groups = 0
for v in range(n):
    if v in seen:
        continue
    groups += 1
    seen.add(v)
    pile = [v]
    while pile:
        for w in near[pile.pop()]:
            if w not in seen:
                seen.add(w)
                pile.append(w)
print(groups)
`,
    bugs: [['skips-isolated', 'restart', 'Vertices without edges may not be counted.', 'Is a vertex on its own a component?', ['    if v in seen:', '    if v in seen or not near[v]:']], ['minus-edges', 'restart', 'The number of edges may be subtracted from the number of vertices.', 'What happens to that formula when there is a cycle?', ['print(groups)', 'print(n - sum(len(x) for x in near) // 2)']], ['one-step', 'mark', 'Only direct neighbors may be marked.', 'After marking a neighbor, are its own neighbors followed too?', ['                pile.append(w)\n', '']]],
    hints: ['After a traversal from vertex 0, what does an unmarked vertex tell you?', 'Go through all vertices. Each time you meet an unmarked one, count a component and mark everything that can be reached from it.', 'Trace the example. Write the marked vertices each time the count goes up.'] },
  { title: 'Topological order', prompt: `Read a directed graph. Print an order of all vertices in which every edge goes from an earlier vertex to a later one. Whenever several vertices could be next, choose the smallest. If no such order exists, print CYCLE. ${EDGE} An edge a b goes from a to b.`, in: 'Line 1 is n, at least 1. Each later line is a directed edge.', out: 'The vertices in order, or CYCLE.', fields: { n: 'int', edges: 'rows' },
    ex: [['4\n3 1\n1 0\n', '2 3 1 0']], tests: [['no edges', '3\n', '0 1 2'], ['a cycle of two', '2\n0 1\n1 0\n', 'CYCLE'], ['a cycle in one part', '4\n0 1\n2 3\n3 2\n', 'CYCLE'], ['a newly ready small vertex', '4\n2 0\n2 3\n1 3\n', '1 2 0 3'], ['one of two earlier vertices is late', '4\n0 1\n3 1\n', '0 2 3 1'], ['two paths to one vertex', '4\n0 1\n0 2\n1 3\n2 3\n', '0 1 2 3'], ['the smallest first, not by layer', '5\n1 0\n4 2\n', '1 0 3 4 2']],
    ref: py`
import heapq
import sys

n = int(input())
out = [[] for _ in range(n)]
waiting = [0] * n
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    out[a].append(b)
    waiting[b] += 1
ready = [v for v in range(n) if waiting[v] == 0]
order = []
while ready:
    v = heapq.heappop(ready)
    order.append(v)
    for w in sorted(out[v]):
        waiting[w] -= 1
        if waiting[w] == 0:
            heapq.heappush(ready, w)
print(*order) if len(order) == n else print("CYCLE")
`,
    bugs: [['queue-order', 'ready', 'Ready vertices may be used in the order they became ready.', 'When a small vertex becomes ready late, should it wait behind larger ones?', ['heapq.heappop(ready)', 'ready.pop(0)', 'heapq.heappush(ready, w)', 'ready.append(w)']], ['too-soon', 'ready', 'A vertex may be output after only one of its earlier vertices.', 'How many edges into the vertex are still waiting?', ['        if waiting[w] == 0:', '        if w not in order and w not in ready:']], ['partial', 'ready', 'Part of an order may be printed when there is a cycle.', 'How can you tell at the end that some vertices were never ready?', ['print(*order) if len(order) == n else print("CYCLE")', 'print(*order)']]],
    hints: ['Which vertices can be printed first?', 'Count the edges into each vertex. A count of zero means ready. Printing a vertex lowers the count of each vertex it points to.', 'Trace the example. After each output, write the counts and the list of ready vertices.'] },
]);
