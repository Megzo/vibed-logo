import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { LogoError } from '../src/errors.js';

test('each mistake has its own error code and a readable English message', () => {
  const cases = [
    ['foo', 'unknownCommand', "I don't know how to foo."],
    ['fd', 'notEnoughInputs', 'fd needs more inputs.'],
    ['100', 'noCommand', "You gave me 100, but you didn't say what to do with it."],
    ['fd fd 1', 'notAReporter', "fd doesn't give back a value, so it can't be an input."],
    ['fd [1]', 'wrongInputType', 'fd needs a number as input, but got [1].'],
    ['fd @', 'unexpectedChar', 'I don\'t understand the character "@".'],
    ['fd [1', 'unmatchedBracket', 'This [ is never closed with a ].'],
    ['fd 1]', 'unmatchedBracket', 'This ] has no [ to close.'],
    ['fd 1' + '0'.repeat(400), 'numberTooBig', 'That number is too big for me.'],
    ['repeat 4 fd 10', 'notAList', 'repeat needs a list in [ ] as input, but got fd.'],
    ['repeat 4 10', 'notAList', 'repeat needs a list in [ ] as input, but got 10.'],
    ['fd repcount', 'notInRepeat', 'repcount only works inside a loop.'],
    ['e ISMSZÁM', 'notInRepeat', 'ISMSZÁM only works inside a loop.'],
    ['repeat 10000000 [fd 1]', 'tooLong', 'This program runs too long, so I stopped it.'],
    ['fd ' + '['.repeat(101), 'tooDeep', 'There are too many [ ] inside each other here.'],
    ['tv 0', 'notPositive', 'tv needs a number bigger than 0, but got 0.'],
    ['setpc 5', 'wrongInputType', 'setpc needs a word as input, but got 5.'],
    ['fd "red', 'wrongInputType', 'fd needs a number as input, but got "red.'],
    ['if 5 [fd 10]', 'notABoolean', 'if needs true or false as input, but got 5.'],
    ['fd random 0', 'notPositiveWhole', 'random needs a whole number bigger than 0, but got 0.'],
    [
      'setpc "nocolor',
      'unknownColor',
      'I don\'t know the colour "nocolor". I know these colours: black, white, grey, red, orange, ' +
        'yellow, green, turquoise, lightblue, blue, purple, pink, brown.',
    ],
  ];
  for (const [source, code, message] of cases) {
    const label = source.slice(0, 20);
    const { error } = run(source);
    assert.ok(error instanceof LogoError, label);
    assert.equal(error.code, code, label);
    assert.equal(error.message, message, label);
  }
});

test('fd alone is notEnoughInputs and 100 alone is noCommand, at their positions', () => {
  const fd = run('fd').error;
  assert.equal(fd.code, 'notEnoughInputs');
  assert.deepEqual([fd.params.name, fd.line, fd.col], ['fd', 1, 1]);
  const bare = run('100').error;
  assert.equal(bare.code, 'noCommand');
  assert.deepEqual([bare.params.value, bare.line, bare.col], ['100', 1, 1]);
});

test('the unknownCommand message names the command', () => {
  assert.equal(run('fdd 10').error.message, "I don't know how to fdd.");
});
