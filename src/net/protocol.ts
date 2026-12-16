/**
 * Messages between the game and the room server (server/). Shared by both sides, so
 * keep it free of DOM and Worker APIs. Everything travels as JSON over one WebSocket.
 */

import type { QuestionSet } from "../data/types";

/** The games a room can play. */
export type LiveGame = "ark" | "redsea" | "solomon";
export const LIVE_GAMES: LiveGame[] = ["ark", "redsea", "solomon"];

export type Phase =
  | "lobby"
  | "intro"
  | "quiz"
  | "standings"
  | "end"
  // Ark
  | "speeds"
  | "sail"
  // Solomon: the question alone, answering, who chose what, the scoreboard
  | "read"
  | "ask"
  | "reveal"
  | "board"
  // Red Sea: starting order after the first quiz, bonuses after the others, running
  | "grid"
  | "bonus"
  | "run";

/** The choices made on the game card when the room was created. */
export interface LiveOptions {
  /** Solomon: how many questions (0 = all) and seconds for each. */
  questions?: number;
  seconds?: number;
  /** Red Sea: length in world units, and whether it ends with the first one over. */
  track?: number;
  endOnFirst?: boolean;
}

/** The server keeps the quiz open a little longer so the last answers arrive in time. */
export const QUIZ_GRACE_MS = 800;
/** 3-2-1 before the arks can move, included in the sail phase. */
export const SAIL_COUNTDOWN_MS = 3000;

export interface PlayerInfo {
  id: string;
  name: string;
  /** Index into COLORS. */
  color: number;
  score: number;
  animals: number;
  /** Right answers in the current round. */
  correct: number;
  totalCorrect: number;
  /** Connected right now. */
  on: boolean;
  bot: boolean;
  /** Animals collected, only sent when the game is over. */
  counts?: Record<string, number>;
  // Solomon
  /** Answered the question on screen (while answering), then which option (original index, -1 none). */
  ans?: boolean;
  pick?: number;
  /** Points won with the last question, right answers in a row, best run of them, seconds spent on right answers. */
  gained?: number;
  streak?: number;
  best?: number;
  time?: number;
  // Red Sea
  /** How far up the path (world units), finishing place (0 = still running), bonuses kept. */
  y?: number;
  place?: number;
  jumps?: number;
  turbos?: number;
  /** Seconds to the last right answer of the first quiz (starting order). */
  qt?: number;
}

/** Solomon: the question on screen. */
export interface SolomonQ {
  /** Question number (1..total), and which question of the set. */
  n: number;
  total: number;
  qi: number;
  /** The options in the order shown (original indexes). */
  order: number[];
  seconds: number;
  /** After answering: the right option (original index) and how many chose each one (in original order). */
  correct?: number;
  votes?: number[];
}

export interface RoomState {
  t: "state";
  phase: Phase;
  round: number;
  rounds: number;
  /** Milliseconds left in this phase when the message was sent. */
  left: number;
  players: PlayerInfo[];
  game: LiveGame;
  sol?: SolomonQ;
  /** Red Sea: the length of the race and how it ends. */
  rs?: { track: number; endOnFirst: boolean };
}

/** [spot id, animal id, x, y] */
export type SpotTuple = [number, string, number, number];
/** [spot id, player id, points earned] */
export type PickTuple = [number, string, number];
/** [player id, x, y, angle] */
export type BoatTuple = [string, number, number, number];
/**
 * Red Sea runner: [x, y, hit (index in HIT_KINDS, -1 none), stun left, stun length, jump left, turbo left,
 * flags (1 safe, 2 inked, 4 reversed), jumps kept, turbos kept]. Sent by a player about its own runner.
 */
export type RunState = [number, number, number, number, number, number, number, number, number, number];
/** The same with the player id first and the place last (0 = still running). Sent by the room. */
export type RunnerTuple = [string, ...RunState, number];

export type ServerMsg =
  | {
      t: "welcome";
      role: "host" | "player";
      code: string;
      /** Players only. */
      id?: string;
      token?: string;
      set: QuestionSet;
      /** Missing from older rooms: the Ark. */
      game?: LiveGame;
      opts?: LiveOptions;
    }
  | RoomState
  /** Solomon: how many have answered the question on screen. */
  | { t: "answered"; n: number }
  /** Red Sea: a run starts (also sent to whoever connects during it). */
  | {
      t: "race";
      seed: number;
      track: number;
      /** Race clock (seconds) when this run starts; ms until it starts; ms the run lasts. */
      rt: number;
      startIn: number;
      left: number;
      runners: RunnerTuple[];
    }
  /** Red Sea: ~10 times per second while running. */
  | { t: "rtick"; r: RunnerTuple[] }
  /** Live quiz progress, sent to hosts. */
  | { t: "prog"; id: string; c: number }
  /** Sail phase setup (also sent to whoever connects during it). */
  | {
      t: "sail";
      w: number;
      h: number;
      /** Ms until the arks can move (may be 0). */
      startIn: number;
      left: number;
      spots: SpotTuple[];
      boats: BoatTuple[];
      /** [player id, speed in world units per second] */
      speeds: [string, number][];
    }
  /** ~10 times per second while sailing. p = pickups [spot id, player id, points earned]. */
  | { t: "tick"; b: BoatTuple[]; p: PickTuple[]; s: SpotTuple[] }
  | { t: "error"; code: "notfound" | "full" | "badkey" | "badname" }
  | { t: "kicked" }
  | { t: "closed" };

export type ClientMsg =
  // players
  | { t: "quiz"; c: number; a: number }
  | { t: "pos"; x: number; y: number; r: number }
  /** Solomon: answer to question n (original option index), seconds after the answers appeared. */
  | { t: "ans"; n: number; a: number; at: number }
  /** Red Sea: my runner. */
  | { t: "run"; s: RunState }
  | { t: "leave" }
  // host
  | { t: "start" }
  | { t: "kick"; id: string }
  | { t: "bot" }
  | { t: "again" }
  | { t: "close" };
