// Turtle state in Logo coordinates: origin in the centre, y grows upwards, heading 0 is
// north and grows clockwise, in degrees. One step is one CSS pixel. Every change the
// drawing shows (a move, a turn, clearscreen, hiding or showing the turtle) is recorded in
// `ctx.states` (states.js) once it is made, so the drawing can be replayed.

import { colors } from './colors.js';
import { LogoError } from './errors.js';

// The pen: with it down (`penDown`) a move draws a segment, with it up the turtle only
// moves. `penColor` is the CSS colour of the lines it draws (black, the first of
// colors.js, to start with) and `penSize` their width, in steps.
export function createTurtle() {
  return { x: 0, y: 0, heading: 0, visible: true, penDown: true, penColor: colors[0].css, penSize: 2 };
}

// Records the line a move draws, if the pen is down, with the pen's colour and width at the
// time: `color` and `width` on the segment.
function draw({ turtle, segments }, x1, y1, x2, y2) {
  if (turtle.penDown) segments.push({ x1, y1, x2, y2, color: turtle.penColor, width: turtle.penSize });
}

// Sets the width of the lines drawn from now on: a positive, finite number of steps.
export function setPenSize({ turtle }, size) {
  checkFinite(size);
  if (!(size > 0)) throw new LogoError('notPositive', { value: size });
  turtle.penSize = size;
}

// Floating-point tolerance. Turns are plain arithmetic, so a heading or a position can be
// a rounding error off the value the program means (rt 0.2 rt 89.8, four times, is 5.7e-14,
// not 0). Rather than compute exactly, directions and the fence round that noise away:
// - a heading within CARDINAL_EPSILON degrees of 0, 90, 180 or 270 is exactly that cardinal,
//   so it moves exactly along the axis (and slides along an edge it is parallel to);
// - in the fence, a direction component below EPSILON counts as 0 (the move is along that
//   edge), and a turtle within EPSILON steps of an edge is on it, so a move from there that
//   points outwards is a zero-length move.
const CARDINAL_EPSILON = 1e-9;
const EPSILON = 1e-12;

// The unit direction of a heading in [0, 360), as [x, y].
const CARDINAL = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
function direction(heading) {
  const quarter = Math.round(heading / 90);
  if (Math.abs(heading - quarter * 90) < CARDINAL_EPSILON) return CARDINAL[quarter % 4];
  const radians = (heading * Math.PI) / 180;
  return [Math.sin(radians), Math.cos(radians)];
}

// How far the turtle may go from (x, y) along the unit direction (ux, uy) before it hits
// the fence: the edge of a `width` x `height` box centred on the origin. Returns the
// largest allowed length and the edge hit first ('x' or 'y'), or null if none limits it.
function distanceToFence(x, y, ux, uy, { width, height }) {
  let limit = Infinity;
  let edge = null;
  for (const [pos, u, half, axis] of [
    [x, ux, width / 2, 'x'],
    [y, uy, height / 2, 'y'],
  ]) {
    if (Math.abs(u) < EPSILON) continue;
    const gap = (u > 0 ? half : -half) - pos;
    const room = Math.abs(gap) < EPSILON ? 0 : Math.max(0, gap / u);
    if (room < limit) {
      limit = room;
      edge = axis;
    }
  }
  return { limit, edge };
}

// The error names the input as it was written, so back and left check before negating it.
function checkFinite(value) {
  if (!Number.isFinite(value)) throw new LogoError('numberTooBig', { value });
}

// Moves the turtle `distance` steps along its heading and records the segment it draws.
// A distance or an end point that is not a finite number is a numberTooBig LogoError; the
// turtle then stays where it was.
//
// With `bounds` ({ width, height }, in steps, centred on the origin) the turtle is fenced
// in: a move that would cross the edge stops on the edge, drawing up to it, without an
// error. A move from the edge outwards draws a zero-length segment there. Without bounds
// the turtle can go anywhere.
export function forward(ctx, distance) {
  checkFinite(distance);
  move(ctx, distance, distance);
}

// The move itself. `input` is the distance as the user wrote it, for the error message:
// back moves by -input.
function move(ctx, distance, input) {
  const { turtle, bounds } = ctx;
  // Moving backwards is moving forwards in the opposite direction.
  const sign = distance < 0 ? -1 : 1;
  const [ux, uy] = direction(turtle.heading).map((u) => sign * u);
  const x1 = turtle.x;
  const y1 = turtle.y;
  let length = Math.abs(distance);
  let edge = null;
  if (bounds) {
    const fence = distanceToFence(x1, y1, ux, uy, bounds);
    if (fence.limit < length) ({ limit: length, edge } = fence);
  }
  let x2 = x1 + length * ux;
  let y2 = y1 + length * uy;
  // Land exactly on the edge that stopped the move, whatever the rounding.
  if (edge === 'x') x2 = ux > 0 ? bounds.width / 2 : -bounds.width / 2;
  if (edge === 'y') y2 = uy > 0 ? bounds.height / 2 : -bounds.height / 2;
  // And never a rounding error past the other edge, e.g. near a corner.
  if (bounds) {
    x2 = Math.min(Math.max(x2, -bounds.width / 2), bounds.width / 2);
    y2 = Math.min(Math.max(y2, -bounds.height / 2), bounds.height / 2);
  }
  if (!Number.isFinite(x2) || !Number.isFinite(y2)) {
    throw new LogoError('numberTooBig', { value: input });
  }
  draw(ctx, x1, y1, x2, y2);
  turtle.x = x2;
  turtle.y = y2;
  ctx.states.record(turtle);
}

// Turns the turtle clockwise by `degrees` (counter-clockwise if negative). The heading is
// kept in [0, 360), with plain arithmetic: whole turns are taken off the angle first (`%` is
// exact), and the float noise this leaves is absorbed by direction() and the fence. An angle
// that is not a finite number is a numberTooBig LogoError.
export function turn(ctx, degrees) {
  const { turtle } = ctx;
  checkFinite(degrees);
  const next = (((turtle.heading + (degrees % 360)) % 360) + 360) % 360;
  // A -0, or a sum that rounds up to 360, is north: 0.
  turtle.heading = next === 360 || next === 0 ? 0 : next;
  ctx.states.record(turtle);
}

// Moves the turtle backwards, without turning it: a forward move of -distance.
export function back(ctx, distance) {
  checkFinite(distance);
  move(ctx, -distance, distance);
}

// Turns the turtle counter-clockwise: a turn by -degrees.
export function left(ctx, degrees) {
  checkFinite(degrees);
  turn(ctx, -degrees);
}

// Sends the turtle home: straight back to (0, 0), drawing a line there, facing north (as
// UCBLogo's HOME, which is SETPOS [0 0] SETHEADING 0). Home is inside any fence, so the
// line never crosses it.
export function home(ctx) {
  const { turtle } = ctx;
  draw(ctx, turtle.x, turtle.y, 0, 0);
  Object.assign(turtle, { x: 0, y: 0, heading: 0 });
  ctx.states.record(turtle);
}

// Erases the drawing and sends the turtle home without drawing (UCBLogo's CLEARSCREEN,
// HOME and CLEAN together). Whether the turtle is shown and the pen do not change. The
// erased segments are kept in the states, for a replay of the drawing.
export function clearScreen({ turtle, segments, states }) {
  states.erase();
  segments.length = 0;
  Object.assign(turtle, { x: 0, y: 0, heading: 0 });
  states.record(turtle);
}

// Shows or hides the turtle. It moves and draws all the same.
export function setVisible({ turtle, states }, visible) {
  turtle.visible = visible;
  states.record(turtle);
}
