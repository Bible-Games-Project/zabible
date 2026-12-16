/**
 * Messages between the game and the room server (server/). Shared by both sides, so
 * keep it free of DOM and Worker APIs. Everything travels as JSON over one WebSocket.
 */

import type { QuestionSet } from "../data/types";
import type { Drawing } from "../games/draw/rules";

/** The games a room can play. */
export type LiveGame = "ark" | "redsea" | "solomon" | "draw";
export const LIVE_GAMES: LiveGame[] = ["ark", "redsea", "solomon", "draw"];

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
  | "run"
  // Draw the Word: drawing, choosing which scene a drawing is (then reveal, board)
  | "draw"
  | "guess";

/** The choices made on the game card when the room was created. */
export interface LiveOptions {
  /** Solomon: how many questions (0 = all) and seconds for each. */
  questions?: number;
  seconds?: number;
  /** Red Sea: length in world units, and whether it ends with the first one over. */
  track?: number;
  endOnFirst?: boolean;
  /** Draw the Word: rounds, seconds to draw (in `seconds`), and the scenes ([text, reference]) in the host's language. */
  rounds?: number;
  scenes?: [string, string][];
  /** Test mode (preview only): games without bots allow them, so one person can try them alone. */
  test?: boolean;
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
  // Draw the Word
  /** Finished drawing (while drawing), or chose a scene (while guessing). */
  done?: boolean;
}

/** Draw the Word: one drawing of the round, once it is shown. Scenes are indexes into opts.scenes. */
export interface DrawItem {
  /** The artist, and who had to guess it ("" nobody). */
  a: string;
  g: string;
  /** The scene drawn, and the one the guesser chose (-1 none). */
  s: number;
  pick: number;
  /** Points the artist and the guesser won with it. */
  ap: number;
  gp: number;
  /** The host cancelled it (letters, numbers…): no points for the artist. */
  v?: boolean;
  /** Nothing was drawn. */
  empty?: boolean;
}

/** Draw the Word: the round on screen. */
export interface DrawRound {
  n: number;
  total: number;
  /** Seconds to draw. */
  seconds: number;
  /** After guessing: every drawing of the round. */
  items?: DrawItem[];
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
  dr?: DrawRound;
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
  /** Draw the Word: your scene to draw in round n (and your drawing so far, after a reconnection). */
  | { t: "dprompt"; n: number; s: number; d?: Drawing }
  /** Draw the Word: a drawing to guess, and the scenes to choose from (pick: what you chose, after a reconnection). */
  | { t: "dguess"; n: number; d: Drawing; o: number[]; pick?: number }
  /** Draw the Word, to hosts: every drawing of the round, by artist. */
  | { t: "dshow"; n: number; d: [string, Drawing][] }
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
  /** Draw the Word: my drawing in round n (sent as it grows), and whether I'm finished. */
  | { t: "drw"; n: number; d: Drawing; done: boolean }
  /** Draw the Word: the scene I think the drawing is (index into the options), seconds after it appeared. */
  | { t: "dpick"; n: number; a: number; at: number }
  | { t: "leave" }
  // host
  | { t: "start" }
  | { t: "kick"; id: string }
  | { t: "bot" }
  | { t: "again" }
  /** Draw the Word: cancel somebody's drawing (letters, numbers…), or go on without waiting. */
  | { t: "dvoid"; id: string; on: boolean }
  | { t: "next" }
  | { t: "close" };
