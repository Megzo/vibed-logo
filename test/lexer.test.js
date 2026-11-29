import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize } from '../src/lexer.js';
import { LogoError } from '../src/errors.js';

test('keeps a Hungarian word with accents as one word', () => {
  const tokens = tokenize('előre 100');
  assert.deepEqual(
    tokens.map(({ type, value }) => ({ type, value })),
    [
      { type: 'word', value: 'előre' },
      { type: 'number', value: 100 },
    ],
  );
});

test('skips comments up to the end of the line', () => {
  const tokens = tokenize('fd 10 ; this is ignored [ @\nfd 20');
  assert.deepEqual(
    tokens.map((t) => t.value),
    ['fd', 10, 'fd', 20],
  );
});

test('reports line and column on every token', () => {
  const tokens = tokenize('előre 100\n  fd 2.5');
  assert.deepEqual(
    tokens.map(({ value, line, col }) => ({ value, line, col })),
    [
      { value: 'előre', line: 1, col: 1 },
      { value: 100, line: 1, col: 7 },
      { value: 'fd', line: 2, col: 3 },
      { value: 2.5, line: 2, col: 6 },
    ],
  );
});

test('makes bracket tokens', () => {
  const tokens = tokenize('[fd 1]');
  assert.deepEqual(
    tokens.map(({ type, col }) => ({ type, col })),
    [
      { type: '[', col: 1 },
      { type: 'word', col: 2 },
      { type: 'number', col: 5 },
      { type: ']', col: 6 },
    ],
  );
});

test('rejects an unexpected character with its position', () => {
  assert.throws(
    () => tokenize('fd 10\nfd @'),
    (err) =>
      err instanceof LogoError &&
      err.code === 'unexpectedChar' &&
      err.params.char === '@' &&
      err.line === 2 &&
      err.col === 4,
  );
});

test('reads negative and fractional numbers', () => {
  const tokens = tokenize('fd -10 fd .5 fd -.5 fd 2.\n[-3]');
  assert.deepEqual(
    tokens.map(({ type, value, col }) => ({ type, value, col })),
    [
      { type: 'word', value: 'fd', col: 1 },
      { type: 'number', value: -10, col: 4 },
      { type: 'word', value: 'fd', col: 8 },
      { type: 'number', value: 0.5, col: 11 },
      { type: 'word', value: 'fd', col: 14 },
      { type: 'number', value: -0.5, col: 17 },
      { type: 'word', value: 'fd', col: 21 },
      { type: 'number', value: 2, col: 24 },
      { type: '[', value: '[', col: 1 },
      { type: 'number', value: -3, col: 2 },
      { type: ']', value: ']', col: 4 },
    ],
  );
});

test('a minus sign that does not start a number is an operator, marked unary as in UCBLogo', () => {
  const shape = (source) => tokenize(source).map(({ type, value, col, unary }) => ({ type, value, col, ...(unary && { unary }) }));
  // Not at the start of a token: a difference.
  assert.deepEqual(shape('fd 10-5'), [
    { type: 'word', value: 'fd', col: 1 },
    { type: 'number', value: 10, col: 4 },
    { type: 'operator', value: '-', col: 6 },
    { type: 'number', value: 5, col: 7 },
  ]);
  // Spaces on both sides: left to the parser.
  assert.deepEqual(shape('fd - 5'), [
    { type: 'word', value: 'fd', col: 1 },
    { type: 'operator', value: '-', col: 4 },
    { type: 'number', value: 5, col: 6 },
  ]);
  // A space before it and none after: unary, never a difference.
  assert.deepEqual(shape('3 -:x (-2)'), [
    { type: 'number', value: 3, col: 1 },
    { type: 'operator', value: '-', col: 3, unary: true },
    { type: 'variable', value: 'x', col: 4 },
    { type: '(', value: '(', col: 7 },
    { type: 'number', value: -2, col: 8 },
    { type: ')', value: ')', col: 10 },
  ]);
});

test('makes operator, parenthesis and variable tokens', () => {
  assert.deepEqual(
    tokenize('fd :side*2+(1/:Szám)').map(({ type, value, col }) => ({ type, value, col })),
    [
      { type: 'word', value: 'fd', col: 1 },
      { type: 'variable', value: 'side', col: 4 },
      { type: 'operator', value: '*', col: 9 },
      { type: 'number', value: 2, col: 10 },
      { type: 'operator', value: '+', col: 11 },
      { type: '(', value: '(', col: 12 },
      { type: 'number', value: 1, col: 13 },
      { type: 'operator', value: '/', col: 14 },
      { type: 'variable', value: 'Szám', col: 15 },
      { type: ')', value: ')', col: 20 },
    ],
  );
  // A colon with no name after it is not a variable.
  assert.throws(() => tokenize('fd : x'), { code: 'unexpectedChar', params: { char: ':' }, line: 1, col: 4 });
});

test('a word that starts with digits is one word, not a number and a word', () => {
  const tokens = tokenize('fd 10fd 20 1.2.3');
  assert.deepEqual(
    tokens.map(({ type, value }) => ({ type, value })),
    [
      { type: 'word', value: 'fd' },
      { type: 'word', value: '10fd' },
      { type: 'number', value: 20 },
      { type: 'word', value: '1.2.3' },
    ],
  );
});

test('LF, CRLF and CR all end a line, for positions and for comments', () => {
  for (const eol of ['\n', '\r\n', '\r']) {
    const tokens = tokenize(`fd 10 ; comment${eol}fd 20${eol}${eol}  fd 30`);
    assert.deepEqual(
      tokens.map(({ value, line, col }) => ({ value, line, col })),
      [
        { value: 'fd', line: 1, col: 1 },
        { value: 10, line: 1, col: 4 },
        { value: 'fd', line: 2, col: 1 },
        { value: 20, line: 2, col: 4 },
        { value: 'fd', line: 4, col: 3 },
        { value: 30, line: 4, col: 6 },
      ],
      JSON.stringify(eol),
    );
    assert.throws(
      () => tokenize(`fd 10${eol}fd @`),
      (err) => err.code === 'unexpectedChar' && err.line === 2 && err.col === 4,
      JSON.stringify(eol),
    );
  }
});

test('columns count whole Unicode code points, and an emoji is reported whole', () => {
  assert.throws(
    () => tokenize('fd 🙂'),
    (err) =>
      err instanceof LogoError &&
      err.code === 'unexpectedChar' &&
      err.params.char === '🙂' &&
      err.line === 1 &&
      err.col === 4,
  );
  // An astral letter is one letter and one column wide.
  const tokens = tokenize('𝒳𝒳 10');
  assert.deepEqual(
    tokens.map(({ type, value, col }) => ({ type, value, col })),
    [
      { type: 'word', value: '𝒳𝒳', col: 1 },
      { type: 'number', value: 10, col: 4 },
    ],
  );
  assert.throws(
    () => tokenize('; 🙂🙂\n🙂 @'),
    (err) => err.code === 'unexpectedChar' && err.params.char === '🙂' && err.line === 2 && err.col === 1,
  );
});

test('the comparisons = < > are operator tokens of one character each', () => {
  const tokens = tokenize(':n<5 1 = 2 a>b <=');
  assert.deepEqual(
    tokens.map(({ type, value, col }) => [type, value, col]),
    [
      ['variable', 'n', 1],
      ['operator', '<', 3],
      ['number', 5, 4],
      ['number', 1, 6],
      ['operator', '=', 8],
      ['number', 2, 10],
      ['word', 'a', 12],
      ['operator', '>', 13],
      ['word', 'b', 14],
      ['operator', '<', 16],
      ['operator', '=', 17],
    ],
  );
  // Inside a quoted word they are part of it.
  assert.deepEqual(tokenize('"a<b').map(({ type, value }) => [type, value]), [['quoted', 'a<b']]);
});

test('a quote right after an operator or a ( starts a quoted word', () => {
  assert.deepEqual(
    tokenize('(1<2)="true 1+"2 :x-"a ("b'.normalize()).map(({ type, value, col }) => [type, value, col]),
    [
      ['(', '(', 1],
      ['number', 1, 2],
      ['operator', '<', 3],
      ['number', 2, 4],
      [')', ')', 5],
      ['operator', '=', 6],
      ['quoted', 'true', 7],
      ['number', 1, 13],
      ['operator', '+', 14],
      ['quoted', '2', 15],
      ['variable', 'x', 18],
      ['operator', '-', 20],
      ['quoted', 'a', 21],
      ['(', '(', 24],
      ['quoted', 'b', 25],
    ],
  );
  for (const op of '+-*/=<>') {
    assert.deepEqual(tokenize(`1${op}"a`).map(({ type }) => type), ['number', 'operator', 'quoted'], op);
  }
});
