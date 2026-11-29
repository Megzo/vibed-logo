// The drawing as an SVG picture: toSVG() of a run's result, asserted on its markup (the
// <svg> element's viewBox and size, and one <line> per segment).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { toSVG } from '../src/svg.js';

// The attributes of a start tag, as a map.
const attributes = (tag) => Object.fromEntries([...tag.matchAll(/([\w:-]+)="([^"]*)"/g)].map(([, name, value]) => [name, value]));

// The <svg> element's attributes, its viewBox as numbers, and the attributes of every
// <line> in it, with their coordinates as numbers.
function parse(svg) {
  assert.match(svg, /^<svg\b[^>]*>[\s\S]*<\/svg>\n?$/, 'one <svg> element');
  const root = attributes(svg.match(/^<svg\b[^>]*>/)[0]);
  assert.equal(root.xmlns, 'http://www.w3.org/2000/svg');
  const viewBox = root.viewBox.split(/[\s,]+/).map(Number);
  assert.equal(viewBox.length, 4);
  for (const value of viewBox) assert.ok(Number.isFinite(value), `viewBox ${root.viewBox} is numbers`);
  const [, , width, height] = viewBox;
  assert.ok(width > 0 && height > 0, `the viewBox ${root.viewBox} has an area`);
  // One unit is one pixel: the picture is as big as the part of the canvas it shows.
  assert.equal(Number(root.width), width);
  assert.equal(Number(root.height), height);
  const lines = [...svg.matchAll(/<line\b[^>]*\/>/g)].map(([tag]) => {
    const attrs = attributes(tag);
    for (const name of ['x1', 'y1', 'x2', 'y2', 'stroke-width']) attrs[name] = Number(attrs[name]);
    return attrs;
  });
  // Nothing drawn but the lines: no turtle, no other shape.
  const shapes = [...svg.matchAll(/<(\w+)\b/g)].map(([, name]) => name).filter((name) => name !== 'svg' && name !== 'g');
  assert.deepEqual(shapes, lines.map(() => 'line'), 'only <line> elements');
  return { root, viewBox, lines };
}

// Whether the viewBox holds the point (x, y) of the picture, `pad` away from its edges.
function holds([minX, minY, width, height], x, y, pad = 0) {
  return x - pad >= minX && x + pad <= minX + width && y - pad >= minY && y + pad <= minY + height;
}

const near = (actual, expected) => Math.abs(actual - expected) < 1e-6;

test('the SVG of a square has its four lines, y flipped, in the pen colour and width', () => {
  const { viewBox, lines } = parse(toSVG(run('repeat 4 [fd 100 rt 90]')));
  // In Logo y grows upwards, in SVG downwards: (0, 100) is drawn at (0, -100).
  const expected = [
    [0, 0, 0, -100],
    [0, -100, 100, -100],
    [100, -100, 100, 0],
    [100, 0, 0, 0],
  ];
  assert.equal(lines.length, 4);
  lines.forEach((line, i) => {
    const [x1, y1, x2, y2] = expected[i];
    assert.ok(
      near(line.x1, x1) && near(line.y1, y1) && near(line.x2, x2) && near(line.y2, y2),
      `line ${i + 1} is (${line.x1}, ${line.y1}) to (${line.x2}, ${line.y2})`,
    );
    // The starting pen: black, 2 wide, with round ends as on the canvas.
    assert.equal(line.stroke, '#2b2d42');
    assert.equal(line['stroke-width'], 2);
  });
  // The whole square is in the picture, with its lines' round ends.
  for (const line of lines) {
    assert.ok(holds(viewBox, line.x1, line.y1, 1), `(${line.x1}, ${line.y1}) is in the viewBox ${viewBox}`);
    assert.ok(holds(viewBox, line.x2, line.y2, 1), `(${line.x2}, ${line.y2}) is in the viewBox ${viewBox}`);
  }
});

test('each line keeps the colour and width of the pen it was drawn with', () => {
  const svg = toSVG(run('fd 10 setpc "red setpensize 5 fd 10 pu fd 10 pd setpc "blue fd 10'));
  const { lines } = parse(svg);
  assert.deepEqual(
    lines.map((line) => [line.stroke, line['stroke-width']]),
    [
      ['#2b2d42', 2],
      ['#e63946', 5],
      ['#1d4ed8', 5],
    ],
  );
  // The ends are round, as on the canvas.
  assert.match(svg, /stroke-linecap="round"/);
});

test('the SVG is cropped to the drawing, with a small margin around its lines', () => {
  const { root, viewBox, lines } = parse(toSVG(run('pu fd 200 rt 90 fd 300 pd setpensize 10 repeat 4 [fd 50 rt 90]')));
  assert.equal(lines.length, 4);
  // The square is from (300, -200) to (350, -150) in the picture; its lines are 10 wide,
  // so it sticks out 5 on every side, to (295, -205) and (355, -145). The picture is that
  // and 10 more on every side: 80 by 80 from (285, -215).
  assert.deepEqual(viewBox, [285, -215, 80, 80]);
  assert.equal(root.width, '80');
  assert.equal(root.height, '80');
  assert.ok(!holds(viewBox, 0, 0), 'the origin, where nothing is drawn, is not in the picture');
});

test('each edge of the picture is padded by the half width of the line on it, not of the widest', () => {
  // Four lines, one on each side of a 100 by 100 square, none reaching a corner: the bottom
  // one 8 wide, the right one 6, the top one 4 and the left one 2.
  const program =
    'pu rt 90 fd 10 pd setpensize 8 fd 80 ' +
    'pu fd 10 lt 90 fd 10 pd setpensize 6 fd 80 ' +
    'pu fd 10 lt 90 fd 10 pd setpensize 4 fd 80 ' +
    'pu fd 10 lt 90 fd 10 pd setpensize 2 fd 80';
  const { root, viewBox, lines } = parse(toSVG(run(program)));
  assert.deepEqual(
    lines.map((line) => line['stroke-width']),
    [8, 6, 4, 2],
  );
  // In the picture (y flipped) the left line is at x = 0 and sticks out 1, the right one at
  // x = 100 and 3, the top one at y = -100 and 2, the bottom one at y = 0 and 4. Each edge is
  // that and 10 more: from (-11, -112) to (113, 14), 124 by 126.
  assert.deepEqual(viewBox, [-11, -112, 124, 126]);
  assert.equal(root.width, '124');
  assert.equal(root.height, '126');
});

test('a fractional drawing is cropped exactly, its margin not rounded outwards', () => {
  const { root, viewBox } = parse(toSVG(run('fd .5')));
  // The line is from (0, 0) to (0, -0.5) in the picture, 2 wide: with its round ends it is
  // from (-1, -1.5) to (1, 1). The picture is that and 10 more on every side: 22 by 22.5
  // from (-11, -11.5), so the top margin is 10, not 10.5.
  assert.deepEqual(viewBox, [-11, -11.5, 22, 22.5]);
  assert.equal(root.width, '22');
  assert.equal(root.height, '22.5');
});

test('an empty drawing is a valid, empty SVG: the margin around the origin', () => {
  for (const program of ['', 'rt 90', 'pu fd 100', 'fd 50 cs', 'foo']) {
    const { root, viewBox, lines } = parse(toSVG(run(program)));
    assert.deepEqual(lines, [], `nothing is drawn by ${JSON.stringify(program)}`);
    // 20 by 20, centred on the origin.
    assert.deepEqual(viewBox, [-10, -10, 20, 20], `the viewBox of ${JSON.stringify(program)}`);
    assert.equal(root.width, '20');
    assert.equal(root.height, '20');
  }
});

test('a runtime error keeps the lines drawn before it in the SVG', () => {
  const kept = run('fd 10 rt 90 fd 20 fd :x');
  assert.equal(kept.error.code, 'unsetVariable');
  assert.equal(parse(toSVG(kept)).lines.length, 2);
});

test('a line along the edge of the fence is in the picture, and so is a dot', () => {
  // The fence stops the turtle on the edge; the move out from it records a zero-length
  // line, which the round ends draw as a dot.
  const result = run('fd 1000 fd 10', { bounds: { width: 200, height: 100 } });
  const { viewBox, lines } = parse(toSVG(result));
  assert.equal(lines.length, 2);
  assert.ok(near(lines[1].y1, -50) && near(lines[1].y2, -50));
  assert.ok(holds(viewBox, 0, -50, 1) && holds(viewBox, 0, 0, 1), `both are in the viewBox ${viewBox}`);
});

test('a very thin pen keeps its width in the SVG, not rounded to nothing', () => {
  const { lines } = parse(toSVG(run('setpensize 0.0000004 fd 20')));
  assert.equal(lines.length, 1);
  assert.equal(lines[0]['stroke-width'], 0.0000004);
  // And a coordinate keeps its digits too.
  const [line] = parse(toSVG(run('fd 0.0000004'))).lines;
  assert.equal(line.y2, -0.0000004);
});

test('a drawing as wide as numbers go still has a finite size and viewBox', () => {
  // Unfenced, the lines span from -1e308 to 1e308: the span is too big for a number, but
  // the picture's size must still be one. A pen as wide pushes the round ends past them.
  const far = `1${'0'.repeat(308)}`;
  const programs = {
    'up and down': `pu bk ${far} pd fd ${far} fd ${far}`,
    'across and a wide pen': `pu lt 90 fd ${far} pd rt 180 fd ${far} fd ${far} lt 90 setpensize ${far} fd ${far} bk ${far} bk ${far}`,
  };
  for (const [label, program] of Object.entries(programs)) {
    const result = run(program);
    assert.equal(result.error, null, label);
    const svg = toSVG(result);
    assert.doesNotMatch(svg, /Infinity|NaN/, label);
    const { root, lines } = parse(svg);
    assert.ok(lines.length >= 2, label);
    assert.ok(Number.isFinite(Number(root.width)) && Number.isFinite(Number(root.height)), label);
  }
});
