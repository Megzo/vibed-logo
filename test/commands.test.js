import { test } from 'node:test';
import assert from 'node:assert/strict';
import { commands, foldName, syntaxForms } from '../src/commands.js';
import { groups } from '../src/reference.js';
import { run } from '../src/interpreter.js';
import { seededRandom } from '../src/random.js';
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
  // Issues #1, #3, #4, #5, #6, #7 and #8 so far. Later issues extend this list with the commands they add.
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
      { id: 'penup', names: { en: ['penup', 'pu'], hu: ['tollatfel', 'tf'] } },
      { id: 'pendown', names: { en: ['pendown', 'pd'], hu: ['tollatle', 'tl'] } },
      { id: 'setpensize', names: { en: ['setpensize'], hu: ['tollvastagság', 'tv'] } },
      { id: 'setpencolor', names: { en: ['setpencolor', 'setpc'], hu: ['tollszín', 'tsz'] } },
      { id: 'make', names: { en: ['make'], hu: ['legyen'] } },
      { id: 'print', names: { en: ['print', 'pr'], hu: ['kiír', 'ki'] } },
      { id: 'to', names: { en: ['to'], hu: ['tanuld'] } },
      { id: 'end', names: { en: ['end'], hu: ['vége'] } },
      { id: 'stop', names: { en: ['stop'], hu: ['állj'] } },
      { id: 'if', names: { en: ['if'], hu: ['ha'] } },
      { id: 'ifelse', names: { en: ['ifelse'], hu: ['hakülönben'] } },
      { id: 'random', names: { en: ['random'], hu: ['véletlen'] } },
    ],
  );
});

test('every command has a reference group, names in both languages, typed inputs, docs and an example', () => {
  for (const command of commands) {
    assert.ok(groups.includes(command.group), `${command.id} is in a reference group: ${command.group}`);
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
  // The pen is lifted for a stretch: the line has a gap where the turtle moved without it.
  penup: ({ segments, turtle }) =>
    (segments.length > 0 &&
      Math.hypot(turtle.x, turtle.y) >
        segments.reduce((sum, { x1, y1, x2, y2 }) => sum + Math.hypot(x2 - x1, y2 - y1), 0) + 1e-9) ||
    'the turtle never moves without drawing',
  // The pen is up right before it, and the example draws more once it is down again.
  pendown: ({ segments }, { before, through }) =>
    (!run(before).turtle.penDown && segments.length > run(through).segments.length) ||
    'the pen is not up right before it, or nothing is drawn after it',
  // Lines drawn after it are thicker than the default ones.
  setpensize: ({ segments }) => {
    const plain = run('fd 1').segments[0].width;
    return segments.some((segment) => segment.width > plain) || 'it draws no thicker line';
  },
  // A line before it in the default colour, and one after it in another colour.
  setpencolor: ({ segments }) => {
    const plain = run('fd 1').segments[0].color;
    return (segments.some((s) => s.color === plain) && segments.some((s) => s.color !== plain)) ||
      'it does not draw a line in the default colour and then one in another colour';
  },
  // It gives a variable a number, and the example draws a line exactly that long with it.
  make: ({ segments }, { after }) => {
    const value = Number(after.trim().split(/\s+/)[1]);
    return (value > 0 &&
      segments.some(({ x1, y1, x2, y2 }) => Math.abs(Math.hypot(x2 - x1, y2 - y1) - value) < 1e-9)) ||
      'it draws no line as long as the value it gives the variable';
  },
  // It prints the value of what follows it, a sum where * binds tighter than +.
  print: ({ output }, { after }) => {
    const expected = run(`make "x ${after} fd :x`).turtle.y;
    return (output.length === 1 && output[0] === String(expected)) || 'it does not print its value';
  },
  // The definition alone, up to its end, draws nothing; calling the procedure draws.
  to: ({ segments }, { through, after }) => {
    const definition = run(cutAtEnd(through + after).through);
    return (definition.error === null && definition.segments.length === 0 && segments.length > 0) ||
      'its definition alone draws something, or calling the procedure draws nothing';
  },
  // Without it the procedure is never ended; with it, it is defined and draws when called.
  end: ({ segments }, { before, through }) => {
    const defined = run(through);
    return (run(before).error?.code === 'missingEnd' &&
      defined.error === null &&
      defined.segments.length === 0 &&
      segments.length > 0) ||
      'without it the procedure has no end, or calling the procedure draws nothing';
  },
  // The instructions between it and the end of its procedure would draw, but do not run.
  stop: (result, { before, after }) => {
    const rest = after.slice(cutAtEnd(after).before.length);
    const stopped = run(before + rest);
    const unstopped = run(before + after);
    return (JSON.stringify(result) === JSON.stringify(stopped) &&
      unstopped.segments.length > stopped.segments.length) ||
      'the instructions after it in its procedure are not skipped, or would draw nothing';
  },
  // Of the lists after it, it runs the one after a true condition (2 > 1), and skips the
  // other, which would draw something else.
  if: ({ segments }, { after }) => {
    const [ran, skipped] = topLists(after);
    return (segments.length > 0 &&
      JSON.stringify(segments) === JSON.stringify(run(ran).segments) &&
      JSON.stringify(run(skipped).segments) !== JSON.stringify(segments)) ||
      'it does not run its list after a true condition and skip the one after a false one';
  },
  // Its condition is false: it runs its second list, not its first, which draws otherwise.
  ifelse: ({ segments }, { after }) => {
    const [ifTrue, ifFalse] = topLists(after);
    return (segments.length > 0 &&
      JSON.stringify(segments) === JSON.stringify(run(ifFalse).segments) &&
      JSON.stringify(run(ifTrue).segments) !== JSON.stringify(segments)) ||
      'with a false condition it does not run its second list instead of its first';
  },
  // Each line is a whole number of steps below its input long, and the lengths are not all
  // the same: with numbers from a source that always gives 0, all of them are 0 long.
  random: ({ segments }, { through, after }) => {
    const limit = Number(after.trim().split(/[\s\]]+/)[0]);
    const lengths = segments.map(({ x1, y1, x2, y2 }) => Math.hypot(x2 - x1, y2 - y1));
    const zero = run(through + after, { random: () => 0 }).segments;
    return (lengths.length > 1 &&
      lengths.every((l) => Math.abs(l - Math.round(l)) < 1e-9 && l < limit) &&
      new Set(lengths.map(Math.round)).size > 1 &&
      zero.every(({ x1, y1, x2, y2 }) => x1 === x2 && y1 === y2)) ||
      'its lines are not whole numbers of steps below its input long, or not of different lengths';
  },
};

// The text inside each [ ] at the top level of a source, in order.
const topLists = (source) => {
  const tokens = tokenize(source);
  const lists = [];
  let depth = 0;
  let start = 0;
  for (const token of tokens) {
    if (token.type === '[' && depth++ === 0) start = indexOf(source, token) + 1;
    else if (token.type === ']' && --depth === 0) lists.push(source.slice(start, indexOf(source, token)));
  }
  return lists;
};

// The `end` names of both languages, folded.
const endNames = new Set(
  commands.filter(({ id }) => id === 'end').flatMap(({ names }) => [...names.en, ...names.hu]).map(foldName),
);

// A source split around the first `end` in it, as splitAt does.
const cutAtEnd = (source) => {
  const tokens = tokenize(source);
  return splitAt(source, tokens, tokens.findIndex((t) => t.type === 'word' && endNames.has(foldName(t.value))));
};

// Where a token starts in its source, as a string index: its line and column (1-based,
// in code points) are turned back into an index, ending lines as the lexer does.
const indexOf = (source, { line, col }) => {
  let i = 0;
  for (let l = 1; l < line; l++) {
    while (source[i] !== '\n' && source[i] !== '\r') i++;
    i += source[i] === '\r' && source[i + 1] === '\n' ? 2 : 1;
  }
  for (let c = 1; c < col; c++) i += String.fromCodePoint(source.codePointAt(i)).length;
  return i;
};

// The source before the token at `at`, through it, and after it, cut from the source text
// itself, so quotes, brackets and spacing stay as they were written.
const splitAt = (source, tokens, at) => {
  const start = indexOf(source, tokens[at]);
  const end = at + 1 < tokens.length ? indexOf(source, tokens[at + 1]) : source.length;
  return {
    before: source.slice(0, start),
    through: source.slice(0, end),
    after: source.slice(end),
  };
};

test('an example is split around its command without losing quotes', () => {
  const source = 'setpc "red pu fd 50\nfd 10';
  const tokens = tokenize(source);
  const parts = splitAt(source, tokens, 2);
  assert.deepEqual(parts, {
    before: 'setpc "red ',
    through: 'setpc "red pu ',
    after: 'fd 50\nfd 10',
  });
  assert.equal(run(parts.before).error, null);
  assert.equal(run(parts.through).error, null);
  // Columns count code points, so a two-unit character before the command keeps its place.
  const turtle = 'setpc "\u{1F422} pu fd 1';
  assert.equal(splitAt(turtle, tokenize(turtle), 2).before, 'setpc "\u{1F422} ');
});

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
      const parts = splitAt(example, tokens, at);
      // A fixed seed, so the random example draws the same lines every run.
      const result = run(example, { random: seededRandom(1) });
      assert.equal(result.error, null, label);
      const shown = check(result, parts);
      assert.equal(shown, true, `${label}: ${shown}`);
    }
  }
});

test('every command example uses only names of its own language', () => {
  for (const lang of ['en', 'hu']) {
    const names = new Set(commands.flatMap((command) => command.names[lang].map(foldName)));
    const toNames = new Set(commands.find(({ id }) => id === 'to').names[lang].map(foldName));
    for (const command of commands) {
      const tokens = tokenize(command.example[lang]);
      // Besides the primitives, the procedures the example defines with to of its language.
      const defined = new Set(
        tokens
          .filter((token, i) => i > 0 && tokens[i - 1].type === 'word' && toNames.has(foldName(tokens[i - 1].value)))
          .map((token) => foldName(token.value)),
      );
      for (const token of tokens) {
        if (token.type !== 'word') continue;
        const name = foldName(token.value);
        assert.ok(names.has(name) || defined.has(name), `${command.id} (${lang}): ${token.value}`);
      }
    }
  }
});

// What each syntax form's example must contain, read from its tokens (a comment is no
// token, so it is found in the source after the code).
const syntaxShows = {
  variable: (tokens) => tokens.some((t) => t.type === 'variable'),
  quotedWord: (tokens) => tokens.some((t) => t.type === 'quoted'),
  list: (tokens) => tokens.some((t) => t.type === '['),
  arithmetic: (tokens) => tokens.some((t) => t.type === 'operator' && '+-*/'.includes(t.value)),
  comparison: (tokens) => tokens.some((t) => t.type === 'operator' && '=<>'.includes(t.value)),
  parentheses: (tokens) => tokens.some((t) => t.type === '('),
  comment: (tokens, example) => {
    const last = tokens.at(-1);
    return example.split(/\r\n|\r|\n/)[last.line - 1].slice(last.col).includes(';');
  },
};

test('the syntax forms that are no commands are written like commands, in a reference group', () => {
  assert.deepEqual(syntaxForms.map(({ id }) => id), Object.keys(syntaxShows));
  const ids = [...commands, ...syntaxForms].map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length, 'no syntax form shares an id with a command');
  for (const form of syntaxForms) {
    assert.ok(groups.includes(form.group), `${form.id} is in a reference group: ${form.group}`);
    for (const lang of ['en', 'hu']) {
      assert.ok(form.names[lang].length > 0 && form.names[lang].every((name) => name.trim() !== ''), form.id);
      assert.ok(form.doc[lang].trim() !== '', form.id);
      assert.ok(form.example[lang].trim() !== '', form.id);
    }
  }
});

test('every syntax form example runs without errors and shows its form, using only names of its language', () => {
  for (const lang of ['en', 'hu']) {
    const names = new Set(commands.flatMap((command) => command.names[lang].map(foldName)));
    for (const form of syntaxForms) {
      const example = form.example[lang];
      const label = `${form.id} (${lang}): ${JSON.stringify(example)}`;
      assert.equal(run(example, { random: seededRandom(1) }).error, null, label);
      const tokens = tokenize(example);
      assert.ok(syntaxShows[form.id](tokens, example), `${label} shows its form`);
      for (const token of tokens) {
        if (token.type === 'word') assert.ok(names.has(foldName(token.value)), `${label}: ${token.value}`);
      }
    }
  }
});
