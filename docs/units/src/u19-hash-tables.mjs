import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u19', slug: 'hash-tables', course: 'Data Structures', title: 'Hash tables',
  concept: 'A hash chooses where to look first, and the table still has to compare the actual keys.',
  keywords: ['hash', 'bucket', 'collision', 'chaining', 'probing', 'rehash', 'load factor', 'tombstone'],
  invariants: [
    ['bucket', 'Equal keys always go to the same bucket, but different keys can share one.', 'The bucket only narrows the search. A match needs the key itself, not just the position.'],
    ['probe', 'A search may stop only at a slot that has never been used.', 'A deleted slot may sit in front of a key that was placed later. A marker keeps the path to that key open.'],
    ['live', 'After a rebuild, every stored key can be found from its home in the new table.', 'The home position depends on the table size, so keys have to be placed again and not copied to the same index. Markers are left behind.'],
  ],
}, [
  { title: 'Bucket numbers', prompt: 'Read a positive table size, then nonnegative integer keys. Print the bucket of each key, which is the remainder after dividing by the table size.', in: 'Line 1 is the table size. Line 2 has the keys, possibly none.', out: 'One bucket per key, separated by spaces.', fields: { buckets: 'int', keys: 'ints' },
    ex: [['5\n12 5 3\n', '2 0 3']], tests: [['no keys', '4\n\n', ''], ['one bucket', '1\n7 0 9\n', '0 0 0'], ['two keys share a bucket', '10\n13 23\n', '3 3']],
    ref: py`
buckets = int(input())
print(*[int(k) % buckets for k in input().split()])
`,
    bugs: [['quotient', 'bucket', 'The quotient may be used instead of the remainder.', 'Can your result ever be as large as the table size?', ['% buckets', '// buckets']], ['from-one', 'bucket', 'The buckets may be numbered from 1.', 'Which bucket should a multiple of the table size use?', ['int(k) % buckets', 'int(k) % buckets + 1']]],
    hints: ['Which bucket numbers exist in a table of size 5?', 'A remainder is always from 0 through the table size minus 1, which matches the legal positions.', 'Work out 12, 5 and 3 by hand for size 5 and compare.'] },
  { title: 'Separate chaining', prompt: 'Build a table of B buckets in which each bucket holds a list of key and value pairs. The bucket of a key is its remainder after dividing by B. Commands, one per line: put K V stores or replaces a value. get K prints the value or NONE.', in: 'Line 1 is B. Each later line is a command with nonnegative integers.', out: 'One line per get.', fields: { buckets: 'int', ops: 'lines' },
    ex: [['3\nput 1 10\nput 4 40\nget 1\nget 4\nget 7\n', '10\n40\nNONE', 'All three keys use bucket 1.']], tests: [['replacing a value', '2\nput 6 1\nput 6 2\nget 6\n', '2'], ['a missing key', '5\nget 0\n', 'NONE'], ['one bucket for everything', '1\nput 1 5\nput 2 6\nput 3 7\nget 2\n', '6'], ['a stored zero', '4\nput 8 0\nget 8\n', '0']],
    ref: py`
import sys

table = [[] for _ in range(int(input()))]
for op in sys.stdin.read().splitlines():
    name, key, *rest = op.split()
    key = int(key)
    chain = table[key % len(table)]
    pair = next((p for p in chain if p[0] == key), None)
    if name == "get":
        print(pair[1] if pair is not None else "NONE")
    elif pair is not None:
        pair[1] = int(rest[0])
    else:
        chain.append([key, int(rest[0])])
`,
    bugs: [['no-key-check', 'bucket', 'The first pair in the bucket may be used without comparing keys.', 'Two keys can share a bucket. How do you tell them apart?', ['if p[0] == key', 'if True']], ['first-kept', 'bucket', 'A second put for the same key may not replace the value.', 'Follow what put does when the key is already in the list.', ['        pair[1] = int(rest[0])', '        pass']], ['zero-missing', 'bucket', 'A stored value of 0 may be reported as missing.', 'Does your check ask about the pair or about its value?', ['pair[1] if pair is not None else', 'pair[1] if pair and pair[1] else']]],
    hints: ['Keys 1 and 4 are in the same bucket. What tells them apart?', 'The bucket gives a short list. Go through it and compare the full key before reading or replacing a value.', 'Write the contents of bucket 1 after each command in the example.'], rules: ['Build the table yourself instead of using a built-in map'] },
  { title: 'Linear probing', prompt: `Build a table of B slots. A key starts at its remainder after dividing by B and moves one slot at a time, wrapping around. Commands, one per line:
insert K puts the key in the first slot that is empty or marked deleted, unless the key is already in the table.
delete K replaces the key with a deleted marker, if it is there.
find K prints the slot number, or NONE.
The table always keeps at least one slot that was never used.`, in: 'Line 1 is B. Each later line is a command with a nonnegative integer.', out: 'One line per find.', fields: { slots: 'int', ops: 'lines' },
    ex: [['5\ninsert 1\ninsert 6\ndelete 1\nfind 6\n', '2', 'Key 6 also starts at slot 1, so it is stored in slot 2.']], tests: [['wrapping around', '4\ninsert 3\ninsert 7\nfind 7\n', '0'], ['reusing a deleted slot', '5\ninsert 1\ninsert 6\ndelete 1\ninsert 11\nfind 11\nfind 6\n', '1\n2'], ['no duplicate after a deletion', '5\ninsert 1\ninsert 6\ndelete 1\ninsert 6\nfind 6\ndelete 6\nfind 6\n', '2\nNONE'], ['a missing key', '3\nfind 2\ndelete 2\nfind 2\n', 'NONE\nNONE']],
    ref: py`
import sys

EMPTY, DELETED = None, "deleted"
table = [EMPTY] * int(input())


def locate(key):
    free = None
    i = key % len(table)
    while table[i] is not EMPTY:
        if table[i] == key:
            return i, free
        if table[i] == DELETED and free is None:
            free = i
        i = (i + 1) % len(table)
    return None, i if free is None else free


for op in sys.stdin.read().splitlines():
    name, key = op.split()
    key = int(key)
    found, free = locate(key)
    if name == "find":
        print("NONE" if found is None else found)
    elif name == "insert" and found is None:
        table[free] = key
    elif name == "delete" and found is not None:
        table[found] = DELETED
`,
    bugs: [['clears-slot', 'probe', 'Deleting may leave the slot looking as if it was never used.', 'After a deletion, can a search still pass that slot?', ['table[found] = DELETED', 'table[found] = EMPTY']], ['no-reuse', 'probe', 'A deleted slot may never be used again.', 'Which slot should the next insert choose?', ['i if free is None else free', 'i']], ['duplicate', 'probe', 'A key may be stored twice when a deleted slot comes before it.', 'Do you finish searching for the key before you use a free slot?', ['        if table[i] == DELETED and free is None:\n            free = i\n', '        if table[i] == DELETED and name == "insert":\n            return None, i\n']]],
    hints: ['If slot 1 is emptied, how does a search for 6 reach slot 2?', 'A search continues past deleted markers and stops at a slot that was never used. An insert remembers the first marker but keeps looking for the key.', 'Draw five slots. After each command in the example, write each slot as empty, deleted or a key.'], rules: ['Build the table yourself instead of using a built-in map'] },
  { title: 'A growing map', prompt: `Build a map with linear probing that starts with 4 slots. A slot is occupied if it holds a key or a deleted marker. Before inserting a new key, if one more occupied slot would make more than 70 percent of the slots occupied, double the number of slots and place every stored key again in slot order, without the markers. A new key then goes in the first slot that is empty or deleted on its path.
Commands, one per line: put K V, del K, get K (prints the value or NONE), slots (prints the number of slots).`, in: 'One command per line with nonnegative integers.', out: 'One line per get and per slots.', fields: { ops: 'lines' },
    ex: [['put 1 10\nput 5 50\nslots\nput 9 90\nslots\nget 5\n', '4\n8\n50', 'Three of 4 slots would be 75 percent.']], tests: [['updating does not grow', 'put 1 1\nput 2 2\nput 1 9\nslots\nget 1\n', '4\n9'], ['markers count as occupied', 'put 1 1\nput 2 2\ndel 1\nput 3 3\nslots\nget 2\nget 1\n', '8\n2\nNONE'], ['a missing key ends the search', 'get 7\nput 3 1\nget 7\n', 'NONE\nNONE'], ['growing twice', 'put 1 1\nput 2 2\nput 3 3\nput 4 4\nput 5 5\nput 6 6\nslots\nget 6\nget 1\n', '16\n6\n1'], ['deleting a missing key', 'del 4\nput 4 4\nget 4\nslots\n', '4\n4']],
    ref: py`
import sys

DELETED = "deleted"
table = [None] * 4


def locate(key):
    free = None
    i = key % len(table)
    for _ in range(len(table)):
        if table[i] is None:
            return None, i if free is None else free
        if table[i] == DELETED:
            free = i if free is None else free
        elif table[i][0] == key:
            return i, free
        i = (i + 1) % len(table)
    return None, free


def grow():
    global table
    live = [s for s in table if s is not None and s != DELETED]
    table = [None] * (2 * len(table))
    for pair in live:
        table[locate(pair[0])[1]] = pair


for op in sys.stdin.read().splitlines():
    name, *rest = op.split()
    if name == "slots":
        print(len(table))
        continue
    key = int(rest[0])
    found, free = locate(key)
    if name == "get":
        print("NONE" if found is None else table[found][1])
    elif name == "del":
        if found is not None:
            table[found] = DELETED
    elif found is not None:
        table[found] = (key, int(rest[1]))
    else:
        occupied = sum(1 for s in table if s is not None)
        if (occupied + 1) * 10 > 7 * len(table):
            grow()
            free = locate(key)[1]
        table[free] = (key, int(rest[1]))
`,
    bugs: [['same-index', 'live', 'Keys may keep their old positions after the table grows.', 'Does the home of key 5 change when the table goes from 4 slots to 8?', ['    for pair in live:\n        table[locate(pair[0])[1]] = pair', '    for i, pair in enumerate(live):\n        table[i] = pair']], ['ignores-markers', 'live', 'Deleted markers may be left out of the occupied count.', 'Read which slots count as occupied.', ['sum(1 for s in table if s is not None)', 'sum(1 for s in table if s is not None and s != DELETED)']], ['grows-late', 'live', 'The check may happen without counting the key about to be stored.', 'How full will the table be after this insert?', ['(occupied + 1) * 10', 'occupied * 10']]],
    hints: ['After doubling, is a key still in its home slot?', 'Growing makes a new table and inserts every stored key again, because the remainder depends on the size. Markers are dropped at the same time.', 'Trace the first three puts. Write the slots before and after the table doubles.'], rules: ['Build the table yourself instead of using a built-in map'] },
]);
