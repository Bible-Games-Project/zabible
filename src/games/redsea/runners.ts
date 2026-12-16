import { COLORS, rivalNames, simulateBotCorrect } from "../ark/rules";
import { PATH_W } from "./rules";
import { PER_ROW, ROW_GAP, botQuizTime, giveBonuses, gridOrder, lineUp, metres, raceOrder, simRunner, type SimRunner } from "./sim";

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

/** A runner as the game shows it: the rules' state plus name, colours, pictures and run cycle. */
export interface Runner extends SimRunner {
  name: string;
  css: string;
  /** Rivals: 0..1, how well they answer. */
  skill: number;
  sprite: HTMLImageElement;
  /** The same runner without legs: the race draws the legs, running. */
  body: HTMLImageElement;
  /** Arms up, celebrating on the far shore. */
  cheer: HTMLImageElement;
  /** Run cycle (radians, one turn = two steps) and how fast they are really going (smoothed). */
  stride: number;
  pace: number;
  /** Live rooms, other people's runners: where the room last saw them (they glide there). */
  tx?: number;
  ty?: number;
}

/** A runner of colour `colorIndex` with the rules' state `sim` (where it stands, its bonuses…). */
export function dressRunner(name: string, colorIndex: number, skill: number, sim: SimRunner): Runner {
  const [color, css] = COLORS[colorIndex % COLORS.length];
  return Object.assign(sim, {
    name,
    css,
    skill,
    sprite: redseaSprite(`runner-${color}`),
    body: redseaSprite(`runner-body-${color}`),
    cheer: redseaSprite(`runner-cheer-${color}`),
    stride: Math.random() * Math.PI * 2,
    pace: 0,
  });
}

function makeRunner(name: string, colorIndex: number, isMe: boolean, skill: number, lane: number, lanes: number): Runner {
  const row = Math.floor(lane / PER_ROW);
  const across = Math.min(PER_ROW, lanes);
  // odd rows sit in the gaps of the row in front, like a crowd at the start of a race
  const x = (PATH_W * ((lane % PER_ROW) + 1 + (row % 2) * 0.5)) / (across + 1);
  return dressRunner(name, colorIndex, skill, simRunner(x, -row * ROW_GAP, isMe));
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
export const simulateQuizTime = (r: Runner) => botQuizTime(r.skill);

export { giveBonuses, gridOrder, lineUp, metres, raceOrder };
