// Beginner-friendly explanations for messages that compilers and runtimes really print.
// Each entry gives a hint (a question), the concept behind it and a place to look. None of them
// contains a finished line of code. `{at}` becomes "on line 4" when the line is known, and `{name}`
// is a name taken from the learner's own program.
const COMPILE = [
  ['missing-semicolon', /expected ['‘];['’]|['‘];['’] expected|; expected/, {
    hint: 'Read the statement just before the place the message points to{at}. How does this language mark the end of a statement?',
    concept: 'Each statement needs its own ending mark. When it is missing, the compiler keeps reading into the next line, so the message often points just after the real place.',
    repair: 'Check the end of the statement on the reported line, then the end of the line above it.',
  }],
  ['missing-colon', /expected ':'/, {
    hint: 'Look at the line that opens a block{at}. What does Python need at the end of that line?',
    concept: 'A line that starts a block, such as a condition, a loop or a function, ends with a mark that says an indented block follows.',
    repair: 'Compare the end of the reported line with another block opener that already works in your program.',
  }],
  ['indentation', /IndentationError|TabError|unexpected indent|expected an indented block|unindent does not match/, {
    hint: 'Compare the spaces at the start of the lines around the message{at}. Which lines should belong to the same block?',
    concept: 'Python uses the spaces at the start of a line to decide which block it belongs to. Lines in one block start at the same column.',
    repair: 'Line up the reported line with the other lines of its block, and use spaces only.',
  }],
  ['undeclared-name', /was not declared in this scope|undeclared|cannot find symbol|CS0103|use of undeclared identifier/, {
    hint: 'Where does your program first create {name}? Compare the spelling with the place it is used{at}.',
    concept: 'A name exists only after it is declared, and only inside the block where that happens. Capital letters count as different letters.',
    repair: 'Find the declaration of {name}. Check its spelling, and check that it is not inside a smaller block than the line that uses it.',
  }],
  ['missing-return', /missing return statement|CS0161|control reaches end of non-void/, {
    hint: 'Follow each path through your function. Does every path hand back a value?',
    concept: 'A function that promises a value has to return one on every path, including the path where no condition was true.',
    repair: 'Look at what happens after the last condition or loop in that function.',
  }],
  ['type-mismatch', /incompatible types|cannot convert|invalid conversion|CS0029|CS0266|CS1503|lossy conversion|incompatible pointer|incompatible integer/, {
    hint: 'Which two types meet in this statement{at}? Is the value on one side the type the other side expects?',
    concept: 'A variable declared with one type accepts only values the language can store in that type. Some conversions must be written out so nothing is lost by accident.',
    repair: 'Write down the type of each part of the reported statement, then find the first place where they differ.',
  }],
  ['unclosed', /was never closed|unterminated|unexpected EOF|reached end of file|EOL while scanning|missing terminating|unclosed|expected ['‘]?[})]['’]?|['‘]\)['’] expected|CS1513|CS1010|CS1026|Unexpected end of input|missing \) after|does not match opening parenthesis/, {
    hint: 'Count the opening and closing marks near the message{at}. Does each bracket and quote have a partner?',
    concept: 'Brackets and quotes come in pairs. When one is left open, everything after it is read as part of the same piece.',
    repair: 'Start at the reported line and move upward until you find a bracket or quote without its partner.',
  }],
];
const COMPILE_OTHER = {
  hint: 'Read the first message only, then the part of your program it points to{at}. What did the language expect to see there?',
  concept: 'Later messages are often caused by the first one. The language reports where it stopped understanding, which can be just after the real place.',
  repair: 'Compare the reported line with a similar line that works, one symbol at a time.',
};

// The third value is false when the message names a symptom that has several usual causes.
const RUNTIME = [
  ['input-conversion', /can only concatenate str|must be str, not|unsupported operand type\(s\) for [^\n]*'str'|not supported between instances of '(?:str' and '(?:int|float)|(?:int|float)' and 'str)'|'str' object cannot be interpreted as an integer|can't multiply sequence by non-int of type 'str'/, true, {
    hint: 'What type does a value have right after it is read{at}? Is it a number yet?',
    concept: 'Input arrives as text. Text and numbers follow different rules, so a value has to be converted before you calculate or compare with it.',
    repair: 'Find where the value is read and check whether it becomes a number before the reported line uses it.',
  }],
  ['number-format', /invalid literal for int|could not convert string to float|NumberFormatException|FormatException|InputMismatchException|invalid_argument/, true, {
    hint: 'Which text is your program trying to turn into a number{at}? Could it hold a space, a word or nothing at all?',
    concept: 'Converting works only when the whole piece of text looks like a number. A line with several values has to be split first.',
    repair: 'Look at how the line is split before the conversion, and compare it with the input description.',
  }],
  ['index-range', /IndexError|ArrayIndexOutOfBounds|StringIndexOutOfBounds|IndexOutOfBounds|IndexOutOfRange|ArgumentOutOfRange|out_of_range|vector::_M_range_check/, true, {
    hint: 'What are the first and last positions that exist here{at}? Which position is your program asking for?',
    concept: 'Positions start at zero, so the last one is one less than the length. An empty collection has no positions at all.',
    repair: 'Write down the length and the position at the moment it stops. Then check the loop bound or the condition that guards the access.',
  }],
  ['division-by-zero', /ZeroDivisionError|\/ by zero|DivideByZero|SIGFPE/, true, {
    hint: 'What is the value you divide by just before the program stops{at}? For which input could it be zero?',
    concept: 'Division by zero has no result, so the program stops. Totals and counts are often zero when there is no data.',
    repair: 'Find the divisor on the reported line and decide what the exercise asks for when it is zero.',
  }],
  ['recursion-limit', /RecursionError|StackOverflow|Maximum call stack/, true, {
    hint: 'Which call should be the last one? Does each call move closer to it?',
    concept: 'Every call waits for the call it makes. Without a case that stops, or when a call does not get smaller, the waiting calls use up all the space.',
    repair: 'Check the condition that ends the recursion, then check how the argument changes in the next call.',
  }],
  ['missing-value', /'NoneType'|NullPointerException|NullReferenceException|Cannot read propert(?:y|ies) of (?:undefined|null)/, true, {
    hint: 'Which variable has no value at that moment{at}? What was supposed to give it one?',
    concept: 'A name can exist while holding nothing. This happens when a function returns no value, a search finds nothing, or the end of a chain is reached.',
    repair: 'Follow that variable back to the last place it was set, and check the case where there is nothing to find.',
  }],
  ['name-not-set', /UnboundLocalError|NameError|ReferenceError/, true, {
    hint: 'Where does {name} get its first value? Does that line run before it is used{at}?',
    concept: 'A name exists only after a line that sets it has run. A line inside a condition or loop may not run at all.',
    repair: 'Check the spelling of {name}, then check that it is set on every path that reaches the reported line.',
  }],
  ['end-of-input', /EOFError|NoSuchElementException/, true, {
    hint: 'How many lines does the input have, and how many does your program read?',
    concept: 'Each read takes the next unread line. When none are left, there is nothing to return.',
    repair: 'Count the reads for the smallest input the description allows, and check the condition that ends your reading loop.',
  }],
  ['missing-key', /KeyError|KeyNotFoundException/, true, {
    hint: 'Which key is your program looking for{at}? Has it been stored by then?',
    concept: 'Looking up a key works only after something was stored under exactly that key.',
    repair: 'Check what your program does the first time it meets a new key.',
  }],
  ['memory-access', /SIGSEGV|Segmentation fault|SIGABRT|free\(\)|munmap_chunk/, false, {
    hint: 'Which array position or pointer is used last before the program stops? Is it still inside the space you reserved?',
    concept: 'C and C++ do not check positions for you. Using a place outside the reserved space, or calling a function without an end, can stop the program at a line that looks fine.',
    repair: 'Check each loop bound against the size of the array, check each pointer before you follow it, and check that every recursive call can stop.',
  }],
  ['type-of-value', /TypeError|ClassCastException|InvalidCastException/, false, {
    hint: 'What type does each value have on that line{at}? Does the operation work for those types?',
    concept: 'An operation works only for certain types. The message names the types it received.',
    repair: 'Print the values just before the reported line and compare them with what the operation needs.',
  }],
];

const TIMEOUT = {
  hint: 'Which condition ends your loop, and which line moves it closer to that end?',
  concept: 'A loop or recursive call stops only when something it checks changes. If nothing changes, or the work grows very quickly with the input, the time runs out.',
  repair: 'Trace the loop variable for three passes. Check that it changes on every path, including the ones that skip ahead.',
};
const OUTPUT_LIMIT = {
  hint: 'Which line prints over and over? What should make it stop?',
  concept: 'A print inside a loop runs once per pass. A loop that does not end keeps printing until the limit is reached.',
  repair: 'Check the condition of the loop around the print, then trace it for the smallest input.',
};

const nameIn = (text) => (
  text.match(/['‘"]([A-Za-z_]\w{0,40})['’"] (?:was not declared|undeclared|is not defined)/)
  ?? text.match(/(?:symbol:\s+variable|name|local variable|identifier|variable) ['‘"]?([A-Za-z_]\w{0,40})/)
  ?? text.match(/ReferenceError: ([A-Za-z_$][\w$]{0,40}) is not defined/))?.[1] ?? null;

function fill(texts, { line, name }) {
  const put = (text) => text.replaceAll('{at}', line ? ` on line ${line}` : '')
    .replaceAll('{name}', name ? `"${name}"` : 'that name');
  return { hint: put(texts.hint), concept: put(texts.concept), repair: put(texts.repair) };
}
const find = (table, text) => table.find(([, pattern]) => pattern.test(text)) ?? null;

export function explainCompile({ compilerOutput, line }) {
  // Only the first error is reliable. Later ones often follow from it.
  const text = compilerOutput.slice(0, 4000);
  const found = find(COMPILE, text.split('\n').find((l) => find(COMPILE, l)) ?? '');
  return { category: found?.[0] ?? 'syntax', confident: Boolean(found), texts: fill(found?.[2] ?? COMPILE_OTHER, { line, name: nameIn(text) }) };
}

/**
 * Explain a run that stopped early. Returns null when the message names nothing recognizable, because
 * stopping alone does not show why. `visible` is false when the message came from a private case,
 * whose text may repeat its input.
 */
export function explainStop({ status, stderr = '', signal, line, visible }) {
  if (status === 'timeout') return { category: 'time-limit', confident: true, texts: TIMEOUT };
  if (status === 'output_limit') return { category: 'output-limit', confident: true, texts: OUTPUT_LIMIT };
  const text = `${stderr}\n${signal ?? ''}`;
  const found = find(RUNTIME, text);
  return found && { category: found[0], confident: found[2], texts: fill(found[3], { line, name: visible ? nameIn(text) : null }) };
}
