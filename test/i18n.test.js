// The UI strings: every key in both languages, and the Logo language itself does not
// depend on the UI language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { commands } from '../src/commands.js';
import { defaultLanguage, errorKey, errorKeys, errorMessage, languages, strings, translate } from '../src/i18n.js';
import { run } from '../src/interpreter.js';

test('the UI languages are Hungarian and English, Hungarian by default', () => {
  assert.deepEqual(languages, ['hu', 'en']);
  assert.equal(defaultLanguage, 'hu');
  assert.deepEqual(Object.keys(strings).sort(), [...languages].sort());
});

test('every UI string has the same keys in both languages, none of them empty', () => {
  const keys = (lang) => Object.keys(strings[lang]).sort();
  assert.ok(keys('hu').length > 0);
  assert.deepEqual(keys('en'), keys('hu'));
  for (const lang of languages) {
    for (const [key, value] of Object.entries(strings[lang])) {
      assert.equal(typeof value, 'string', `${lang}.${key}`);
      assert.notEqual(value.trim(), '', `${lang}.${key}`);
    }
  }
});

test('translate() fills in the parameters of a string', () => {
  assert.equal(translate('hu', 'errorAt', { line: 2 }), '2. sor: ');
  assert.equal(translate('en', 'errorAt', { line: 2 }), 'Line 2: ');
  assert.equal(translate('en', 'done'), 'Done.');
});

test('errorMessage() says an unknown colour in the UI language, listing the colours of that language', () => {
  const { error } = run('setpc "nocolor');
  assert.equal(
    errorMessage('hu', error),
    'Nem ismerem ezt a színt: „nocolor”. Ezeket a színeket ismerem: ' +
      'fekete, fehér, szürke, piros, narancssárga, sárga, zöld, türkiz, világoskék, kék, lila, rózsaszín, barna.',
  );
  assert.equal(errorMessage('en', error), error.message);
  assert.match(error.message, /^I don’t know the colour “nocolor”\. I know these colours: black, white, grey, red, /);
  const other = run('foo').error;
  assert.equal(errorMessage('en', other), other.message);
  assert.notEqual(errorMessage('hu', other), other.message);
});

// Every error code thrown anywhere in src/: each `new LogoError('code'`, and each
// `code: 'code'` of a table saying which code an input type's mistake is.
function thrownCodes() {
  const codes = new Set();
  for (const file of readdirSync(new URL('../src/', import.meta.url))) {
    if (!file.endsWith('.js')) continue;
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    for (const [, code] of source.matchAll(/new LogoError\(\s*'(\w+)'/g)) codes.add(code);
    for (const [, code] of source.matchAll(/\bcode: '(\w+)'/g)) codes.add(code);
  }
  return codes;
}

test('every error code thrown in src/ has a message in both languages, and no message is left over', () => {
  const codes = thrownCodes();
  assert.ok(codes.size >= 25, `found the codes: ${[...codes].join(', ')}`);
  const used = new Set();
  for (const code of codes) {
    const keys = errorKeys(code);
    assert.ok(keys.length > 0, code);
    for (const key of keys) {
      used.add(key);
      for (const lang of languages) assert.ok(key in strings[lang], `${lang}.${key} says ${code}`);
    }
  }
  for (const key of Object.keys(strings.en)) {
    if (/^error[A-Z]/.test(key) && key !== 'errorAt') assert.ok(used.has(key), `${key} belongs to a thrown code`);
  }
});

// The quote marks of each language, around every word or value filled into a message.
const quotes = { hu: ['„', '”'], en: ['“', '”'] };

// A program making each error code, in each of its variants, the params its message must
// say in both languages, each in full and in quote marks, as the program wrote them, and
// any other `text` it must contain. The names and values are ones the words of no message
// contain, so a message that drops a param fails.
const errorCases = [
  ['fd @', 'unexpectedChar', ['@']],
  ['zzfoo 5', 'unknownCommand', ['zzfoo']],
  ['tanuld négyzetke vége\nnégyzetkee 10', 'unknownCommand', ['négyzetkee', 'négyzetke']],
  ['ElőRe', 'notEnoughInputs', ['ElőRe']],
  ['12345', 'noCommand', ['12345']],
  ['tanuld zzname vége\nelőre zzname', 'notAReporter', ['zzname']],
  ['HÁTRA [zzitem]', 'wrongInputType', ['HÁTRA', '[zzitem]']],
  ['tsz 12345', 'wrongInputType', ['tsz', '12345']],
  ['kiír [zz yy]', 'wrongInputType', ['kiír', '[zz yy]']],
  ['print "zzword + 1', 'wrongInputType', ['+', '"zzword']],
  ['fd 1' + '0'.repeat(400), 'numberTooBig', []],
  ['tollvastagság -12345', 'notPositive', ['tollvastagság', '-12345']],
  ['setpc "zzcolor', 'unknownColor', ['zzcolor']],
  ['ism 4 12345', 'notAList', ['ism', '12345']],
  ['fd IsmSzám', 'notInRepeat', ['IsmSzám']],
  ['repeat 100 [fd 1]', 'tooLong', [], { options: { maxSteps: 10 } }],
  ['print 1', 'tooMuchOutput', [], { options: { maxOutput: 0 } }],
  [`print ${'('.repeat(101)}1${')'.repeat(101)}`, 'tooDeep', [], { text: ['( )'] }],
  [`fd ${'['.repeat(101)}`, 'tooDeep', [], { text: ['[ ]'] }],
  [`print ${'random '.repeat(101)}1`, 'tooDeep', []],
  ['to f\nf\nend\nf', 'tooDeep', []],
  ['fd [1', 'unmatchedBracket', [], { text: ['[', ']'] }],
  ['fd 1]', 'unmatchedBracket', [], { text: [']', '['] }],
  ['print (1', 'unmatchedBracket', [], { text: ['(', ')'] }],
  ['print 1)', 'unmatchedBracket', [], { text: [')', '('] }],
  ['print ()', 'emptyParentheses', [], { text: ['( )'] }],
  ['print (2 3)', 'tooMuchInParentheses', []],
  ['print :zzvar', 'unsetVariable', [':zzvar']],
  ['print 1 / 0', 'divideByZero', []],
  ['tanuld négyzetke e 10', 'missingEnd', ['négyzetke', 'vége']],
  ['to zzsquare fd 10', 'missingEnd', ['zzsquare', 'end']],
  ['TaNuLd', 'noProcedureName', ['TaNuLd']],
  ['to ElŐrE end', 'primitiveRedefined', ['ElŐrE']],
  ['tanuld négyzetke vége tanuld négyzetke vége', 'alreadyDefined', ['négyzetke']],
  ['repeat 1 [TaNuLd zzproc end]', 'toInsideList', ['TaNuLd'], { text: ['[ ]'] }],
  ['VéGe', 'endWithoutTo', ['VéGe']],
  ['ÁllJ', 'notInProcedure', ['ÁllJ']],
  ['HA 12345 [fd 10]', 'notABoolean', ['HA', '12345']],
  ['fd VéLeTlEn -12345', 'notPositiveWhole', ['VéLeTlEn', '-12345']],
];

test('errorMessage() says every error in both languages, with its params filled in', () => {
  const said = new Set();
  for (const [source, code, params, { options, text = [] } = {}] of errorCases) {
    const label = source.slice(0, 30);
    const { error } = run(source, options);
    assert.equal(error?.code, code, label);
    said.add(errorKey(error));
    const messages = languages.map((lang) => errorMessage(lang, error));
    assert.notEqual(messages[0], messages[1], `${label}: the languages differ`);
    for (const [index, lang] of languages.entries()) {
      const message = messages[index];
      const [open, close] = quotes[lang];
      assert.doesNotMatch(message, /\{\w+\}|undefined|null|\[object/, label);
      for (const param of params) {
        assert.ok(message.includes(`${open}${param}${close}`), `${label}: ${message} says ${open}${param}${close}`);
      }
      for (const part of text) assert.ok(message.includes(part), `${label}: ${message} says ${part}`);
    }
    assert.equal(errorMessage('en', error), error.message, `${label}: the English message is the error's message`);
  }
  // Each code and each of its variants is said by one of the cases.
  const all = [...thrownCodes()].flatMap(errorKeys).sort();
  assert.deepEqual([...said].sort(), all);
});

test('every word or value filled into an error message is directly in the quote marks of its language', () => {
  // The documented exceptions: a variable is quoted with its colon, as the program writes
  // it, and the colour names are a list, not one word.
  const prefixes = { 'errorUnsetVariable {name}': ':' };
  const unquoted = new Set(['errorUnknownColor {colors}']);
  let checked = 0;
  for (const lang of languages) {
    const [open, close] = quotes[lang];
    for (const [key, message] of Object.entries(strings[lang])) {
      if (!/^error[A-Z]/.test(key) || key === 'errorAt') continue;
      for (const { 0: placeholder, index } of message.matchAll(/\{\w+\}/g)) {
        const label = `${key} ${placeholder}`;
        if (unquoted.has(label)) continue;
        const before = open + (prefixes[label] ?? '');
        const end = index + placeholder.length;
        assert.equal(message.slice(index - before.length, index), before, `${lang}.${label}: ${message}`);
        assert.equal(message.slice(end, end + close.length), close, `${lang}.${label}: ${message}`);
        checked += 1;
      }
    }
  }
  assert.ok(checked >= 50, `checked ${checked} placeholders`);
});

test('errorMessage() says an error in the UI language', () => {
  assert.equal(errorMessage('hu', run('foo').error), 'Nem ismerem ezt a parancsot: „foo”.');
  assert.equal(errorMessage('en', run('foo').error), 'I don’t know the command “foo”.');
  assert.equal(errorMessage('hu', run('fdd 10').error), 'Nem ismerem ezt a parancsot: „fdd”. Erre gondoltál: „fd”?');
  assert.equal(errorMessage('en', run('fdd 10').error), 'I don’t know the command “fdd”. Did you mean “fd”?');
  assert.equal(errorMessage('hu', run('fd [1]').error), 'Számot vártam itt („fd”), de „[1]” került ide.');
  assert.equal(errorMessage('hu', run('print "a + 1').error), 'Számot vártam itt („+”), de „"a” került ide.');
  assert.equal(errorMessage('en', run('print "a + 1').error), '“+” needs a number here. You entered “"a”.');
  assert.equal(errorMessage('hu', run('kiír 1 +').error), 'Ehhez még nem adtál meg minden adatot: „+”.');
  assert.equal(errorMessage('en', run('print 1 +').error), '“+” needs more input.');
  const nested = run(`print ${'random '.repeat(101)}1`).error;
  assert.equal(errorMessage('hu', nested), 'Túl sok parancsot írtál egymásba. Próbáld kisebb lépésekre bontani!');
  const recursion = run('tanuld f\nf\nvége\nf').error;
  assert.equal(
    errorMessage('hu', recursion),
    'Leállítottam a programot, mert túl sok utasítás futott egymásba ágyazva. ' +
      'Nézd meg a [ ] közötti részeket, és azt, hogy valamelyik eljárás újra és újra meghívja-e önmagát!',
  );
  const crowded = run('(print 1 print 2)').error;
  assert.equal(errorMessage('hu', crowded), 'A zárójelek közé csak egy parancsot vagy egy értéket írhatsz.');
  assert.equal(errorMessage('en', crowded), 'Use just one command or one value inside these parentheses.');
  const reporter = run('tanuld négyzetke vége\nelőre négyzetke').error;
  assert.equal(
    errorMessage('hu', reporter),
    'Az itt megadott „négyzetke” utasítás nem ad vissza értéket, ezért nem állhat itt.',
  );
  assert.equal(errorMessage('en', reporter), 'The instruction “négyzetke” doesn’t give back a value, so it can’t go here.');
  const twice = run('tanuld négyzetke vége\ntanuld négyzetke vége').error;
  assert.equal(errorMessage('hu', twice), 'Ezen a néven („négyzetke”) már van eljárás. Adj az újnak másik nevet!');
  assert.equal(errorMessage('en', twice), 'A procedure already has the name “négyzetke”. Give the new one a different name.');
  const condition = run('ha 5 [e 10]').error;
  assert.equal(
    errorMessage('hu', condition),
    '„ha” igaz vagy hamis értéket vár. Próbáld így: „"true” vagy „"false”. Ezt adtad meg: „5”.',
  );
  assert.equal(
    errorMessage('en', condition),
    '“ha” needs a true or false condition. Try “"true” or “"false”. You entered “5”.',
  );
  assert.equal(errorMessage('hu', run('kiír [a b]').error), 'Számot vagy szót vártam itt („kiír”), de „[a b]” került ide.');
  assert.equal(errorMessage('hu', run('tsz 5').error), 'Szót vártam itt („tsz”), de „5” került ide.');
  // The closing word is said in the language the definition was started in.
  const unended = run('tanuld négyzet e 10').error;
  assert.equal(errorMessage('hu', unended), 'Írd az eljárás („négyzet”) végére ezt a szót: „vége”.');
  assert.equal(errorMessage('en', unended), 'Add “vége” at the end of the procedure “négyzet”.');
  assert.equal(errorMessage('hu', run('TO square fd 10').error), 'Írd az eljárás („square”) végére ezt a szót: „end”.');
  const unnamed = run('tanuld\nnégyzet').error;
  assert.equal(errorMessage('hu', unnamed), 'Írd az új eljárás nevét ugyanabba a sorba, rögtön ez után: „tanuld”.');
  assert.equal(errorMessage('en', unnamed), 'Put the new procedure name right after “tanuld”, on the same line.');
  assert.equal(errorMessage('hu', run('fd [1').error), 'Ezt a [ jelet nem zárja be egy ].');
});

// Equivalent programs, each written once with the English and once with the Hungarian
// names, together using every name of every command. A new command adds its pairs here.
const programPairs = [
  ['forward 50', 'előre 50'],
  ['fd 30\nfd -10', 'e 30\ne -10'],
  ['FORWARD 20 fd 5', 'ELŐRE 20 e 5'],
  ['back 20 bk 10', 'hátra 20 h 10'],
  ['right 90 fd 20 rt 45 fd 10', 'jobbra 90 e 20 j 45 e 10'],
  ['left 90 fd 20 lt -45 fd 10', 'balra 90 e 20 b -45 e 10'],
  ['rt 90 fd 30 home', 'j 90 e 30 haza'],
  ['fd 40 clearscreen rt 90 fd 10 cs bk 5', 'e 40 törölképernyő j 90 e 10 tk h 5'],
  ['hideturtle fd 10 ht showturtle st', 'elrejt e 10 elrejt megmutat megmutat'],
  ['repeat 4 [fd 10 rt 90]', 'ismételd 4 [e 10 j 90]'],
  ['repeat 3 [repeat 2 [fd repcount rt 60] rt 10]', 'ism 3 [ismételd 2 [e ismszám j 60] j 10]'],
  ['repeat 5 [fd 5 penup fd 10 pendown fd 10] pu fd 5 pd fd 5', 'ism 5 [e 5 tollatfel e 10 tollatle e 10] tf e 5 tl e 5'],
  ['setpensize 5 fd 10 setpensize 0.5 fd 10', 'tollvastagság 5 e 10 tv 0.5 e 10'],
  ['setpencolor "red fd 10 setpc "BLUE fd 10', 'tollszín "piros e 10 tsz "KÉK e 10'],
  ['make "side 20 repeat 3 [fd :SIDE * 2 rt 120] make "side :side - 5 fd :side', 'legyen "side 20 ism 3 [e :SIDE * 2 j 120] legyen "side :side - 5 e :side'],
  ['print 2 + 3 * 4 fd 10 pr "hello pr -(1 + 2) / 3', 'kiír 2 + 3 * 4 e 10 ki "hello ki -(1 + 2) / 3'],
  [
    'square 20\nto square :s repeat 4 [fd :s rt 90] half :s end\nto half :s fd :s / 2 stop fd :s end',
    'square 20\ntanuld square :s ism 4 [e :s j 90] half :s vége\ntanuld half :s e :s / 2 állj e :s vége',
  ],
  // random 1 is always 0, so both runs draw the same.
  [
    'if 1 < 2 [fd 10] if 2 < 1 [fd 99] ifelse 3 = 3 [rt 90] [lt 90] fd 20 + random 1 pr 2 > 1',
    'ha 1 < 2 [e 10] ha 2 < 1 [e 99] hakülönben 3 = 3 [j 90] [b 90] e 20 + véletlen 1 ki 2 > 1',
  ],
];

test('the program pairs use every name of every command', () => {
  const words = (programs) => new Set(programs.join(' ').toLowerCase().split(/\s+/));
  for (const lang of ['en', 'hu']) {
    const used = words(programPairs.map((pair) => pair[lang === 'en' ? 0 : 1]));
    for (const command of commands) {
      for (const name of command.names[lang]) assert.ok(used.has(name), `${lang} name ${name} is used`);
    }
  }
});

test('run() gives the same result for an English and a Hungarian program, whatever the UI language', () => {
  // run() takes no language: the interpreter does not know about the UI at all.
  for (const file of ['interpreter.js', 'parser.js', 'lexer.js', 'commands.js', 'turtle.js']) {
    const source = readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /i18n/, `src/${file} does not depend on the UI strings`);
  }
  const bounds = { width: 300, height: 200 };
  for (const [en, hu] of programPairs) {
    const result = run(en, { bounds });
    assert.equal(result.error, null, en);
    assert.ok(result.segments.length > 0, en);
    assert.deepEqual(run(hu, { bounds }), result, `${en} / ${hu}`);
    // Both keyword sets in one program. A program that defines procedures cannot be run
    // twice in one (alreadyDefined): mixing keywords in definitions is checked below.
    const twice = run(`${en}\n${en}`, { bounds });
    if (twice.error?.code === 'alreadyDefined') continue;
    assert.equal(twice.error, null, en);
    assert.deepEqual(run(`${hu}\n${en}`, { bounds }), twice, `${hu} / ${en}`);
  }
});

test('a definition may start with one language\'s keyword and end with the other\'s', () => {
  const english = 'to sq :s repeat 4 [fd :s rt 90] end\nto tri :s repeat 3 [fd :s rt 120] end\nsq 20 tri 30';
  const mixed = 'to sq :s repeat 4 [fd :s rt 90] vége\ntanuld tri :s ism 3 [e :s j 120] end\nsq 20 tri 30';
  const result = run(mixed);
  assert.equal(result.error, null);
  const lengths = result.segments.map(({ x1, y1, x2, y2 }) => Math.round(Math.hypot(x2 - x1, y2 - y1)));
  assert.deepEqual(lengths, [20, 20, 20, 20, 30, 30, 30]);
  assert.deepEqual(result, run(english));
});
