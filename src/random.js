// A seeded source of random numbers for run()'s `random` option: seededRandom(seed) gives a
// function that, like Math.random, returns a number from 0 up to (not including) 1, and the
// same sequence each time for the same seed. Tests use it to make `random` repeatable, and
// the page to rerun a program with the numbers of its last run. The generator is
// mulberry32: small, fast, and good enough for drawings.

export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
