import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u12', slug: 'classes-objects', course: 'Programming Fundamentals', title: 'Classes and objects',
  concept: 'An object keeps its own data, and its methods protect the rules that data must follow.',
  keywords: ['class', 'object', 'instance', 'constructor', 'method', 'field', 'attribute', 'encapsulation', 'self', 'this'],
  adaptations: { C: 'C has no classes. Use a struct for the data and functions that take a pointer to it.', JavaScript: 'JavaScript numbers and objects work here without type declarations. Use class and constructor.' },
  invariants: [
    ['own', 'Each instance has its own copy of its fields.', 'Changing one object leaves the others alone. A value shared by the whole class behaves differently, because every object sees the change.'],
    ['valid', 'Every method leaves the object in a valid state.', 'If a request would break a rule, the method limits or refuses it. Code outside the class then never has to repair the object.'],
    ['construct', 'The constructor gives every field its first value.', 'A field that was not set there does not hold the argument, even if the names look alike.'],
  ],
}, [
  { title: 'A book', prompt: 'Create a class Book whose constructor takes a title and a page count. Read both, create a Book and print its title, a space, then the page count in parentheses. Read the values from the object.', in: 'Line 1 is the title. Line 2 is the page count.', out: 'TITLE (PAGES)', fields: { title: 'line', pages: 'int' },
    ex: [['Dune\n412\n', 'Dune (412)']], tests: [['a title with spaces', 'The Hobbit\n310\n', 'The Hobbit (310)'], ['one page', 'Note\n1\n', 'Note (1)'], ['a title that is a number', '1984\n328\n', '1984 (328)']],
    ref: py`
class Book:
    def __init__(self, title, pages):
        self.title = title
        self.pages = pages


book = Book(input(), int(input()))
print(f"{book.title} ({book.pages})")
`,
    bugs: [['swapped', 'construct', 'The two constructor arguments may be stored in each other’s field.', 'Match each argument with the field it is assigned to.', ['self.title = title', 'self.title = pages', 'self.pages = pages', 'self.pages = title']], ['format', 'construct', 'The parentheses may be missing.', 'Compare your output with the example one character at a time.', ['({book.pages})', '{book.pages}']]],
    hints: ['Which line stores the title inside the new object?', 'The constructor receives values and saves them in fields. Later code reads the fields from the object.', 'After creating the book, print each field on its own and compare it with the input.'], rules: ['Use a class, or a struct in C'] },
  { title: 'Independent counters', prompt: 'Build a class Counter that starts at 0 and has increment and reset. Create two counters, A and B. Read commands, one per line: inc A, inc B, reset A or reset B. Print the final values of A and B.', in: 'One command per line, possibly none.', out: 'Two integers separated by a space.', fields: { rows: 'lines' },
    ex: [['inc A\ninc A\ninc B\n', '2 1']], tests: [['no commands', '', '0 0'], ['reset affects one counter', 'inc A\ninc B\nreset A\n', '0 1'], ['increment after a reset', 'inc A\ninc A\nreset A\ninc A\n', '1 0'], ['reset at zero', 'reset B\n', '0 0']],
    ref: py`
import sys


class Counter:
    def __init__(self):
        self.value = 0

    def increment(self):
        self.value += 1

    def reset(self):
        self.value = 0


counters = {"A": Counter(), "B": Counter()}
for row in sys.stdin.read().splitlines():
    action, name = row.split()
    if action == "inc":
        counters[name].increment()
    else:
        counters[name].reset()
print(counters["A"].value, counters["B"].value)
`,
    bugs: [['shared', 'own', 'Both names may refer to the same counter.', 'Count how many counters your program creates.', ['counters = {"A": Counter(), "B": Counter()}', 'counters = dict.fromkeys("AB", Counter())']], ['reset-all', 'own', 'A reset may be clearing both counters.', 'Which object should a reset change?', ['        counters[name].reset()', '        counters["A"].reset()\n        counters["B"].reset()']]],
    hints: ['After inc A, should B change?', 'Creating an object twice gives two separate sets of fields. Giving one object two names does not.', 'Trace inc A, inc B, reset A and write both values after each command.'], rules: ['Use a class, or a struct in C'] },
  { title: 'Water tank', prompt: 'Build a class Tank with a capacity. It starts empty. fill V adds up to V units without passing the capacity. drain V removes up to V units without going below 0. Both return how much was actually moved. Read the capacity, then commands. After each command print the amount moved, a space, then the level.', in: 'Line 1 is the capacity. Each later line is fill V or drain V with V at least 0.', out: 'One line per command.', fields: { capacity: 'int', ops: 'lines' },
    ex: [['10\nfill 7\nfill 7\ndrain 4\n', '7 7\n3 10\n4 6']], tests: [['draining an empty tank', '5\ndrain 3\n', '0 0'], ['filling exactly to the top', '5\nfill 5\nfill 1\n', '5 5\n0 5'], ['draining more than the level', '9\nfill 2\ndrain 8\n', '2 2\n2 0'], ['a tank with no room', '0\nfill 4\n', '0 0']],
    ref: py`
import sys


class Tank:
    def __init__(self, capacity):
        self.capacity = capacity
        self.level = 0

    def fill(self, amount):
        moved = min(amount, self.capacity - self.level)
        self.level += moved
        return moved

    def drain(self, amount):
        moved = min(amount, self.level)
        self.level -= moved
        return moved


tank = Tank(int(input()))
for op in sys.stdin.read().splitlines():
    name, amount = op.split()
    moved = tank.fill(int(amount)) if name == "fill" else tank.drain(int(amount))
    print(moved, tank.level)
`,
    bugs: [['requested', 'valid', 'The method may return the amount requested, not the amount moved.', 'When only 3 units fit, what should fill return?', ['        self.level += moved\n        return moved', '        self.level += moved\n        return amount']], ['capacity-only', 'valid', 'The remaining room may be measured from an empty tank every time.', 'How much room is left when the tank is not empty?', ['self.capacity - self.level', 'self.capacity']], ['below-zero', 'valid', 'The level may drop below zero.', 'Drain an empty tank and look at its level.', ['min(amount, self.level)', 'amount']]],
    hints: ['How much room is left before the second fill?', 'Both methods move the smaller of two amounts: what was asked for and what is possible. They change the level by exactly that amount.', 'For each command write the request, the possible amount, the amount moved and the new level.'], rules: ['Use a class, or a struct in C'] },
  { title: 'Library catalog', prompt: `Build a catalog of books with unique IDs. Commands, one per line:
add ID, checkout ID, return ID.
Print OK if the command succeeds. Print REJECTED, and change nothing, if add repeats an ID, if checkout names an unknown or checked-out book, or if return names an unknown book or one that is not checked out. After all commands, print how many books are available.`, in: 'One command per line, possibly none.', out: 'One line per command, then the number available.', fields: { ops: 'lines' },
    ex: [['add b1\ncheckout b1\ncheckout b1\nreturn b1\n', 'OK\nOK\nREJECTED\nOK\n1']], tests: [['no commands', '', '0'], ['a repeated ID', 'add x\nadd x\n', 'OK\nREJECTED\n1'], ['adding a checked-out ID again', 'add x\ncheckout x\nadd x\ncheckout x\n', 'OK\nOK\nREJECTED\nREJECTED\n0'], ['returning a book on the shelf', 'add x\nreturn x\n', 'OK\nREJECTED\n1'], ['an unknown book', 'checkout z\nreturn z\n', 'REJECTED\nREJECTED\n0']],
    ref: py`
import sys


class Catalog:
    def __init__(self):
        self.available = {}

    def add(self, book):
        if book in self.available:
            return False
        self.available[book] = True
        return True

    def checkout(self, book):
        if not self.available.get(book, False):
            return False
        self.available[book] = False
        return True

    def give_back(self, book):
        if self.available.get(book, True):
            return False
        self.available[book] = True
        return True


catalog = Catalog()
actions = {"add": catalog.add, "checkout": catalog.checkout, "return": catalog.give_back}
for op in sys.stdin.read().splitlines():
    name, book = op.split()
    print("OK" if actions[name](book) else "REJECTED")
print(sum(catalog.available.values()))
`,
    bugs: [['re-add', 'valid', 'Adding an ID again may put a checked-out book back on the shelf.', 'What does add do when the ID is known but the book is out?', ['if book in self.available:', 'if self.available.get(book, False):']], ['stray-return', 'valid', 'A return may be accepted for a book that is not checked out.', 'Which two situations should make a return fail?', ['if self.available.get(book, True):', 'if book not in self.available:']]],
    hints: ['Which states can a book be in, and which command is allowed in each?', 'Each ID is unknown, on the shelf or checked out. Every command is allowed in exactly one of those states and moves the book to another.', 'Draw the three states with arrows for the commands. Any arrow you did not draw is a rejection.'], rules: ['Use a class, or a struct in C'] },
]);
