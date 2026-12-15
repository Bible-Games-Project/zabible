import { COLORS, rivalNames, simulateBotCorrect } from "../ark/rules";
import { MAX_BONUS, PATH_W, QUIZ_SECONDS, UNITS_PER_METRE, bonusesFor, type HitKind } from "./rules";

const base = import.meta.env.BASE_URL;
export const redseaImg = (name: string) => `${base}img/redsea/${name}.webp`;
export const MOSES_IMG = `${base}img/moses.webp`;

const images: Record<string, HTMLImageElement> = {};
/** Shared, cached image from public/img/redsea. */
export function redseaSprite(name: string): HTMLImageElement {
  if (!images[name]) {
    images[name] = new Image();
    images[name].src = redseaImg(name);
  }
  return images[name];
}

export interface Runner {
  name: string;
  css: string;
  isMe: boolean;
  /** Rivals: 0..1, how well they answer, and how well they dodge. */
  skill: number;
  dodge: number;
  sprite: HTMLImageElement;
  /** The same runner without legs: the race draws the legs, running. */
  body: HTMLImageElement;
  /** Arms up, celebrating on the far shore. */
  cheer: HTMLImageElement;
  /** Run cycle (radians, one turn = two steps) and how fast they are really going (smoothed). */
  stride: number;
  pace: number;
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
  /** Squashed by a boulder: where you reappear, just past it (you fade out, then in there). */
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

/** Runners side by side on the start line; a bigger crowd lines up in rows behind it. */
const PER_ROW = 8;
const ROW_GAP = 34;

function makeRunner(name: string, colorIndex: number, isMe: boolean, skill: number, lane: number, lanes: number): Runner {
  const [color, css] = COLORS[colorIndex % COLORS.length];
  const row = Math.floor(lane / PER_ROW);
  const across = Math.min(PER_ROW, lanes);
  // odd rows sit in the gaps of the row in front, like a crowd at the start of a race
  const x = (PATH_W * ((lane % PER_ROW) + 1 + (row % 2) * 0.5)) / (across + 1);
  return {
    name,
    css,
    isMe,
    skill,
    dodge: 0.55 + Math.random() * 0.35,
    sprite: redseaSprite(`runner-${color}`),
    body: redseaSprite(`runner-body-${color}`),
    cheer: redseaSprite(`runner-cheer-${color}`),
    stride: Math.random() * Math.PI * 2,
    pace: 0,
    roundCorrect: 0,
    totalCorrect: 0,
    quizTime: QUIZ_SECONDS,
    turbos: 0,
    jumps: 0,
    turbo: 0,
    jump: 0,
    x,
    y: -row * ROW_GAP,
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

export function createRunners(meName: string, rivals: number): Runner[] {
  const names = rivalNames(rivals);
  const lanes = rivals + 1;
  // You start in the middle of the front row; the rivals around and behind you.
  const across = Math.min(PER_ROW, lanes);
  const order = Array.from({ length: lanes }, (_, i) => i).sort(
    (a, b) => Math.floor(a / PER_ROW) - Math.floor(b / PER_ROW) || Math.abs((a % PER_ROW) - (across - 1) / 2) - Math.abs((b % PER_ROW) - (across - 1) / 2),
  );
  const out = [makeRunner(meName, 0, true, 1, order[0], lanes)];
  for (let i = 0; i < rivals; i++) out.push(makeRunner(names[i], i + 1, false, 0.3 + Math.random() * 0.4, order[i + 1], lanes));
  return out;
}

export const simulateRunnerCorrect = (r: Runner) => simulateBotCorrect(r.skill);
/** A rival's time for its last right answer: the better ones are quicker. */
export const simulateQuizTime = (r: Runner) => Math.min(QUIZ_SECONDS, QUIZ_SECONDS * (0.55 + Math.random() * 0.45) - r.skill * 2);

/** Starting order: most right answers first, the quicker one first on a tie. */
export const gridOrder = (runners: Runner[]) => runners.slice().sort((a, b) => b.roundCorrect - a.roundCorrect || a.quizTime - b.quizTime);

/**
 * Lines everybody up by the first quiz: the best one in front. A few runners make a staggered
 * file of two lanes; a crowd lines up in rows of 8, best rows in front.
 */
export function lineUp(runners: Runner[]) {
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
export function giveBonuses(r: Runner) {
  const got = bonusesFor(r.roundCorrect);
  r.turbos = Math.min(MAX_BONUS, r.turbos + got.turbo);
  r.jumps = Math.min(MAX_BONUS, r.jumps + got.jump);
  return got;
}

export const metres = (r: Runner, track: number) => Math.round(Math.min(track, Math.max(0, r.y)) / UNITS_PER_METRE);

/** Finished runners by place, then everybody else by how far they got. */
export const raceOrder = (runners: Runner[]) => runners.slice().sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || b.y - a.y);
