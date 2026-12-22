import type { PartyState, PlayerInfo, RoomState } from "../../src/net/protocol";
import type { GameLogic, Player, RoomApi } from "./game";

export const INTRO_MS = 4000;
export const NEXT_INTRO_MS = 2500;
export const BOARD_MS = 5500;
/** Everybody is finished: the phase ends after this little pause. */
export const ALL_IN_MS = 600;
/** The phones' time bars run out a little before the room moves on, so late answers still arrive. */
export const GRACE_MS = 800;

export function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export const pickOne = <T>(items: T[]): T => items[Math.floor(Math.random() * items.length)];

/** Fields every party game keeps for a player. */
export interface PartyFields {
  /** Plays this round (was there when it started). */
  inRound: boolean;
  /** Finished the current step (wrote, voted, picked…). */
  done: boolean;
  /** Points won this round (for the scoreboard). */
  gained: number;
}

/**
 * What the party games share: rounds with an intro, a scoreboard between rounds, the podium at the
 * end, "everybody is finished" ending a phase early, texts the host hides. Each game adds its phases.
 */
export abstract class PartyGame<F extends PartyFields> implements GameLogic {
  protected total = 1;
  /** Texts the host hid (see PartyState.hidden). */
  protected hidden = new Set<string>();
  protected phaseStart = 0;

  constructor(protected room: RoomApi) {}

  /** People needed to start; no bots, except in test mode (one person tries it with bots). */
  protected abstract readonly people: number;
  get minPlayers() {
    return this.room.opts.test ? 1 : this.people;
  }
  get noBots() {
    return !this.room.opts.test;
  }

  protected list = () => this.room.players() as (Player & F)[];
  /** Here now: connected, or a bot. */
  protected present = () => this.list().filter((p) => p.ws || p.bot);
  protected playing = () => this.list().filter((p) => p.inRound);

  /** The game's own fields for a new player (or a new round). */
  protected abstract fresh(): Omit<F, keyof PartyFields>;
  /** How many rounds this game has, from its options. */
  protected abstract countRounds(): number;
  /** The first phase of a round (after the intro). */
  protected abstract beginRound(): void;
  /** The phase's time ran out (phases other than intro and board). */
  protected abstract next(): void;
  protected abstract partyState(): PartyState;
  abstract playerMsg(p: Player, msg: import("../../src/net/protocol").ClientMsg): void;
  abstract connected(ws: WebSocket, p?: Player): void;

  rounds() {
    return this.total;
  }

  added(player: Player) {
    Object.assign(player, { inRound: false, done: false, gained: 0, ...this.fresh() });
  }

  info(player: Player): Partial<PlayerInfo> {
    const p = player as Player & F;
    return { done: this.stepOpen() && p.inRound ? p.done : undefined, gained: p.gained };
  }

  /** Phases in which players have something to finish (the `done` ticks). */
  protected stepOpen() {
    return false;
  }

  state(): Partial<RoomState> {
    if (this.room.phase === "lobby") return {};
    const pt = this.partyState();
    if (this.hidden.size) pt.hidden = [...this.hidden];
    return { pt };
  }

  reset() {
    for (const p of this.list()) this.added(p);
    this.hidden.clear();
  }

  stop() {}

  start() {
    this.total = this.countRounds();
    this.room.round = 0;
    this.newRound();
  }

  advance() {
    const phase = this.room.phase;
    if (phase === "intro") return this.beginRound();
    if (phase === "board") return this.newRound();
    this.next();
  }

  protected newRound() {
    this.room.round++;
    this.hidden.clear();
    for (const p of this.list()) this.added(p);
    this.room.setPhase("intro", this.room.round === 1 ? INTRO_MS : NEXT_INTRO_MS);
  }

  /** Everybody plays this round: who is here now. */
  protected seat() {
    for (const p of this.present()) p.inRound = true;
  }

  /** Starts a step: everybody playing has it to do again, and the phase lasts `seconds`. */
  protected step(phase: RoomState["phase"], seconds: number, who = this.playing()) {
    for (const p of this.list()) p.done = !who.includes(p);
    this.phaseStart = Date.now();
    this.room.setPhase(phase, seconds * 1000 + GRACE_MS);
  }

  /** The seconds since the step started, from the phone's own timing when it is believable. */
  protected elapsed(at: unknown, max: number) {
    const real = (Date.now() - this.phaseStart) / 1000;
    const said = Number(at);
    return Math.min(max, Math.max(Math.max(0, real - 2), Number.isFinite(said) ? Math.min(real, said) : real));
  }

  /** Somebody finished the step: tell everybody, and end it when everybody connected is finished. */
  protected finished(p: Player & F) {
    p.done = true;
    this.room.broadcastState();
    if (this.list().every((x) => x.done || (!x.ws && !x.bot) || !x.inRound)) this.room.setPhase(this.room.phase, ALL_IN_MS);
  }

  /** After the round's reveal: the scoreboard, or the end. */
  protected afterRound() {
    if (this.room.round < this.total) this.room.setPhase("board", BOARD_MS);
    else this.room.setPhase("end", 0);
  }

  /** Points for a player this round. */
  protected award(p: Player & F, points: number, right = true) {
    if (!points) return;
    p.score += points;
    p.gained += points;
    if (right) {
      p.correct++;
      p.totalCorrect++;
    }
  }

  hostMsg(msg: import("../../src/net/protocol").ClientMsg) {
    if (msg.t === "next") return this.hostNext();
    if (msg.t === "hide") {
      const id = String(msg.id).slice(0, 20);
      if (msg.on) this.hidden.add(id);
      else this.hidden.delete(id);
      this.hiddenChanged(id, !!msg.on);
      this.room.broadcastState();
    }
  }

  /** The host pressed Continue: skips the reveal or the scoreboard. */
  protected hostNext() {
    const phase = this.room.phase;
    if (phase === "reveal" || phase === "board") this.advance();
  }

  /** A text was hidden or shown again (a game may take points back). */
  protected hiddenChanged(_id: string, _on: boolean) {}
}
