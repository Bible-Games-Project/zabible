/**
 * Crossing the Red Sea: how runners move, get hit and think. No DOM here: the solo race
 * (runPhase), the live race on the phones and the room server (bots) all run this same code.
 */
import {
  BRAKE,
  HITS,
  HIT_OF,
  INK_TIME,
  JUMP_TIME,
  MAX_BONUS,
  PATH_W,
  QUIZ_SECONDS,
  REVERSED_TIME,
  RUNNER_R,
  RUN_SPEED,
  SAFE,
  SAND_PULL,
  SAND_SLOW,
  SIDE_SPEED,
  SPIT_BACK,
  TURBO_BOOST,
  TURBO_TIME,
  UNITS_PER_METRE,
  WEED_SLOW,
  blocksX,
  bonusesFor,
  hits,
  obstacleAt,
  type HitKind,
  type Obstacle,
  type ObstaclePos,
} from "./rules";
import type { RunState } from "../../net/protocol";

/** Everything about a runner that the rules need (the game adds pictures and run-cycle fields). */
export interface SimRunner {
  isMe: boolean;
  /** Rivals: 0..1, how well they dodge. */
  dodge: number;
  roundCorrect: number;
  totalCorrect: number;
  /** First quiz: seconds it took to get the last right answer (breaks ties in the starting order). */
  quizTime: number;
  /** Bonuses kept for later, and seconds left of the one in use. */
  turbos: number;
  jumps: number;
  turbo: number;
  jump: number;
  /** Where they are: kept between rounds, so the race goes on where it stopped. */
  x: number;
  y: number;
  vx: number;
  /** The last thing that got you, seconds left not running (and how long that was), and of the safe time after it. */
  hit: HitKind | null;
  stun: number;
  stunMax: number;
  safe: number;
  /** Distance still to be pushed back by the last hit. */
  knock: number;
  /** Eaten by a turtle: where it was, to fly out of its mouth. */
  spitFrom: { x: number; y: number } | null;
  /** Squashed by a boulder: the rock's row, where you lie flat until you get up. */
  squashTo: number | null;
  /** Seconds left with left/right swapped (jellyfish) and with ink in your eyes (octopus). */
  reversed: number;
  inked: number;
  /** Race time when they reached the far shore, and their finishing place. */
  finishedAt: number | null;
  place: number | null;
  /** Rivals: where they are heading across the path, and when they look again. */
  aimX: number;
  think: number;
  brake: boolean;
}

/** The race clock runs only while running, so the obstacles carry on where they stopped. */
export interface Race {
  time: number;
  finishers: number;
  /** World y of the far shore (the length chosen for this race). */
  track: number;
}

/** Fresh runner state at (x, y). */
export function simRunner(x: number, y: number, isMe: boolean): SimRunner {
  return {
    isMe,
    dodge: 0.55 + Math.random() * 0.35,
    roundCorrect: 0,
    totalCorrect: 0,
    quizTime: QUIZ_SECONDS,
    turbos: 0,
    jumps: 0,
    turbo: 0,
    jump: 0,
    x,
    y,
    vx: 0,
    hit: null,
    stun: 0,
    stunMax: 1,
    safe: 0,
    knock: 0,
    spitFrom: null,
    squashTo: null,
    reversed: 0,
    inked: 0,
    finishedAt: null,
    place: null,
    aimX: x,
    think: 0,
    brake: false,
  };
}

/** Clears what a hit or a bonus left behind, at the start of a run (you keep your place on the path). */
export function resetRunState(r: SimRunner) {
  r.vx = 0;
  r.hit = null;
  r.stun = r.safe = r.knock = r.reversed = r.inked = r.turbo = r.jump = 0;
  r.spitFrom = null;
  if (r.squashTo !== null) r.y = r.squashTo;
  r.squashTo = null;
}

/** Runners side by side on the start line; a bigger crowd lines up in rows behind it. */
export const PER_ROW = 8;
export const ROW_GAP = 34;

/** Starting order: most right answers first, the quicker one first on a tie. */
export const gridOrder = <T extends SimRunner>(runners: T[]) => runners.slice().sort((a, b) => b.roundCorrect - a.roundCorrect || a.quizTime - b.quizTime);

/**
 * Lines everybody up by the first quiz: the best one in front. A few runners make a staggered
 * file of two lanes; a crowd lines up in rows of 8, best rows in front.
 */
export function lineUp(runners: SimRunner[]) {
  const order = gridOrder(runners);
  const small = order.length <= PER_ROW;
  order.forEach((r, i) => {
    if (small) {
      r.x = PATH_W * (i % 2 ? 0.64 : 0.36);
      r.y = -i * 30;
    } else {
      const row = Math.floor(i / PER_ROW);
      r.x = (PATH_W * ((i % PER_ROW) + 1 + (row % 2) * 0.5)) / (PER_ROW + 1.5);
      r.y = -row * ROW_GAP;
    }
    r.aimX = r.x;
  });
}

/** Adds the bonuses earned in a quiz (every 2 right answers), up to the most you can keep. */
export function giveBonuses(r: SimRunner) {
  const got = bonusesFor(r.roundCorrect);
  r.turbos = Math.min(MAX_BONUS, r.turbos + got.turbo);
  r.jumps = Math.min(MAX_BONUS, r.jumps + got.jump);
  return got;
}

export const metres = (r: { y: number }, track: number) => Math.round(Math.min(track, Math.max(0, r.y)) / UNITS_PER_METRE);

/** Finished runners by place, then everybody else by how far they got. */
export const raceOrder = <T extends { place: number | null; y: number }>(runners: T[]) =>
  runners.slice().sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || b.y - a.y);

/** How much each kind of obstacle worries the rivals when they pick a lane. */
const DANGER: Record<Obstacle["kind"], number> = {
  weed: 0.6,
  sand: 1.6,
  jelly: 2,
  crab: 2.5,
  octopus: 2.5,
  turtle: 3,
  splash: 3,
  fish: 3,
  boulder: 3.5,
};

/** What the player is doing with the controls: sideways speed wanted, and holding back. */
export interface Control {
  wantVx: number;
  brake: boolean;
}

export interface SimEvents<R extends SimRunner> {
  /** Something got r (after its effects are applied). */
  hit?(r: R, kind: HitKind, o: Obstacle, p: ObstaclePos): void;
  /** r reached the far shore (r.place is set). */
  finish?(r: R): void;
  /** r used a bonus. */
  bonus?(r: R, kind: "jump" | "turbo"): void;
}

export type Sim<R extends SimRunner> = ReturnType<typeof makeSim<R>>;

/** The rules of one race over one course. */
export function makeSim<R extends SimRunner>(course: Obstacle[], race: Race, events: SimEvents<R> = {}) {
  /** Obstacles near a stretch of the path (the course is sorted by y). */
  function near(y0: number, y1: number): Obstacle[] {
    const out: Obstacle[] = [];
    for (const o of course) {
      if (o.y > y1 + 60) break;
      if (o.y >= y0 - 60) out.push(o);
    }
    return out;
  }

  /** Uses a jump or a turbo (not while knocked down, nor twice at once). */
  function useBonus(r: R, kind: "jump" | "turbo"): boolean {
    if (r.place !== null || r.stun > 0) return false;
    if (kind === "jump") {
      if (r.jumps <= 0 || r.jump > 0) return false;
      r.jumps--;
      r.jump = JUMP_TIME;
    } else {
      if (r.turbos <= 0 || r.turbo > 0) return false;
      r.turbos--;
      r.turbo = TURBO_TIME;
    }
    events.bonus?.(r, kind);
    return true;
  }

  // ---- Rival brains: look ahead, pick the lane with the least trouble; jump or speed up now and then.
  function rethink(r: R) {
    r.think = 0.12 + (1 - r.dodge) * 0.35 + Math.random() * 0.1;
    if (r.inked > 0) {
      // can't see: runs about at random
      if (Math.random() < 0.5) r.aimX = RUNNER_R + Math.random() * (PATH_W - 2 * RUNNER_R);
      r.brake = false;
      return;
    }
    if (Math.random() > r.dodge * 1.1) return; // a slip: keeps the old plan
    const speed = RUN_SPEED * (r.turbo > 0 ? TURBO_BOOST : 1);
    const ahead = near(r.y, r.y + speed * 1.1 + 80);
    let best = r.x;
    let bestCost = Infinity;
    let nowDanger = 0;
    let soon = 0; // danger right in front, in the next moment
    for (let i = 0; i <= 10; i++) {
      const lane = RUNNER_R + 6 + ((PATH_W - 2 * RUNNER_R - 12) * i) / 10;
      let danger = 0;
      for (const o of ahead) {
        const dy = o.y - r.y;
        if (dy < -20) continue;
        const at = race.time + Math.max(0, dy) / speed + Math.abs(lane - r.x) / SIDE_SPEED / 2;
        if (blocksX(o, obstacleAt(o, at), lane, RUNNER_R + 14)) {
          danger += DANGER[o.kind];
          if (Math.abs(lane - r.x) < PATH_W / 20 && dy < speed * 0.35 && o.kind !== "weed") soon = Math.max(soon, DANGER[o.kind]);
        }
      }
      const cost = danger + (Math.abs(lane - r.x) / PATH_W) * 0.8;
      if (cost < bestCost) {
        bestCost = cost;
        best = lane;
      }
      if (Math.abs(lane - r.x) < PATH_W / 20) nowDanger = Math.max(nowDanger, danger);
    }
    r.aimX = best;
    if (soon >= 2 && Math.random() < r.dodge) useBonus(r, "jump");
    else if (nowDanger === 0 && Math.random() < 0.12) useBonus(r, "turbo");
    // Everything is dangerous: wait a moment for it to pass.
    r.brake = bestCost >= 3 && nowDanger >= 3 && r.jump <= 0 && Math.random() < r.dodge;
  }

  function hitRunner(r: R, o: Obstacle, p: ObstaclePos) {
    const kind: HitKind = HIT_OF[o.kind]!;
    const { stop, back } = HITS[kind];
    r.hit = kind;
    r.stun = r.stunMax = stop;
    r.safe = stop + SAFE;
    r.knock = back;
    r.turbo = 0;
    r.vx = 0;
    switch (kind) {
      case "slap":
        r.vx = p.dir * SIDE_SPEED * 1.1;
        break;
      case "wash":
        r.vx = p.dir * SIDE_SPEED * 0.6;
        break;
      case "eaten":
        // swallowed whole, then spat out a good way back
        r.spitFrom = { x: o.x, y: o.y };
        r.y = o.y - SPIT_BACK;
        break;
      case "sting":
        r.reversed = REVERSED_TIME;
        break;
      case "ink":
        r.inked = INK_TIME;
        r.aimX = Math.random() * PATH_W;
        break;
      case "sink":
        r.x = p.x;
        r.y = o.y;
        break;
      case "squash":
        // the rock rolls over you where you are: you lie flat in its row (drawn just under it)
        r.squashTo = o.y + 0.5;
        break;
    }
    events.hit?.(r, kind, o, p);
  }

  /** Timers that run down whatever the runner does (also for runners moved by the network). */
  function tickTimers(r: SimRunner, dt: number) {
    r.safe = Math.max(0, r.safe - dt);
    r.reversed = Math.max(0, r.reversed - dt);
    r.inked = Math.max(0, r.inked - dt);
    r.turbo = Math.max(0, r.turbo - dt);
    r.jump = Math.max(0, r.jump - dt);
  }

  /**
   * One step of a runner still on the path. `control` is a player's input; without it the
   * rival brain steers. Sets r.place on reaching the far shore.
   */
  function step(r: R, dt: number, control: Control | null) {
    const y0 = r.y;
    tickTimers(r, dt);
    if (r.stun > 0) {
      r.stun -= dt;
      // squashed: pulled into the rock's row, so it rolls right over you and you lie flat under it
      if (r.squashTo !== null) {
        r.y += (r.squashTo - r.y) * (1 - Math.exp(-25 * dt));
        if (r.stun <= 0) {
          r.y = r.squashTo;
          r.squashTo = null;
        }
      }
      if (r.stun <= 0) {
        r.stun = 0;
        r.hit = null;
        r.spitFrom = null;
      }
    }
    let wantVx = 0;
    let brake = false;
    if (control) {
      wantVx = control.wantVx;
      brake = control.brake;
    } else {
      r.think -= dt;
      if (r.think <= 0 && r.stun <= 0) rethink(r);
      wantVx = Math.max(-SIDE_SPEED, Math.min(SIDE_SPEED, (r.aimX - r.x) * 6));
      brake = r.brake;
    }
    // a jellyfish sting swaps left and right
    if (r.reversed > 0) wantVx = -wantVx;
    if (r.stun > 0) r.vx *= Math.exp(-3 * dt);
    else r.vx += (wantVx - r.vx) * (1 - Math.exp(-12 * dt));
    if (r.knock > 0) {
      const back = Math.min(r.knock, 900 * dt);
      r.y = Math.max(-400, r.y - back);
      r.knock -= back;
    }
    let slow = 1;
    const close = near(r.y - 60, r.y + 60);
    if (r.jump <= 0) {
      for (const o of close) {
        const p = obstacleAt(o, race.time);
        const dx = p.x - r.x;
        if (o.kind === "weed") {
          if (Math.hypot(dx, (o.y - r.y) * 0.8) < o.r) slow = Math.min(slow, WEED_SLOW);
        } else if (o.kind === "sand") {
          // quicksand pulls you towards its middle and slows you down on it
          const d = Math.hypot(dx, (o.y - r.y) * 1.3);
          if (d < o.r * 1.6 && r.stun <= 0) r.x += Math.sign(dx) * Math.min(Math.abs(dx), SAND_PULL * (1 - d / (o.r * 1.6)) * dt);
          if (d < o.r) slow = Math.min(slow, SAND_SLOW);
        }
        if (r.safe <= 0 && r.stun <= 0 && hits(o, p, r.x, r.y)) {
          hitRunner(r, o, p);
          break;
        }
      }
    }
    if (r.stun <= 0) r.y += RUN_SPEED * (r.turbo > 0 ? TURBO_BOOST : 1) * slow * (brake ? BRAKE : 1) * dt;
    r.x = Math.max(RUNNER_R + 4, Math.min(PATH_W - RUNNER_R - 4, r.x + r.vx * dt));
    // a turtle with its mouth shut is a rock you have to go round
    if (r.jump <= 0 && !(r.hit === "eaten" && r.stun > 0))
      for (const o of close) {
        if (o.kind !== "turtle") continue;
        const dx = r.x - o.x;
        if (Math.abs(dx) >= o.r * 1.2 || r.y <= o.y - o.r * 0.4 || r.y >= o.y + o.r * 0.6) continue;
        if (y0 <= o.y - o.r * 0.4) {
          r.y = o.y - o.r * 0.4;
          r.x += (dx < 0 ? -1 : 1) * SIDE_SPEED * 0.5 * dt;
        } else r.x = o.x + (dx < 0 ? -1 : 1) * o.r * 1.2;
      }
    if (r.y >= race.track) finish(r);
  }

  /** Over the line: takes the next place. */
  function finish(r: R) {
    r.y = race.track;
    r.finishedAt = race.time;
    r.place = ++race.finishers;
    r.stun = r.turbo = r.jump = r.reversed = r.inked = r.safe = r.knock = 0;
    r.hit = null;
    r.squashTo = null;
    r.spitFrom = null;
    events.finish?.(r);
  }

  return { near, step, useBonus, rethink, tickTimers, finish };
}

/** A rival's time for its last right answer in a quiz: the better ones are quicker. */
export const botQuizTime = (skill: number) => Math.min(QUIZ_SECONDS, QUIZ_SECONDS * (0.55 + Math.random() * 0.45) - skill * 2);

// ---- Live rooms: a runner in a few numbers

/** Hit kinds by number, for the network. */
export const HIT_KINDS: HitKind[] = ["pinch", "squash", "slap", "wash", "eaten", "sting", "ink", "sink"];
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** A runner's state as sent over the network. */
export function packRun(r: SimRunner): RunState {
  return [
    r1(r.x),
    r1(r.y),
    r.hit ? HIT_KINDS.indexOf(r.hit) : -1,
    r2(r.stun),
    r2(r.stunMax),
    r2(r.jump),
    r2(r.turbo),
    (r.safe > 0 ? 1 : 0) | (r.inked > 0 ? 2 : 0) | (r.reversed > 0 ? 4 : 0),
    r.jumps,
    r.turbos,
  ];
}

/**
 * Applies a state from the network to a runner shown here. Its position goes to `to` (the game
 * glides there; the room jumps straight to it). Flags only switch the effects on for a moment.
 */
export function applyRun(r: SimRunner, s: RunState, to: { x: number; y: number }) {
  const hit = HIT_KINDS[s[2]] ?? null;
  if (hit === "eaten" && r.hit !== "eaten") r.spitFrom = { x: s[0], y: s[1] + SPIT_BACK };
  r.hit = hit;
  r.stun = s[3];
  r.stunMax = s[4] || 1;
  r.jump = s[5];
  r.turbo = s[6];
  r.safe = s[7] & 1 ? Math.max(r.safe, 0.2) : 0;
  r.inked = s[7] & 2 ? Math.max(r.inked, 0.2) : 0;
  r.reversed = s[7] & 4 ? Math.max(r.reversed, 0.2) : 0;
  to.x = s[0];
  to.y = s[1];
}
