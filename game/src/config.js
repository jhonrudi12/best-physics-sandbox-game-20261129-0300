// Every tuning number and colour in one place. The playfield is a fixed 1280x720 logical
// area; the renderer scales it to the window, so no rule below depends on the screen size.
export const FIELD = { width: 1280, height: 720, groundY: 660 };

/** The simulation's fixed step, in seconds: 60 updates a second whatever the display's rate. */
export const STEP = 1 / 60;

/** Verlet solver passes: substeps per step, constraint iterations per substep. */
export const SOLVER = { substeps: 2, iterations: 6 };

/** Earth gravity in px/s^2, at gravity scale 1. */
export const GRAVITY = 1400;

/** The bridge challenge's gap in the ground, and the flag the ball must reach. */
export const GAP = { x1: 520, x2: 760 };
export const FLAG = { x: 880, y: FIELD.groundY, width: 90 };

/** The tower challenge's height line: any part must stay above this y for 3 s. */
export const TOWER_LINE_Y = 210;
export const TOWER_HOLD_SECONDS = 3;

/** The knockdown challenge's platform and the crates stacked on it. */
export const PLATFORM = { x1: 950, x2: 1210, y: 560 };

/** Cap on live bodies: eight particles a box keeps the frame rate honest. */
export const MAX_BODIES = 100;

/** Spawn sizes for each tool. */
export const TOOL_SIZE = {
  block: { w: 84, h: 42 },
  beam: { length: 170 },
  ball: { r: 26 },
  wheel: { r: 34 },
  tnt: { w: 56, h: 56 },
  rope: { segments: 9, spacing: 22 },
  crate: { w: 64, h: 64 },
};

/** How hard a joint may be stretched before it snaps (fraction of its rest length). */
export const BREAK = { rope: 0.22, spring: 0.55, pin: 0.3, rod: 0.5 };

/** Impact speed (px/s) that counts as a thud, a hard hit, or a TNT trigger. */
export const IMPACT = { thud: 120, hard: 420, tnt: 520 };

/** TNT blast radius in px and the kick it gives nearby particles. */
export const BLAST = { radius: 260, power: 950 };

export const PALETTE = {
  skyTop: '#7ec8e3',
  skyBottom: '#dcefb5',
  hillFar: '#8fc97e',
  hillNear: '#6db35f',
  groundTop: '#7ec850',
  groundDirt: '#8a5a33',
  groundDark: '#6b4423',
  pit: '#3a2a1a',
  wood: '#c98f4a',
  woodDark: '#9a6a2e',
  woodLight: '#e0aa63',
  steel: '#7d8aa0',
  steelDark: '#55627a',
  steelLight: '#a7b4c8',
  ball: '#e5534b',
  ballDark: '#b03028',
  wheel: '#2f3542',
  wheelHub: '#f2c94c',
  rope: '#d9c08a',
  spring: '#4fc3f7',
  tnt: '#d42b2b',
  tntDark: '#8f1414',
  crate: '#e0a458',
  crateDark: '#a5763a',
  pin: '#57606f',
  flag: '#2ecc71',
  flagPole: '#57606f',
  line: '#e5534b',
  panel: '#20242e',
  panelEdge: '#3a4152',
  text: '#f4f6f8',
  muted: '#aab2c0',
  accent: '#f2c94c',
  dust: '#d8c9a8',
  spark: '#ffd94d',
  ghost: 'rgba(255,255,255,0.45)',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where a saved build is kept between visits (this browser only). */
export const SAVE_KEY = 'tumbleyard.save.v1';
export const BEST_KEY = 'tumbleyard.best.v1';
