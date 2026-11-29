import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { LogoError } from '../src/errors.js';

test('each mistake has its own error code and a readable English message', () => {
  const cases = [
    ['foo', 'unknownCommand', 'I don’t know the command “foo”.'],
    ['fd', 'notEnoughInputs', '“fd” needs more input.'],
    ['100', 'noCommand', 'You gave me “100”, but you didn’t say what to do with it.'],
    ['fd fd 1', 'notAReporter', 'The instruction “fd” doesn’t give back a value, so it can’t go here.'],
    ['fd [1]', 'wrongInputType', '“fd” needs a number here. You entered “[1]”.'],
    ['fd @', 'unexpectedChar', 'I don’t understand the character “@”.'],
    ['fd [1', 'unmatchedBracket', 'This [ is never closed with a ].'],
    ['fd 1]', 'unmatchedBracket', 'This ] has no [ to close.'],
    ['fd 1' + '0'.repeat(400), 'numberTooBig', 'That number is too big for me.'],
    ['repeat 4 fd 10', 'notAList', '“repeat” needs a list in [ ] as input, but got “fd”.'],
    ['repeat 4 10', 'notAList', '“repeat” needs a list in [ ] as input, but got “10”.'],
    ['fd repcount', 'notInRepeat', '“repcount” only works inside a loop.'],
    ['e ISMSZÁM', 'notInRepeat', '“ISMSZÁM” only works inside a loop.'],
    ['repeat 10000000 [fd 1]', 'tooLong', 'This program runs too long, so I stopped it.'],
    ['fd ' + '['.repeat(101), 'tooDeep', 'There are too many [ ] inside each other here.'],
    ['tv 0', 'notPositive', '“tv” needs a number bigger than 0, but got “0”.'],
    ['setpc 5', 'wrongInputType', '“setpc” needs a word here. You entered “5”.'],
    ['fd "red', 'wrongInputType', '“fd” needs a number here. You entered “"red”.'],
    ['if 5 [fd 10]', 'notABoolean', '“if” needs a true or false condition. Try “"true” or “"false”. You entered “5”.'],
    ['fd random 0', 'notPositiveWhole', '“random” needs a whole number bigger than 0, but got “0”.'],
    [
      'setpc "nocolor',
      'unknownColor',
      'I don’t know the colour “nocolor”. I know these colours: black, white, grey, red, orange, ' +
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

test('the unknownCommand message names the command, and the closest one when there is one', () => {
  assert.equal(run('fdd 10').error.message, 'I don’t know the command “fdd”. Did you mean “fd”?');
  assert.equal(run('xyzzy 10').error.message, 'I don’t know the command “xyzzy”.');
});

test('an unknown command suggests the closest command or procedure name, in the language it was written in', () => {
  const suggestion = (source) => {
    const { error } = run(source);
    assert.equal(error?.code, 'unknownCommand', source);
    return error.params.suggestion;
  };
  assert.equal(suggestion('fdd 10'), 'fd');
  assert.equal(suggestion('FDD 10'), 'fd');
  assert.equal(suggestion('elöe 10'), 'előre');
  assert.equal(suggestion('forwrd 10'), 'forward');
  assert.equal(suggestion('rigth 90'), 'right', 'swapped letters are one mistake');
  assert.equal(suggestion('tolszín "piros'), 'tollszín');
  assert.equal(suggestion('ismetled 4 [e 10]'), 'ismételd');
  // A procedure the program defines, as its definition writes it, above or below.
  assert.equal(suggestion('to Square :s repeat 4 [fd :s rt 90] end\nsquar 20'), 'Square');
  assert.equal(suggestion('repeat 2 [negyzt 10]\ntanuld négyzet :s e :s vége'), 'négyzet');
  // Nothing when no name is close enough, and never for a short word.
  assert.equal(suggestion('xyzzy 10'), undefined);
  assert.equal(suggestion('foo 10'), undefined);
  assert.equal(suggestion('x 10'), undefined);
  assert.equal(suggestion('fx 10'), undefined);
  assert.equal(suggestion('a'.repeat(100_000)), undefined);
});

test('accent and case variants of a name are that name, so they need no suggestion', () => {
  for (const source of ['elore 10', 'ELÖRE 10', 'ismeteld 2 [e 10]', 'TOLLSZIN "piros']) {
    assert.equal(run(source).error, null, source);
  }
});

test('a suggestion equally close in both languages is in the language the program uses, else none', () => {
  const suggestion = (source) => {
    const { error } = run(source);
    assert.equal(error?.code, 'unknownCommand', source);
    return error.params.suggestion;
  };
  // `stz` is one mistake from both `st` and `tsz`.
  assert.equal(suggestion('tollatle\nstz "piros'), 'tsz');
  assert.equal(suggestion('tl e 10 tollatfel\nstz "piros'), 'tsz');
  assert.equal(suggestion('pendown\nstz "red'), 'st');
  assert.equal(suggestion('stz "piros\ntollatle'), 'tsz', 'names after the mistake count too');
  // Only names the program runs count: not the words of a data list, nor quoted words.
  assert.equal(suggestion('ha [fd] = [fd] [stz "piros]'), 'tsz');
  assert.equal(suggestion('kiír [fd pd st]\nstz "piros'), 'tsz');
  assert.equal(suggestion('kiír "fd = "pd\nstz "piros'), 'tsz');
  assert.equal(suggestion('stz "piros\nkiír [fd pd st]\ne 10'), 'tsz', 'also after the mistake');
  // With no name, or as many names of each language, it is not clear which one was meant.
  assert.equal(suggestion('stz "piros'), undefined);
  assert.equal(suggestion('pd tl\nstz "piros'), undefined);
  // A name closer than the others is suggested whatever the language of the program.
  assert.equal(suggestion('tollatle\nfdd 10'), 'fd');
});

test('a long unknown word is compared with a long procedure name quickly', () => {
  const name = 'ab'.repeat(10_000);
  // Two letters changed is close enough; three is not.
  const twice = `x${name.slice(1, -1)}y`;
  const thrice = `x${name.slice(1, 10_000)}z${name.slice(10_001, -1)}y`;
  for (const [typo, expected] of [
    [twice, name],
    [thrice, undefined],
  ]) {
    const started = performance.now();
    const { error } = run(`to ${name}\nend\n${typo}`);
    const took = performance.now() - started;
    assert.equal(error?.code, 'unknownCommand');
    assert.equal(error.params.suggestion, expected);
    assert.ok(took < 500, `took ${Math.round(took)} ms`);
  }
});
