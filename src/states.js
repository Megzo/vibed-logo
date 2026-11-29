// The turtle states of a run, for replaying its drawing: one state after each change the
// drawing shows (a move, a turn, clearscreen, hiding or showing the turtle). A run may make
// a million of them (the step budget), so each state is only what a frame needs, in typed
// arrays: the turtle's x, y and heading, whether it is shown, how many segments had been
// drawn, and how many of those clearscreen had erased. The segments themselves are the
// run's own (`segments`), plus the ones clearscreen took out of it, kept here in drawing
// order (`erased`), so a program that never clears keeps no second list.
//
// `states.length` is the number of states, `states.at(i)` state i as
// { x, y, heading, visible }, and `states.frame(count)` the drawing after the first `count`
// states, { turtle, segments }, as render() and toSVG() take it: frame(0) is the empty
// canvas with the turtle at home, frame(length) the drawing of the whole run.

// The states are a class, with their data in its own fields, so two runs that record the
// same states compare equal (assert.deepEqual).
class States {
  constructor(segments) {
    this.length = 0;
    // Three numbers per state: x, y, heading; two counts: the segments drawn so far, and how
    // many of them were erased; whether the turtle is shown (1) or hidden (0).
    this.places = new Float64Array(0);
    this.counts = new Uint32Array(0);
    this.shown = new Uint8Array(0);
    this.segments = segments;
    this.erased = [];
  }

  // Records the turtle as it is now, with the drawing as it is now.
  record({ x, y, heading, visible }) {
    const i = this.length;
    if (i === this.shown.length) this.grow();
    this.places[i * 3] = x;
    this.places[i * 3 + 1] = y;
    this.places[i * 3 + 2] = heading;
    this.counts[i * 2] = this.erased.length + this.segments.length;
    this.counts[i * 2 + 1] = this.erased.length;
    this.shown[i] = visible ? 1 : 0;
    this.length++;
  }

  // Room for more states: the arrays double when full.
  grow() {
    const capacity = Math.max(64, this.shown.length * 2);
    const places = new Float64Array(capacity * 3);
    places.set(this.places);
    this.places = places;
    const counts = new Uint32Array(capacity * 2);
    counts.set(this.counts);
    this.counts = counts;
    const shown = new Uint8Array(capacity);
    shown.set(this.shown);
    this.shown = shown;
  }

  // Keeps the segments clearscreen is about to take out of the drawing, in order.
  erase() {
    for (const segment of this.segments) this.erased.push(segment);
  }

  at(i) {
    if (!(i >= 0 && i < this.length)) return undefined;
    const { places } = this;
    return { x: places[i * 3], y: places[i * 3 + 1], heading: places[i * 3 + 2], visible: this.shown[i] === 1 };
  }

  frame(count) {
    const n = Math.min(Math.max(Math.floor(count), 0), this.length);
    if (n === 0) return { turtle: { x: 0, y: 0, heading: 0, visible: true }, segments: [] };
    const i = n - 1;
    const { erased, segments } = this;
    const drawn = [];
    for (let k = this.counts[i * 2 + 1]; k < this.counts[i * 2]; k++) {
      drawn.push(k < erased.length ? erased[k] : segments[k - erased.length]);
    }
    return { turtle: this.at(i), segments: drawn };
  }
}

// The states of a run that draws `segments`.
export const createStates = (segments) => new States(segments);
