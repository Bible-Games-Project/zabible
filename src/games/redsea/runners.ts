import { BOT_NAMES, COLORS, simulateBotCorrect } from "../ark/rules";
import { PATH_W, TRACK, TRACK_METRES } from "./rules";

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
  roundCorrect: number;
  totalCorrect: number;
  /** Where they are: kept between rounds, so the race goes on where it stopped. */
  x: number;
  y: number;
  vx: number;
  /** Seconds left being dizzy after a hit, and of the safe time after it. */
  dizzy: number;
  safe: number;
  /** Distance still to be pushed back by the last hit. */
  knock: number;
  /** Race time when they reached the far shore, and their finishing place. */
  finishedAt: number | null;
  place: number | null;
  /** Rivals: where they are heading across the path, and when they look again. */
  aimX: number;
  think: number;
  brake: boolean;
}

function makeRunner(name: string, colorIndex: number, isMe: boolean, skill: number, lane: number, lanes: number): Runner {
  const [color, css] = COLORS[colorIndex % COLORS.length];
  const x = (PATH_W * (lane + 1)) / (lanes + 1);
  return {
    name,
    css,
    isMe,
    skill,
    dodge: 0.55 + Math.random() * 0.35,
    sprite: redseaSprite(`runner-${color}`),
    roundCorrect: 0,
    totalCorrect: 0,
    x,
    y: 0,
    vx: 0,
    dizzy: 0,
    safe: 0,
    knock: 0,
    finishedAt: null,
    place: null,
    aimX: x,
    think: 0,
    brake: false,
  };
}

export function createRunners(meName: string, rivals: number): Runner[] {
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const lanes = rivals + 1;
  // You start in the middle lane; the rivals around you.
  const order = Array.from({ length: lanes }, (_, i) => i).sort((a, b) => Math.abs(a - (lanes - 1) / 2) - Math.abs(b - (lanes - 1) / 2));
  const out = [makeRunner(meName, 0, true, 1, order[0], lanes)];
  for (let i = 0; i < rivals; i++) out.push(makeRunner(names[i], i + 1, false, 0.3 + Math.random() * 0.4, order[i + 1], lanes));
  return out;
}

export const simulateRunnerCorrect = (r: Runner) => simulateBotCorrect(r.skill);

export const metres = (r: Runner) => Math.round((Math.min(TRACK, Math.max(0, r.y)) / TRACK) * TRACK_METRES);

/** Finished runners by place, then everybody else by how far they got. */
export const raceOrder = (runners: Runner[]) =>
  runners.slice().sort((a, b) => (a.place ?? Infinity) - (b.place ?? Infinity) || b.y - a.y);
