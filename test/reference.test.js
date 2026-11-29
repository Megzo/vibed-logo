// The command reference: built from the command table and the syntax forms, in the UI
// language, grouped.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, syntaxForms } from '../src/commands.js';
import { languages, strings } from '../src/i18n.js';
import { run } from '../src/interpreter.js';
import { groups, reference } from '../src/reference.js';

const everything = [...commands, ...syntaxForms];

test('the reference lists every command and syntax form once, in its group, groups in order', () => {
  for (const lang of languages) {
    const shown = reference(lang);
    assert.deepEqual(shown.map(({ group }) => group), groups, 'every group, each with something in it');
    const ids = shown.flatMap(({ entries }) => entries.map(({ id }) => id));
    assert.deepEqual([...ids].sort(), everything.map(({ id }) => id).sort());
    for (const { group, entries } of shown) {
      for (const entry of entries) {
        assert.equal(everything.find(({ id }) => id === entry.id).group, group, entry.id);
      }
    }
    // Commands in table order, then the syntax forms of the group.
    const forward = shown[0].entries.map(({ id }) => id);
    assert.deepEqual(forward, commands.filter(({ group }) => group === 'movement').map(({ id }) => id));
  }
});

test('each group has a title in the UI language', () => {
  assert.deepEqual(reference('hu').map(({ title }) => title), [
    'Mozgás', 'Toll', 'Vezérlés', 'Változók', 'Eljárások', 'Egyéb',
  ]);
  assert.deepEqual(reference('en').map(({ title }) => title), [
    'Movement', 'Pen', 'Control', 'Variables', 'Procedures', 'Other',
  ]);
});

const entry = (lang, id) => reference(lang).flatMap(({ entries }) => entries).find((e) => e.id === id);

test('an entry has its names in both languages, the UI language first, its doc and example in it', () => {
  assert.deepEqual(entry('hu', 'forward'), {
    id: 'forward',
    names: [
      { lang: 'hu', label: strings.hu.referenceNamesHu, names: ['előre', 'e'] },
      { lang: 'en', label: strings.hu.referenceNamesEn, names: ['forward', 'fd'] },
    ],
    usage: { name: 'előre', inputs: ['távolság'] },
    doc: 'A teknőc előre megy a megadott számú lépést.',
    example: 'előre 100',
  });
  assert.deepEqual(entry('en', 'ifelse'), {
    id: 'ifelse',
    names: [
      { lang: 'en', label: strings.en.referenceNamesEn, names: ['ifelse'] },
      { lang: 'hu', label: strings.en.referenceNamesHu, names: ['hakülönben'] },
    ],
    usage: { name: 'ifelse', inputs: ['condition', 'if true', 'if false'] },
    doc: commands.find(({ id }) => id === 'ifelse').doc.en,
    example: commands.find(({ id }) => id === 'ifelse').example.en,
  });
});

test('a command without inputs has no usage line, nor has a syntax form', () => {
  assert.equal(entry('hu', 'home').usage, null);
  assert.equal(entry('en', 'variable').usage, null);
  assert.deepEqual(entry('en', 'variable').names.map(({ names }) => names), [[':name'], [':név']]);
});

test('a syntax form written the same in both languages has its names once, with no language', () => {
  for (const lang of languages) {
    assert.deepEqual(entry(lang, 'list').names, [{ lang: null, label: null, names: ['[ ]'] }]);
    assert.deepEqual(entry(lang, 'arithmetic').names, [{ lang: null, label: null, names: ['+', '-', '*', '/'] }]);
  }
});

test('the reference is made from the table each time: a changed doc shows up', () => {
  const command = commands.find(({ id }) => id === 'back');
  const original = command.doc.hu;
  command.doc.hu = 'Hátrafelé megy.';
  try {
    assert.equal(entry('hu', 'back').doc, 'Hátrafelé megy.');
  } finally {
    command.doc.hu = original;
  }
});

test('every example the reference offers runs without errors', () => {
  for (const lang of languages) {
    for (const { id, example } of reference(lang).flatMap(({ entries }) => entries)) {
      assert.equal(run(example).error, null, `${id} (${lang}): ${example}`);
    }
  }
});
