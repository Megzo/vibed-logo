// Issue #6: infix arithmetic, variables (make, :name) and print, through run().

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defaultMaxOutput, run } from '../src/interpreter.js';

test('print 2 + 3 * 4 prints 14: * binds tighter than +', () => {
  const result = run('print 2 + 3 * 4');
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['14']);
});

test('* and / bind tighter than + and -, and one precedence goes left to right', () => {
  const cases = [
    ['print 2 + 12 / 3', ['6']],
    ['print 12 / 3 * 2', ['8']],
    ['print 10 - 2 * 3', ['4']],
    ['print 10 - 4 - 3', ['3']],
  ];
  for (const [source, output] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, output, source);
  }
});

test('parentheses group, and a minus sign in front of a value negates it', () => {
  assert.deepEqual(run('print (2 + 3) * 4').output, ['20']);
  assert.deepEqual(run('print -3 + 5').output, ['2']);
  assert.deepEqual(run('print 10 - 4 - 3 print 24 / 4 / 2 print 2 * (3 + (4 - 1))').output, ['3', '3', '12']);
  // Negation binds to the one value after it, as in UCBLogo: - 3 + 4 is (-3) + 4.
  assert.deepEqual(run('print - 3 + 4 print 2 * -3 print 2*-3 print - - 3 print (-3)').output, ['1', '-6', '-6', '3', '-3']);
});

// UCBLogo's rule: a minus sign is a difference after a complete expression, unless it has
// a space before it and none after it; then, and wherever a value is expected, it negates.
test('the minus sign follows UCBLogo: fd -10 and fd - 10 go back, 3 -1 is two values', () => {
  for (const source of ['fd -10', 'fd - 10', 'fd -(10)', 'make "d 10 fd -:d']) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.equal(result.turtle.y, -10, source);
  }
  // A difference: spaces on both sides, or on neither, or only after it.
  for (const source of ['fd 13 - 3', 'fd 13-3', 'fd 13- 3']) assert.equal(run(source).turtle.y, 10, source);
  // A space before and none after: a negative number, so 3 -1 is 3 and then -1.
  const two = run('print 3 -1');
  assert.deepEqual(two.output, []);
  assert.equal(two.error.code, 'noCommand');
  assert.equal(two.error.params.value, '-1');
  assert.deepEqual([two.error.line, two.error.col], [1, 9]);
  assert.equal(run('make "x 1 print 3 -:x').error.code, 'noCommand');
  assert.equal(run('fd 10 -5').error.code, 'noCommand');
});

// A minus sign straight after a ), a variable or a number has a complete expression and
// no space before it, so it is a difference; with a space before it, it still negates.
test('a minus sign straight after ), :x or a number is a difference', () => {
  const cases = [
    ['print (2 + 3)-4', ['1']],
    ['make "x 1 print (3)-:x', ['2']],
    ['make "x 1 print :x-1', ['0']],
    ['print (2 + 3)-(1)', ['4']],
    ['print 5-4', ['1']],
    ['print (2 + 3) - 4', ['1']],
    ['print (2 + 3)- 4', ['1']],
  ];
  for (const [source, output] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, output, source);
  }
  // A space before it and none after: a negative value, so two values.
  for (const source of ['print (2 + 3) -4', 'make "x 1 print (3) -:x', 'make "x 1 print :x -1']) {
    assert.equal(run(source).error.code, 'noCommand', source);
  }
});

test('the operators are numbers only, and an operator without a value is missing an input', () => {
  const word = run('print "a + 1').error;
  assert.equal(word.code, 'wrongInputType');
  assert.deepEqual([word.params.name, word.params.value, word.line, word.col], ['+', '"a', 1, 7]);
  const missing = run('print 2 +').error;
  assert.equal(missing.code, 'notEnoughInputs');
  assert.deepEqual([missing.params.name, missing.line, missing.col], ['+', 1, 9]);
  assert.equal(run('print (2 *)').error.code, 'notEnoughInputs');
  assert.equal(run('print * 2').error.code, 'notEnoughInputs');
  assert.equal(run('print -').error.code, 'notEnoughInputs');
  assert.equal(run('print - "a').error.code, 'wrongInputType');
});

test('an unclosed or stray parenthesis is unmatchedBracket, and nothing runs', () => {
  const open = run('fd 10\nprint (2 + 3');
  assert.equal(open.error.code, 'unmatchedBracket');
  assert.deepEqual([open.error.params.bracket, open.error.line, open.error.col], ['(', 2, 7]);
  assert.equal(open.error.message, 'This ( is never closed with a ).');
  assert.deepEqual(open.segments, []);
  const stray = run('print 2 + 3)');
  assert.equal(stray.error.code, 'unmatchedBracket');
  assert.equal(stray.error.message, 'This ) has no ( to close.');
  // A parenthesis cannot close across a list.
  assert.equal(run('repeat 2 [fd (1] fd 2)').error.code, 'unmatchedBracket');
});

test('empty parentheses miss a value, and a second value inside them is one too many', () => {
  const empty = run('fd 10\nprint ()');
  assert.equal(empty.error.code, 'emptyParentheses');
  assert.deepEqual([empty.error.line, empty.error.col], [2, 7]);
  assert.equal(empty.error.message, 'These parentheses ( ) are empty. Put something between them.');
  assert.deepEqual(empty.segments, []);
  assert.equal(run('fd (( ))').error.code, 'emptyParentheses');
  const extra = run('print (2 3)');
  assert.equal(extra.error.code, 'tooMuchInParentheses');
  assert.deepEqual([extra.error.line, extra.error.col], [1, 10]);
  assert.equal(extra.error.message, 'Use just one command or one value inside these parentheses.');
  const instruction = run('make "x 1 (print 1 :x)').error;
  assert.deepEqual([instruction.code, instruction.col], ['tooMuchInParentheses', 20]);
  const list = run('print (1 + 2 [a (b])').error;
  assert.deepEqual([list.code, list.col], ['tooMuchInParentheses', 14]);
  // Not closed at all: still the unclosed (.
  for (const source of ['print (2 3', 'print (2 [3)]', 'repeat 2 [print (2 3] print 1)']) {
    const { error } = run(source);
    assert.deepEqual([error.code, error.params.bracket], ['unmatchedBracket', '('], source);
  }
});

test('a sum is a value, not an instruction', () => {
  const { error } = run('(2 + 3) * 4');
  assert.equal(error.code, 'noCommand');
  assert.equal(error.params.value, '(2 + 3) * 4');
});

test('deep parentheses are tooDeep, and long sums and minus chains do not overflow the stack', () => {
  const deep = run(`print ${'('.repeat(101)}1${')'.repeat(101)}`).error;
  assert.equal(deep.code, 'tooDeep');
  assert.equal(deep.message, 'There are too many ( ) inside each other here.');
  assert.deepEqual(run(`print ${'('.repeat(100)}1${')'.repeat(100)}`).output, ['1']);
  assert.deepEqual(run(`print 0${' + 1'.repeat(100000)}`).output, ['100000']);
  assert.deepEqual(run(`print ${'- '.repeat(100001)}1`).output, ['-1']);
});

test('division by zero is a divideByZero error at the /, keeping what was drawn before it', () => {
  const result = run('fd 10\nprint 1 / 0');
  assert.equal(result.error.code, 'divideByZero');
  assert.deepEqual([result.error.line, result.error.col], [2, 9]);
  assert.equal(result.error.message, 'I can’t divide by zero.');
  assert.equal(result.segments.length, 1);
  assert.equal(run('print 0 / 0').error.code, 'divideByZero');
  assert.equal(run('print 1 / (2 - 2)').error.code, 'divideByZero');
});

test('a result too big to be a number is numberTooBig', () => {
  const big = '1' + '0'.repeat(200);
  assert.equal(run(`print ${big} * ${big}`).error.code, 'numberTooBig');
  assert.equal(run(`print ${big}${'0'.repeat(200)}`).error.code, 'numberTooBig');
});

test('make "side 50 repeat 4 [fd :side * 2 rt 90] draws a square of 100', () => {
  const result = run('make "side 50 repeat 4 [fd :side * 2 rt 90]');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 4);
  for (const { x1, y1, x2, y2 } of result.segments) {
    assert.ok(Math.abs(Math.hypot(x2 - x1, y2 - y1) - 100) < 1e-9);
  }
  assert.ok(Math.abs(result.turtle.x) < 1e-9 && Math.abs(result.turtle.y) < 1e-9);
});

test('reading a variable that has no value is unsetVariable at its line, after what was drawn', () => {
  const result = run('fd 10\nfd :nothing');
  assert.equal(result.error.code, 'unsetVariable');
  assert.equal(result.error.params.name, 'nothing');
  assert.deepEqual([result.error.line, result.error.col], [2, 4]);
  assert.equal(result.error.message, 'The variable “:nothing” has no value yet.');
  assert.equal(result.segments.length, 1);
});

test('legyen "a 10 ki :a prints 10, and variable names ignore case and accents', () => {
  assert.deepEqual(run('legyen "a 10 ki :a').output, ['10']);
  assert.deepEqual(run('legyen "szám 5 kiír :szam').output, ['5']);
  assert.deepEqual(run('make "Szám 5 print :SZÁM print :szám').output, ['5', '5']);
});

// As in UCBLogo, a name after a colon runs up to a space, a bracket, a parenthesis, a `;`
// or an infix operator, so it may hold a quote or other punctuation.
test('a variable name may hold punctuation, and still ends at an operator or a parenthesis', () => {
  const cases = [
    ['make "a"b 2 print :a"b', ['2']],
    ['make "x! 3 print :x!+1 print (:x!)', ['4', '3']],
    ['make "a,b 4 print :a,b*2 ; a comment', ['8']],
    ['make "x 5 print :x-1 print :x/5', ['4', '1']],
  ];
  for (const [source, output] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, output, source);
  }
});

test('a variable can be changed, also from its own value, and holds a word too', () => {
  const result = run('make "n 1 repeat 3 [make "n :n * 2] print :n make "n "hello print :n');
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['8', 'hello']);
});

test('every run starts with no variables and no output', () => {
  assert.deepEqual(run('make "x 1 print :x').output, ['1']);
  const again = run('print :x');
  assert.equal(again.error.code, 'unsetVariable');
  assert.deepEqual(again.output, []);
  assert.deepEqual(run('fd 10').output, []);
});

test('print and pr print numbers and words, each on its own line, and keep lines before an error', () => {
  const result = run('print 7 pr "hello pr "\nrepeat 2 [print repcount]\nprint 1 / 0');
  assert.deepEqual(result.output, ['7', 'hello', '', '1', '2']);
  assert.equal(result.error.code, 'divideByZero');
  // Numbers are printed as UCBLogo prints them, to 15 significant digits.
  assert.deepEqual(run('print 0.1 + 0.2 print 2 / 3 print 1 / 4 print -0 print 1.5 * 2').output, [
    '0.3',
    '0.666666666666667',
    '0.25',
    '0',
    '3',
  ]);
});

test('print and make take a number or a word, not a list', () => {
  for (const source of ['print [a b]', 'make "x [fd 10]']) {
    const { error } = run(source);
    assert.equal(error.code, 'wrongInputType', source);
    assert.equal(error.params.expected, 'numberOrWord', source);
  }
  assert.equal(run('print [a b]').error.message, '“print” needs a number or a word here. You entered “[a b]”.');
  assert.equal(run('make 5 5').error.code, 'wrongInputType');
});

test('a variable in a list keeps its colon, and the list is no instruction', () => {
  const { error } = run('[fd :x * 2]');
  assert.equal(error.code, 'noCommand');
  assert.equal(error.params.value, '[fd :x * 2]');
});

test('an instruction list in parentheses is still an instruction list', () => {
  const result = run('repeat 2 ([fd 10]) repeat 2 (([rt 90]))');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 2);
  assert.equal(result.turtle.y, 20);
  assert.equal(result.turtle.heading, 180);
  // A mistake inside it is a syntax error, so nothing runs.
  const wrong = run('fd 10 repeat 2 ([foo])');
  assert.equal(wrong.error.code, 'unknownCommand');
  assert.deepEqual(wrong.segments, []);
  // A list in a sum is still no number, and a command in parentheses still no list.
  assert.equal(run('repeat 2 ([fd 10] + 1)').error.code, 'wrongInputType');
  assert.equal(run('repeat 2 (fd 10)').error.code, 'notAList');
  assert.equal(run('repeat 2 ([fd 10]').error.code, 'unmatchedBracket');
});

test('a command in parentheses is an instruction, as in UCBLogo', () => {
  const result = run('(print 14) (fd 10) ((pr 2 + 3)) repeat 2 [(rt 45)]');
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['14', '5']);
  assert.equal(result.turtle.y, 10);
  assert.equal(result.turtle.heading, 90);
  const open = run('(fd 10');
  assert.equal(open.error.code, 'unmatchedBracket');
  assert.deepEqual([open.error.params.bracket, open.error.col], ['(', 1]);
  assert.equal(run('(fd)').error.code, 'notEnoughInputs');
  // A value in parentheses is still no instruction.
  assert.equal(run('(repcount)').error.code, 'noCommand');
});

test('a colon inside a variable name is part of it, as in UCBLogo', () => {
  const result = run('make "my:side 5 print :my:side fd :my:side * 2');
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['5']);
  assert.equal(result.turtle.y, 10);
  const unset = run('make "my 5 print :my:side').error;
  assert.equal(unset.code, 'unsetVariable');
  assert.equal(unset.params.name, 'my:side');
});

test('a number literal too big to be a number is numberTooBig as an operand and in make', () => {
  const huge = '1' + '0'.repeat(400);
  const divided = run(`fd 10\nprint 1 / ${huge}`);
  assert.equal(divided.error.code, 'numberTooBig');
  assert.deepEqual([divided.error.line, divided.error.col], [2, 11]);
  assert.deepEqual(divided.output, []);
  assert.equal(divided.segments.length, 1);
  assert.equal(run(`print -${huge} * 0`).error.code, 'numberTooBig');
  assert.equal(run(`print - ${huge} + 1`).error.code, 'numberTooBig');
  for (const value of [huge, `-${huge}`]) {
    const made = run(`fd 10 make "x ${value} print :x`);
    assert.equal(made.error.code, 'numberTooBig', value);
    assert.deepEqual([made.error.line, made.error.col, made.error.params.name], [1, 7, 'make'], value);
    assert.deepEqual(made.output, [], value);
    assert.equal(made.segments.length, 1, value);
  }
});

test('print gives 15 significant digits, also at the biggest number', () => {
  const max = BigInt(Number.MAX_VALUE).toString();
  const result = run(`print ${max} print -${max}`);
  assert.equal(result.error, null);
  assert.deepEqual(result.output, ['1.79769313486232e+308', '-1.79769313486232e+308']);
  const big = '1' + '0'.repeat(21);
  assert.deepEqual(run(`print ${big} print ${big} * 3 print -${big} print 123456789 print 12.5`).output, [
    '1e+21',
    '3e+21',
    '-1e+21',
    '123456789',
    '12.5',
  ]);
  assert.deepEqual(run('print 0.1 + 0.2 print -0.1 - 0.2 print 1 / 3 print -2 / 3').output, [
    '0.3',
    '-0.3',
    '0.333333333333333',
    '-0.666666666666667',
  ]);
  assert.deepEqual(run('print 1 / 10000000 print -0.000000123456789012345678 print 0.001').output, [
    '1e-7',
    '-1.23456789012346e-7',
    '0.001',
  ]);
});

test('printing more than the output budget is tooMuchOutput at the print, keeping the lines before it', () => {
  // Each line counts its characters and one for its line break.
  const over = run('fd 10\nrepeat 10 [print "abcd]', { maxOutput: 12 });
  assert.equal(over.error.code, 'tooMuchOutput');
  assert.deepEqual([over.error.line, over.error.col], [2, 12]);
  assert.equal(over.error.message, 'This program prints too much, so I stopped it.');
  assert.deepEqual(over.output, ['abcd', 'abcd']);
  assert.equal(over.segments.length, 1);
  assert.equal(run('repeat 2 [print "abcd]', { maxOutput: 10 }).error, null);
  // The default budget stops a long word printed very many times early.
  const word = 'a'.repeat(600);
  const big = run(`make "w "${word} repeat 900000 [print :w]`);
  assert.equal(big.error.code, 'tooMuchOutput');
  assert.ok(big.output.length > 0 && big.output.every((line) => line === word));
  assert.ok(big.output.length * 601 <= defaultMaxOutput);
});

test('every arithmetic operation and negation is a step, so a long sum cannot outrun the step budget', () => {
  // repeat is one step, and each round is fd and two additions: 1 + 3 * 3 = 10 steps.
  assert.equal(run('repeat 3 [fd 1 + 1 + 1]', { maxSteps: 10 }).error, null);
  const sum = run('repeat 3 [fd 1 + 1 + 1]', { maxSteps: 9 });
  assert.equal(sum.error?.code, 'tooLong');
  // The second + of the third round is the step over the budget.
  assert.deepEqual([sum.error.line, sum.error.col], [1, 20]);
  assert.equal(sum.segments.length, 2);
  // A negation is one step, however many minus signs it has: 1 + 3 * 2 = 7 steps.
  assert.equal(run('repeat 3 [fd - - - 1]', { maxSteps: 7 }).error, null);
  const negation = run('repeat 3 [fd - - - 1]', { maxSteps: 6 });
  assert.equal(negation.error?.code, 'tooLong');
  assert.deepEqual([negation.error.line, negation.error.col], [1, 14]);
  assert.equal(negation.segments.length, 2);
  // A big sum in a long loop stops at the default budget, at one of its additions.
  const big = run(`repeat 100001 [rt 1${' + 1'.repeat(5000)}]`);
  assert.equal(big.error?.code, 'tooLong');
  assert.ok(big.error.col > 'repeat 100001 [rt 1'.length);
});
