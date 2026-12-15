/**
 * Crossing the Red Sea: rules and the obstacle course. No DOM here, so a room server could
 * share it later. World units: x across the dry path (0..PATH_W), y along it (0 = the
 * Egyptian shore, TRACK = the far shore).
 */

export const PATH_W = 360;
export const TRACK = 8000;
/** The far shore is shown as this many metres, for the HUD and the score. */
export const TRACK_METRES = 400;
export const MAX_ROUNDS = 4;
export const QUIZ_SECONDS = 15;
export const RUN_SECONDS = 20;
export const RUNNER_R = 16;

/** Running speed in world units per second: every right answer helps, less and less. */
export const runSpeed = (correct: number) => 400 * (0.12 + 0.5 * (1 - Math.exp(-Math.max(0, correct) / 7)));
/** Sideways speed (dodging) does not depend on answers. */
export const SIDE_SPEED = 300;
/** Getting hit: pushed back this far, and dizzy (not running) for a moment. */
export const KNOCK_BACK = 170;
export const DIZZY = 0.7;
/** Safe time after a hit, so one obstacle cannot hit twice in a row. */
export const SAFE = 1.4;
/** Seaweed: running speed while on it. */
export const WEED_SLOW = 0.45;

/** Points for finishing first, second… on top of the metres run. */
export const FINISH_BONUS = [150, 100, 60, 30];

export type ObstacleKind = "crab" | "boulder" | "fish" | "weed" | "turtle" | "splash";

/** Water jet from a wall: seconds of warning (the wall bulges), shooting out, holding, going back. */
export const SPLASH_WARN = 0.75;
const SPLASH_OUT = 0.22;
const SPLASH_HOLD = 0.65;
const SPLASH_BACK = 0.3;
/** Half the thickness of a water jet, along the path. */
export const SPLASH_HALF = 22;

export interface Obstacle {
  kind: ObstacleKind;
  y: number;
  r: number;
  /** Crab / boulder: they walk or roll from wall to wall and back. */
  from: number;
  to: number;
  /** Seconds for one trip from wall to wall (fish: for one leap). */
  period: number;
  phase: number;
  /** Fish: seconds between leaps. */
  rest: number;
  /** Seaweed: where it lies. Water jet: 1 = from the left wall, -1 = from the right one. */
  x: number;
  /** Water jet: how far across the path it reaches (world units from its wall). */
  reach?: number;
}

/** A seeded random generator, so solo and (later) rooms can rebuild the same course. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Rows of obstacles along the path. It starts gentle (crabs) and gets busier: slow turtles,
 * rolling boulders and water jets bursting from the walls, then fish flopping across the path.
 */
export function buildCourse(seed: number): Obstacle[] {
  const rnd = rng(seed);
  const out: Obstacle[] = [];
  let y = 520;
  while (y < TRACK - 300) {
    const k = y / TRACK;
    const roll = rnd();
    const base = { y, phase: rnd(), rest: 0, x: 0, from: 0, to: PATH_W };
    if (k > 0.5 && roll < 0.2) out.push({ ...base, kind: "fish", r: 26, period: 1.1 + rnd() * 0.4, rest: 0.8 + rnd() * 1.6, from: -40, to: PATH_W + 40 });
    else if (k > 0.3 && roll < 0.37) out.push({ ...base, kind: "boulder", r: 30, period: 2.2 + rnd() * 1.4, from: 34, to: PATH_W - 34 });
    else if (k > 0.22 && roll < 0.52)
      out.push({ ...base, kind: "splash", r: SPLASH_HALF, period: 2.6 + rnd() * 1.4, x: rnd() < 0.5 ? 1 : -1, reach: PATH_W * (0.4 + rnd() * 0.22) });
    else if (k > 0.1 && roll < 0.64) out.push({ ...base, kind: "turtle", r: 30, period: 4.5 + rnd() * 2.5, from: 40, to: PATH_W - 40 });
    else if (roll < 0.87) {
      // one or two crabs sharing a row, walking at different paces
      const n = k > 0.2 && rnd() < 0.5 ? 2 : 1;
      for (let i = 0; i < n; i++) out.push({ ...base, kind: "crab", r: 20, period: 2.6 + rnd() * 2.2, phase: rnd(), from: 26, to: PATH_W - 26 });
    } else out.push({ ...base, kind: "weed", r: 46, period: 1, x: 60 + rnd() * (PATH_W - 120) });
    // further on, some rows get a patch of seaweed as well
    if (k > 0.4 && rnd() < 0.22) out.push({ ...base, y: y + 70, kind: "weed", r: 42, period: 1, x: 60 + rnd() * (PATH_W - 120) });
    y += 250 + rnd() * 150 - k * 80;
  }
  return out;
}

/**
 * Where an obstacle is at race time `t` (seconds). `dir` says which way it moves (for
 * flipping the sprite) and `lift` how high a flopping fish hops (only for drawing: it always hits).
 */
export function obstacleAt(o: Obstacle, t: number): { x: number; dir: number; lift: number; warn?: number } {
  if (o.kind === "weed") return { x: o.x, dir: 1, lift: 0 };
  if (o.kind === "splash") {
    // x is the tip of the jet, lift how far out it is (0..1), warn how close it is to bursting.
    const cycle = o.period + SPLASH_WARN + SPLASH_OUT + SPLASH_HOLD + SPLASH_BACK;
    let c = (t + o.phase * cycle) % cycle;
    let out = 0;
    let warn = 0;
    if (c >= o.period) {
      c -= o.period;
      if (c < SPLASH_WARN) warn = c / SPLASH_WARN;
      else if ((c -= SPLASH_WARN) < SPLASH_OUT) out = c / SPLASH_OUT;
      else if ((c -= SPLASH_OUT) < SPLASH_HOLD) out = 1;
      else out = 1 - (c - SPLASH_HOLD) / SPLASH_BACK;
    }
    const len = (o.reach ?? PATH_W / 2) * out;
    return { x: o.x > 0 ? len : PATH_W - len, dir: o.x, lift: out, warn };
  }
  if (o.kind === "fish") {
    const cycle = o.period + o.rest;
    const c = (t + o.phase * cycle) % cycle;
    // Alternates sides: leaps one way, rests in the wall, leaps back.
    const n = Math.floor((t + o.phase * cycle) / cycle);
    const dir = n % 2 ? -1 : 1;
    if (c > o.period) return { x: dir > 0 ? o.to + 60 : o.from - 60, dir, lift: 1 };
    const u = c / o.period;
    const x = dir > 0 ? o.from + (o.to - o.from) * u : o.to - (o.to - o.from) * u;
    // It flops across in three quick hops.
    return { x, dir, lift: Math.abs(Math.sin(u * Math.PI * 3)) };
  }
  // Wall to wall and back, easing at the ends.
  const u = ((t / o.period + o.phase) % 2 + 2) % 2;
  const dir = u < 1 ? 1 : -1;
  const s = u < 1 ? u : 2 - u;
  const e = 0.5 - Math.cos(s * Math.PI) / 2;
  return { x: o.from + (o.to - o.from) * e, dir, lift: 0 };
}

/** Is a runner at x (across the path) in this obstacle's way, given where it is now (pos)? */
export function blocksX(o: Obstacle, pos: { x: number; dir: number; lift: number }, x: number, margin: number): boolean {
  if (o.kind === "splash") return pos.lift > 0.25 && (pos.dir > 0 ? x < pos.x + margin : x > pos.x - margin);
  return Math.abs(pos.x - x) < o.r + margin;
}
