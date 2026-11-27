import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, foldName } from '../src/commands.js';
import { run } from '../src/interpreter.js';
import { tokenize } from '../src/lexer.js';

test('no two primitives fold to the same name', () => {
  const owner = new Map();
  for (const command of commands) {
    for (const name of [...command.names.en, ...command.names.hu]) {
      const folded = foldName(name);
      const other = owner.get(folded);
      // Compared by identity: two entries that share an id still collide.
      assert.ok(
        other === undefined || other === command,
        `"${name}" of ${command.id} folds to "${folded}", already used by ${other?.id}`,
      );
      owner.set(folded, command);
    }
  }
});

test('command ids are unique', () => {
  const ids = commands.map((command) => command.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('folding drops case and accents', () => {
  assert.equal(foldName('ELŐRE'), 'elore');
  assert.equal(foldName('elöre'), 'elore');
  assert.equal(foldName('TörölKépernyő'), 'torolkepernyo');
});

test('the registered primitives are exactly the ones built so far, with their aliases', () => {
  // Issue #1 has only forward. Later issues extend this list with the commands they add.
  assert.deepEqual(
    commands.map(({ id, names }) => ({ id, names })),
    [{ id: 'forward', names: { en: ['forward', 'fd'], hu: ['előre', 'e'] } }],
  );
});

test('every command has names in both languages, typed inputs, docs and an example', () => {
  for (const command of commands) {
    assert.ok(command.names.en.length > 0, command.id);
    assert.ok(command.names.hu.length > 0, command.id);
    assert.equal(typeof command.outputs, 'boolean', command.id);
    for (const input of command.inputs) {
      assert.ok(input.name.en && input.name.hu, command.id);
      assert.ok(input.type, command.id);
    }
    assert.ok(command.doc.en && command.doc.hu, command.id);
    assert.equal(typeof command.example.en, 'string', command.id);
    assert.equal(typeof command.example.hu, 'string', command.id);
    assert.equal(typeof command.run, 'function', command.id);
  }
});

test('every command example runs without errors, in both languages', () => {
  for (const command of commands) {
    for (const lang of ['en', 'hu']) {
      const example = command.example[lang];
      assert.equal(run(example).error, null, `${command.id} (${lang}): ${example}`);
    }
  }
});

// What each command's example must visibly do when run, so an example cannot be a program
// that runs but shows nothing about the command. Every command needs an entry here.
const exampleShows = {
  forward: ({ segments }) =>
    segments.some(({ x1, y1, x2, y2 }) => x1 !== x2 || y1 !== y2) || 'it draws no line',
};

test('every command example uses the command and does what it shows, in both languages', () => {
  for (const command of commands) {
    const check = exampleShows[command.id];
    assert.equal(typeof check, 'function', `${command.id} has an expected example result`);
    for (const lang of ['en', 'hu']) {
      const example = command.example[lang];
      const label = `${command.id} (${lang}): ${JSON.stringify(example)}`;
      assert.ok(example.trim() !== '', `${label} is empty`);
      const own = new Set(command.names[lang].map(foldName));
      assert.ok(
        tokenize(example).some((token) => token.type === 'word' && own.has(foldName(token.value))),
        `${label} uses ${command.id} by one of its ${lang} names`,
      );
      const result = run(example);
      assert.equal(result.error, null, label);
      const shown = check(result);
      assert.equal(shown, true, `${label}: ${shown}`);
    }
  }
});

test('every command example uses only names of its own language', () => {
  for (const lang of ['en', 'hu']) {
    const names = new Set(commands.flatMap((command) => command.names[lang].map(foldName)));
    for (const command of commands) {
      for (const token of tokenize(command.example[lang])) {
        if (token.type !== 'word') continue;
        assert.ok(names.has(foldName(token.value)), `${command.id} (${lang}): ${token.value}`);
      }
    }
  }
});
