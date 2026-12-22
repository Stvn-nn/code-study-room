import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u33', slug: 'shortest-paths', course: 'Algorithms', title: 'Shortest paths',
  concept: 'A stored distance is always the length of some real path, and it only gets smaller.',
  keywords: ['shortest path', 'dijkstra', 'bellman-ford', 'weight', 'distance', 'hops', 'relax', 'negative cycle'],
  invariants: [
    ['edges', 'A path with k vertices uses k - 1 edges, and its length is the sum of those edge weights.', 'A path with one vertex has length 0. In a directed graph, the direction of each edge matters.'],
    ['nearest', 'With no negative weights, the nearest unfinished vertex already has its final distance.', 'Any other route to it would first pass through a vertex that is at least as far away.'],
    ['rounds', 'After k rounds over all edges, every shortest path with at most k edges has been found.', 'Without negative cycles, n - 1 rounds are enough. A distance that still improves afterward is affected by a negative cycle.'],
  ],
}, [
  { title: 'Length of a path', prompt: 'Read a path as a list of vertices, then the weighted directed edges of a graph as from, to, weight. Every step of the path is an edge. Print the total weight of the path.', in: 'Line 1 is the path, with at least one vertex. Each later line is an edge.', out: 'The total weight.', fields: { path: 'ints', edges: 'rows' },
    ex: [['0 2 1\n0 2 4\n2 1 3\n0 1 9\n', '7']], tests: [['a path with one vertex', '5\n5 6 2\n', '0'], ['directions have different weights', '1 0\n0 1 5\n1 0 8\n', '8'], ['an edge used twice', '0 1 0 1\n0 1 2\n1 0 3\n', '7'], ['a negative weight', '0 1 2\n0 1 5\n1 2 -2\n', '3']],
    ref: py`
import sys

path = [int(x) for x in input().split()]
weight = {}
for row in sys.stdin.read().splitlines():
    a, b, w = [int(x) for x in row.split()]
    weight[a, b] = w
print(sum(weight[a, b] for a, b in zip(path, path[1:])))
`,
    bugs: [['both-ways', 'edges', 'An edge may be used in either direction.', 'Is the weight from 1 to 0 the same as from 0 to 1?', ['    weight[a, b] = w\n', '    weight.setdefault((a, b), w)\n    weight.setdefault((b, a), w)\n']], ['all-edges', 'edges', 'The weights of all edges may be added.', 'Which edges does the path use?', ['print(sum(weight[a, b] for a, b in zip(path, path[1:])))', 'print(sum(weight.values()))']]],
    hints: ['How many edges does the path 0 2 1 use?', 'Take each vertex together with the next one. Look up that directed edge and add its weight.', 'List the pairs of neighbors in the path and write the weight of each.'] },
  { title: 'Fewest hops', prompt: 'Read n, a start s and a goal t, then the edges of an undirected graph. Print the smallest number of edges on a path from s to t, or -1 if there is no path.', in: 'Line 1 has n, s and t. Each later line is an edge.', out: 'The number of edges or -1.', fields: { ask: 'ints', edges: 'rows' },
    ex: [['4 0 3\n0 1\n1 2\n2 3\n0 2\n', '2']], tests: [['start equals goal', '2 1 1\n0 1\n', '0'], ['no path', '3 0 2\n0 1\n', '-1'], ['against the listed direction', '3 2 0\n0 1\n1 2\n', '2'], ['a long way and a short way', '6 0 5\n0 1\n1 2\n2 3\n3 5\n0 4\n4 5\n', '2']],
    ref: py`
import sys
from collections import deque

n, s, t = [int(x) for x in input().split()]
near = [[] for _ in range(n)]
for row in sys.stdin.read().splitlines():
    a, b = [int(x) for x in row.split()]
    near[a].append(b)
    near[b].append(a)
hops = {s: 0}
queue = deque([s])
while queue:
    v = queue.popleft()
    for w in near[v]:
        if w not in hops:
            hops[w] = hops[v] + 1
            queue.append(w)
print(hops.get(t, -1))
`,
    bugs: [['depth-first', 'nearest', 'The first path found may be reported, even if it is not the shortest.', 'Does your search finish everything one step away before going further?', ['queue.popleft()', 'queue.pop()', 'near[v]:\n        if', 'reversed(near[v]):\n        if']], ['counts-vertices', 'edges', 'Vertices may be counted instead of edges.', 'How many edges are needed when the start is the goal?', ['hops = {s: 0}', 'hops = {s: 1}']], ['one-way', 'edges', 'Edges may be followed only in the listed direction.', 'In an undirected graph, where can you go from 1 when the edge is 0 1?', ['    near[b].append(a)\n', '']]],
    hints: ['What is the distance from the start to itself?', 'A breadth-first search reaches vertices in order of distance. The first time a vertex is discovered, its number of hops is final.', 'Write the distance of each vertex in the example in the order they are discovered.'] },
  { title: 'Nonnegative weights', prompt: 'Read n and a source s, then directed edges with nonnegative weights as from, to, weight. Print the shortest distance from s to every vertex from 0 through n - 1, using INF for vertices that cannot be reached.', in: 'Line 1 has n and s. Each later line is an edge.', out: 'The distances separated by spaces.', fields: { ask: 'ints', edges: 'rows' },
    ex: [['4 0\n0 1 5\n0 2 1\n2 1 2\n', '0 3 1 INF']], tests: [['no edges', '2 1\n', 'INF 0'], ['two edges between the same vertices', '2 0\n0 1 9\n0 1 4\n', '0 4'], ['zero weights', '3 0\n0 1 0\n1 2 0\n', '0 0 0'], ['direction matters', '3 1\n0 1 2\n1 2 7\n', 'INF 0 7'], ['a longer path is better', '5 0\n0 4 20\n0 1 1\n1 2 1\n2 3 1\n3 4 1\n', '0 1 2 3 4'], ['improved more than once', '4 0\n0 1 10\n0 2 4\n0 3 1\n3 2 1\n2 1 1\n', '0 3 2 1']],
    ref: py`
import heapq
import sys

n, s = [int(x) for x in input().split()]
out = [[] for _ in range(n)]
for row in sys.stdin.read().splitlines():
    a, b, w = [int(x) for x in row.split()]
    out[a].append((b, w))
best = [None] * n
heap = [(0, s)]
while heap:
    d, v = heapq.heappop(heap)
    if best[v] is not None:
        continue
    best[v] = d
    for b, w in out[v]:
        if best[b] is None:
            heapq.heappush(heap, (d + w, b))
print(*["INF" if d is None else d for d in best])
`,
    bugs: [['first-found', 'nearest', 'The first distance found may be kept, even if a shorter path appears later.', 'When is it safe to say that a distance is final?', ['heapq.heappop(heap)', 'heap.pop(0)', 'heapq.heappush(heap, (d + w, b))', 'heap.append((d + w, b))']], ['edge-only', 'edges', 'The weight of the last edge may be used without the distance before it.', 'What does the path up to v add to the total?', ['(d + w, b)', '(w, b)']], ['undirected', 'edges', 'Edges may be followed in both directions.', 'Can you go from 1 to 0 when the edge is 0 1?', ['    out[a].append((b, w))\n', '    out[a].append((b, w))\n    out[b].append((a, w))\n']]],
    hints: ['Vertex 1 is first found with distance 5. Is that final?', 'Always finish the vertex with the smallest known distance. Then see whether going through it improves its neighbors.', 'Make a table with one column per vertex. Update it each time a vertex is finished, and mark that vertex.'] },
  { title: 'Negative edges', prompt: `Read n and a source s, then directed edges as from, to, weight, where weights can be negative. For each vertex from 0 through n - 1 print:
INF if it cannot be reached from s,
-INF if a path from s to it can pass through a negative cycle, so there is no smallest distance,
otherwise the shortest distance.`, in: 'Line 1 has n and s. Each later line is an edge.', out: 'One result per vertex, separated by spaces.', fields: { ask: 'ints', edges: 'rows' },
    ex: [['3 0\n0 1 4\n0 2 5\n2 1 -3\n', '0 2 5']], tests: [['a negative cycle and beyond', '5 0\n0 1 1\n1 2 -2\n2 1 1\n2 3 1\n', '0 -INF -INF -INF INF'], ['a cycle that cannot be reached', '4 0\n0 1 3\n2 3 -1\n3 2 -1\n', '0 3 INF INF'], ['a cycle with total zero', '3 0\n0 1 2\n1 2 -1\n2 1 1\n', '0 2 1'], ['edges listed from last to first', '5 0\n3 4 1\n2 3 1\n1 2 1\n0 1 1\n', '0 1 2 3 4'], ['the source is on the cycle', '2 0\n0 1 -1\n1 0 0\n', '-INF -INF'], ['a vertex beside the cycle', '4 0\n0 3 7\n0 1 1\n1 1 -1\n', '0 -INF INF 7']],
    ref: py`
import sys

n, s = [int(x) for x in input().split()]
edges = [[int(x) for x in row.split()] for row in sys.stdin.read().splitlines()]
INF = float("inf")
best = [INF] * n
best[s] = 0
for _ in range(n - 1):
    for a, b, w in edges:
        if best[a] + w < best[b]:
            best[b] = best[a] + w
for _ in range(n):
    for a, b, w in edges:
        if best[a] + w < best[b]:
            best[b] = -INF
print(*["INF" if d == INF else "-INF" if d == -INF else d for d in best])
`,
    bugs: [['one-round', 'rounds', 'The edges may be checked only once.', 'If the edges are listed from last to first, how far does one round get?', ['for _ in range(n - 1):', 'for _ in range(1):', 'for _ in range(n):\n    for a, b, w in edges:\n        if best[a] + w < best[b]:\n            best[b] = -INF\n', '']], ['no-cycle-check', 'rounds', 'Vertices affected by a negative cycle may get an ordinary number.', 'What happens to those distances if you do one more round?', ['            best[b] = -INF\n', '            pass\n']], ['cycle-only', 'rounds', 'Vertices that come after a negative cycle may keep an ordinary distance.', 'If a vertex can get smaller forever, what about the vertices it leads to?', ['for _ in range(n):\n    for a, b, w in edges:\n        if best[a] + w < best[b]:\n            best[b] = -INF\n', 'for v in [b for a, b, w in edges if best[a] + w < best[b]]:\n    best[v] = -INF\n']]],
    hints: ['After n - 1 rounds, what does it mean if an edge still improves a distance?', 'First find ordinary shortest distances with n - 1 rounds. Then mark everything that can still improve, and spread that mark along the edges.', 'Trace a graph with a small negative cycle. Write the distances after each round and note which never settle.'] },
]);
