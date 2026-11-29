import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { colors } from '../src/colors.js';

// The pen state every segment carries when the program does not change the pen: black, the
// first colour, 2 steps wide.
const pen = { color: colors[0].css, width: 2 };

test('an empty program draws nothing and leaves the turtle at home', () => {
  const result = run('');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, []);
  assert.equal(result.turtle.x, 0);
  assert.equal(result.turtle.y, 0);
  assert.equal(result.turtle.heading, 0);
});

test('fd 100 draws one segment from (0, 0) to (0, 100)', () => {
  const result = run('fd 100');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 1);
  const [segment] = result.segments;
  assert.deepEqual(
    { x1: segment.x1, y1: segment.y1, x2: segment.x2, y2: segment.y2 },
    { x1: 0, y1: 0, x2: 0, y2: 100 },
  );
  assert.equal(result.turtle.x, 0);
  assert.equal(result.turtle.y, 100);
  assert.equal(result.turtle.heading, 0);
});

test('FD 50 előre 30 e 20 elöre 1 elore 1 draws five segments', () => {
  const result = run('FD 50 előre 30 e 20 elöre 1 elore 1');
  assert.equal(result.error, null);
  assert.equal(result.segments.length, 5);
  assert.equal(result.turtle.y, 102);
});

test('names match in both languages, case- and accent-insensitively', () => {
  for (const name of ['ELŐRE', 'Forward', 'FORWARD', 'E', 'Fd']) {
    const result = run(`${name} 7`);
    assert.equal(result.error, null, name);
    assert.equal(result.segments.length, 1, name);
    assert.equal(result.turtle.y, 7, name);
  }
});

test('an unknown command is a syntax error: its line is reported and nothing is drawn', () => {
  const result = run('fd 10\nfoo 5');
  assert.equal(result.error.code, 'unknownCommand');
  assert.equal(result.error.params.name, 'foo');
  assert.equal(result.error.line, 2);
  assert.equal(result.error.col, 1);
  assert.deepEqual(result.segments, []);
});

test('a command without its input is notEnoughInputs', () => {
  const result = run('fd 10\nfd');
  assert.equal(result.error.code, 'notEnoughInputs');
  assert.equal(result.error.params.name, 'fd');
  assert.equal(result.error.line, 2);
  assert.deepEqual(result.segments, []);
});

test('a bare value with no command is noCommand', () => {
  const result = run('fd 10\n  100');
  assert.equal(result.error.code, 'noCommand');
  assert.equal(result.error.params.value, '100');
  assert.equal(result.error.line, 2);
  assert.equal(result.error.col, 3);
  assert.deepEqual(result.segments, []);
});

test('a command that outputs nothing used as an input is notAReporter', () => {
  const result = run('fd fd 10');
  assert.equal(result.error.code, 'notAReporter');
  assert.equal(result.error.params.name, 'fd');
  assert.equal(result.error.line, 1);
  assert.equal(result.error.col, 4);
  assert.deepEqual(result.segments, []);
});

test('a list given to a command that needs a number is wrongInputType, after what was drawn', () => {
  const result = run('fd 10\nfd [20]');
  assert.equal(result.error.code, 'wrongInputType');
  assert.equal(result.error.params.name, 'fd');
  assert.equal(result.error.params.value, '[20]');
  assert.equal(result.error.params.expected, 'number');
  assert.equal(result.error.line, 2);
  assert.equal(result.error.col, 4);
  assert.equal(result.segments.length, 1);
});

test('a bare list is noCommand; an unclosed or stray bracket is unmatchedBracket', () => {
  assert.equal(run('[fd 10]').error.code, 'noCommand');
  assert.equal(run('[fd 10]').error.params.value, '[fd 10]');
  assert.equal(run('fd [10').error.code, 'unmatchedBracket');
  assert.equal(run('fd 10 ]').error.code, 'unmatchedBracket');
  assert.deepEqual(run('fd 10 ]').segments, []);
});

test('an unexpected character is reported by run() and nothing is drawn', () => {
  const result = run('fd 10\nfd @');
  assert.equal(result.error.code, 'unexpectedChar');
  assert.equal(result.error.line, 2);
  assert.deepEqual(result.segments, []);
});

test('fd -10 moves backwards and fd .5 moves half a step', () => {
  const back = run('fd -10');
  assert.equal(back.error, null);
  assert.deepEqual(back.segments, [{ x1: 0, y1: 0, x2: 0, y2: -10, ...pen }]);
  assert.equal(back.turtle.y, -10);

  const half = run('fd .5 fd -.25 fd 2.');
  assert.equal(half.error, null);
  assert.equal(half.segments.length, 3);
  assert.equal(half.turtle.y, 2.25);
});

test('fd 10fd 20 is one unknown word, not two moves', () => {
  const result = run('fd 10fd 20');
  assert.equal(result.error.code, 'unknownCommand');
  assert.equal(result.error.params.name, '10fd');
  assert.equal(result.error.col, 4);
  assert.deepEqual(result.segments, []);
});

test('a long chain of fd as inputs is notAReporter, not a stack overflow', () => {
  const result = run('fd '.repeat(200000) + '10');
  assert.equal(result.error.code, 'notAReporter');
  assert.equal(result.error.line, 1);
  assert.equal(result.error.col, 4);
  assert.deepEqual(result.segments, []);
});

test('tiny and huge finite distances are kept exactly', () => {
  const tiny = run('fd 0.0000000001');
  assert.equal(tiny.error, null);
  assert.equal(tiny.turtle.y, 1e-10);
  assert.equal(tiny.segments[0].y2, 1e-10);

  const huge = run('fd 1' + '0'.repeat(300));
  assert.equal(huge.error, null);
  assert.equal(huge.turtle.y, 1e300);
  assert.equal(huge.turtle.x, 0);
});

test('a distance too big to represent is numberTooBig, nothing is drawn for it', () => {
  const result = run('fd 10\nfd 1' + '0'.repeat(400));
  assert.equal(result.error.code, 'numberTooBig');
  assert.equal(result.error.line, 2);
  assert.equal(result.error.col, 1);
  assert.equal(result.segments.length, 1);
  assert.equal(result.turtle.y, 10);
  assert.ok(Number.isFinite(result.turtle.x));
});

test('a move whose end point is too far to represent is numberTooBig', () => {
  const big = '1' + '0'.repeat(308);
  const result = run(`fd ${big}\nfd ${big}`);
  assert.equal(result.error.code, 'numberTooBig');
  assert.equal(result.error.line, 2);
  assert.equal(result.segments.length, 1);
  assert.equal(result.turtle.y, 1e308);
});

test('a back move whose end point is too far is numberTooBig with the input as written', () => {
  const big = '1' + '0'.repeat(308);
  const result = run(`fd ${big}\nbk -${big}`);
  assert.equal(result.error?.code, 'numberTooBig');
  assert.equal(result.error.params.value, -1e308);
  assert.equal(result.error.line, 2);
  assert.equal(result.segments.length, 1);
  assert.equal(result.turtle.y, 1e308);
});

// The fence: with bounds, the turtle stops at the edge of the visible canvas.
const bounds = { width: 300, height: 200 };

test('without bounds the turtle is not fenced in', () => {
  const result = run('fd 1000');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, [{ x1: 0, y1: 0, x2: 0, y2: 1000, ...pen }]);
});

test('a move past the top or bottom edge stops at the edge, and the program goes on', () => {
  const up = run('fd 1000\nfd -30', { bounds });
  assert.equal(up.error, null);
  assert.deepEqual(up.segments, [
    { x1: 0, y1: 0, x2: 0, y2: 100, ...pen },
    { x1: 0, y1: 100, x2: 0, y2: 70, ...pen },
  ]);
  assert.equal(up.turtle.y, 70);

  const down = run('fd -1000', { bounds });
  assert.equal(down.error, null);
  assert.deepEqual(down.segments, [{ x1: 0, y1: 0, x2: 0, y2: -100, ...pen }]);
  assert.deepEqual([down.turtle.x, down.turtle.y], [0, -100]);
});

test('a huge finite move is fenced, not numberTooBig', () => {
  const result = run(`fd 1${'0'.repeat(308)}\nfd 1${'0'.repeat(308)}`, { bounds });
  assert.equal(result.error, null);
  assert.equal(result.turtle.y, 100);
});

test('a move that ends exactly on the edge is kept whole', () => {
  const result = run('fd 60 fd 40', { bounds });
  assert.deepEqual(result.segments[1], { x1: 0, y1: 60, x2: 0, y2: 100, ...pen });
  assert.equal(result.turtle.y, 100);
});

test('a move from the edge outwards is a zero-length segment at the edge', () => {
  const result = run('fd 100 fd 5 fd 7', { bounds });
  assert.equal(result.error, null);
  assert.deepEqual(result.segments.slice(1), [
    { x1: 0, y1: 100, x2: 0, y2: 100, ...pen },
    { x1: 0, y1: 100, x2: 0, y2: 100, ...pen },
  ]);
  assert.equal(result.turtle.y, 100);
});

// Turning and the other movement commands (issue #3).

test('the square program draws four segments that close back at (0, 0)', () => {
  const result = run('fd 100 rt 90 fd 100 rt 90 fd 100 rt 90 fd 100');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, [
    { x1: 0, y1: 0, x2: 0, y2: 100, ...pen },
    { x1: 0, y1: 100, x2: 100, y2: 100, ...pen },
    { x1: 100, y1: 100, x2: 100, y2: 0, ...pen },
    { x1: 100, y1: 0, x2: 0, y2: 0, ...pen },
  ]);
  assert.deepEqual([result.turtle.x, result.turtle.y, result.turtle.heading], [0, 0, 270]);
});

test('rt 90 fd 50 ends at (50, 0), lt 90 fd 50 at (-50, 0), bk 30 at (0, -30)', () => {
  for (const [program, end] of [
    ['rt 90 fd 50', [50, 0]],
    ['lt 90 fd 50', [-50, 0]],
    ['bk 30', [0, -30]],
  ]) {
    const { error, turtle, segments } = run(program);
    assert.equal(error, null, program);
    assert.deepEqual([turtle.x, turtle.y], end, program);
    assert.deepEqual(segments, [{ x1: 0, y1: 0, x2: end[0], y2: end[1], ...pen }], program);
  }
  assert.equal(run('bk 30').turtle.heading, 0, 'back does not turn the turtle');
  // Nor reset its heading: after rt 90 bk 30, fd 10 still goes east.
  const turned = run('rt 90 bk 30 fd 10');
  assert.deepEqual([turned.turtle.x, turned.turtle.y, turned.turtle.heading], [-20, 0, 90]);
});

test('negative inputs turn and move the other way', () => {
  assert.equal(run('rt -90').turtle.heading, 270);
  assert.equal(run('lt -90').turtle.heading, 90);
  assert.deepEqual(run('bk -30').segments, [{ x1: 0, y1: 0, x2: 0, y2: 30, ...pen }]);
});

test('headings stay in [0, 360)', () => {
  assert.equal(run('rt 450').turtle.heading, 90);
  assert.equal(run('lt 90').turtle.heading, 270);
  assert.equal(run('rt 360').turtle.heading, 0);
  assert.equal(run('lt 720').turtle.heading, 0);
  assert.equal(run('rt -1000').turtle.heading, 80);
  // A turn a hair below a whole turn back would round up to 360: it is north, 0.
  // (Logo has no exponent notation, so tiny and huge angles are written out in full.)
  const tiny = run(`lt 0.${'0'.repeat(19)}1`);
  assert.equal(tiny.error, null);
  assert.equal(tiny.turtle.heading, 0);
  for (const program of [`rt 1${'0'.repeat(300)}`, 'lt 12345.678', 'rt 0.1 lt 0.3']) {
    const { error, turtle } = run(program);
    assert.equal(error, null, program);
    assert.ok(turtle.heading >= 0 && turtle.heading < 360, `${program} gives ${turtle.heading}`);
  }
});

test('a turn or a back move too big to represent is numberTooBig, after what was drawn', () => {
  const huge = '1' + '0'.repeat(400);
  for (const name of ['rt', 'lt', 'bk']) {
    const result = run(`fd 10\n${name} ${huge}`);
    assert.equal(result.error?.code, 'numberTooBig', name);
    assert.equal(result.error.params.value, Infinity, name);
    assert.equal(result.error.line, 2, name);
    assert.equal(result.segments.length, 1, name);
    assert.deepEqual([result.turtle.y, result.turtle.heading], [10, 0], name);
  }
});

test('fd 50 home draws a line back to the origin and faces north', () => {
  const result = run('rt 90 fd 50 home');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, [
    { x1: 0, y1: 0, x2: 50, y2: 0, ...pen },
    { x1: 50, y1: 0, x2: 0, y2: 0, ...pen },
  ]);
  assert.deepEqual([result.turtle.x, result.turtle.y, result.turtle.heading], [0, 0, 0]);
});

test('home from a fenced edge draws straight back to the origin', () => {
  const result = run('fd 1000 rt 90 fd 1000 home', { bounds });
  assert.equal(result.error, null);
  assert.deepEqual(result.segments[2], { x1: 150, y1: 100, x2: 0, y2: 0, ...pen });
  assert.deepEqual([result.turtle.x, result.turtle.y, result.turtle.heading], [0, 0, 0]);
});

test('fd 50 cs leaves no segments and the turtle at home', () => {
  const result = run('rt 30 fd 50 cs');
  assert.equal(result.error, null);
  assert.deepEqual(result.segments, []);
  assert.deepEqual([result.turtle.x, result.turtle.y, result.turtle.heading], [0, 0, 0]);
});

test('after cs the program goes on drawing from home', () => {
  const result = run('fd 50 clearscreen rt 90 fd 20');
  assert.deepEqual(result.segments, [{ x1: 0, y1: 0, x2: 20, y2: 0, ...pen }]);
});

test('ht hides and st shows the turtle', () => {
  assert.equal(run('').turtle.visible, true);
  assert.equal(run('ht').turtle.visible, false);
  assert.equal(run('hideturtle').turtle.visible, false);
  assert.equal(run('ht st').turtle.visible, true);
  assert.equal(run('ht showturtle').turtle.visible, true);
  // They set the visibility, they do not toggle it.
  assert.equal(run('ht ht').turtle.visible, false);
  assert.equal(run('ht st st').turtle.visible, true);
  assert.equal(run('ht cs').turtle.visible, false, 'cs does not show the turtle again');
  assert.deepEqual(run('ht fd 10').segments, [{ x1: 0, y1: 0, x2: 0, y2: 10, ...pen }]);
});

test('home and cs keep the turtle hidden or shown, as it was', () => {
  for (const command of ['home', 'cs']) {
    assert.equal(run(`fd 10 ${command}`).turtle.visible, true, `${command} from shown`);
    assert.equal(run(`ht fd 10 ${command}`).turtle.visible, false, `${command} from hidden`);
    assert.equal(run(`ht st fd 10 ${command}`).turtle.visible, true, `${command} after st`);
  }
});

test('Hungarian names do the same, with and without accents', () => {
  const same = [
    ['jobbra 90 előre 50', 'rt 90 fd 50'],
    ['JOBBRA 90 e 50', 'rt 90 fd 50'],
    ['j 90 e 50', 'rt 90 fd 50'],
    ['balra 90 e 50', 'lt 90 fd 50'],
    ['b 90 e 50', 'lt 90 fd 50'],
    ['hátra 30', 'bk 30'],
    ['hatra 30', 'bk 30'],
    ['h 30', 'bk 30'],
    ['e 50 haza', 'fd 50 home'],
    ['e 50 törölképernyő', 'fd 50 cs'],
    ['e 50 törölkepernyő', 'fd 50 cs'],
    ['e 50 TOROLKEPERNYO', 'fd 50 cs'],
    ['e 50 tk', 'fd 50 cs'],
    ['elrejt', 'ht'],
    ['elrejt megmutat', 'ht st'],
  ];
  for (const [hu, en] of same) {
    const result = run(hu);
    assert.equal(result.error, null, hu);
    assert.deepEqual(result, run(en), `${hu} is ${en}`);
  }
});

// The fence at headings other than north, now that turning commands can set them.

test('a move past the right or left edge stops at the edge', () => {
  const right = run('rt 90 fd 1000', { bounds });
  assert.equal(right.error, null);
  assert.deepEqual(right.segments, [{ x1: 0, y1: 0, x2: 150, y2: 0, ...pen }]);
  assert.deepEqual([right.turtle.x, right.turtle.y], [150, 0]);

  const left = run('lt 90 fd 1000', { bounds });
  assert.deepEqual(left.segments, [{ x1: 0, y1: 0, x2: -150, y2: 0, ...pen }]);

  const back = run('rt 90 bk 1000', { bounds });
  assert.deepEqual(back.segments, [{ x1: 0, y1: 0, x2: -150, y2: 0, ...pen }]);
});

test('a diagonal move stops where it first hits an edge, along its heading', () => {
  // From (100, 0) at 45°, the right edge (x = 150) comes before the top (y = 100).
  const { turtle, segments } = run('rt 90 fd 100 lt 45 fd 1000', { bounds });
  assert.equal(turtle.x, 150);
  assert.ok(Math.abs(turtle.y - 50) < 1e-9, `y is ${turtle.y}`);
  assert.equal(segments.length, 2);
  assert.deepEqual([segments[1].x2, segments[1].y2], [turtle.x, turtle.y]);

  // From (0, 0) at 135° (south-east) the bottom edge (y = -100) comes first.
  const down = run('rt 135 fd 1000', { bounds });
  assert.equal(down.turtle.y, -100);
  assert.ok(Math.abs(down.turtle.x - 100) < 1e-9, `x is ${down.turtle.x}`);
});

test('a move from a corner outwards stays in the corner', () => {
  const { error, turtle, segments } = run('fd 1000 rt 90 fd 1000 lt 45 fd 10', { bounds });
  assert.equal(error, null);
  assert.deepEqual(segments.at(-1), { x1: 150, y1: 100, x2: 150, y2: 100, ...pen });
  assert.deepEqual([turtle.x, turtle.y], [150, 100]);
});

test('a move along the edge slides along it', () => {
  const { turtle } = run('fd 1000 rt 90 fd 40', { bounds });
  assert.deepEqual([turtle.x, turtle.y], [40, 100]);
});

test('exact cardinal turns move straight, whatever turn they are written as', () => {
  for (const [turn, end] of [
    ['rt 360', [0, 50]],
    ['rt 450', [50, 0]],
    ['rt -90', [-50, 0]],
    ['lt 270', [50, 0]],
    ['rt 540', [0, -50]],
    ['rt 30 rt 60', [50, 0]],
  ]) {
    const { turtle } = run(`${turn} fd 50`);
    assert.deepEqual([turtle.x, turtle.y], end, turn);
  }
});


// Turning is plain floating-point arithmetic, and directions and the fence are tolerant of
// its noise: a heading within 1e-9° of a cardinal moves exactly along the axis.

test('whole turns keep the heading', () => {
  for (const [program, heading] of [
    ['rt 90 rt 360', 90],
    ['lt 720', 0],
    ['rt 30 lt 720', 30],
    ['rt 90 rt -360', 90],
  ]) {
    const { error, turtle } = run(program);
    assert.equal(error, null, program);
    assert.equal(turtle.heading, heading, program);
  }
});

test('a heading a hair off a cardinal moves exactly along the axis', () => {
  // rt 0.2 rt 89.8 is a quarter turn, but four of them add up to 5.7e-14, not 0.
  const quarter = 'rt 0.2 rt 89.8 fd 100';
  const { error, turtle, segments } = run(`fd 100 ${quarter} ${quarter} ${quarter} ${quarter}`);
  assert.equal(error, null);
  assert.ok(turtle.heading > 0 && turtle.heading < 1e-9, `heading is ${turtle.heading}`);
  assert.deepEqual(segments, [
    { x1: 0, y1: 0, x2: 0, y2: 100, ...pen },
    { x1: 0, y1: 100, x2: 100, y2: 100, ...pen },
    { x1: 100, y1: 100, x2: 100, y2: 0, ...pen },
    { x1: 100, y1: 0, x2: 0, y2: 0, ...pen },
    { x1: 0, y1: 0, x2: 0, y2: 100, ...pen },
  ]);
});

test('a heading a hair off east slides along the top edge, like east', () => {
  const east = run('fd 1000 rt 90 fd 40', { bounds });
  assert.deepEqual([east.turtle.x, east.turtle.y], [40, 100]);
  for (const turn of [
    'rt 89.99999999999999',
    'rt 90.0000000001',
    // 90.00000000000023: nine turns of 10.1, then 0.9 back.
    `${'rt 10.1 '.repeat(9)}lt 0.9`,
  ]) {
    const near = run(`fd 1000 ${turn} fd 40`, { bounds });
    assert.equal(near.error, null, turn);
    assert.ok(Math.abs(near.turtle.heading - 90) < 1e-9, `${turn} gives ${near.turtle.heading}`);
    assert.deepEqual(near.segments, east.segments, turn);
  }
  assert.notEqual(run(`${'rt 10.1 '.repeat(9)}lt 0.9`).turtle.heading, 90);
});

test('a heading a hair off north from the top edge is a zero-length move, not a slide', () => {
  // Four quarter turns of rt 0.2 rt 89.8 leave the heading 5.7e-14 east of north.
  const quarter = 'rt 0.2 rt 89.8';
  const { turtle, segments } = run(`fd 1000 ${quarter} ${quarter} ${quarter} ${quarter} fd 40`, {
    bounds,
  });
  assert.deepEqual(segments.at(-1), { x1: 0, y1: 100, x2: 0, y2: 100, ...pen });
  assert.deepEqual([turtle.x, turtle.y], [0, 100]);
});

test('a heading clearly off a cardinal from the top edge points outwards', () => {
  // 0.0000001° is far above the tolerance: these headings point a little up, out of the fence.
  for (const turn of ['rt 0.0000001', 'rt 90 lt 0.0000001', 'lt 90 rt 0.0000001']) {
    const { error, turtle, segments } = run(`fd 1000 ${turn} fd 40`, { bounds });
    assert.equal(error, null, turn);
    assert.deepEqual(segments.at(-1), { x1: 0, y1: 100, x2: 0, y2: 100, ...pen }, turn);
    assert.deepEqual([turtle.x, turtle.y], [0, 100], turn);
  }
});

test('a turtle a rounding error inside an edge is on it', () => {
  // This move ends at y = 99.99999999999999, a rounding error below the top edge. From
  // there, heading 89.9999999 points a little up: outwards, so the turtle does not move on
  // along the edge (it would go 8e-6 steps), it lands on the edge where it is.
  const { error, turtle, segments } = run('rt 45 fd 141.42135623730948 rt 44.9999999 fd 40', {
    bounds,
  });
  assert.equal(error, null);
  const { x1, y1, x2, y2 } = segments.at(-1);
  assert.ok(y1 < 100 && y1 > 100 - 1e-12, `y1 is ${y1}`);
  assert.deepEqual([x2, y2], [x1, 100]);
  assert.deepEqual([turtle.x, turtle.y], [x1, 100]);
});
