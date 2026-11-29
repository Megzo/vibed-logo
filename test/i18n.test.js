// The UI strings: every key in both languages, and the Logo language itself does not
// depend on the UI language.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { commands } from '../src/commands.js';
import { defaultLanguage, errorMessage, languages, strings, translate } from '../src/i18n.js';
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

test('errorMessage() says an unknown colour in the UI language and falls back to the English message', () => {
  const { error } = run('setpc "nocolor');
  assert.equal(
    errorMessage('hu', error),
    'Nem ismerem ezt a színt: "nocolor". Ezeket a színeket ismerem: ' +
      'fekete, fehér, szürke, piros, narancssárga, sárga, zöld, türkiz, világoskék, kék, lila, rózsaszín, barna.',
  );
  assert.equal(errorMessage('en', error), error.message);
  assert.match(error.message, /^I don't know the colour "nocolor"\. I know these colours: black, white, grey, red, /);
  const other = run('foo').error;
  for (const lang of languages) assert.equal(errorMessage(lang, other), other.message);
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
