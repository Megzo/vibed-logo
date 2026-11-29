// The example gallery: every example runs in both languages, inside the fence of a phone's
// canvas, and its Hungarian and English programs draw the same thing.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colors } from '../src/colors.js';
import { commands, foldName } from '../src/commands.js';
import { examples } from '../src/examples.js';
import { languages } from '../src/i18n.js';
import { run } from '../src/interpreter.js';
import { tokenize } from '../src/lexer.js';
import { seededRandom } from '../src/random.js';

// About the smallest canvas the page has: a 320 px wide phone with the panes stacked.
const phone = { width: 280, height: 240 };
const runIn = (program, bounds) => run(program, { bounds, random: seededRandom(1) });

test('the gallery has the square, star, spiral, flower, fractal tree and snowflake, each titled in both languages', () => {
  const ids = examples.map(({ id }) => id);
  for (const id of ['square', 'star', 'spiral', 'flower', 'tree', 'snowflake']) assert.ok(ids.includes(id), id);
  assert.equal(new Set(ids).size, ids.length, 'every id once');
  for (const lang of languages) {
    const titles = examples.map(({ title }) => title[lang]);
    for (const title of titles) assert.ok(typeof title === 'string' && title.trim() !== '', `${lang} title`);
    assert.equal(new Set(titles).size, titles.length, `every ${lang} title once`);
  }
});

test('every example runs without errors in both languages, inside the fence, and draws something', () => {
  for (const { id, program } of examples) {
    for (const lang of languages) {
      const result = runIn(program[lang], phone);
      assert.equal(result.error, null, `${id} (${lang})`);
      assert.ok(result.segments.length > 0, `${id} (${lang}) draws`);
    }
  }
});

test('the Hungarian and the English version of each example draw the same lines', () => {
  for (const { id, program } of examples) {
    const en = runIn(program.en, phone);
    const hu = runIn(program.hu, phone);
    assert.deepEqual(hu.segments, en.segments, id);
    assert.deepEqual(hu.turtle, en.turtle, id);
    assert.deepEqual(hu.output, en.output, id);
  }
});

// What each drawing must be, so an example changed by mistake (a square of three
// sides, a star that does not close) fails. Turns are clockwise, in degrees, as in Logo.
const near = (a, b, tolerance = 1e-6) => Math.abs(a - b) <= tolerance;
const length = ({ x1, y1, x2, y2 }) => Math.hypot(x2 - x1, y2 - y1);
const heading = ({ x1, y1, x2, y2 }) => (Math.atan2(x2 - x1, y2 - y1) * 180) / Math.PI;
const turn = (a, b) => (((heading(b) - heading(a)) % 360) + 360) % 360;
const samePoint = (x1, y1, x2, y2) => near(x1, x2) && near(y1, y2);
// Each line starts where the one before it ended; `closed`: the last ends where the first started.
const isPath = (lines, closed) =>
  lines.every((line, i) => i === 0 || samePoint(lines[i - 1].x2, lines[i - 1].y2, line.x1, line.y1)) &&
  (!closed || samePoint(lines.at(-1).x2, lines.at(-1).y2, lines[0].x1, lines[0].y1));
// A closed path of `sides` equal lines, turning `angle` at every corner, the last one too.
const isPolygon = (lines, sides, angle) =>
  lines.length === sides &&
  isPath(lines, true) &&
  lines.every((line) => near(length(line), length(lines[0]))) &&
  lines.every((line, i) => near(turn(line, lines[(i + 1) % sides]), angle));
// The point (x, y) turned clockwise by `angle` degrees around the origin.
const turned = (x, y, angle) => {
  const a = (angle * Math.PI) / 180;
  return [x * Math.cos(a) + y * Math.sin(a), -x * Math.sin(a) + y * Math.cos(a)];
};
const cssOf = (name) => colors.find((color) => color.names.en === name).css;

// Each example's drawing, recorded from the examples as they are: the number of lines, the
// box around them and their total length. A changed number or turn (a spiral turning back on
// itself, a branch off the trunk, a snowflake folded small) changes at least one of these.
// `shape` is one defining property of the drawing besides.
const shapes = {
  square: {
    drawing: { count: 4, minX: 0, maxX: 100, minY: 0, maxY: 100, length: 400 },
    shape: (lines) => isPolygon(lines, 4, 90) && near(length(lines[0]), 100),
  },
  star: {
    drawing: { count: 5, minX: -100, maxX: 100, minY: -90.211303259, maxY: 100, length: 1000 },
    shape: (lines) => isPolygon(lines, 5, 144),
  },
  spiral: {
    drawing: { count: 80, minX: -114.551182666, maxX: 116.794767554, minY: -115.686038182, maxY: 115.378683388, length: 8100 },
    shape: (lines) => lines.length > 10 && isPath(lines, false) && lines.every((line, i) => i === 0 || length(line) > length(lines[i - 1])),
  },
  flower: {
    drawing: { count: 722, minX: -61.999307031, maxX: 61.999307031, minY: -110, maxY: 61.999307031, length: 2020 },
    // Twelve closed petals from the middle, each one the first turned by 30 degrees more.
    shape: (lines) => {
      const petals = lines.filter(({ color }) => color === cssOf('pink'));
      const size = petals.length / 12;
      if (!Number.isInteger(size) || size === 0) return false;
      return petals.every((line, i) => {
        const petal = Math.floor(i / size);
        const first = petals[i % size];
        const [x1, y1] = turned(first.x1, first.y1, 30 * petal);
        const [x2, y2] = turned(first.x2, first.y2, 30 * petal);
        const ends = i % size !== 0 || (samePoint(line.x1, line.y1, 0, 0) && samePoint(petals[i + size - 1].x2, petals[i + size - 1].y2, 0, 0));
        return ends && samePoint(line.x1, line.y1, x1, y1) && samePoint(line.x2, line.y2, x2, y2);
      });
    },
  },
  tree: {
    drawing: { count: 127, minX: -106.201498285, maxX: 106.201498285, minY: -110, maxY: 96.174582015, length: 1669.73632 },
    // A trunk of 70, then twice as many branches at each depth, each 0.7 times as long: 7 depths.
    shape: (lines) =>
      lines.length === 2 ** 7 - 1 &&
      near(length(lines[0]), 70) &&
      Array.from({ length: 7 }, (_, depth) => lines.filter((line) => near(length(line), 70 * 0.7 ** depth)).length).every(
        (count, depth) => count === 2 ** depth,
      ),
  },
  snowflake: {
    drawing: { count: 192, minX: -90, maxX: 90, minY: -103.961524227, maxY: 103.884572681, length: 1280 },
    // A closed line of 3 sides, each 4 * 4 * 4 equal pieces of a third of a third of a third of 180.
    shape: (lines) => lines.length === 3 * 4 ** 3 && isPath(lines, true) && lines.every((line) => near(length(line), 180 / 27)),
  },
};

// The number of lines, the box around them and their total length.
const drawingOf = (lines) => {
  const drawing = { count: lines.length, minX: Infinity, maxX: -Infinity, minY: Infinity, maxY: -Infinity, length: 0 };
  for (const line of lines) {
    drawing.minX = Math.min(drawing.minX, line.x1, line.x2);
    drawing.maxX = Math.max(drawing.maxX, line.x1, line.x2);
    drawing.minY = Math.min(drawing.minY, line.y1, line.y2);
    drawing.maxY = Math.max(drawing.maxY, line.y1, line.y2);
    drawing.length += length(line);
  }
  return drawing;
};

test('every example draws its own shape', () => {
  for (const { id, program } of examples) {
    assert.ok(shapes[id], `${id} has a shape check`);
    for (const lang of languages) assert.ok(shapes[id].shape(runIn(program[lang], phone).segments), `${id} (${lang})`);
  }
});

test('every example draws as many lines, as wide, as high and as long as recorded', () => {
  for (const { id, program } of examples) {
    assert.ok(shapes[id], `${id} has a recorded drawing`);
    for (const lang of languages) {
      const drawing = drawingOf(runIn(program[lang], phone).segments);
      const expected = shapes[id].drawing;
      const label = `${id} (${lang}): ${JSON.stringify(drawing)}`;
      assert.equal(drawing.count, expected.count, label);
      for (const key of ['minX', 'maxX', 'minY', 'maxY', 'length']) assert.ok(near(drawing[key], expected[key]), `${label}: ${key}`);
    }
  }
});

test("every example fits a phone's canvas: its fence stops none of the moves", () => {
  for (const { id, program } of examples) {
    for (const lang of languages) {
      assert.deepEqual(runIn(program[lang], phone).segments, runIn(program[lang]).segments, `${id} (${lang})`);
    }
  }
});

test('each version is written with the names of its own language only, and has comments', () => {
  for (const lang of languages) {
    const own = new Set(commands.flatMap((command) => command.names[lang].map(foldName)));
    const toNames = new Set(commands.find(({ id }) => id === 'to').names[lang].map(foldName));
    const colorNames = new Set(colors.map((color) => foldName(color.names[lang])));
    const anyColor = new Set(colors.flatMap((color) => Object.values(color.names).map(foldName)));
    for (const { id, program } of examples) {
      const tokens = tokenize(program[lang]);
      // Besides the primitives, the procedures the example defines with `to` of its language.
      const defined = new Set(
        tokens
          .filter((token, i) => i > 0 && tokens[i - 1].type === 'word' && toNames.has(foldName(tokens[i - 1].value)))
          .map((token) => foldName(token.value)),
      );
      for (const token of tokens) {
        const name = foldName(String(token.value));
        if (token.type === 'word') assert.ok(own.has(name) || defined.has(name), `${id} (${lang}): ${token.value}`);
        if (token.type === 'quoted' && anyColor.has(name)) assert.ok(colorNames.has(name), `${id} (${lang}): "${token.value}`);
      }
      assert.match(program[lang], /^;/m, `${id} (${lang}) explains itself in a comment`);
    }
  }
});

test('the two versions of an example differ in their words only: the same lines, numbers and comments', () => {
  for (const { id, title, program } of examples) {
    assert.notEqual(title.hu.trim(), title.en.trim(), `${id}: the title is translated`);
    const lines = (lang) => program[lang].split('\n');
    assert.equal(lines('hu').length, lines('en').length, `${id}: line for line`);
    const numbers = (lang) => tokenize(program[lang]).filter(({ type }) => type === 'number').map(({ value }) => value);
    assert.deepEqual(numbers('hu'), numbers('en'), id);
    for (const [i, line] of lines('en').entries()) {
      assert.equal(/^\s*;/.test(lines('hu')[i]), /^\s*;/.test(line), `${id}: a comment in both on line ${i + 1}`);
      if (/^\s*;/.test(line)) assert.notEqual(lines('hu')[i].trim(), line.trim(), `${id}: the comment on line ${i + 1} is translated`);
    }
  }
});
