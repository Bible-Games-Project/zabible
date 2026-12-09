/**
 * Messages between the game and the room server (server/). Shared by both sides, so
 * keep it free of DOM and Worker APIs. Everything travels as JSON over one WebSocket.
 */

import type { QuestionSet } from "../data/types";

export type Phase = "lobby" | "intro" | "quiz" | "speeds" | "sail" | "standings" | "end";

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
}

export interface RoomState {
  t: "state";
  phase: Phase;
  round: number;
  rounds: number;
  /** Milliseconds left in this phase when the message was sent. */
  left: number;
  players: PlayerInfo[];
}

/** [spot id, animal id, x, y] */
export type SpotTuple = [number, string, number, number];
/** [spot id, player id, points earned] */
export type PickTuple = [number, string, number];
/** [player id, x, y, angle] */
export type BoatTuple = [string, number, number, number];

export type ServerMsg =
  | {
      t: "welcome";
      role: "host" | "player";
      code: string;
      /** Players only. */
      id?: string;
      token?: string;
      set: QuestionSet;
    }
  | RoomState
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
  | { t: "leave" }
  // host
  | { t: "start" }
  | { t: "kick"; id: string }
  | { t: "bot" }
  | { t: "again" }
  | { t: "close" };
