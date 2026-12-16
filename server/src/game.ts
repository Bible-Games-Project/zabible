import type { QuestionSet } from "../../src/data/types";
import type { ClientMsg, LiveOptions, Phase, PlayerInfo, RoomState, ServerMsg } from "../../src/net/protocol";

/** Somebody in a room (a person on a phone, or a bot). Each game adds its own fields. */
export interface Player {
  id: string;
  name: string;
  color: number;
  token: string;
  ws: WebSocket | null;
  bot: boolean;
  /** Bots: 0..1, how well they play. */
  skill: number;
  score: number;
  /** Right answers in the current quiz, and in the whole game. */
  correct: number;
  totalCorrect: number;
  goneTimer?: ReturnType<typeof setTimeout>;
}

/** What a room offers to the game it plays. */
export interface RoomApi {
  readonly set: QuestionSet;
  readonly opts: LiveOptions;
  readonly phase: Phase;
  round: number;
  players(): Player[];
  /** Moves to a phase; after `ms` (0 = never) the game's advance() is called. Sends the state. */
  setPhase(phase: Phase, ms: number): void;
  /** Ms left in the current phase. */
  left(): number;
  broadcast(msg: ServerMsg): void;
  toHosts(msg: ServerMsg): void;
  send(ws: WebSocket, msg: ServerMsg): void;
  broadcastState(): void;
}

/** The rules of one game in a room: the room handles people coming and going, the game everything else. */
export interface GameLogic {
  /** Rounds shown as "round x of y" (0 when the game has no fixed rounds). */
  rounds(): number;
  /** A new player (in the lobby, or joining late). */
  added(p: Player): void;
  /** The host pressed start. */
  start(): void;
  /** The phase's time ran out. */
  advance(): void;
  playerMsg(p: Player, msg: ClientMsg): void;
  /** Somebody (re)connected (a player, or a host when p is missing): send what the current phase needs beyond the state (the sea, the race…). */
  connected(ws: WebSocket, p?: Player): void;
  /** Host messages the room doesn't handle itself. */
  hostMsg?(msg: ClientMsg): void;
  /** People needed to start (default 1). */
  readonly minPlayers?: number;
  /** The game has no bots (the host can't add them). */
  readonly noBots?: boolean;
  /** This game's fields for a player in the state. */
  info(p: Player, over: boolean): Partial<PlayerInfo>;
  /** This game's fields in the state. */
  state(): Partial<RoomState>;
  /** Back to the lobby: scores to zero. */
  reset(): void;
  /** Stop timers and loops (the room closes or goes back to the lobby). */
  stop(): void;
}

export const stopTimer = (t: ReturnType<typeof setTimeout> | undefined) => t !== undefined && clearTimeout(t);
export const stopLoop = (t: ReturnType<typeof setInterval> | undefined) => t !== undefined && clearInterval(t);
