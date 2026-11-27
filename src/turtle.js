// Turtle state in Logo coordinates: origin in the centre, y grows upwards, heading 0 is
// north and grows clockwise, in degrees. One step is one CSS pixel.

import { LogoError } from './errors.js';

export function createTurtle() {
  return { x: 0, y: 0, heading: 0, visible: true };
}

// The unit direction of a heading, as [x, y]. An exact cardinal heading (0, 90, 180 or
// 270, give or take whole turns) is exactly along an axis; cos(90°) would otherwise be
// 6.1e-17 instead of 0. Every other heading keeps both components, however small, so a
// heading of 89.99999999999999° still points a tiny bit north. The floating-point noise is
// trimmed from them (sin(30°) = 0.49999999999999994 becomes 0.5) without ever making one 0.
// Only the unit direction is cleaned, never the coordinates, so tiny and huge moves keep
// their exact size.
// Both the cardinal check and sin/cos use the heading reduced to one turn, so equivalent
// headings (2970.0000000000005 and 90.00000000000045) always give the same direction.
// (`%` is exact on floats; adding 360 is not: 89.99999999999999 + 360 rounds to 450.)
const CARDINAL = [
  [0, 1],
  [1, 0],
  [0, -1],
  [-1, 0],
];
function direction(heading) {
  const turn = heading % 360;
  if (turn % 90 === 0) return CARDINAL[(turn / 90 + 4) % 4];
  const radians = (turn * Math.PI) / 180;
  return [Math.sin(radians), Math.cos(radians)].map((u) => Number(u.toPrecision(15)));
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
    if (u === 0) continue;
    const room = Math.max(0, ((u > 0 ? half : -half) - pos) / u);
    if (room < limit) {
      limit = room;
      edge = axis;
    }
  }
  return { limit, edge };
}

// Moves the turtle `distance` steps along its heading and records the segment it draws.
// A distance or an end point that is not a finite number is a numberTooBig LogoError; the
// turtle then stays where it was.
//
// With `bounds` ({ width, height }, in steps, centred on the origin) the turtle is fenced
// in: a move that would cross the edge stops on the edge, drawing up to it, without an
// error. A move from the edge outwards draws a zero-length segment there. Without bounds
// the turtle can go anywhere.
export function forward({ turtle, segments, bounds }, distance) {
  if (!Number.isFinite(distance)) throw new LogoError('numberTooBig', { value: distance });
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
    throw new LogoError('numberTooBig', { value: distance });
  }
  segments.push({ x1, y1, x2, y2 });
  turtle.x = x2;
  turtle.y = y2;
}
