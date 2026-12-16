/**
 * Crossing the Red Sea: rules and the obstacle course. No DOM here, so a room server could
 * share it later. World units: x across the dry path (0..PATH_W), y along it (0 = the
 * Egyptian shore, the race's `track` = the far shore). The length is chosen in the game
 * picker (metres, or minutes turned into metres).
 */

export const PATH_W = 360;
/** World units per metre shown in the HUD. */
export const UNITS_PER_METRE = 20;
/** Race lengths to choose from: metres, or minutes (about METRES_PER_MINUTE each, counting the quizzes). */
export const METRE_STEPS = [100, 200, 300, 400, 500, 600, 800, 1000, 1500, 2000];
export const MINUTE_STEPS = [1, 2, 3, 4, 5, 6, 8, 10];
export const METRES_PER_MINUTE = 200;
/** Never more rounds than this, whatever happens (a safety net for "until everybody arrives"). */
export const MAX_ROUNDS = 60;
export const QUIZ_SECONDS = 15;
export const RUN_SECONDS = 20;
export const RUNNER_R = 16;

/**
 * Everybody runs equally fast: the first quiz decides the starting order (the only head
 * start), the later ones earn bonuses (turbo and jump).
 */
export const RUN_SPEED = 190;
/** Holding back (↓): you still creep forward this fast, so you cannot just stand and wait. */
export const BRAKE = 0.35;
/** Sideways speed (dodging). */
export const SIDE_SPEED = 255;
/** Turbo: seconds and how much faster. Jump: seconds in the air, over anything. */
export const TURBO_TIME = 2.5;
export const TURBO_BOOST = 1.8;
export const JUMP_TIME = 0.8;
/** Most bonuses of each kind you can keep for later. */
export const MAX_BONUS = 5;
/** Safe time after a hit, so one obstacle cannot hit twice in a row. */
export const SAFE = 0.9;
/** Seaweed: running speed while on it. Quicksand: speed on it, and how hard it pulls you in. */
export const WEED_SLOW = 0.45;
export const SAND_SLOW = 0.6;
export const SAND_PULL = 140;
/** A jellyfish sting turns your controls round, octopus ink hides the way: for this long. */
export const REVERSED_TIME = 4;
export const INK_TIME = 4;

/** Every 2 right answers earn a bonus, taking turns: turbo, jump, turbo… */
export function bonusesFor(correct: number): { turbo: number; jump: number } {
  const n = Math.floor(Math.max(0, correct) / 2);
  return { turbo: Math.ceil(n / 2), jump: Math.floor(n / 2) };
}

/**
 * Final score: points for every right answer plus points for your place in the race, a
 * different amount for every place (the podium gets extra). Equal totals are then split by
 * the race (see finalScores).
 */
export const POINTS_PER_RIGHT = 10;
const PODIUM = [60, 40, 25, 15, 10, 6, 3, 1];
export const placePoints = (place: number, players: number) => (players - place + 1) * 5 + (PODIUM[place - 1] ?? 0);

/**
 * Totals for everybody, given in race order (best first) with their right answers: nobody
 * ends level. Sorted by total; on a tie the one who did better in the race stays in front and
 * the other one drops a point below.
 */
export function finalScores<T>(order: T[], rights: (p: T) => number): { p: T; place: number; answers: number; race: number; score: number }[] {
  const list = order.map((p, i) => {
    const answers = rights(p) * POINTS_PER_RIGHT;
    const race = placePoints(i + 1, order.length);
    return { p, place: i + 1, answers, race, score: answers + race };
  });
  list.sort((a, b) => b.score - a.score || a.place - b.place);
  for (let i = 1; i < list.length; i++) if (list[i].score >= list[i - 1].score) list[i].score = list[i - 1].score - 1;
  return list;
}

export type ObstacleKind = "crab" | "boulder" | "fish" | "weed" | "turtle" | "splash" | "jelly" | "octopus" | "sand";

/** What happens to you: every obstacle has its own penalty. */
export type HitKind = "pinch" | "squash" | "slap" | "wash" | "eaten" | "sting" | "ink" | "sink";
export const HIT_OF: Partial<Record<ObstacleKind, HitKind>> = {
  crab: "pinch",
  boulder: "squash",
  fish: "slap",
  splash: "wash",
  turtle: "eaten",
  jelly: "sting",
  octopus: "ink",
  sand: "sink",
};
/** Seconds you cannot run, and how far you are pushed back. */
export const HITS: Record<HitKind, { stop: number; back: number }> = {
  pinch: { stop: 1.1, back: 60 }, // hopping on one foot
  squash: { stop: 1.8, back: 0 }, // flat as a pancake
  slap: { stop: 0.8, back: 90 }, // spun round and shoved sideways
  wash: { stop: 0.7, back: 380 }, // the jet carries you back down the path
  eaten: { stop: 1.9, back: 0 }, // swallowed, then spat out behind the turtle
  sting: { stop: 0.6, back: 0 }, // and left/right swapped for a while
  ink: { stop: 0.5, back: 0 }, // and the screen covered in ink
  sink: { stop: 1.6, back: 0 }, // sinks, then climbs out
};
/** How far behind the turtle you land when it spits you out. */
export const SPIT_BACK = 160;

/** Jets (water from the walls, octopus ink): seconds of warning, shooting out, holding, going back. */
export const SPLASH_WARN = 0.55;
const SPLASH_OUT = 0.22;
const SPLASH_HOLD = 0.8;
const SPLASH_BACK = 0.3;
/** Half the thickness of a jet, along the path. */
export const SPLASH_HALF = 22;
/** Turtle: seconds opening its mouth (the warning), the snap, then chewing. */
export const TURTLE_OPEN = 0.8;
const TURTLE_SNAP = 0.14;

export interface Obstacle {
  kind: ObstacleKind;
  y: number;
  r: number;
  /** Crab / boulder: they walk or roll from wall to wall and back. */
  from: number;
  to: number;
  /** Seconds for one trip from wall to wall (fish: one leap; jets: rest between shots; turtle: between bites). */
  period: number;
  phase: number;
  /** Fish: seconds between leaps. */
  rest: number;
  /** Where it sits (seaweed, quicksand, turtle, jellyfish). Jets: 1 = from the left wall, -1 = the right one. */
  x: number;
  /** Jets: how far across the path they reach (world units from their wall). */
  reach?: number;
}

/** Where an obstacle is now: x, the way it faces, and a 0..1 amount whose meaning depends on the kind. */
export interface ObstaclePos {
  x: number;
  dir: number;
  /** Fish: hop height. Jets: how far out (0..1). Turtle: how open its mouth is. Jellyfish: its pulse. */
  lift: number;
  /** Jets and turtle: 0..1 while they get ready (the warning). */
  warn?: number;
  /** Turtle: its jaws are snapping shut right now. */
  bite?: boolean;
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

/** Which obstacles can show up from how far along the path (0..1), and how often. */
const MIX: [ObstacleKind, number, number][] = [
  ["crab", 0, 3],
  ["weed", 0, 2],
  ["jelly", 0.06, 2],
  ["turtle", 0.1, 2],
  ["sand", 0.16, 1.6],
  ["splash", 0.22, 2],
  ["boulder", 0.3, 2],
  ["octopus", 0.34, 1.6],
  ["fish", 0.48, 2],
];

/**
 * Rows of obstacles along the path: gentle at first, busier and more varied further on. Rows
 * come close together and, more and more often, a second obstacle of another kind stands just
 * behind the first, so dodging one can put you in the way of the next.
 */
export function buildCourse(seed: number, track: number): Obstacle[] {
  const rnd = rng(seed);
  const out: Obstacle[] = [];
  const spot = (m: number) => m + rnd() * (PATH_W - 2 * m);
  const pick = (k: number, skip?: ObstacleKind): ObstacleKind => {
    const kinds = MIX.filter(([kd, from]) => k >= from && kd !== skip && !(skip && (kd === "weed" || kd === "sand")));
    let roll = rnd() * kinds.reduce((s, [, , w]) => s + w, 0);
    for (const [kd, , w] of kinds) if ((roll -= w) < 0) return kd;
    return kinds[0][0];
  };
  const place = (kind: ObstacleKind, y: number, k: number) => {
    const base = { y, phase: rnd(), rest: 0, x: 0, from: 0, to: PATH_W, period: 1 };
    switch (kind) {
      case "fish":
        out.push({ ...base, kind, r: 26, period: 1 + rnd() * 0.4, rest: 0.5 + rnd() * 1.1, from: -40, to: PATH_W + 40 });
        break;
      case "boulder":
        out.push({ ...base, kind, r: 30, period: 1.7 + rnd() * 1.1, from: 34, to: PATH_W - 34 });
        break;
      case "splash":
      case "octopus":
        out.push({ ...base, kind, r: SPLASH_HALF, period: 1.7 + rnd() * 1.2, x: rnd() < 0.5 ? 1 : -1, reach: PATH_W * (0.5 + rnd() * 0.25) });
        break;
      case "turtle":
        out.push({ ...base, kind, r: 34, period: 1.1 + rnd() * 1.2, x: spot(64) });
        break;
      case "jelly": {
        // one or two, drifting about where they lie
        const n = k > 0.2 && rnd() < 0.6 ? 2 : 1;
        for (let i = 0; i < n; i++) out.push({ ...base, kind, r: 18, period: 1.6 + rnd() * 1.6, phase: rnd(), x: spot(50), y: y + i * 50 });
        break;
      }
      case "sand":
        out.push({ ...base, kind, r: 40, x: spot(70) });
        break;
      case "crab": {
        // one or two crabs sharing a row, walking at different paces
        const n = k > 0.12 && rnd() < 0.6 ? 2 : 1;
        for (let i = 0; i < n; i++) out.push({ ...base, kind, r: 20, period: 1.9 + rnd() * 1.7, phase: rnd(), from: 26, to: PATH_W - 26 });
        break;
      }
      default:
        out.push({ ...base, kind: "weed", r: 46, x: spot(60) });
    }
  };
  let y = 480;
  while (y < track - 300) {
    const k = y / track;
    const kind = pick(k);
    place(kind, y, k);
    // a second obstacle right behind, more and more often
    const double = k > 0.08 && y + 120 < track - 300 && rnd() < 0.2 + k * 0.45;
    if (double) place(pick(k, kind), y + 100 + rnd() * 30, k);
    // further on, some rows get a patch of seaweed as well
    else if (k > 0.3 && kind !== "weed" && kind !== "sand" && rnd() < 0.3) place("weed", y + 75, k);
    y += (double ? 120 : 0) + 190 + rnd() * 110 - k * 60;
  }
  return out.sort((a, b) => a.y - b.y);
}

/** Jets: x is the tip, lift how far out (0..1), warn how close it is to shooting. */
function jetAt(o: Obstacle, t: number): ObstaclePos {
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

/** Where an obstacle is at race time `t` (seconds). */
export function obstacleAt(o: Obstacle, t: number): ObstaclePos {
  switch (o.kind) {
    case "weed":
    case "sand":
      return { x: o.x, dir: 1, lift: 0 };
    case "splash":
    case "octopus":
      return jetAt(o, t);
    case "turtle": {
      // sits still; now and then opens its mouth wide (the warning) and snaps it shut
      const cycle = o.period + TURTLE_OPEN + TURTLE_SNAP;
      const c = ((t + o.phase * cycle) % cycle) - o.period;
      if (c < 0) return { x: o.x, dir: 1, lift: 0 };
      if (c < TURTLE_OPEN)
        return {
          x: o.x,
          dir: 1,
          lift: Math.min(1, (c / TURTLE_OPEN) * 1.6),
          warn: c / TURTLE_OPEN,
        };
      return { x: o.x, dir: 1, lift: 1, bite: true };
    }
    case "jelly": {
      // drifts in a slow little loop and pulses
      const a = t * ((Math.PI * 2) / o.period) + o.phase * 6.28;
      return {
        x: o.x + Math.sin(a) * 40,
        dir: Math.cos(a) > 0 ? 1 : -1,
        lift: (Math.sin(a * 3) + 1) / 2,
      };
    }
    case "fish": {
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
    default: {
      // Wall to wall and back, easing at the ends.
      const u = (((t / o.period + o.phase) % 2) + 2) % 2;
      const dir = u < 1 ? 1 : -1;
      const s = u < 1 ? u : 2 - u;
      const e = 0.5 - Math.cos(s * Math.PI) / 2;
      return { x: o.from + (o.to - o.from) * e, dir, lift: 0 };
    }
  }
}

const isJet = (o: Obstacle) => o.kind === "splash" || o.kind === "octopus";

/** Is a runner at x (across the path) in this obstacle's way, given where it is now (pos)? */
export function blocksX(o: Obstacle, pos: ObstaclePos, x: number, margin: number): boolean {
  if (isJet(o)) return pos.lift > 0.25 && (pos.dir > 0 ? x < pos.x + margin : x > pos.x - margin);
  if (o.kind === "turtle") return Math.abs(pos.x - x) < o.r * 1.3 + margin;
  if (o.kind === "sand") return Math.abs(pos.x - x) < o.r * 1.2 + margin;
  return Math.abs(pos.x - x) < o.r + margin;
}

/**
 * Does the obstacle get a runner at (x, y) now? Only the harmful touch: seaweed and the edge
 * of quicksand are handled by the race (they slow and pull), the turtle only gets you when its
 * jaws snap while you are right in front of it.
 */
export function hits(o: Obstacle, pos: ObstaclePos, x: number, y: number): boolean {
  const dy = o.y - y;
  if (isJet(o)) return Math.abs(dy) < SPLASH_HALF + RUNNER_R * 0.5 && blocksX(o, pos, x, RUNNER_R * 0.5);
  if (o.kind === "turtle") return !!pos.bite && Math.abs(pos.x - x) < o.r * 1.3 && dy > -o.r * 0.6 && dy < o.r * 2.2;
  if (o.kind === "sand") return Math.hypot(pos.x - x, dy * 1.3) < o.r * 0.35;
  if (o.kind === "weed") return false;
  return Math.hypot(pos.x - x, dy * 0.8) < o.r + RUNNER_R;
}
