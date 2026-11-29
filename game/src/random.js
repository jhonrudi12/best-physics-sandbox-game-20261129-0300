// A tiny seeded generator (mulberry32): the screenshot scenes and the demo build play the
// same way every time, so a staged frame is reproducible from its seed alone.
export function createRandom(seed) {
  let state = seed >>> 0;
  return function random() {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded shuffle, for picking demo colours and scene variety without Math.random. */
export function seededPick(random, list) {
  return list[Math.floor(random() * list.length)];
}
