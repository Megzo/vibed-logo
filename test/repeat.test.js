// repeat, repcount and instruction lists, and the step budget that stops runaway programs.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { colors } from '../src/colors.js';
import { tokenize } from '../src/lexer.js';
import { parse } from '../src/parser.js';

// The pen state every segment carries when the program does not change the pen: black, the
// first colour, 2 steps wide.
const pen = { color: colors[0].css, width: 2 };

const near = (a, b) => Math.abs(a - b) < 1e-9;

test('repeat 4 [fd 100 rt 90] draws a square that closes at the origin', () => {
  const { error, segments, turtle } = run('repeat 4 [fd 100 rt 90]');
  assert.equal(error, null);
  assert.equal(segments.length, 4);
  assert.ok(near(turtle.x, 0) && near(turtle.y, 0) && near(turtle.heading, 0));
});

test('a nested repeat runs its inner list each time: the flower draws 144 segments', () => {
  const { error, segments } = run('ismételd 36 [ismételd 4 [e 100 j 90] j 10]');
  assert.equal(error, null);
  assert.equal(segments.length, 144);
});

test('repeat 3 [fd repcount] moves 1, 2, then 3 steps', () => {
  const { error, segments } = run('repeat 3 [fd repcount]');
  assert.equal(error, null);
  assert.deepEqual(
    segments.map(({ y1, y2 }) => y2 - y1),
    [1, 2, 3],
  );
});

test('repcount is the count of the innermost repeat, and of the outer one again after it', () => {
  // Outer 1: inner 1, 2, then outer's own 1. Outer 2: inner 1, 2, then 2.
  const { error, segments } = run('repeat 2 [repeat 2 [fd repcount] fd repcount]');
  assert.equal(error, null);
  assert.deepEqual(
    segments.map(({ y1, y2 }) => y2 - y1),
    [1, 2, 1, 1, 2, 2],
  );
});

test('repcount outside a repeat is notInRepeat at its position, after what was drawn', () => {
  for (const source of ['fd 10\nfd repcount', 'fd 10 repeat 2 [fd 1]\nfd repcount']) {
    const { error, segments } = run(source);
    assert.equal(error?.code, 'notInRepeat', source);
    assert.deepEqual([error.line, error.col], [2, 4], source);
    assert.ok(segments.length > 0, source);
  }
});

test('an unclosed [ and a stray ] are syntax errors at the bracket, and nothing is drawn', () => {
  const open = run('fd 10\nrepeat 4 [fd 10');
  assert.equal(open.error.code, 'unmatchedBracket');
  assert.equal(open.error.params.bracket, '[');
  assert.deepEqual([open.error.line, open.error.col], [2, 10]);
  assert.deepEqual(open.segments, []);

  const stray = run('fd 10\n  fd 10 ]');
  assert.equal(stray.error.code, 'unmatchedBracket');
  assert.equal(stray.error.params.bracket, ']');
  assert.deepEqual([stray.error.line, stray.error.col], [2, 9]);
  assert.deepEqual(stray.segments, []);

  // The [ left open is reported, whether it is the outer or the inner one.
  const inner = run('repeat 2 [repeat 2 [fd 1]');
  assert.equal(inner.error.code, 'unmatchedBracket');
  assert.deepEqual([inner.error.line, inner.error.col], [1, 10]);
  const innerOpen = run('repeat 2 [repeat 2 [fd 1');
  assert.equal(innerOpen.error.code, 'unmatchedBracket');
  assert.equal(innerOpen.error.params.bracket, '[');
  assert.deepEqual([innerOpen.error.line, innerOpen.error.col], [1, 20]);
});

test('a mistake inside an instruction list is a syntax error: nothing is drawn', () => {
  for (const [source, code, col] of [
    ['fd 10 repeat 2 [fd 1 foo]', 'unknownCommand', 22],
    ['fd 10 repeat 2 [fd]', 'notEnoughInputs', 17],
    ['fd 10 repeat 2 [fd 1 10]', 'noCommand', 22],
  ]) {
    const { error, segments } = run(source);
    assert.equal(error?.code, code, source);
    assert.deepEqual([error.line, error.col], [1, col], source);
    assert.deepEqual(segments, [], source);
  }
});

test('a reporter used as an instruction is noCommand at its position, and nothing runs', () => {
  for (const [source, line, col] of [
    ['repeat 1 [fd 1 repcount fd 2]', 1, 16],
    ['fd 1\nrepcount\nfd 2', 2, 1],
  ]) {
    const { error, segments } = run(source);
    assert.equal(error?.code, 'noCommand', source);
    assert.equal(error.params.value, 'repcount', source);
    assert.deepEqual([error.line, error.col], [line, col], source);
    assert.deepEqual(segments, [], source);
  }
});

test('repeat without a list is notAList', () => {
  const command = run('fd 10 repeat 4 fd 10');
  assert.equal(command.error.code, 'notAList');
  assert.deepEqual([command.error.line, command.error.col], [1, 16]);
  assert.deepEqual(command.segments, []);

  // A value that is not a list is found when it runs, after what was drawn.
  const number = run('fd 10\nrepeat 4 10');
  assert.equal(number.error.code, 'notAList');
  assert.deepEqual([number.error.line, number.error.col], [2, 10]);
  assert.equal(number.segments.length, 1);

  // So is a value a reporter gives back.
  const reported = run('fd 7 repeat 1 [repeat 4 repcount]');
  assert.equal(reported.error?.code, 'notAList');
  assert.deepEqual([reported.error.line, reported.error.col], [1, 25]);
  assert.deepEqual(reported.segments, [{ x1: 0, y1: 0, x2: 0, y2: 7, ...pen }]);

  assert.equal(run('repeat 4').error.code, 'notEnoughInputs');
  assert.equal(run('repeat [fd 1] [fd 1]').error.code, 'wrongInputType');
});

test('repeat with a count below 1 runs nothing, and a count that is not whole runs the whole times', () => {
  assert.deepEqual(run('repeat 0 [fd 1]').segments, []);
  assert.deepEqual(run('repeat -3 [fd 1]').segments, []);
  assert.equal(run('repeat 2.7 [fd 1]').segments.length, 2);
  assert.equal(run('repeat 3 []').error, null);
});

test('repeat 10000000 [fd 1] stops with tooLong at the call over the budget, keeping what it drew', () => {
  // Written out: Logo has no exponent notation, so 1e7 is a word, not a number.
  const { error, segments } = run('fd 1\nrepeat 10000000 [fd 1]');
  assert.equal(error?.code, 'tooLong');
  assert.deepEqual([error.line, error.col], [2, 18]);
  // fd 1 and repeat are two of the 1,000,000 primitive calls allowed.
  assert.equal(segments.length, 1_000_000 - 1);
});

test('the step budget is configurable and counts every primitive call', () => {
  // repeat is call 1, then fd, rt, fd, rt: the fifth call is the last one allowed.
  const { error, segments } = run('repeat 10 [fd 1 rt 90]', { maxSteps: 5 });
  assert.equal(error?.code, 'tooLong');
  assert.equal(segments.length, 2);
  assert.equal(run('repeat 2 [fd 1 rt 90]', { maxSteps: 5 }).error, null);
});

test('a reporter call is a step too', () => {
  // repeat, fd, repcount, fd: the second repcount is the fifth call, one over the budget.
  const { error, segments } = run('repeat 2 [fd repcount]', { maxSteps: 4 });
  assert.equal(error?.code, 'tooLong');
  assert.deepEqual([error.line, error.col], [1, 14]);
  assert.equal(segments.length, 1);
});

test('lists nested more than 100 deep are tooDeep at the first [ too many, never a RangeError', () => {
  const nested = (depth, inner = 'fd 1') => `${'repeat 1 ['.repeat(depth)}${inner}${']'.repeat(depth)}`;
  const ok = run(nested(100));
  assert.equal(ok.error, null);
  assert.equal(ok.segments.length, 1);

  for (const source of [
    nested(101),
    nested(100_000),
    `fd 1 ${'['.repeat(100_000)}${']'.repeat(100_000)}`,
    `${'['.repeat(100_000)}`,
  ]) {
    const { error, segments } = run(source, { maxSteps: 1 });
    assert.equal(error?.code, 'tooDeep', source.slice(0, 20));
    assert.deepEqual(segments, [], source.slice(0, 20));
  }
  const { error } = run(`fd 1\n${nested(101)}`);
  assert.deepEqual([error.line, error.col], [2, 100 * 'repeat 1 ['.length + 10]);
});

test('a big instruction list in a long loop is built once, so the budget is reached quickly', () => {
  // The inner list never runs, but the outer loop hands it to repeat a million times.
  const start = performance.now();
  const { error } = run(`repeat 10000000 [repeat 0 [${'fd 1 '.repeat(2000)}]]`);
  assert.equal(error?.code, 'tooLong');
  assert.ok(performance.now() - start < 1500, `took ${Math.round(performance.now() - start)} ms`);
});

test('parsing nested instruction lists reads each token a few times, however deep they are', () => {
  // Counted rather than timed: rebuilding the lists under every level costs memory more than
  // time, so a big program nested 100 deep ran out of heap before the step budget could stop it.
  const reads = (source) => {
    const tokens = tokenize(source);
    let count = 0;
    const counted = new Proxy(tokens, {
      get(target, key) {
        if (typeof key === 'string' && /^\d+$/.test(key)) count++;
        return target[key];
      },
    });
    parse(counted);
    return count / tokens.length;
  };
  const nested = (depth) => `${'repeat 1 [fd 1 '.repeat(depth)}${']'.repeat(depth)}`;
  const shallow = reads(nested(1));
  const deep = reads(nested(100));
  assert.ok(deep < 2 * shallow + 1, `${deep.toFixed(1)} reads per token at depth 100, ${shallow.toFixed(1)} at 1`);
});

test('an endless repeat of an empty list ends at once', () => {
  // A count too big for a double is Infinity.
  assert.equal(run(`repeat 1${'0'.repeat(400)} []`).error, null);
});
