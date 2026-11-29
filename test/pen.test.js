// The pen: up and down, colour and size, and the quoted words colours are named with.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { tokenize } from '../src/lexer.js';
import { colors } from '../src/colors.js';
import { commands, foldName } from '../src/commands.js';

test('a quoted word is one token, without its quote', () => {
  const tokens = tokenize('setpc "red tsz "PIROS\n"');
  assert.deepEqual(
    tokens.map(({ type, value, line, col }) => ({ type, value, line, col })),
    [
      { type: 'word', value: 'setpc', line: 1, col: 1 },
      { type: 'quoted', value: 'red', line: 1, col: 7 },
      { type: 'word', value: 'tsz', line: 1, col: 12 },
      { type: 'quoted', value: 'PIROS', line: 1, col: 16 },
      { type: 'quoted', value: '', line: 2, col: 1 },
    ],
  );
});

// The line a segment draws, without the pen state it carries.
const line = ({ x1, y1, x2, y2 }) => ({ x1, y1, x2, y2 });

test('pu fd 50 pd fd 50 draws one segment, from (0, 50)', () => {
  const result = run('pu fd 50 pd fd 50');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments.map(line), [{ x1: 0, y1: 50, x2: 0, y2: 100 }]);
  assert.equal(result.turtle.y, 100);
});

test('repeat 10 [fd 10 pu fd 10 pd] draws a dashed line of 10 segments', () => {
  const result = run('repeat 10 [fd 10 pu fd 10 pd]');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 10);
  assert.deepEqual(line(result.segments[9]), { x1: 0, y1: 180, x2: 0, y2: 190 });
});

test('with the pen up no move draws: not back, home or a move stopped by the fence', () => {
  const result = run('tf rt 90 fd 30 bk 50 home fd 500 tl', { bounds: { width: 100, height: 100 } });
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, []);
  assert.deepEqual([result.turtle.x, result.turtle.y], [0, 50]);
  assert.equal(result.turtle.penDown, true);
});

test('setpensize 5 fd 10 gives a segment of width 5; lines drawn before keep their width', () => {
  const result = run('fd 10 setpensize 5 fd 10 tv 0.5 fd 10');
  assert.equal(result.error, null);
  const [before, thick, thin] = result.segments;
  assert.equal(thick.width, 5);
  assert.equal(thin.width, 0.5);
  assert.ok(before.width > 0 && before.width !== 5, 'the default width is positive');
  assert.equal(result.turtle.penSize, 0.5);
});

test('a pen size that is not positive is a notPositive error, after what was drawn', () => {
  for (const size of ['0', '-1', '-0.5']) {
    const result = run(`fd 10\nsetpensize ${size} fd 10`);
    assert.equal(result.error?.code, 'notPositive', size);
    assert.equal(result.error.params.name, 'setpensize');
    assert.equal(result.error.params.value, Number(size));
    assert.deepEqual([result.error.line, result.error.col], [2, 1]);
    assert.equal(result.segments.length, 1, size);
  }
  assert.equal(run('tv 1' + '0'.repeat(400)).error.code, 'numberTooBig');
  assert.equal(run('setpensize [5]').error.code, 'wrongInputType');
});

test('setpc "red fd 10 and tsz "piros e 10 give the same colour, whatever the case or accents', () => {
  const red = run('setpc "red fd 10');
  assert.equal(red.error, null);
  const [segment] = red.segments;
  assert.equal(typeof segment.color, 'string');
  assert.notEqual(segment.color, run('fd 10').segments[0].color, 'red is not the default colour');
  for (const source of ['tsz "piros e 10', 'SETPENCOLOR "Red fd 10', 'tollszín "PIROS e 10']) {
    const result = run(source);
    assert.equal(result.error, null, source);
    assert.equal(result.segments[0].color, segment.color, source);
  }
  assert.equal(run('tsz "zöld e 10').segments[0].color, run('tsz "ZOLD e 10').segments[0].color);
  assert.notEqual(run('tsz "zöld e 10').segments[0].color, segment.color);
});

test('each line keeps the colour it was drawn with', () => {
  const result = run('repeat 2 [setpc "blue fd 10 setpc "yellow fd 10]');
  assert.equal(result.error, null);
  const [blue, yellow] = result.segments.map((s) => s.color);
  assert.notEqual(blue, yellow);
  assert.deepEqual(result.segments.map((s) => s.color), [blue, yellow, blue, yellow]);
});

test('clearscreen does not reset the pen', () => {
  const result = run('setpc "red tv 5 pu cs fd 10 pd fd 10');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 1);
  const [segment] = result.segments;
  assert.deepEqual(line(segment), { x1: 0, y1: 10, x2: 0, y2: 20 });
  assert.equal(segment.color, run('setpc "red fd 1').segments[0].color);
  assert.equal(segment.width, 5);
});

test('setpc "nocolor is an unknownColor error listing the colours in both languages', () => {
  const result = run('fd 10\nsetpc "nocolor fd 10');
  const { error } = result;
  assert.equal(error?.code, 'unknownColor');
  assert.equal(error.params.name, 'setpc');
  assert.equal(error.params.color, 'nocolor');
  assert.deepEqual(error.params.colors, {
    en: colors.map((color) => color.names.en),
    hu: colors.map((color) => color.names.hu),
  });
  assert.deepEqual([error.line, error.col], [2, 1]);
  assert.equal(result.segments.length, 1);
  assert.match(error.message, /nocolor/);
  assert.match(error.message, /red/);
  assert.equal(run('tsz "').error.code, 'unknownColor');
});

test('there are at least 12 colours, each with an English and a Hungarian name, none folding alike', () => {
  assert.ok(colors.length >= 12);
  const seen = new Map();
  for (const color of colors) {
    assert.match(color.css, /^#[0-9a-f]{6}$/, color.id);
    for (const lang of ['en', 'hu']) {
      const name = color.names[lang];
      assert.equal(typeof name, 'string', `${color.id} ${lang}`);
      const folded = foldName(name);
      const other = seen.get(folded);
      assert.ok(other === undefined || other === color, `${name} folds like a name of ${other?.id}`);
      seen.set(folded, color);
    }
    const result = run(`setpc "${color.names.en} fd 1 tsz "${color.names.hu} fd 1`);
    assert.equal(result.error, null, color.id);
    assert.deepEqual(result.segments.map((s) => s.color), [color.css, color.css]);
  }
  assert.equal(new Set(colors.map((color) => color.css)).size, colors.length);
});

test('a quoted word is a word value: only a word input takes it, and it is no instruction', () => {
  const number = run('setpc 5').error;
  assert.equal(number.code, 'wrongInputType');
  assert.equal(number.params.expected, 'word');
  assert.equal(number.params.value, '5');
  const word = run('fd "red').error;
  assert.equal(word.code, 'wrongInputType');
  assert.equal(word.params.value, '"red');
  assert.deepEqual([word.line, word.col], [1, 4]);
  assert.equal(run('setpc [red]').error.code, 'wrongInputType');
  assert.equal(run('repeat 2 "red').error.code, 'notAList');
  const bare = run('fd 10 "red').error;
  assert.equal(bare.code, 'noCommand');
  assert.equal(bare.params.value, '"red');
  assert.deepEqual(run('fd 10 "red').segments, []);
  assert.equal(run('repeat 2 [fd 10 "red]').error.code, 'noCommand');
});

test('a quoted word runs up to a space, bracket, parenthesis or comment, as in UCBLogo', () => {
  const tokens = tokenize('setpc "light-blue+2@x;comment\n[fd "a]"b\t"c');
  assert.deepEqual(
    tokens.map(({ type, value, line, col }) => ({ type, value, line, col })).filter((t) => t.type === 'quoted'),
    [
      { type: 'quoted', value: 'light-blue+2@x', line: 1, col: 7 },
      { type: 'quoted', value: 'a', line: 2, col: 5 },
      { type: 'quoted', value: 'b', line: 2, col: 8 },
      { type: 'quoted', value: 'c', line: 2, col: 11 },
    ],
  );
  // A parenthesis ends the word too, and is a token of its own.
  assert.deepEqual(
    tokenize('"b(c').map(({ type, value, col }) => ({ type, value, col })),
    [
      { type: 'quoted', value: 'b', col: 1 },
      { type: '(', value: '(', col: 3 },
      { type: 'word', value: 'c', col: 4 },
    ],
  );
  const { error } = run('setpc "light-blue');
  assert.equal(error?.code, 'unknownColor');
  assert.equal(error.params.color, 'light-blue');
  assert.match(error.message, /lightblue/);
});

test('home with the pen down draws back to the origin in the pen colour and width', () => {
  const result = run('setpc "red setpensize 7 rt 90 fd 30 home');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, [
    { x1: 0, y1: 0, x2: 30, y2: 0, color: '#e63946', width: 7 },
    { x1: 30, y1: 0, x2: 0, y2: 0, color: '#e63946', width: 7 },
  ]);
});

test('setpc and setpensize leave a raised pen up; the next line after pd uses the new setting', () => {
  for (const [setter, field, value] of [
    ['setpc "red', 'color', '#e63946'],
    ['setpensize 7', 'width', 7],
  ]) {
    const result = run(`pu ${setter} fd 10 rt 90 fd 10 pd fd 10`);
    assert.equal(result.error, null, setter);
    assert.deepEqual(result.segments.map(line), [{ x1: 10, y1: 10, x2: 20, y2: 10 }], setter);
    assert.equal(result.segments[0][field], value, setter);
    assert.equal(run(`pu ${setter}`).turtle.penDown, false, setter);
  }
});

test('a quote inside a word does not start a quoted word, as in UCBLogo', () => {
  assert.deepEqual(
    tokenize('setpc"red [a"b]"c').map(({ type, value }) => ({ type, value })),
    [
      { type: 'word', value: 'setpc"red' },
      { type: '[', value: '[' },
      { type: 'word', value: 'a"b' },
      { type: ']', value: ']' },
      { type: 'quoted', value: 'c' },
    ],
  );
  const result = run('setpc"red fd 10');
  assert.equal(result.error?.code, 'unknownCommand');
  assert.deepEqual(result.segments, []);
});

test('each unknownColor error has its own colour lists', () => {
  const first = run('setpc "nocolor').error;
  first.params.colors.en.length = 0;
  first.params.colors.hu.push('nincs');
  first.params.colors = null;
  const { colors: lists } = run('tsz "nincs').error.params;
  assert.deepEqual(lists, {
    en: colors.map((color) => color.names.en),
    hu: colors.map((color) => color.names.hu),
  });
});

test('a quoted colour in the setpencolor doc can be copied as it is, without the punctuation after it', () => {
  // Only the colour command's doc: a quoted word in another doc need not be a colour.
  const command = commands.find(({ id }) => id === 'setpencolor');
  for (const lang of ['en', 'hu']) {
    const words = [...command.doc[lang].matchAll(/(?:^|\s)"([^\s[\]();]*)/g)];
    assert.ok(words.length > 0, `setpencolor ${lang} doc shows a quoted colour`);
    for (const [, word] of words) {
      assert.equal(run(`setpc "${word}`).error, null, `setpencolor ${lang}: "${word}`);
    }
  }
});
