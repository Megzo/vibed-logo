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
