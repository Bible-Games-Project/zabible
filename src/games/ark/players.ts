import { arkTopImg } from "./animals";

export interface Player {
  name: string;
  /** Roof color: picks the ark sprite and the UI accent. */
  color: string;
  css: string;
  isMe: boolean;
  /** Rivals only: 0..1, how well they "answer". */
  skill: number;
  sprite: HTMLImageElement;
  score: number;
  animals: number;
  counts: Record<string, number>;
  /** Right answers in the current round: sets the ark speed. */
  roundCorrect: number;
  totalCorrect: number;
}

const COLORS: [string, string][] = [
  ["red", "#ef4d5a"],
  ["blue", "#3d8bff"],
  ["green", "#2fb760"],
  ["purple", "#9b59f6"],
  ["yellow", "#f0b400"],
];

const RIVAL_NAMES = ["Rut", "Samuel", "Ester", "Tobías", "Miriam", "Gedeón", "Débora", "Jonás", "Lidia", "Bernabé"];

function makePlayer(name: string, [color, css]: [string, string], isMe: boolean, skill: number): Player {
  const sprite = new Image();
  sprite.src = arkTopImg(color);
  return { name, color, css, isMe, skill, sprite, score: 0, animals: 0, counts: {}, roundCorrect: 0, totalCorrect: 0 };
}

export function createPlayers(meName: string, rivals: number): Player[] {
  const names = RIVAL_NAMES.slice().sort(() => Math.random() - 0.5);
  const players = [makePlayer(meName, COLORS[0], true, 1)];
  for (let i = 0; i < rivals; i++) players.push(makePlayer(names[i], COLORS[i + 1], false, 0.3 + Math.random() * 0.4));
  return players;
}

/** Simulates how many questions a rival got right in a quiz phase. */
export function simulateRivalCorrect(p: Player): number {
  const guess = p.skill * 9 + (Math.random() * 4 - 2);
  return Math.max(0, Math.min(10, Math.round(guess)));
}

/** Speed level 0..5 shown as lightning bolts. */
export const speedLevel = (correct: number) => Math.min(5, Math.ceil(Math.min(correct, 10) / 2));

/** Ark speed as a fraction of the arena's short side per second. */
export const speedFactor = (correct: number) => 0.1 + 0.045 * Math.min(correct, 10);

export const ranked = (players: Player[]) => players.slice().sort((a, b) => b.score - a.score);
