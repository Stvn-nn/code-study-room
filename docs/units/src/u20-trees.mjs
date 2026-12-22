import { py, unit } from '../../../scripts/units/author.mjs';

const TREE = 'The tree is given level by level. A # marks a missing child, and missing nodes have no entries for children.';
const build = String.raw`
def read_tree(text):
    parts = text.split()
    if not parts or parts[0] == "#":
        return None
    root = [int(parts[0]), None, None]
    queue = [root]
    i = 1
    while queue and i < len(parts):
        node = queue.pop(0)
        for side in (1, 2):
            if i < len(parts) and parts[i] != "#":
                node[side] = [int(parts[i]), None, None]
                queue.append(node[side])
            i += 1
    return root
`.trim();
export default unit({
  id: 'u20', slug: 'trees-bst', course: 'Data Structures', title: 'Trees and binary search trees',
  concept: 'A tree is a node with two smaller trees, and a search tree also orders them around the node.',
  keywords: ['tree', 'binary tree', 'bst', 'search tree', 'leaf', 'root', 'inorder', 'traversal', 'height', 'subtree'],
  invariants: [
    ['leaf', 'A leaf has no children at all, and an empty tree has no leaves.', 'A node with one child is not a leaf. A missing child is not a node.'],
    ['inorder', 'An inorder walk visits everything on the left, then the node, then everything on the right.', 'In a search tree this order is sorted, which is a useful check on the tree itself.'],
    ['bounds', 'Every value in a subtree lies between the limits set by all of its ancestors.', 'Comparing a node only with its parent is not enough. A value deep on the left must still be smaller than the root.'],
  ],
}, [
  { title: 'Count the leaves', prompt: `Read a binary tree and print how many leaves it has. A leaf is a node without children. ${TREE}`, in: 'Values and # marks on one line, possibly empty.', out: 'The number of leaves.', fields: { text: 'line' },
    ex: [['1 2 3 4\n', '2', 'Nodes 4 and 3 have no children.']], tests: [['an empty tree', '\n', '0'], ['one node', '9\n', '1'], ['a chain', '1 # 2 # 3\n', '1'], ['a full tree', '1 2 3 4 5 6 7\n', '4'], ['a node with only a right child', '1 2 3 # 4\n', '2'], ['a branch below a single child', '1 2 # 3 4\n', '2']],
    ref: `${build}


def leaves(node):
    if node is None:
        return 0
    if node[1] is None and node[2] is None:
        return 1
    return leaves(node[1]) + leaves(node[2])


print(leaves(read_tree(input())))
`,
    bugs: [['one-child', 'leaf', 'A node with one child may be counted as a leaf.', 'Should both children be missing, or only one of them?', ['node[1] is None and node[2] is None', 'node[1] is None or node[2] is None']], ['all-nodes', 'leaf', 'Every node may be counted.', 'What does a node with children add to the count itself?', ['return leaves(node[1]) + leaves(node[2])', 'return 1 + leaves(node[1]) + leaves(node[2])']]],
    hints: ['What makes a node a leaf: one missing child or two?', 'An empty tree has no leaves, a leaf counts as one, and any other node adds up its two sides.', 'Mark each node in 1 2 3 # 4 as a leaf or not, then compare with your rule.'] },
  { title: 'Inorder traversal', prompt: `Read a binary tree and print its values in inorder: the left side, the node, then the right side. ${TREE}`, in: 'Values and # marks on one line, possibly empty.', out: 'The values separated by spaces.', fields: { text: 'line' },
    ex: [['1 2 3 4 5\n', '4 2 5 1 3']], tests: [['an empty tree', '\n', ''], ['one node', '6\n', '6'], ['only right children', '1 # 2 # 3\n', '1 2 3'], ['only left children', '3 2 # 1\n', '1 2 3'], ['a search tree', '4 2 6 1 3 5 7\n', '1 2 3 4 5 6 7']],
    ref: `${build}


def inorder(node):
    if node is None:
        return []
    return inorder(node[1]) + [node[0]] + inorder(node[2])


print(*inorder(read_tree(input())))
`,
    bugs: [['preorder', 'inorder', 'The node may be written before its left side.', 'What has to be finished before a node is written?', ['inorder(node[1]) + [node[0]] + inorder(node[2])', '[node[0]] + inorder(node[1]) + inorder(node[2])']], ['reversed', 'inorder', 'The right side may come before the left.', 'Which side holds the first value of the example output?', ['inorder(node[1]) + [node[0]] + inorder(node[2])', 'inorder(node[2]) + [node[0]] + inorder(node[1])']]],
    hints: ['Before writing the root, what must already be written?', 'The same three steps apply to every node: left side, node, right side. An empty side adds nothing.', 'Follow 1 2 3 4 5. Write a node down only after its whole left side is finished.'] },
  { title: 'Height of a search tree', prompt: 'Insert distinct integers in the given order into an empty binary search tree, without rebalancing. Print the height in edges. An empty tree has height -1.', in: 'Integers on one line, possibly none.', out: 'The height.', fields: { vals: 'ints' },
    ex: [['5 3 8 1\n', '2']], tests: [['no values', '\n', '-1'], ['one value', '7\n', '0'], ['already sorted', '1 2 3 4\n', '3'], ['balanced', '4 2 6 1 3 5 7\n', '2'], ['a zigzag', '1 9 2 8\n', '3']],
    ref: py`
root = None
for text in input().split():
    fresh = [int(text), None, None]
    if root is None:
        root = fresh
        continue
    node = root
    while True:
        side = 1 if fresh[0] < node[0] else 2
        if node[side] is None:
            node[side] = fresh
            break
        node = node[side]


def height(node):
    if node is None:
        return -1
    return 1 + max(height(node[1]), height(node[2]))


print(height(root))
`,
    bugs: [['nodes', 'leaf', 'The height may be counted in nodes instead of edges.', 'How many edges does a tree with one node have?', ['        return -1', '        return 0']], ['adds-sides', 'leaf', 'Both sides may be added instead of taking the deeper one.', 'Which side decides the longest path down?', ['max(height(node[1]), height(node[2]))', 'height(node[1]) + height(node[2]) + 1']], ['always-balanced', 'bounds', 'The height may be calculated as if the tree were balanced.', 'What shape do sorted values produce?', ['print(height(root))', 'print(len(input_values).bit_length() - 1)', 'root = None\nfor text in input().split():', 'root = None\ninput_values = input().split()\nfor text in input_values:']]],
    hints: ['What height makes a single node come out as 0?', 'The height is one more than the taller side. Giving an empty tree -1 makes a single node 0.', 'Draw the tree for 1 2 3 4 and count the edges from the root to the lowest node.'] },
  { title: 'Validate and find the kth', prompt: `Read a positive k and a binary tree. If the tree is not a strict binary search tree, print INVALID. Otherwise print the kth smallest value, or NONE if there are fewer than k values. In a strict search tree, everything on the left of a node is smaller and everything on the right is larger, with no equal values. ${TREE}`, in: 'Line 1 is k. Line 2 is the tree, possibly empty.', out: 'A value, NONE or INVALID.', fields: { k: 'int', text: 'line' },
    ex: [['2\n5 3 8\n', '5'], ['1\n5 3 8 # # 4\n', 'INVALID', '4 is on the right of 5 but smaller.']], tests: [['k is too large', '4\n2 1 3\n', 'NONE'], ['an empty tree', '1\n\n', 'NONE'], ['equal values', '1\n2 2\n', 'INVALID'], ['invalid and k too large', '9\n1 2\n', 'INVALID'], ['the smallest', '1\n4 2 6 1 3\n', '1'], ['the largest', '5\n4 2 6 1 3\n', '6']],
    ref: `${build}


def inorder(node):
    if node is None:
        return []
    return inorder(node[1]) + [node[0]] + inorder(node[2])


k = int(input())
vals = inorder(read_tree(input()))
if any(a >= b for a, b in zip(vals, vals[1:])):
    print("INVALID")
else:
    print(vals[k - 1] if k <= len(vals) else "NONE")
`,
    bugs: [['parent-only', 'bounds', 'Each node may be compared only with its own parent.', 'Compare every value on the right side of the root with the root itself.', `${build}


def inorder(node):
    if node is None:
        return []
    return inorder(node[1]) + [node[0]] + inorder(node[2])


def fits(node):
    if node is None:
        return True
    if node[1] and node[1][0] >= node[0] or node[2] and node[2][0] <= node[0]:
        return False
    return fits(node[1]) and fits(node[2])


k = int(input())
root = read_tree(input())
vals = sorted(inorder(root))
if not fits(root):
    print("INVALID")
else:
    print(vals[k - 1] if k <= len(vals) else "NONE")
`], ['allows-equal', 'bounds', 'Equal values may be accepted.', 'Read what strict means here and test two equal values.', ['a >= b', 'a > b']], ['from-zero', 'inorder', 'The position k may be counted from 0.', 'Which value is the first smallest?', ['vals[k - 1] if k <= len(vals)', 'vals[k] if k < len(vals)']]],
    hints: ['Is it enough to compare each node with its parent?', 'An inorder walk of a strict search tree gives strictly increasing values. That one fact checks the tree and also finds the kth value.', 'Write the inorder values of 5 3 8 # # 4 and look for the place where they stop increasing.'] },
]);
