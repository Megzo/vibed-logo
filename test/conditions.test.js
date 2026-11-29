// Issue #8: comparisons, if, ifelse and random, through run().

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { seededRandom } from '../src/random.js';

test('a recursive fractal tree runs and draws a line there and back for each branch', () => {
  const tree = 'to tree :n if :n < 5 [stop] fd :n lt 30 tree :n * 0.7 rt 60 tree :n * 0.7 lt 30 bk :n end tree 80';
  const result = run(tree);
  assert.equal(result.error, null);
  // Branches of 80, 56, 39.2, ... down to 6.59 (8 levels, 255 branches) draw; 4.6 stops.
  assert.equal(result.segments.length, 2 * 255);
  // Every branch comes back: the turtle ends where it started.
  assert.ok(Math.abs(result.turtle.x) < 1e-9 && Math.abs(result.turtle.y) < 1e-9);
  assert.ok(Math.abs(result.turtle.heading) < 1e-9 || Math.abs(result.turtle.heading - 360) < 1e-9);
});

const length = ({ x1, y1, x2, y2 }) => Math.hypot(x2 - x1, y2 - y1);

test('if runs its list only when the condition is true, ifelse runs one of its two lists', () => {
  assert.equal(run('if 1 < 2 [fd 10]').segments.length, 1);
  const skipped = run('if 2 < 1 [fd 10]');
  assert.equal(skipped.error, null);
  assert.equal(skipped.segments.length, 0);
  assert.deepEqual(run('ifelse 1 = 1 [fd 10] [fd 20]').turtle.y, 10);
  assert.deepEqual(run('ifelse 1 = 2 [fd 10] [fd 20]').turtle.y, 20);
  assert.equal(run('ha 3 > 2 [e 10] hakülönben 3 < 2 [e 1] [e 5]').turtle.y, 15);
});

test('comparisons report the words true and false, and bind looser than arithmetic', () => {
  const cases = [
    ['print 1 < 2', 'true'],
    ['print 2 < 1', 'false'],
    ['print 2 > 1', 'true'],
    ['print 1 > 1', 'false'],
    ['print 1 = 1', 'true'],
    ['print 2 = 1', 'false'],
    ['print 1 + 1 = 2', 'true'],
    ['print 2 * 3 > 10 - 5', 'true'],
    ['print 1<2', 'true'],
    ['make "n 4 print :n<5', 'true'],
    ['print -1 < 0', 'true'],
    ['print 0.1 + 0.2 = 0.3', 'false'],
    ['print "red = "RED', 'true'],
    ['print "piros = "kék', 'false'],
    ['print 1 = "a', 'false'],
    ['print 1 < 2 = "true', 'true'],
    ['print (1 < 2) = (3 < 4)', 'true'],
  ];
  for (const [source, printed] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, [printed], source);
  }
});

test('words are compared case-insensitively but keep their accents', () => {
  assert.deepEqual(run('print "kék = "KÉK').output, ['true']);
  assert.deepEqual(run('print "kék = "kek').output, ['false']);
  // The same letter written as one code point or as a letter and a combining accent.
  assert.deepEqual(run('print "k\u00e9k = "ke\u0301k').output, ['true']);
});

test('a word that looks like a number is that number in a comparison, as in UCBLogo', () => {
  const cases = [
    ['print 1 = "1', 'true'],
    ['print "1.0 = 1', 'true'],
    ['print "1 = "1.0', 'true'],
    ['print "-.5 = -0.5', 'true'],
    ['print "2. = 2', 'true'],
    ['print "abc = 1', 'false'],
    ['print "1x = 1', 'false'],
    ['print " = 0', 'false'],
    ['print "1 < 2', 'true'],
    ['print 3 > "2.5', 'true'],
    // Compared as numbers, not as text.
    ['print "10 < "9', 'false'],
    ['make "n "5 if :n > 4 [print "big]', 'big'],
  ];
  for (const [source, printed] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, [printed], source);
  }
});

test('= compares lists member by member, words and numbers in them as on their own', () => {
  const cases = [
    ['print [1] = [1]', 'true'],
    ['print [] = []', 'true'],
    ['print [a b 3] = [A B 3.0]', 'true'],
    ['print [1 2] = [1 3]', 'false'],
    ['print [1 2] = [1 2 3]', 'false'],
    ['print [1 2 3] = [1 2]', 'false'],
    ['print [1 [2 [x]]] = [1 [2 [X]]]', 'true'],
    ['print [1 [2 [3]]] = [1 [2 [4]]]', 'false'],
    ['print [1 [2 3]] = [1 [2] 3]', 'false'],
    ['print [[1] 2] = [1 2]', 'false'],
    ['print [1 [2]] = [1 2]', 'false'],
    ['print [] = "', 'false'],
    ['print [1] = 1', 'false'],
    ['print "a = [a]', 'false'],
    // In a list a quoted word keeps its quote, as in UCBLogo, so "1 there is not a number.
    ['print ["1] = [1]', 'false'],
    ['print ["a] = ["A]', 'true'],
    ['print [fd 10] = [FD 10]', 'true'],
  ];
  for (const [source, printed] of cases) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.deepEqual(result.output, [printed], source);
  }
  // Lists nested as deep as they may be are compared without overflowing the stack.
  const deep = (inner) => `${'['.repeat(99)}${inner}${']'.repeat(99)}`;
  assert.deepEqual(run(`print ${deep('a')} = ${deep('A')}`).output, ['true']);
  assert.deepEqual(run(`print ${deep('a')} = ${deep('b')}`).output, ['false']);
  assert.deepEqual(run(`print ${deep('a 1')} = ${deep('a')}`).output, ['false']);
});

test('a quoted word right after an operator or a ( is a value of the comparison', () => {
  assert.deepEqual(run('print (1<2)="true').output, ['true']);
  assert.deepEqual(run('print 1="1').output, ['true']);
  assert.deepEqual(run('print ("a)="A').output, ['true']);
});

test('a condition may be the word true or false itself, in any case', () => {
  assert.equal(run('if "true [fd 10]').segments.length, 1);
  assert.equal(run('if "TRUE [fd 10]').segments.length, 1);
  assert.equal(run('if "False [fd 10]').segments.length, 0);
  assert.equal(run('make "ok 1 < 2 if :ok [fd 10]').segments.length, 1);
});

test('a condition that is not true or false is a notABoolean error with the name as written', () => {
  for (const [source, name, value] of [
    ['if 5 [fd 10]', 'if', '5'],
    ['IF "yes [fd 10]', 'IF', '"yes'],
    ['ha 1 + 1 [e 10]', 'ha', '2'],
    ['hakülönben "igen [e 1] [e 2]', 'hakülönben', '"igen'],
  ]) {
    const result = run(`fd 1 ${source}`);
    assert.equal(result.error?.code, 'notABoolean', source);
    assert.equal(result.error.params.name, name, source);
    assert.equal(result.error.params.value, value, source);
    assert.equal(result.error.message, `“${name}” needs a true or false condition. Try “"true” or “"false”. You entered “${value}”.`);
    // At the condition, like any input of the wrong type.
    assert.equal(result.error.col, 'fd 1 '.length + name.length + 2, source);
    // A runtime error: what was drawn before it stays.
    assert.equal(result.segments.length, 1, source);
  }
});

test('< and > take numbers, = numbers or words, each one as written', () => {
  const cases = [
    ['print "a < 1', '<', '"a', 7],
    ['print 1 > "b', '>', '"b', 11],
    // The second < gets the word the first one gave back: the mistake is at the first.
    ['print 1 < 2 < 3', '<', '"true', 9],
    // Lists can be equal, but not less or greater.
    ['print [1] < [2]', '<', '[1]', 7],
    ['print 1 > [2]', '>', '[2]', 11],
  ];
  for (const [source, name, value, col] of cases) {
    const { error } = run(source);
    assert.equal(error?.code, 'wrongInputType', source);
    assert.deepEqual([error.params.name, error.params.value, error.col], [name, value, col], source);
  }
  assert.equal(run(`print 1${'0'.repeat(400)} > 1`).error.code, 'numberTooBig');
  assert.equal(run(`print 1 = 1${'0'.repeat(400)}`).error.code, 'numberTooBig');
});

test('a comparison with a missing value is a syntax error, and nothing runs', () => {
  for (const source of ['fd 10 if 1 < [fd 10]', 'fd 10 print 1 =', 'fd 10 print < 1', 'fd 10 if [fd 10]']) {
    const result = run(source);
    assert.ok(result.error, source);
    assert.equal(result.segments.length, 0, source);
  }
  // A mistake inside the list of if is a syntax error too, even when it would never run.
  assert.equal(run('fd 10 if 1 > 2 [fd]').error.code, 'notEnoughInputs');
  assert.equal(run('fd 10 ifelse 1 > 2 [fd 1] [xyz]').error.code, 'unknownCommand');
  assert.equal(run('if 1 < 2 fd 10').error.code, 'notAList');
});

test('every comparison is a step, and if and ifelse are steps too', () => {
  assert.equal(run('if 1 < 2 [fd 1]', { maxSteps: 3 }).error, null);
  assert.equal(run('if 1 < 2 [fd 1]', { maxSteps: 2 }).error.code, 'tooLong');
  assert.equal(run('print 1 < 2 < 3 = "false', { maxSteps: 3 }).error?.code, 'wrongInputType');
  const chain = run(`print 1 = ${'1 = '.repeat(9)}"x`, { maxSteps: 10 });
  assert.equal(chain.error.code, 'tooLong');
  assert.equal(run(`print 1 = ${'1 = '.repeat(9)}"x`, { maxSteps: 11 }).error, null);
});

test('stop inside the list of if stops the procedure', () => {
  const result = run('to down :n if :n = 0 [stop] fd 10 down :n - 1 end down 3');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 3);
});

test('with a fixed seed, random gives the same whole numbers from 0 to n - 1 every run', () => {
  const program = 'repeat 5 [print random 10]';
  const first = run(program, { random: seededRandom(42) });
  assert.equal(first.error, null);
  assert.equal(first.output.length, 5);
  for (const line of first.output) assert.match(line, /^[0-9]$/);
  assert.deepEqual(run(program, { random: seededRandom(42) }).output, first.output);
  // Another seed gives other numbers, and many of them cover the whole range.
  assert.notDeepEqual(run(program, { random: seededRandom(7) }).output, first.output);
  const many = run('repeat 1000 [print véletlen 10]', { random: seededRandom(1) }).output;
  assert.deepEqual([...new Set(many)].sort(), ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']);
});

test('random turns the number from its source into a whole number below its input', () => {
  const pick = (value, source = 'print random 10') => run(source, { random: () => value }).output;
  assert.deepEqual(pick(0), ['0']);
  assert.deepEqual(pick(0.55), ['5']);
  assert.deepEqual(pick(0.999999), ['9']);
  assert.deepEqual(pick(0.5, 'print random 1'), ['0']);
  // Without a source given, it is Math.random's.
  for (const line of run('repeat 50 [print random 3]').output) assert.match(line, /^[012]$/);
  // It is a reporter: its value is an input, also of arithmetic, and like any reporter's
  // its input is the whole sum after it (random 15).
  assert.equal(run('fd (random 10) + 5', { random: () => 0.3 }).turtle.y, 8);
  assert.equal(run('fd random 10 + 5', { random: () => 0.3 }).turtle.y, 4);
  assert.equal(run('random 10').error.code, 'noCommand');
});

test('random needs a whole number bigger than 0, named as written', () => {
  for (const [source, value] of [['print random 0', 0], ['print RANDOM -3', -3], ['print véletlen 2.5', 2.5]]) {
    const { error } = run(source);
    assert.equal(error?.code, 'notPositiveWhole', source);
    assert.equal(error.params.name, source.split(' ')[1], source);
    assert.equal(error.message, `“${error.params.name}” needs a whole number bigger than 0, but got “${value}”.`);
    assert.deepEqual([error.line, error.col], [1, 7], source);
  }
  assert.equal(run('print random "ten').error.code, 'wrongInputType');
  assert.equal(run(`print random 1${'0'.repeat(400)}`).error.code, 'numberTooBig');
});

test('seededRandom gives numbers from 0 up to 1, the same sequence for the same seed', () => {
  const a = seededRandom(123);
  const b = seededRandom(123);
  for (let i = 0; i < 1000; i++) {
    const value = a();
    assert.ok(value >= 0 && value < 1, String(value));
    assert.equal(b(), value);
  }
});

test('comparing lists is a step for each pair of members, so a long comparison loop stops', () => {
  // print, =, and the pairs 1/1, 2/2 and 3/3.
  assert.deepEqual(run('print [1 2 3] = [1 2 3]', { maxSteps: 5 }).output, ['true']);
  const { error } = run('print [1 2 3] = [1 2 3]', { maxSteps: 4 });
  assert.deepEqual([error?.code, error?.col], ['tooLong', 15]);
  // A nested list is a member too: the pairs [1 2]/[1 2], 1/1 and 2/2.
  assert.equal(run('print [[1 2]] = [[1 2]]', { maxSteps: 5 }).error, null);
  assert.equal(run('print [[1 2]] = [[1 2]]', { maxSteps: 4 }).error?.code, 'tooLong');
});

test('comparing wide lists that differ in their first members stops there, quickly', () => {
  // Each round is the if, the = and the one pair 0/2: the other 99 999 pairs are never
  // looked at, so a few thousand rounds take far less than the time to walk all of them.
  const rest = ' 1'.repeat(99_999);
  const rounds = 3000;
  const program = `repeat ${rounds} [if [0${rest}] = [2${rest}] [fd 1]]`;
  const started = performance.now();
  const { error, segments } = run(program, { maxSteps: 1 + 3 * rounds });
  const elapsed = performance.now() - started;
  assert.deepEqual([error, segments.length], [null, 0]);
  assert.ok(elapsed < 2000, `${Math.round(elapsed)} ms`);
  assert.equal(run(program, { maxSteps: 3 * rounds }).error?.code, 'tooLong');
});

test('a number too big in a list compared with = is numberTooBig, as outside a list', () => {
  const big = (digit) => `${digit}${'0'.repeat(400)}`;
  for (const program of [
    `print [${big(1)}] = [${big(2)}]`,
    `print [[${big(1)}]] = [[${big(1)}]]`,
    `print [1 ${big(1)}] = [1 a]`,
    `print [a] = [${big(1)}]`,
    // A number paired with a list is still checked, in either order, as at top level.
    `print [${big(1)}] = [[1]]`,
    `print [[1]] = [${big(1)}]`,
  ]) {
    const { error } = run(program);
    assert.deepEqual([error?.code, error?.line, error?.col], ['numberTooBig', 1, program.indexOf(' = ') + 2], program);
  }
  // At top level the operand itself is the mistake.
  assert.equal(run(`print ${big(1)} = [1]`).error?.code, 'numberTooBig');
  assert.equal(run(`print [1] = ${big(1)}`).error?.code, 'numberTooBig');
});

test('reporters nested in each other more than 100 deep are tooDeep at the one too many', () => {
  const nested = (count) => `print ${'random '.repeat(count)}1`;
  // 100 deep parse and run: random 1 is 0, and random 0 is a mistake at run time.
  assert.equal(run(nested(100)).error?.code, 'notPositiveWhole');
  for (const count of [101, 100_000]) {
    const { error } = run(`fd 1\n${nested(count)}`, { maxSteps: 1 });
    assert.equal(error?.code, 'tooDeep', String(count));
    assert.deepEqual([error.line, error.col], [2, 'print '.length + 100 * 'random '.length + 1], String(count));
    assert.equal(error.params.name, 'random');
    assert.equal(error.message, 'Too many commands are nested inside one another. Try splitting this into smaller steps.');
  }
  // Parentheses count towards the same limit.
  assert.equal(run(`print ${'(random '.repeat(50)}1${')'.repeat(50)}`).error?.code, 'notPositiveWhole');
  assert.equal(run(`print ${'(random '.repeat(51)}1${')'.repeat(51)}`).error?.code, 'tooDeep');
  // A reporter with no inputs nests nothing: it fits in the deepest list.
  assert.equal(run(`${'repeat 1 ['.repeat(100)}fd repcount${']'.repeat(100)}`).error, null);
});
