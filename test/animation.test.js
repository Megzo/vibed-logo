// The turtle states run() records, one per change the drawing shows (a move, a turn,
// clearscreen, hiding or showing the turtle), and the frames that replay them.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { run } from '../src/interpreter.js';
import { seededRandom } from '../src/random.js';

// A state's position and heading, rounded off float noise.
const place = ({ x, y, heading }) => ({
  x: Math.round(x * 1e9) / 1e9 + 0,
  y: Math.round(y * 1e9) / 1e9 + 0,
  heading: Math.round(heading * 1e9) / 1e9 + 0,
});
const states = (result) => Array.from({ length: result.states.length }, (_, i) => result.states.at(i));

test('fd 10 rt 90 fd 10 records three states, with the position and heading after each', () => {
  const result = run('fd 10 rt 90 fd 10');
  assert.equal(result.error, null);
  assert.equal(result.states.length, 3);
  assert.deepEqual(states(result).map(place), [
    { x: 0, y: 10, heading: 0 },
    { x: 0, y: 10, heading: 90 },
    { x: 10, y: 10, heading: 90 },
  ]);
});

test('replaying all the states draws the same segments and turtle as the instant result', () => {
  const programs = [
    'fd 10 rt 90 fd 10',
    'repeat 36 [fd 100 rt 170]',
    'pu fd 50 pd setpc "red setpensize 4 fd 50 lt 45 bk 20 home',
    // A runtime error keeps what was drawn before it.
    'fd 30 rt 90 fd 20 fd 1 / 0',
    // Fenced in: moves stop on the edge.
    'rt 30 fd 1000 rt 100 fd 1000',
    'fd 10 ht rt 90 fd 10',
    'to sq :s repeat 4 [fd :s rt 90] end sq 40 sq 20',
    'repeat 20 [rt random 360 fd random 50]',
  ];
  for (const program of programs) {
    const result = run(program, { bounds: { width: 300, height: 200 }, random: seededRandom(7) });
    const end = result.states.frame(result.states.length);
    assert.deepEqual(end.segments, result.segments, program);
    const { x, y, heading, visible } = result.turtle;
    assert.deepEqual(end.turtle, { x, y, heading, visible }, program);
  }
});

test('frame 0 is the empty canvas with the turtle at home, and each frame draws one state more', () => {
  const result = run('fd 10 rt 90 pu fd 10 pd fd 5');
  assert.deepEqual(result.states.frame(0), { turtle: { x: 0, y: 0, heading: 0, visible: true }, segments: [] });
  const lengths = [0, 1, 2, 3, 4].map((count) => result.states.frame(count).segments.length);
  // The turn and the move with the pen up draw nothing new.
  assert.deepEqual(lengths, [0, 1, 1, 1, 2]);
  assert.deepEqual(place(result.states.frame(3).turtle), { x: 10, y: 10, heading: 90 });
  // Past either end is the first or the last frame.
  assert.deepEqual(result.states.frame(-3), result.states.frame(0));
  assert.deepEqual(result.states.frame(99), result.states.frame(4));
});

test('a program that draws nothing has no states, and its only frame is the empty start', () => {
  for (const program of ['', 'print 3', 'pu pd setpc "red make "x 3', 'fd 1 / 0']) {
    const result = run(program);
    assert.equal(result.states.length, 0, program);
    assert.deepEqual(result.states.frame(result.states.length).segments, [], program);
  }
});

test('clearscreen mid-program: the frames before it show what it erases, the ones after do not', () => {
  const result = run('fd 10 rt 90 fd 20 cs fd 5');
  assert.equal(result.states.length, 5);
  assert.equal(result.segments.length, 1);
  const lines = (count) => result.states.frame(count).segments.map(({ x2, y2 }) => [x2 + 0, y2 + 0]);
  assert.deepEqual(lines(3), [[0, 10], [20, 10]]);
  // clearscreen is a state of its own: the empty canvas, the turtle at home.
  assert.deepEqual(lines(4), []);
  assert.deepEqual(place(result.states.at(3)), { x: 0, y: 0, heading: 0 });
  assert.deepEqual(lines(5), [[0, 5]]);
  assert.deepEqual(result.states.frame(5).segments, result.segments);
});

test('hiding and showing the turtle are states, so a replay hides it when the program does', () => {
  const result = run('fd 10 ht fd 10 st');
  assert.deepEqual(states(result).map(({ visible }) => visible), [true, false, false, true]);
  assert.equal(result.states.frame(2).turtle.visible, false);
});

test('a syntax error records no states', () => {
  const result = run('fd 10 rt');
  assert.equal(result.error.code, 'notEnoughInputs');
  assert.equal(result.states.length, 0);
});

test('a long program records every state and replays them', () => {
  // Over 600,000 states, near the step budget.
  const result = run('repeat 300000 [fd 1 rt 1]');
  assert.equal(result.error, null);
  assert.equal(result.states.length, 600000);
  assert.deepEqual(result.states.frame(result.states.length).segments.length, 300000);
  assert.deepEqual(place(result.states.at(599999)), place(result.turtle));
  assert.equal(result.states.at(600000), undefined);
});
