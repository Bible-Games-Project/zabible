import { arkSprite } from "./animals";
import { BOT_NAMES, COLORS, simulateBotCorrect } from "./rules";

export { speedFactor, speedLevel } from "./rules";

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

export function makePlayer(name: string, colorIndex: number, isMe: boolean, skill = 1): Player {
  const [color, css] = COLORS[colorIndex % COLORS.length];
  return { name, color, css, isMe, skill, sprite: arkSprite(color), score: 0, animals: 0, counts: {}, roundCorrect: 0, totalCorrect: 0 };
}

export function createPlayers(meName: string, rivals: number): Player[] {
  const names = BOT_NAMES.slice().sort(() => Math.random() - 0.5);
  const players = [makePlayer(meName, 0, true)];
  for (let i = 0; i < rivals; i++) players.push(makePlayer(names[i], i + 1, false, 0.3 + Math.random() * 0.4));
  return players;
}

/** Simulates how many questions a rival got right in a quiz phase. */
export const simulateRivalCorrect = (p: Player) => simulateBotCorrect(p.skill);

export const ranked = <P extends { score: number }>(players: P[]) => players.slice().sort((a, b) => b.score - a.score);
