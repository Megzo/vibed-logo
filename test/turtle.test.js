// The fence for headings no command can set yet: only fd exists so far, so from Logo the
// heading is always 0, and every case reachable from Logo is a run() test in run.test.js.
// These cases call forward() from turtle.js (the move every movement command uses) with a
// heading set by hand. Once turning commands exist (issue #3), they move to run() tests and
// this file goes away.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTurtle, forward } from '../src/turtle.js';

const bounds = { width: 300, height: 200 };

function moveFrom({ x = 0, y = 0, heading = 0 }, distance) {
  const ctx = { turtle: { ...createTurtle(), x, y, heading }, segments: [], bounds };
  forward(ctx, distance);
  return ctx;
}

test('a move past the right or left edge stops at the edge', () => {
  const right = moveFrom({ heading: 90 }, 1000);
  assert.deepEqual(right.segments, [{ x1: 0, y1: 0, x2: 150, y2: 0 }]);
  assert.deepEqual([right.turtle.x, right.turtle.y], [150, 0]);

  const left = moveFrom({ heading: 270 }, 1000);
  assert.deepEqual(left.segments, [{ x1: 0, y1: 0, x2: -150, y2: 0 }]);

  const back = moveFrom({ heading: 90 }, -1000);
  assert.deepEqual(back.segments, [{ x1: 0, y1: 0, x2: -150, y2: 0 }]);
});

test('a diagonal move stops where it first hits an edge, along its heading', () => {
  // From (100, 0) at 45°, the right edge (x = 150) comes before the top (y = 100).
  const { turtle, segments } = moveFrom({ x: 100, heading: 45 }, 1000);
  assert.equal(turtle.x, 150);
  assert.ok(Math.abs(turtle.y - 50) < 1e-9, `y is ${turtle.y}`);
  assert.equal(segments.length, 1);
  assert.deepEqual([segments[0].x2, segments[0].y2], [turtle.x, turtle.y]);

  // From (0, 0) at 135° (south-east) the bottom edge (y = -100) comes first.
  const down = moveFrom({ heading: 135 }, 1000);
  assert.equal(down.turtle.y, -100);
  assert.ok(Math.abs(down.turtle.x - 100) < 1e-9, `x is ${down.turtle.x}`);
});

test('a move from a corner outwards stays in the corner', () => {
  const { turtle, segments } = moveFrom({ x: 150, y: 100, heading: 45 }, 10);
  assert.deepEqual(segments, [{ x1: 150, y1: 100, x2: 150, y2: 100 }]);
  assert.deepEqual([turtle.x, turtle.y], [150, 100]);
});

test('a move along the edge slides along it', () => {
  const { turtle } = moveFrom({ y: 100, heading: 90 }, 40);
  assert.deepEqual([turtle.x, turtle.y], [40, 100]);
});

test('a heading just short of east still points out of the top edge, so it does not slide', () => {
  // cos(89.99999999999999°) is tiny but positive: the move points up, out of the fence.
  const { turtle, segments } = moveFrom({ y: 100, heading: 89.99999999999999 }, 40);
  assert.deepEqual(segments, [{ x1: 0, y1: 100, x2: 0, y2: 100 }]);
  assert.deepEqual([turtle.x, turtle.y], [0, 100]);
});

test('exact cardinal headings move straight, whatever turn they are written as', () => {
  for (const [heading, end] of [
    [360, [0, 50]],
    [450, [50, 0]],
    [-90, [-50, 0]],
    [540, [0, -50]],
  ]) {
    const ctx = { turtle: { ...createTurtle(), heading }, segments: [] };
    forward(ctx, 50);
    assert.deepEqual([ctx.turtle.x, ctx.turtle.y], end, `heading ${heading}`);
  }
});

test('headings that are the same direction move the same way, however many turns they add', () => {
  // 2970.0000000000005 % 360 is exactly 90.00000000000045: a hair south of east, so from
  // the top edge both move inwards, along the edge and a tiny bit down.
  for (const [heading, same] of [
    [2970.0000000000005, 90.00000000000045],
    [810.0000000000005, 90.00000000000045],
    [-989.9999999999995, -269.99999999999955],
    [3240, 0],
    [1530, 90],
  ]) {
    assert.equal(heading % 360, same, `${heading} is ${same} plus whole turns`);
    const moved = moveFrom({ y: 100, heading }, 40);
    const expected = moveFrom({ y: 100, heading: same }, 40);
    assert.deepEqual(moved.segments, expected.segments, `heading ${heading} moves like ${same}`);
  }
  const { turtle } = moveFrom({ y: 100, heading: 2970.0000000000005 }, 40);
  assert.ok(turtle.x > 39, `the move along the top edge is not stopped, x is ${turtle.x}`);
  assert.ok(turtle.y < 100, `it goes inwards, y is ${turtle.y}`);
});
