import { py, unit } from '../../../scripts/units/author.mjs';

export default unit({
  id: 'u13', slug: 'inheritance', course: 'Programming Fundamentals', title: 'Inheritance and polymorphism',
  concept: 'A subclass reuses what its parent sets up and replaces only the behavior that differs.',
  keywords: ['inherit', 'inheritance', 'polymorphism', 'subclass', 'superclass', 'override', 'extends', 'super', 'abstract', 'interface', 'virtual'],
  adaptations: { C: 'C has no inheritance. Put the shared struct first inside each specific struct, and use a function pointer or a type tag to choose the pay function.', 'C++': 'Mark the shared operation virtual, and use pointers or references so the right version is chosen.', 'C#': 'Mark the parent method virtual or abstract, and the child method override.', JavaScript: 'Call super(...) in the constructor before using this.' },
  invariants: [
    ['parent', 'The parent constructor sets the parent fields, and the child constructor sets only its own.', 'If the parent part is never set up, inherited fields have no value. Calling the parent constructor avoids repeating its work.'],
    ['dispatch', 'The method that runs is chosen by the kind of object, not by the kind of variable.', 'Code that loops over mixed objects can make the same call on each one. Every object answers in its own way.'],
    ['rule', 'Each subclass calculates with its own rule, and invalid data never becomes an object.', 'Rules that hold for every employee belong in the parent. Rules for one kind belong in that child.'],
  ],
}, [
  { title: 'A named contractor', prompt: 'Create a class Employee that stores a name, and a class Contractor that inherits from it and also stores an agency. Read both values, create a Contractor and print the name, then via, then the agency. The name must be stored by Employee.', in: 'Line 1 is the name. Line 2 is the agency.', out: 'NAME via AGENCY', fields: { name: 'line', agency: 'line' },
    ex: [['Noor\nBrightWorks\n', 'Noor via BrightWorks']], tests: [['a name with a space', 'Lee Park\nAcme\n', 'Lee Park via Acme'], ['an agency with a space', 'Io\nNorth Star\n', 'Io via North Star'], ['matching texts', 'Max\nMax\n', 'Max via Max']],
    ref: py`
class Employee:
    def __init__(self, name):
        self.name = name


class Contractor(Employee):
    def __init__(self, name, agency):
        super().__init__(name)
        self.agency = agency


worker = Contractor(input(), input())
print(worker.name, "via", worker.agency)
`,
    bugs: [['no-parent', 'parent', 'The parent constructor may never receive the name, so an empty one is stored.', 'Which constructor sets the name, and who passes it on?', ['super().__init__(name)', 'super().__init__("")']], ['agency-as-name', 'parent', 'The parent constructor may receive the agency.', 'Check the argument passed to the parent.', ['super().__init__(name)', 'super().__init__(agency)']]],
    hints: ['Which class is responsible for storing the name?', 'The child hands the name to the parent constructor, then stores only its own extra field.', 'Follow the name from the input into the child constructor, into the parent, and into the field.'], rules: ['Use inheritance, or composition with structs in C'] },
  { title: 'Contractor pay', prompt: 'Extend Employee, which stores a name, with a Contractor that also stores hours and an hourly rate and has a pay method. Do not store the name again in Contractor. Print the name, a colon, a space, then the pay.', in: 'Line 1 is the name. Line 2 has hours and rate.', out: 'NAME: PAY', fields: { name: 'line', work: 'ints' },
    ex: [['Noor\n12 30\n', 'Noor: 360']], tests: [['no hours', 'Al\n0 50\n', 'Al: 0'], ['one hour', 'Al Bo\n1 45\n', 'Al Bo: 45'], ['many hours', 'Cy\n60 10\n', 'Cy: 600']],
    ref: py`
class Employee:
    def __init__(self, name):
        self.name = name


class Contractor(Employee):
    def __init__(self, name, hours, rate):
        super().__init__(name)
        self.hours = hours
        self.rate = rate

    def pay(self):
        return self.hours * self.rate


name = input()
hours, rate = [int(x) for x in input().split()]
worker = Contractor(name, hours, rate)
print(f"{worker.name}: {worker.pay()}")
`,
    bugs: [['adds', 'rule', 'The hours and the rate may be added.', 'How much is earned for zero hours?', ['self.hours * self.rate', 'self.hours + self.rate']], ['rate-only', 'rule', 'The pay may ignore the hours.', 'Compare one hour with twelve hours.', ['return self.hours * self.rate', 'return self.rate']]],
    hints: ['Which fields belong only to a contractor?', 'The child adds hours and a rate and builds its pay from them. The name stays where the parent put it.', 'Check the pay for 0 hours and for 1 hour before trying larger values.'], rules: ['Use inheritance, or composition with structs in C', 'Store the name only once'] },
  { title: 'One pay operation', prompt: `Salaried employees earn a fixed weekly amount. Hourly employees earn hours times rate. Give both kinds the same pay operation and add up the weekly pay of a mixed team.
Each line is salaried NAME AMOUNT or hourly NAME HOURS RATE.`, in: 'One employee per line, possibly none.', out: 'The total weekly pay.', fields: { rows: 'lines' },
    ex: [['salaried ana 900\nhourly ben 10 20\n', '1100']], tests: [['no employees', '', '0'], ['only hourly', 'hourly a 1 5\nhourly b 2 5\n', '15'], ['only salaried', 'salaried a 300\nsalaried b 400\n', '700'], ['no hours worked', 'hourly a 0 99\nsalaried b 1\n', '1']],
    ref: py`
import sys


class Salaried:
    def __init__(self, amount):
        self.amount = amount

    def pay(self):
        return self.amount


class Hourly:
    def __init__(self, hours, rate):
        self.hours = hours
        self.rate = rate

    def pay(self):
        return self.hours * self.rate


team = []
for row in sys.stdin.read().splitlines():
    kind, _, *values = row.split()
    values = [int(v) for v in values]
    team.append(Salaried(*values) if kind == "salaried" else Hourly(*values))
print(sum(worker.pay() for worker in team))
`,
    bugs: [['ignores-hours', 'dispatch', 'Hourly employees may be paid as if they were salaried.', 'Which pay method runs for an hourly employee?', ['return self.hours * self.rate', 'return self.rate']], ['last-only', 'dispatch', 'Only the last employee may be counted.', 'How many employees does the team hold at the end?', ['    team.append(Salaried(*values) if kind == "salaried" else Hourly(*values))', '    team = [Salaried(*values) if kind == "salaried" else Hourly(*values)]']]],
    hints: ['Does the loop that adds up pay need to know which kind each employee is?', 'Both kinds answer the same call in their own way, so the loop makes one call for everyone.', 'Create one employee of each kind and print the two results before adding them.'], rules: ['Give both kinds the same operation name'] },
  { title: 'Payroll with overtime', prompt: `Amounts are in whole cents. Each line is one of:
salaried NAME WEEKLY
hourly NAME HOURS RATE
bonus NAME AMOUNT
Hours above 40 are paid at 1.5 times the rate, and any half cent in a person's pay is rounded down. A bonus is added once to a person who already exists. Print REJECTED and change nothing if a number is negative, a name is added twice, or a bonus names an unknown person. At the end print each name and pay in the order added.`, in: 'One line per action, possibly none.', out: 'A REJECTED line for each refused action, then one line per person.', fields: { rows: 'lines' },
    ex: [['hourly ben 42 1001\nsalaried ana 90000\nbonus ana 500\n', 'ben 43043\nana 90500', '40 x 1001 + 2 x 1001 x 1.5']], tests: [['exactly 40 hours', 'hourly a 40 100\n', 'a 4000'], ['a half cent is dropped', 'hourly a 41 1001\n', 'a 41541'], ['negative data', 'hourly a -1 100\nsalaried b -5\n', 'REJECTED\nREJECTED'], ['a bonus for an unknown person', 'bonus z 5\nsalaried z 10\n', 'REJECTED\nz 10'], ['a repeated name', 'salaried a 10\nhourly a 1 1\n', 'REJECTED\na 10'], ['two bonuses', 'salaried a 10\nbonus a 1\nbonus a 2\n', 'a 13']],
    ref: py`
import sys


class Employee:
    def __init__(self):
        self.bonus = 0

    def total(self):
        return self.base() + self.bonus


class Salaried(Employee):
    def __init__(self, weekly):
        super().__init__()
        self.weekly = weekly

    def base(self):
        return self.weekly


class Hourly(Employee):
    def __init__(self, hours, rate):
        super().__init__()
        self.hours = hours
        self.rate = rate

    def base(self):
        extra = max(0, self.hours - 40)
        return self.hours * self.rate + extra * self.rate // 2


staff = {}
for row in sys.stdin.read().splitlines():
    kind, name, *values = row.split()
    values = [int(v) for v in values]
    if min(values) < 0 or (name in staff) != (kind == "bonus"):
        print("REJECTED")
    elif kind == "bonus":
        staff[name].bonus += values[0]
    else:
        staff[name] = Salaried(*values) if kind == "salaried" else Hourly(*values)
for name, worker in staff.items():
    print(name, worker.total())
`,
    bugs: [['no-overtime', 'rule', 'Hours above 40 may be paid at the normal rate.', 'Compare the pay for 40 and 41 hours. How much should the last hour add?', ['extra * self.rate // 2', '0']], ['all-overtime', 'rule', 'Every hour may be paid at the overtime rate once the total passes 40.', 'Which hours earn the higher rate, all of them or only those above 40?', ['extra = max(0, self.hours - 40)', 'extra = self.hours if self.hours > 40 else 0']], ['bonus-replaces', 'parent', 'A second bonus may replace the first.', 'What is stored before the second bonus arrives?', ['.bonus += values[0]', '.bonus = values[0]']]],
    hints: ['How much does hour 41 add compared with hour 40?', 'The parent handles what everyone shares, such as bonuses. Each child provides its own base pay, and only the hours above 40 earn the extra half.', 'Work out 41 hours at 1001 in two parts: all hours at the normal rate, then half the rate for the extra hour.'], rules: ['Use a shared parent or a shared struct in C', 'Use whole cents, not decimals'] },
]);
