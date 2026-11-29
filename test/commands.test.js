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
  // Issues #1, #3 and #4 so far. Later issues extend this list with the commands they add.
  assert.deepEqual(
    commands.map(({ id, names }) => ({ id, names })),
    [
      { id: 'forward', names: { en: ['forward', 'fd'], hu: ['előre', 'e'] } },
      { id: 'back', names: { en: ['back', 'bk'], hu: ['hátra', 'h'] } },
      { id: 'right', names: { en: ['right', 'rt'], hu: ['jobbra', 'j'] } },
      { id: 'left', names: { en: ['left', 'lt'], hu: ['balra', 'b'] } },
      { id: 'home', names: { en: ['home'], hu: ['haza'] } },
      {
        id: 'clearscreen',
        names: { en: ['clearscreen', 'cs'], hu: ['törölképernyő', 'tk'] },
      },
      { id: 'hideturtle', names: { en: ['hideturtle', 'ht'], hu: ['elrejt'] } },
      { id: 'showturtle', names: { en: ['showturtle', 'st'], hu: ['megmutat'] } },
      { id: 'repeat', names: { en: ['repeat'], hu: ['ismételd', 'ism'] } },
      { id: 'repcount', names: { en: ['repcount'], hu: ['ismszám'] } },
    ],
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
// that runs but shows nothing about the command. Every command needs an entry here. A check
// gets the run result and the example split around the first use of the command: `before`
// it, `through` it (the name included, for commands without inputs) and `after` it.
const exampleShows = {
  forward: ({ segments }) =>
    segments.some(({ x1, y1, x2, y2 }) => x1 !== x2 || y1 !== y2) || 'it draws no line',
  back: ({ segments }) => segments.some(({ y1, y2 }) => y2 < y1) || 'it draws no line downwards',
  right: ({ segments }) =>
    segments.some(({ x1, x2 }) => x2 > x1) || 'it draws no line to the right',
  left: ({ segments }) => segments.some(({ x1, x2 }) => x2 < x1) || 'it draws no line to the left',
  home: ({ segments, turtle }) =>
    (segments.some(({ x1, y1, x2, y2 }) => (x1 !== 0 || y1 !== 0) && x2 === 0 && y2 === 0) &&
      turtle.x === 0 &&
      turtle.y === 0 &&
      turtle.heading === 0) ||
    'it draws no line back to the origin',
  // Something is drawn right before cs, and cs clears it: what is left is exactly what the
  // rest of the example draws from a clean start.
  clearscreen: ({ segments }, { before, after }) =>
    (run(before).segments.some(({ x1, y1, x2, y2 }) => x1 !== x2 || y1 !== y2) &&
      JSON.stringify(segments) === JSON.stringify(run(after).segments)) ||
    'nothing is drawn right before it, or the drawing is not erased by it',
  hideturtle: ({ turtle }) => !turtle.visible || 'the turtle is still shown',
  showturtle: (result, { before, through }) =>
    (!run(before).turtle.visible && run(through).turtle.visible) ||
    'the turtle is not hidden right before it and shown right after it',
  // The drawing is its instruction list's, run more than once.
  repeat: ({ segments }, { after }) => {
    const once = run(after.slice(after.indexOf('[') + 1, after.lastIndexOf(']'))).segments;
    return (once.length > 0 && segments.length >= 2 * once.length) ||
      'it does not draw its instruction list more than once';
  },
  // Each round goes one step further than the one before: 1, 2, 3, ...
  repcount: ({ segments }) =>
    (segments.length > 1 &&
      segments.every(
        ({ x1, y1, x2, y2 }, i) => Math.abs(Math.hypot(x2 - x1, y2 - y1) - (i + 1)) < 1e-9,
      )) ||
    'its lines do not grow by one step each round',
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
      const tokens = tokenize(example);
      const at = tokens.findIndex(
        (token) => token.type === 'word' && own.has(foldName(token.value)),
      );
      assert.ok(at >= 0, `${label} uses ${command.id} by one of its ${lang} names`);
      const source = (part) => part.map((token) => token.value).join(' ');
      const parts = {
        before: source(tokens.slice(0, at)),
        through: source(tokens.slice(0, at + 1)),
        after: source(tokens.slice(at + 1)),
      };
      const result = run(example);
      assert.equal(result.error, null, label);
      const shown = check(result, parts);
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
