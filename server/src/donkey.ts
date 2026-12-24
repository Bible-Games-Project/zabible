import {
  ASK_SECONDS,
  DONKEY_DEFAULT_ROUNDS,
  DONKEY_MAX_QUESTIONS,
  DONKEY_OFFER,
  DONKEY_PEOPLE,
  DONKEY_QUESTION_COUNT,
  DONKEY_WRONG_POINTS,
  LAST_GUESS_SECONDS,
  donkeyAnswer,
  donkeyCandidates,
  donkeyPoints,
  donkeySplit,
} from "../../src/games/party/donkeyData";
import type { ClientMsg, PartyState } from "../../src/net/protocol";
import type { Player } from "./game";
import { GRACE_MS, PartyGame, pickOne, shuffle, type PartyFields } from "./party";

/** The donkey's answer on show, the reveal, a bot picking its question. */
const REPLY_MS = 3800;
const REVEAL_MS = 10_000;
const BOT_ASK_MS = 2500;

interface Fields extends PartyFields {
  /** The character they guessed (-1 not yet), and how many questions had been asked then. */
  guess: number;
  at: number;
}
type P = Player & Fields;

/**
 * Balaam's Donkey. The donkey thinks of a Bible character; in turns, players pick a question for it
 * (out of a few that still tell something), it answers yes, no or "sort of", and anybody may guess
 * at any moment, once a round: the earlier, the more points, but a wrong guess costs points.
 */
export class DonkeyGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private person = -1;
  private used = new Set<number>();
  private asked: [number, number][] = [];
  private offer: number[] = [];
  private asker = "";
  private order: string[] = [];
  private turn = -1;
  private revealed = false;

  protected fresh() {
    return { guess: -1, at: 0 };
  }

  protected countRounds() {
    this.used.clear();
    return Math.max(1, Math.min(10, Number(this.room.opts.rounds) || DONKEY_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    return this.room.phase === "guess";
  }

  protected newRound() {
    this.person = -1;
    this.asked = [];
    this.offer = [];
    this.asker = "";
    this.revealed = false;
    super.newRound();
  }

  /** Who has guessed (only that they have, not what). */
  private guessed = () => this.playing().filter((p) => p.guess >= 0).map((p) => p.id);
  /** Still to guess, and here. */
  private left = () => this.playing().filter((p) => p.guess < 0 && (p.ws || p.bot));

  protected partyState(): PartyState {
    const phase = this.room.phase;
    const dq = this.asked.slice();
    if (phase === "turn") return { seconds: ASK_SECONDS, dq, asker: this.asker, offer: this.offer, gs: this.guessed() };
    if (phase === "reply") return { dq, asker: this.asker, gs: this.guessed() };
    if (phase === "guess") return { seconds: LAST_GUESS_SECONDS, dq, gs: this.guessed() };
    if (this.revealed && (phase === "reveal" || phase === "board" || phase === "end"))
      return { dq, word: this.person, dg: this.playing().filter((p) => p.guess >= 0).map((p) => [p.id, p.guess, p.at]) };
    return {};
  }

  connected() {}

  protected beginRound() {
    this.seat();
    let free = DONKEY_PEOPLE.map((_, i) => i).filter((i) => !this.used.has(i));
    if (!free.length) {
      this.used.clear();
      free = DONKEY_PEOPLE.map((_, i) => i);
    }
    this.person = pickOne(free);
    this.used.add(this.person);
    this.order = shuffle(this.playing()).map((p) => p.id);
    this.turn = -1;
    this.nextTurn();
  }

  /** The next player still to guess picks a question; or the last call, or the reveal. */
  private nextTurn() {
    const left = this.left();
    if (!left.length) return this.reveal();
    if (this.asked.length >= DONKEY_MAX_QUESTIONS) return this.lastCall();
    let next: P | undefined;
    for (let k = 1; k <= this.order.length && !next; k++) {
      const i = (this.turn + k) % this.order.length;
      const p = left.find((x) => x.id === this.order[i]);
      if (p) {
        this.turn = i;
        next = p;
      }
    }
    if (!next) return this.reveal();
    this.asker = next.id;
    this.offer = this.makeOffer();
    for (const p of this.list()) p.done = false;
    this.phaseStart = Date.now();
    this.room.setPhase("turn", next.bot ? BOT_ASK_MS : ASK_SECONDS * 1000 + GRACE_MS);
  }

  /** A few questions not asked yet that still rule somebody out, mostly the ones that split the candidates best. */
  private makeOffer() {
    const candidates = donkeyCandidates(this.asked);
    const done = new Set(this.asked.map(([q]) => q));
    const open = Array.from({ length: DONKEY_QUESTION_COUNT }, (_, q) => q).filter((q) => !done.has(q));
    const useful = shuffle(open)
      .map((q) => [q, donkeySplit(q, candidates)] as const)
      .filter(([, n]) => n > 0)
      .sort((a, b) => b[1] - a[1])
      .map(([q]) => q);
    const pool = useful.slice(0, Math.max(DONKEY_OFFER * 2, Math.ceil(useful.length / 2)));
    const offer = shuffle(pool).slice(0, DONKEY_OFFER);
    // only one character left (or almost nothing to ask): any question will do
    for (const q of shuffle(open)) if (offer.length < DONKEY_OFFER && !offer.includes(q)) offer.push(q);
    return offer;
  }

  private ask(q: number) {
    this.asked.push([q, donkeyAnswer(q, this.person)]);
    this.offer = [];
    this.botsThink();
    this.room.setPhase("reply", REPLY_MS);
  }

  /** Bots (test mode) guess once few characters are left. */
  private botsThink(last = false) {
    const candidates = donkeyCandidates(this.asked);
    const c = candidates.length;
    const chance = last ? 1 : c <= 1 ? 0.9 : c <= 2 ? 0.5 : c <= 4 ? 0.2 : 0.02;
    for (const p of this.playing()) {
      if (!p.bot || p.guess >= 0 || Math.random() > chance) continue;
      p.guess = Math.random() < 0.85 ? pickOne(candidates) : Math.floor(Math.random() * DONKEY_PEOPLE.length);
      p.at = this.asked.length;
      p.done = true;
    }
  }

  /** After the last question: everybody who hasn't guessed has one more chance. */
  private lastCall() {
    this.asker = "";
    this.botsThink(true);
    this.step(
      "guess",
      LAST_GUESS_SECONDS,
      this.left().filter((p) => !p.bot),
    );
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round)) return;
    const phase = this.room.phase;
    if (msg.t === "pick" && phase === "turn" && p.id === this.asker) {
      const q = Math.floor(Number(msg.a));
      if (this.offer.includes(q)) this.ask(q);
      return;
    }
    if (msg.t === "guess" && (phase === "turn" || phase === "reply" || phase === "guess") && p.guess < 0) {
      const w = Math.floor(Number(msg.w));
      if (!(w >= 0 && w < DONKEY_PEOPLE.length)) return;
      p.guess = w;
      p.at = this.asked.length;
      if (phase === "guess") return this.finished(p);
      p.done = true;
      this.room.broadcastState();
      // everybody has guessed: no more questions (the answer on show stays its time)
      if (phase === "turn" && !this.left().length) this.reveal();
    }
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "turn") {
      if (!this.left().length) return this.reveal();
      return this.ask(pickOne(this.offer));
    }
    if (phase === "reply") return this.nextTurn();
    if (phase === "guess") return this.reveal();
    if (phase === "reveal") return this.afterRound();
  }

  private reveal() {
    for (const p of this.playing()) {
      if (p.guess < 0) continue;
      if (p.guess === this.person) this.award(p, donkeyPoints(p.at));
      else {
        const lose = Math.min(p.score, DONKEY_WRONG_POINTS);
        p.score -= lose;
        p.gained -= lose;
      }
    }
    this.asker = "";
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
