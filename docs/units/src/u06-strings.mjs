import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u6', slug: 'strings', course: 'Programming Fundamentals', title: 'Strings and formatting',
  concept: 'A string is a sequence of characters that can be visited, filtered and rebuilt.',
  keywords: ['string', 'character', 'vowel', 'palindrome', 'uppercase', 'lowercase', 'split', 'format', 'substring'],
  invariants: [
    ['each', 'Processing a string means deciding what to do with every character exactly once.', 'Empty strings have no characters to visit, so the result is whatever you started with.'],
    ['normal', 'Two texts can be compared fairly only after both are put in the same form.', 'Case, spaces and punctuation are ordinary characters to a computer. Remove or convert them before comparing.'],
    ['group', 'A run of equal characters ends when a different character or the end of the text is reached.', 'The end of the text finishes the last run. It needs the same handling as a change of character.'],
  ],
}, [
  { title: 'Count vowels', prompt: 'Read one line and print how many of its characters are the vowels a, e, i, o or u, counting uppercase and lowercase.', in: 'One line of text, possibly empty.', out: 'The count.', fields: { text: 'line' },
    ex: [['Hello Ada\n', '4']], tests: [['an empty line', '\n', '0'], ['no vowels', 'rhythm\n', '0'], ['all uppercase', 'AEIOU\n', '5'], ['repeated vowels', 'queue\n', '4']],
    ref: py`
text = input()
print(sum(1 for ch in text.lower() if ch in "aeiou"))
`,
    bugs: [['case', 'normal', 'Uppercase vowels may be missed.', 'Compare how your program treats A and a.', ['text.lower()', 'text']], ['distinct', 'each', 'Each kind of vowel may be counted only once.', 'Try a word that repeats a vowel.', ['text.lower()', 'set(text.lower())']]],
    hints: ['Does your check treat A and a the same way?', 'Visit every character once. Convert it to one case first, then ask whether it is one of the five vowels.', 'Go through the example character by character and mark each one your condition accepts.'] },
  { title: 'Initials', prompt: 'Read a line and print the uppercase first letter of each word, with nothing between them. Words are separated by one or more spaces.', in: 'One line of text.', out: 'The initials.', fields: { text: 'line' },
    ex: [['grace brewster hopper\n', 'GBH']], tests: [['repeated spaces', 'ada   lovelace\n', 'AL'], ['spaces at both ends', '  alan turing \n', 'AT'], ['one word', 'Plato\n', 'P'], ['an empty line', '\n', '']],
    ref: py`
text = input()
print("".join(word[0].upper() for word in text.split()))
`,
    bugs: [['single-space', 'each', 'Repeated spaces may be creating empty words.', 'Check what splitting gives you when two spaces are next to each other.', ['text.split()', 'text.split(" ")']], ['keeps-case', 'normal', 'The letters may be printed in their original case.', 'Compare the case of the input and the expected output.', ['.upper()', '']]],
    hints: ['What are the words when two spaces come together?', 'A word starts at a character that is not a space and comes first or follows a space. Extra spaces do not create words.', 'List the words your program finds in a line with spaces at both ends.'] },
  { title: 'Phrase palindrome', prompt: 'Read a line. Keep only the ASCII letters and digits, ignoring case. Print YES if what remains reads the same in both directions, otherwise NO. If nothing remains, print YES.', in: 'One line of text.', out: 'YES or NO.', fields: { text: 'line' },
    ex: [['Never odd or even!\n', 'YES']], tests: [['punctuation and case', 'A man, a plan, a canal: Panama\n', 'YES'], ['digits count', '1a2\n', 'NO'], ['only punctuation', '?!\n', 'YES'], ['almost a palindrome', 'abca\n', 'NO'], ['two different letters', 'ab\n', 'NO']],
    ref: py`
text = input()
kept = [ch for ch in text.lower() if ch.isascii() and ch.isalnum()]
print("YES" if kept == kept[::-1] else "NO")
`,
    bugs: [['spaces', 'normal', 'Spaces and punctuation may still be part of the comparison.', 'Print the cleaned text before you compare it.', [' if ch.isascii() and ch.isalnum()', '']], ['digits', 'normal', 'Digits may be removed together with the punctuation.', 'Read which characters are kept, then test 1a2.', ['ch.isalnum()', 'ch.isalpha()']], ['ends', 'each', 'Only the first and last characters may be compared.', 'Try a text whose ends match but whose middle does not.', ['kept == kept[::-1]', 'kept[:1] == kept[-1:]']]],
    hints: ['What does the text look like after cleaning, just before you compare?', 'Clean first, compare second. Every character has a partner at the same distance from the other end.', 'Write the cleaned form of abca and compare each pair, moving inward from both ends.'] },
  { title: 'Compress and expand', prompt: `Read a command, then a text of ASCII letters and digits.
compress: replace each run of equal letters with its length followed by the letter, so aaab becomes 3a1b.
expand: do the reverse. Counts may have several digits. Print INVALID if a count is zero or missing, or if digits are left at the end. A count may not start with 0.
An empty text gives an empty line.`, in: 'Line 1 is compress or expand. Line 2 is the text. For compress it has only letters.', out: 'The resulting text or INVALID.', fields: { command: 'line', text: 'line' },
    ex: [['compress\naaabcc\n', '3a1b2c'], ['expand\n2x11y\n', 'xxyyyyyyyyyyy']], tests: [['one letter', 'compress\nz\n', '1z'], ['an empty text', 'compress\n\n', ''], ['case matters', 'compress\naAA\n', '1a2A'], ['a zero count', 'expand\n0a\n', 'INVALID'], ['a missing count', 'expand\n2ab\n', 'INVALID'], ['digits at the end', 'expand\n2a3\n', 'INVALID'], ['a ten-letter run', 'compress\nqqqqqqqqqq\n', '10q']],
    ref: py`
import re

command = input()
text = input()
if command == "compress":
    out = ""
    run = 0
    for i, ch in enumerate(text):
        run += 1
        if i + 1 == len(text) or text[i + 1] != ch:
            out += str(run) + ch
            run = 0
    print(out)
elif re.fullmatch(r"([1-9][0-9]*[A-Za-z])*", text):
    print("".join(ch * int(n) for n, ch in re.findall(r"([0-9]+)([A-Za-z])", text)))
else:
    print("INVALID")
`,
    bugs: [['last-run', 'group', 'The last run may never be written.', 'What tells your loop that a run has ended when there is no next character?', ['i + 1 == len(text) or text[i + 1] != ch', 'i + 1 < len(text) and text[i + 1] != ch']], ['one-digit', 'group', 'Only one digit of a longer count may be used.', 'Follow what your program stores while it reads 11.', ['r"([0-9]+)([A-Za-z])"', 'r"([0-9])([A-Za-z])"']], ['accepts-any', 'each', 'Text that does not follow the pattern may be accepted.', 'Check the first character, the last character and every count.', ['re.fullmatch(r"([1-9][0-9]*[A-Za-z])*", text)', 'True']]],
    hints: ['What ends the last run in the text?', 'Compressing closes a run when the next character differs or there is none. Expanding collects digits until a letter arrives, then uses the whole number.', 'Trace expand on 2x11y and note the number you hold when you reach each letter. Then trace 2a3 and see what is left over.'] },
]);
