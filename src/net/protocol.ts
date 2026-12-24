/**
 * Messages between the game and the room server (server/). Shared by both sides, so
 * keep it free of DOM and Worker APIs. Everything travels as JSON over one WebSocket.
 */

import type { QuestionSet } from "../data/types";
import type { Drawing } from "../games/draw/rules";

/** The games a room can play. */
export type LiveGame = "ark" | "redsea" | "solomon" | "draw" | "intruder" | "bluff" | "likely" | "emoji" | "donkey" | "scroll";
export const LIVE_GAMES: LiveGame[] = ["ark", "redsea", "solomon", "draw", "intruder", "bluff", "likely", "emoji", "donkey", "scroll"];
/** Party games: no question set, they play with the content in their options. */
export const PARTY_LIVE: LiveGame[] = ["draw", "intruder", "bluff", "likely", "emoji", "donkey", "scroll"];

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
  | "guess"
  // party games: writing a clue or a made-up ending, voting, telling a story with emojis, a story on show
  | "clue"
  | "write"
  | "vote"
  | "compose"
  | "show"
  // Balaam's Donkey: somebody picks a question, the donkey answers; The Broken Scroll: putting the scroll in order
  | "turn"
  | "reply"
  | "build";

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
  /** The Intruder: Bible characters (in the host's language). */
  words?: string[];
  /** The Intruder, for the bots (test mode): clues per character ("a, b, c", same order as words) and vague words for an intruder bot. */
  hints?: string[];
  vague?: string[];
  /** Truth or Tale: [beginning, true ending, reference]. Never sent to the phones (the room sends each beginning when it is played). */
  facts?: [string, string, string][];
  /** Most Likely To: the questions. */
  prompts?: string[];
  /** Balaam's Donkey: the characters' names and the questions (same order as donkeyData.ts). */
  people?: string[];
  asks?: string[];
  /** The Broken Scroll: [title, reference, the 6 events in order]. Never sent to the phones. */
  stories?: string[][];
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
  // Draw the Word and the party games
  /** Finished drawing (while drawing), or chose a scene (while guessing); wrote, voted… in the party games. */
  done?: boolean;
}

/**
 * The party games' round on screen (The Intruder, Truth or Tale, Most Likely To, Bible Emojis).
 * Each phase fills in what it needs; ids are player ids.
 */
export interface PartyState {
  /** Seconds the current phase lasts (for the time bars). */
  seconds?: number;
  /** Texts the host hid (player ids for clues, answer indexes for Truth or Tale). */
  hidden?: string[];
  /** The Intruder: [player id, clue] (while voting and after). */
  clues?: [string, string][];
  /** The Intruder and Most Likely To, once revealed: [voter, voted]. */
  votes?: [string, string][];
  /** The Intruder, once revealed: the intruders, the ones caught, the character, the intruders' guesses [id, word]. */
  intr?: string[];
  caught?: string[];
  word?: number;
  wg?: [string, number][];
  /** Truth or Tale: the beginning and its reference. */
  q?: [string, string];
  /** Truth or Tale: the answers to choose from; once revealed, the true one, who wrote each, and the picks [id, answer]. */
  opts?: string[];
  truth?: number;
  authors?: string[][];
  picks?: [string, number][];
  /** Most Likely To: the question (index into opts.prompts). */
  p?: number;
  /** Bible Emojis: story k (0-based) of `of`, its author, its emojis (indexes into EMOJIS), the scenes offered and, once revealed, the right one. */
  k?: number;
  of?: number;
  author?: string;
  seq?: number[];
  o?: number[];
  right?: number;
  /** Balaam's Donkey: the questions asked and the donkey's answers [question, answer], who is asking, the questions they choose from, who has guessed. */
  dq?: [number, number][];
  asker?: string;
  offer?: number[];
  gs?: string[];
  /** Balaam's Donkey, once revealed (the character is in `word`): [player, character guessed, questions asked when they guessed]. */
  dg?: [string, number, number][];
  /** The Broken Scroll: every team's scroll. */
  sc?: ScrollTeam[];
}

/** The Broken Scroll: one team's scroll on screen. Pieces are numbered per team (0-5, not their place). */
export interface ScrollTeam {
  /** The tribe (index into t.party.scrollTribes), the story's title and reference, the members. */
  t: number;
  title: string;
  ref: string;
  m: string[];
  /** The slots, top to bottom: [piece, its text], or null when empty. */
  sl: ([number, string] | null)[];
  /** Wrong checks, seconds it took (0 = not finished), finishing place, pieces in place at the last check (-1 = none since), ms it can't check yet. */
  c: number;
  d: number;
  pl: number;
  ok: number;
  lk: number;
  /** Once revealed: the events in the right order, and the points each member won. */
  ans?: string[];
  pts?: number;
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
  pt?: PartyState;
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
  /** Lobby fun, to hosts: somebody's character jumps or reacts. */
  | { t: "fx"; id: string; k: "jump" | "react"; e?: number }
  /** Lobby fun, to everybody: the shared tap bar (full: it just filled up). */
  | { t: "meter"; v: number; of: number; full?: boolean }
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
  /**
   * Party games, to one phone. The Intruder: your character (w; -1 = you are the intruder), later the
   * characters to guess from (o). Truth or Tale: the answers you wrote (own). Bible Emojis: the scene
   * to tell (s) and your story so far (e, after a reconnection). The Broken Scroll: your pieces (own) and their texts (tx).
   */
  | { t: "secret"; n: number; w?: number; o?: number[]; own?: number[]; s?: number; e?: number[]; tx?: string[] }
  /** Truth or Tale: what you wrote is the true ending: write something else. */
  | { t: "nope"; n: number }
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
  /** Party games: a clue (The Intruder) or a made-up ending (Truth or Tale) in round n. */
  | { t: "txt"; n: number; text: string }
  /** Bible Emojis: my story (indexes into EMOJIS), and whether I'm finished. */
  | { t: "emo"; n: number; e: number[]; done: boolean }
  /** Party games: a choice (an answer, a character, a scene), seconds after it appeared. */
  | { t: "pick"; n: number; a: number; at?: number }
  /** Balaam's Donkey: the character I think it is. */
  | { t: "guess"; n: number; w: number }
  /** The Broken Scroll: put piece k in slot s (-1: take it out), or check the scroll. */
  | { t: "place"; n: number; k: number; s: number }
  | { t: "check"; n: number }
  /** Party games: the player I vote for. */
  | { t: "vote"; n: number; id: string }
  /** Lobby fun: my character jumps, a reaction (index into LOBBY_REACTIONS), or n taps for the shared bar. */
  | { t: "fx"; k: "jump" | "react" | "tap"; e?: number; n?: number }
  | { t: "leave" }
  // host
  | { t: "start" }
  | { t: "kick"; id: string }
  | { t: "bot" }
  | { t: "again" }
  /** Draw the Word: cancel somebody's drawing (letters, numbers…), or go on without waiting. */
  | { t: "dvoid"; id: string; on: boolean }
  | { t: "next" }
  /** Party games: hide something a player wrote (a clue by player id, an answer by index), or show it again. */
  | { t: "hide"; id: string; on: boolean }
  | { t: "close" };

/** Lobby reactions the phones can send (the same everywhere: not translated). */
export const LOBBY_REACTIONS = ["👋", "😂", "😍", "🙏", "🔥", "🎉"];

/** Taps the whole room needs to fill the lobby bar. */
export const lobbyTapsGoal = (people: number) => Math.max(40, 25 * people);
