import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u8', slug: 'maps-sets-tuples', course: 'Programming Fundamentals', title: 'Maps, sets and tuples',
  concept: 'A set answers whether something was seen, and a map remembers one value for each key.',
  keywords: ['map', 'dictionary', 'dict', 'set', 'tuple', 'frequency', 'distinct', 'unique', 'key', 'count'],
  invariants: [
    ['once', 'A set holds each value once, no matter how often it is added.', 'Its size is the number of different values, not the number of additions.'],
    ['key', 'A map keeps one value per key, and writing to a key replaces the earlier value.', 'To keep a count or a best value, read the old value and combine it with the new one before writing.'],
    ['window', 'The counts describe exactly the items between the two ends of the window.', 'Adding an item raises its count and removing one lowers it. A word is present while its count is above zero.'],
  ],
}, [
  { title: 'Count distinct', prompt: 'Read integers and print how many different values there are.', in: 'Integers on one line, possibly none.', out: 'The count.', fields: { vals: 'ints' },
    ex: [['4 1 4 2 1\n', '3']], tests: [['an empty list', '\n', '0'], ['all the same', '7 7 7\n', '1'], ['all different', '1 2 3\n', '3'], ['opposite signs', '-2 2 -2\n', '2']],
    ref: py`
vals = [int(x) for x in input().split()]
print(len(set(vals)))
`,
    bugs: [['neighbors', 'once', 'Only repeats that are next to each other may be ignored.', 'Try a repeated value with something else in between.', ['len(set(vals))', 'sum(1 for i, v in enumerate(vals) if i == 0 or vals[i - 1] != v)']], ['singles', 'once', 'Values that repeat may be left out completely.', 'Should a value that appears twice count once or not at all?', ['len(set(vals))', 'sum(1 for v in vals if vals.count(v) == 1)']]],
    hints: ['When a value appears again later, how do you know you have seen it?', 'A set remembers what was seen and ignores repeats, wherever they appear.', 'Write the set after each value of the example. Its size at the end is the answer.'] },
  { title: 'Word frequency', prompt: 'Read a line of lowercase words. For each different word, in alphabetical order, print the word, a space and how often it appears.', in: 'Words separated by spaces, possibly none.', out: 'One line per different word.', fields: { text: 'line' },
    ex: [['to be or not to be\n', 'be 2\nnot 1\nor 1\nto 2']], tests: [['one word', 'hi\n', 'hi 1'], ['the same word', 'a a a\n', 'a 3'], ['no words', '\n', ''], ['a word inside another', 'an ant an\n', 'an 2\nant 1']],
    ref: py`
words = input().split()
counts = {}
for w in words:
    counts[w] = counts.get(w, 0) + 1
for w in sorted(counts):
    print(w, counts[w])
`,
    bugs: [['overwrites', 'key', 'The stored count may be replaced instead of increased.', 'What was in the map for this word before you wrote to it?', ['counts.get(w, 0) + 1', '1']], ['input-order', 'key', 'Words may be printed in the order they first appear.', 'Compare the first word in your output with the example.', ['sorted(counts)', 'counts']]],
    hints: ['What should the count be the first time a word is seen?', 'Reading the old count, or 0 if there is none, and then writing one more keeps the count right for every word so far.', 'Trace a a a and write the stored count after each word.'] },
  { title: 'Best score per student', prompt: 'Read lines with a name and an integer score. Print each student once, in the order they first appear, with their highest score.', in: 'One name and score per line.', out: 'One line per student: name, space, best score.', fields: { rows: 'lines' },
    ex: [['ana 70\nben 90\nana 85\n', 'ana 85\nben 90']], tests: [['a later score is lower', 'ana 90\nana 20\n', 'ana 90'], ['negative scores', 'cy -5\ncy -9\n', 'cy -5'], ['no records', '', ''], ['first-seen order is not alphabetical', 'zoe 1\nabe 2\nzoe 3\n', 'zoe 3\nabe 2']],
    ref: py`
import sys

best = {}
for row in sys.stdin.read().splitlines():
    name, score = row.split()
    score = int(score)
    if name not in best or score > best[name]:
        best[name] = score
for name, score in best.items():
    print(name, score)
`,
    bugs: [['last-score', 'key', 'The latest score may be replacing a better one.', 'Compare the new score with the stored one before writing.', ['name not in best or score > best[name]', 'True']], ['text-compare', 'key', 'Scores may be compared as text.', 'Is 9 larger than 85 when they are compared letter by letter?', ['    score = int(score)\n', '']], ['default-zero', 'key', 'A missing student may start at 0, which hides negative scores.', 'What should be stored when a name is seen for the first time?', ['name not in best or score > best[name]', 'score > best.setdefault(name, 0)']]],
    hints: ['When a name appears again, what do you compare before storing?', 'The map holds the best score seen so far for each name. A new score replaces it only if it is higher.', 'Trace ana 90, ana 20 and write what is stored after each line.'] , version: 1 },
  { title: 'Shortest segment with every word', prompt: 'Read a line of words. Find the shortest contiguous segment that contains every different word at least once. Print the zero-based positions of its first and last word. If several are equally short, choose the earliest. If there are no words, print NONE.', in: 'Words separated by spaces.', out: 'Two positions or NONE.', fields: { text: 'line' },
    ex: [['a b a c b\n', '1 3', 'Positions 1 to 3 hold b, a, c.']], tests: [['no words', '\n', 'NONE'], ['one repeated word', 'x x x\n', '0 0'], ['all different', 'a b c\n', '0 2'], ['a tie keeps the earliest', 'a b a\n', '0 1'], ['the best segment is near the end', 'a a b a a c b a\n', '4 6']],
    ref: py`
words = input().split()
need = len(set(words))
counts = {}
left = 0
best = None
for right, w in enumerate(words):
    counts[w] = counts.get(w, 0) + 1
    while len(counts) == need:
        if best is None or right - left < best[1] - best[0]:
            best = (left, right)
        gone = words[left]
        counts[gone] -= 1
        if counts[gone] == 0:
            del counts[gone]
        left += 1
print(*best if best else ("NONE",))
`,
    bugs: [['later-tie', 'window', 'A later segment of the same length may replace the first one.', 'Check what your comparison does when the lengths are equal.', ['right - left < best[1] - best[0]', 'right - left <= best[1] - best[0]']], ['no-shrink', 'window', 'The left end may never move past extra words.', 'Once every word is inside, which word can be removed safely?', ['while len(counts) == need:', 'while len(counts) == need and best is None:']]],
    hints: ['Once the segment holds every word, can its left end move?', 'Extend the right end until every word is present, then move the left end while that stays true. The shortest segment is seen just before a word is lost.', 'Trace a b a c b with both ends and the counts. Record the segment each time every word is present.'] },
]);
