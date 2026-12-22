import { py, unit } from '../../../scripts/units/author.mjs';

const adaptations = {
  Python: 'Python has no built-in linked node. Create a small class with a value and a next field.',
  JavaScript: 'Use objects with a value and a next field.',
};
export default unit({
  id: 'u17', slug: 'linked-lists', course: 'Data Structures', title: 'Linked lists',
  concept: 'Each node knows only the next node, so the list is whatever you can reach from the head.',
  keywords: ['linked list', 'node', 'pointer', 'head', 'tail', 'cycle', 'singly', 'link'], adaptations,
  invariants: [
    ['reach', 'A node belongs to the list only if it can be reached from the head by following links.', 'Losing the last link to a node loses everything after it. Save a link before you replace it.'],
    ['reversed', 'After each step, the nodes already visited form a correctly reversed list.', 'Three references are enough: the reversed part, the current node, and the saved rest of the list.'],
    ['meet', 'Inside a cycle, a pointer moving two steps gains one step per turn on a pointer moving one step.', 'The gap shrinks by one each turn, so they must meet. Without a cycle, the faster pointer reaches the end.'],
  ],
}, [
  { title: 'Count the nodes', prompt: 'Read integers and build a singly linked list from them. Then walk the list from its head and print how many nodes it has.', in: 'Integers on one line, possibly none.', out: 'The number of nodes.', fields: { vals: 'ints' },
    ex: [['7 8 9\n', '3']], tests: [['an empty list', '\n', '0'], ['one node', '5\n', '1'], ['equal values', '2 2 2 2\n', '4']],
    ref: py`
class Node:
    def __init__(self, value, rest):
        self.value = value
        self.rest = rest


head = None
for v in reversed(input().split()):
    head = Node(int(v), head)
nodes = 0
node = head
while node is not None:
    nodes += 1
    node = node.rest
print(nodes)
`,
    bugs: [['stops-early', 'reach', 'The last node may not be counted.', 'Does your loop stop at the last node or after it?', ['while node is not None:', 'while node is not None and node.rest is not None:']], ['starts-one', 'reach', 'The count may start at 1 before any node has been visited.', 'What should the answer be for an empty list?', ['nodes = 0', 'nodes = 1']]],
    hints: ['What does your loop check: the current node, or the one after it?', 'Count a node, then follow its link. The walk ends when there is no current node.', 'Trace a list with one node, then an empty one. Write the count at the end of each.'], rules: ['Walk the links instead of using a built-in length'] },
  { title: 'Reverse the links', prompt: 'Read integers and build a singly linked list. Reverse it in place by changing the links, without creating new nodes. Print the values from the new head.', in: 'Integers on one line, possibly none.', out: 'The reversed values.', fields: { vals: 'ints' },
    ex: [['1 2 3\n', '3 2 1']], tests: [['an empty list', '\n', ''], ['one node', '4\n', '4'], ['two nodes', '1 2\n', '2 1'], ['repeated values', '1 1 2\n', '2 1 1']],
    ref: py`
class Node:
    def __init__(self, value, rest):
        self.value = value
        self.rest = rest


head = None
for v in reversed(input().split()):
    head = Node(int(v), head)
done = None
while head is not None:
    after = head.rest
    head.rest = done
    done = head
    head = after
out = []
while done is not None:
    out.append(done.value)
    done = done.rest
print(*out)
`,
    bugs: [['lost-rest', 'reach', 'The rest of the list may be lost when a link is changed.', 'What still points to the next node after you change the current link?', ['    after = head.rest\n    head.rest = done', '    head.rest = done\n    after = head.rest']], ['stops-early', 'reversed', 'The last node may never be turned around.', 'What is true about the current node when your loop stops?', ['while head is not None:', 'while head is not None and head.rest is not None:']]],
    hints: ['After you change a link, how do you reach the node that used to be next?', 'Save the next node, turn the current link around, then move both references one step.', 'Draw three nodes. After each pass, mark the reversed part, the current node and the saved rest.'], rules: ['Change the links in place'] },
  { title: 'Is there a cycle?', prompt: `Nodes are numbered from 0. Position i of the list holds the number of the node that node i links to, or -1 for no link. Start at node 0. Print true if following the links ever returns to a visited node, otherwise false. An empty list has no nodes. Use only a constant amount of extra memory.`, in: 'The link of each node on one line.', out: 'true or false.', fields: { links: 'ints' },
    ex: [['1 2 0\n', 'true'], ['1 2 -1\n', 'false']], tests: [['no nodes', '\n', 'false'], ['a node linked to itself', '0\n', 'true'], ['the cycle does not include the head', '1 2 3 1\n', 'true'], ['a cycle that cannot be reached', '-1 2 1\n', 'false'], ['a single node', '-1\n', 'false']],
    ref: py`
links = [int(x) for x in input().split()]


def step(i):
    return links[i] if i != -1 else -1


slow = fast = 0 if links else -1
answer = "false"
while fast != -1:
    slow = step(slow)
    fast = step(step(fast))
    if fast != -1 and slow == fast:
        answer = "true"
        break
print(answer)
`,
    bugs: [['back-to-head', 'meet', 'Only a return to the head may be recognized.', 'Draw a list whose last node links back to its second node.', py`
links = [int(x) for x in input().split()]
node = links[0] if links else -1
steps = 0
while node not in (-1, 0) and steps < 1000:
    node = links[node]
    steps += 1
print("true" if node == 0 else "false")
`], ['any-link', 'reach', 'Nodes that cannot be reached from the head may be included.', 'Start at node 0 and list only the nodes you can reach.', py`
links = [int(x) for x in input().split()]
print("true" if links and -1 not in links[1:] and (len(links) > 1 or links[0] == 0) else "false")
`]],
    hints: ['Can a cycle exist without including the head?', 'Move one reference one step and another two steps. If the faster one reaches the end there is no cycle. If they meet, there is one.', 'Trace 1 2 3 1 and write both positions after each turn.'], rules: ['Use constant extra memory'] },
  { title: 'Where the cycle starts', prompt: 'Links are given as in a numbered list: position i holds the node that node i links to, or -1. Start at node 0. If there is a cycle, print the number of its first node, meaning the first one reached from the head, then a space and the number of nodes in the cycle. Otherwise print NONE. Use only a constant amount of extra memory.', in: 'The link of each node on one line.', out: 'Two integers or NONE.', fields: { links: 'ints' },
    ex: [['1 2 3 1\n', '1 3']], tests: [['no cycle', '1 -1\n', 'NONE'], ['no nodes', '\n', 'NONE'], ['the whole list is a cycle', '1 2 0\n', '0 3'], ['a node linked to itself at the end', '1 2 2\n', '2 1'], ['a long way in', '1 2 3 4 5 4\n', '4 2']],
    ref: py`
links = [int(x) for x in input().split()]


def step(i):
    return links[i] if i != -1 else -1


slow = fast = 0 if links else -1
met = False
while fast != -1:
    slow = step(slow)
    fast = step(step(fast))
    if fast != -1 and slow == fast:
        met = True
        break
if not met:
    print("NONE")
else:
    start = 0
    while start != slow:
        start = step(start)
        slow = step(slow)
    length = 1
    node = step(start)
    while node != start:
        node = step(node)
        length += 1
    print(start, length)
`,
    bugs: [['meeting-point', 'meet', 'The place where the two references meet may be reported as the start.', 'Is the meeting point always the first node of the cycle?', ['    while start != slow:\n        start = step(start)\n        slow = step(slow)\n', '    start = slow\n']], ['length-short', 'reach', 'The length may leave out one node.', 'Count the nodes of a cycle with a single node.', ['length = 1', 'length = 0']]],
    hints: ['Once two references meet, how far is each from the start of the cycle?', 'A walk from the head and a walk from the meeting point, both one step at a time, arrive at the first cycle node together. A full lap from there gives the length.', 'Trace 1 2 3 1. Mark the meeting point, then walk from both places and see where they join.'], rules: ['Use constant extra memory'] },
]);
