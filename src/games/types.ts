import type { QuestionSet } from "../data/types";
import type { LiveGame, LiveOptions } from "../net/protocol";

export interface GameResult {
  score: number;
  answered: number;
  correct: number;
  /** Big line under the title, e.g. "¡Has ganado!". */
  headline?: string;
  /** Final scoreboard when the game has rivals. */
  ranking?: { name: string; score: number; color: string; isMe: boolean; img?: string }[];
  /** Extra stat lines for the results screen, e.g. ["Animales", "12"]. */
  stats: [string, string][];
  /** Images shown on the results screen (e.g. collected animals). isNew marks first-time finds. */
  gallery?: { src: string; label: string; tone?: string; isNew?: boolean }[];
}

export interface GameContext {
  set: QuestionSet;
  /** How many computer rivals a solo game has (chosen in the game picker). */
  rivals: number;
  finish: (result: GameResult) => void;
  quit: () => void;
}

/**
 * A minigame. Every game gets the same question set and decides what a right answer is
 * worth. To add a game: create a folder under src/games and register it in registry.ts.
 */
export interface GameDef {
  id: string;
  title: string;
  tagline: string;
  cover: string;
  /** Card background color in the game picker. */
  color: string;
  ready: boolean;
  /** A party game: plays in rooms only, without a question set (opened from Home, not from a set). */
  party?: boolean;
  /** Can be played in a live room (host + join code): which room game, and the card's choices for it. */
  live?: LiveGame;
  liveOptions?: () => LiveOptions;
  /** Extra settings shown on the game's card in the picker (saved for next time). */
  options?: () => HTMLElement;
  /** Party games: how it's played (steps), and who it needs. */
  how?: () => string[];
  needs?: () => string;
  /** Mounts the game into root. Returns a cleanup function. */
  start?: (root: HTMLElement, ctx: GameContext) => () => void;
}
