import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u23', slug: 'tries', course: 'Data Structures', title: 'Tries',
  concept: 'A trie stores words along shared paths, with a mark where a word ends.',
  keywords: ['trie', 'prefix', 'autocomplete', 'dictionary tree', 'word', 'terminal'],
  adaptations: { C: 'Use a struct with an array of 26 child pointers and an end flag.' },
  invariants: [
    ['prefix', 'Following the letters of a prefix leads to one node, and every word with that prefix lies below it.', 'Two words share a path exactly as far as their letters agree.'],
    ['end', 'Reaching a node shows that a prefix exists. Only the end mark shows that a word was stored.', 'A path can exist only because a longer word passes through it.'],
    ['prune', 'Removing a word clears its end mark and leaves nodes that other words still use.', 'A node can go only when it has no end mark and no children.'],
  ],
}, [
  { title: 'All prefixes', prompt: 'Read a word and print every nonempty prefix, from shortest to longest, one per line.', in: 'One word.', out: 'One prefix per line.', fields: { word: 'line' },
    ex: [['cat\n', 'c\nca\ncat']], tests: [['one letter', 'x\n', 'x'], ['repeated letters', 'aab\n', 'a\naa\naab'], ['two letters', 'go\n', 'g\ngo']],
    ref: py`
word = input()
for i in range(1, len(word) + 1):
    print(word[:i])
`,
    bugs: [['misses-word', 'prefix', 'The whole word may be left out.', 'Is a word a prefix of itself? Check the last line of the example.', ['len(word) + 1', 'len(word)']], ['suffixes', 'prefix', 'The program may print endings instead of beginnings.', 'Which end of the word should every line share?', ['word[:i]', 'word[-i:]']]],
    hints: ['How long is the last prefix of a three-letter word?', 'A prefix always starts at the first letter. Its length goes from 1 to the full length of the word.', 'List the lengths your loop produces for a one-letter word.'] },
  { title: 'Exact lookup', prompt: 'Build a trie for lowercase words. Commands, one per line: insert WORD or find WORD. For each find print yes if that exact word was inserted, otherwise no.', in: 'One command per line.', out: 'yes or no per find.', fields: { ops: 'lines' },
    ex: [['insert cart\nfind car\ninsert car\nfind car\n', 'no\nyes']], tests: [['an empty trie', 'find a\n', 'no'], ['a longer word', 'insert to\nfind toe\nfind to\n', 'no\nyes'], ['inserted twice', 'insert hi\ninsert hi\nfind hi\n', 'yes'], ['a different first letter', 'insert ab\nfind bb\n', 'no']],
    ref: py`
import sys

root = {}
for op in sys.stdin.read().splitlines():
    name, word = op.split()
    node = root
    if name == "insert":
        for ch in word:
            node = node.setdefault(ch, {})
        node["end"] = True
        continue
    for ch in word:
        node = node.get(ch)
        if node is None:
            break
    print("yes" if node is not None and "end" in node else "no")
`,
    bugs: [['prefix-counts', 'end', 'A prefix of a stored word may be reported as a word.', 'After inserting cart only, what tells you that car is not a word?', ['node is not None and "end" in node', 'node is not None']], ['stops-at-word', 'end', 'The search may succeed as soon as it passes a stored word.', 'Were all the letters of the word you are looking for used?', ['        if node is None:\n            break\n', '        if node is None or "end" in node:\n            break\n']]],
    hints: ['After inserting cart, does the path c, a, r exist?', 'Finding the path is the first half. The second half is the end mark on the last node.', 'Draw the trie after insert cart. Mark the nodes where a word ends.'], rules: ['Build a trie instead of storing whole words'] },
  { title: 'Count by prefix', prompt: 'Read a line of lowercase words to store, then one prefix per line. For each prefix print how many different stored words begin with it. A word begins with itself.', in: 'Line 1 has the words, possibly none. Each later line is a prefix.', out: 'One count per prefix.', fields: { text: 'line', prefixes: 'lines' },
    ex: [['car cart dog car\nca\ndo\nx\n', '2\n1\n0', 'car is counted once.']], tests: [['no stored words', '\na\n', '0'], ['the prefix is a word', 'an ant ants\nant\n', '2'], ['the prefix is longer than the words', 'go\ngone\n', '0'], ['letters in the middle do not count', 'banana\nana\n', '0'], ['repeats do not add up', 'b b b\nb\n', '1']],
    ref: py`
import sys

root = {"n": 0, "kids": {}}
for word in set(input().split()):
    node = root
    for ch in word:
        node = node["kids"].setdefault(ch, {"n": 0, "kids": {}})
        node["n"] += 1
for prefix in sys.stdin.read().splitlines():
    node = root
    for ch in prefix:
        node = node["kids"].get(ch)
        if node is None:
            break
    print(node["n"] if node else 0)
`,
    bugs: [['repeats', 'prefix', 'A word that is stored twice may be counted twice.', 'Read which words count, then test the same word three times.', ['set(input().split())', 'input().split()']], ['anywhere', 'prefix', 'The letters may be found in the middle of a word.', 'Where in the word does a prefix have to start?', py`
import sys

words = set(input().split())
for prefix in sys.stdin.read().splitlines():
    print(sum(1 for w in words if prefix in w))
`], ['longer-only', 'end', 'The word that equals the prefix may be left out.', 'Does ant begin with ant?', py`
import sys

words = set(input().split())
for prefix in sys.stdin.read().splitlines():
    print(sum(1 for w in words if w.startswith(prefix) and w != prefix))
`]],
    hints: ['What could each node remember so that you do not have to visit everything below it?', 'While a new word is inserted, add one to every node on its path. The count at the end of a prefix is then the answer.', 'Insert car and cart, and write the count at each node. Check how your program treats a repeated word.'] },
  { title: 'Autocomplete', prompt: `Commands, one per line, for lowercase words:
insert WORD
delete WORD removes that exact word, if it is stored.
complete PREFIX K prints up to K stored words that begin with the prefix, in alphabetical order on one line, or NONE.
Deleting a word must not remove longer or shorter words on the same path.`, in: 'One command per line. K is at least 1.', out: 'One line per complete.', fields: { ops: 'lines' },
    ex: [['insert car\ninsert cart\ninsert cat\ndelete car\ncomplete ca 5\n', 'cart cat']], tests: [['the limit applies', 'insert b\ninsert a\ninsert ab\ncomplete a 1\n', 'a'], ['a shorter word comes first', 'insert to\ninsert toe\ninsert tea\ncomplete t 3\n', 'tea to toe'], ['deleting a longer word', 'insert go\ninsert gone\ndelete gone\ncomplete g 9\n', 'go'], ['deleting something not stored', 'insert cart\ndelete car\ncomplete c 2\n', 'cart'], ['nothing matches', 'insert x\ncomplete y 3\ndelete x\ncomplete x 1\n', 'NONE\nNONE']],
    ref: py`
import sys

root = {}


def walk(node, word, limit, out):
    if len(out) < limit and "end" in node:
        out.append(word)
    for ch in sorted(k for k in node if k != "end"):
        if len(out) < limit:
            walk(node[ch], word + ch, limit, out)


for op in sys.stdin.read().splitlines():
    name, word, *rest = op.split()
    path = [root]
    for ch in word:
        if name == "insert":
            path[-1].setdefault(ch, {})
        if ch not in path[-1]:
            path = None
            break
        path.append(path[-1][ch])
    if name == "insert":
        path[-1]["end"] = True
    elif name == "delete":
        if path and "end" in path[-1]:
            del path[-1]["end"]
            for i in range(len(word) - 1, -1, -1):
                if path[i + 1]:
                    break
                del path[i][word[i]]
    else:
        out = []
        if path:
            walk(path[-1], word, int(rest[0]), out)
        print(*out or ["NONE"])
`,
    bugs: [['cuts-branch', 'prune', 'Deleting a word may remove everything below it.', 'Which nodes does cart still need after car is deleted?', ['                if path[i + 1]:\n                    break\n                del path[i][word[i]]', '                path[i].pop(word[i], None)\n                break']], ['deletes-prefix', 'end', 'Deleting a prefix that is not a word may remove a longer word.', 'Is car stored when only cart was inserted?', ['if path and "end" in path[-1]:\n            del path[-1]["end"]', 'if path:\n            path[-1].clear()']], ['word-last', 'end', 'A word may be listed after the longer words that begin with it.', 'Which comes first in a dictionary, to or toe?', ['    if len(out) < limit and "end" in node:\n        out.append(word)\n    for ch in sorted(k for k in node if k != "end"):\n        if len(out) < limit:\n            walk(node[ch], word + ch, limit, out)\n', '    for ch in sorted(k for k in node if k != "end"):\n        if len(out) < limit:\n            walk(node[ch], word + ch, limit, out)\n    if len(out) < limit and "end" in node:\n        out.append(word)\n']]],
    hints: ['After deleting car, does anything still need the node for r?', 'Clear the end mark first. Then remove nodes from the bottom up, stopping at any node that ends a word or has children.', 'Draw the trie for car, cart and cat. Delete car and mark which nodes must stay.'], rules: ['Build a trie instead of storing whole words'] },
]);
