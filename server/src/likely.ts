import { LIKELY_DEFAULT_ROUNDS, LIKELY_SECONDS, MATCH_POINTS } from "../../src/games/party/rules";
import type { ClientMsg, PartyState } from "../../src/net/protocol";
import type { Player } from "./game";
import { INTRO_MS, PartyGame, pickOne, shuffle, BOARD_MS, type PartyFields } from "./party";

const REVEAL_MS = 7000;
/** A scoreboard every this many questions. */
const BOARD_EVERY = 5;

interface Fields extends PartyFields {
  /** Who they voted for ("" nobody). */
  vote: string;
}
type P = Player & Fields;

/**
 * Most Likely To. A question ("Who would sleep through the sermon?"), everybody votes for one of
 * the others, then the votes are shown. Points for voting with the majority.
 */
export class LikelyGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private order: number[] = [];
  private revealed = false;

  private get prompts() {
    return this.room.opts.prompts ?? [];
  }

  protected fresh() {
    return { vote: "" };
  }

  protected countRounds() {
    this.order = shuffle(this.prompts.map((_, i) => i));
    return Math.max(1, Math.min(this.prompts.length, Number(this.room.opts.rounds) || LIKELY_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    return this.room.phase === "vote";
  }

  /** Questions follow one another: only the first one has an intro. */
  protected newRound() {
    this.revealed = false;
    this.room.round++;
    this.hidden.clear();
    for (const p of this.list()) this.added(p);
    if (this.room.round === 1) this.room.setPhase("intro", INTRO_MS);
    else this.beginRound();
  }

  protected afterRound() {
    const round = this.room.round;
    if (round >= this.total) this.room.setPhase("end", 0);
    else if (round % BOARD_EVERY === 0) this.room.setPhase("board", BOARD_MS);
    else this.newRound();
  }

  private votes = (): [string, string][] => this.playing().filter((p) => p.vote).map((p) => [p.id, p.vote]);

  protected partyState(): PartyState {
    const phase = this.room.phase;
    const p = this.order[this.room.round - 1] ?? 0;
    if (phase === "intro") return { p };
    if (phase === "vote") return { seconds: LIKELY_SECONDS, p };
    if (this.revealed && (phase === "reveal" || phase === "board" || phase === "end")) return { p, votes: this.votes() };
    return {};
  }

  connected() {}

  protected beginRound() {
    this.seat();
    const people = this.playing();
    for (const p of people) if (p.bot) p.vote = pickOne(people.filter((x) => x !== p)).id;
    this.step(
      "vote",
      LIKELY_SECONDS,
      people.filter((p) => !p.bot),
    );
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round)) return;
    if (msg.t === "vote" && this.room.phase === "vote" && !p.done) {
      const target = this.playing().find((x) => x.id === String(msg.id));
      if (!target || target === p) return;
      p.vote = target.id;
      return this.finished(p);
    }
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "vote") return this.reveal();
    if (phase === "reveal") return this.afterRound();
  }

  private reveal() {
    const people = this.playing();
    const tally = new Map<string, number>();
    for (const p of people) if (p.vote) tally.set(p.vote, (tally.get(p.vote) ?? 0) + 1);
    const top = Math.max(0, ...tally.values());
    if (top > 0) for (const p of people) if (p.vote && tally.get(p.vote) === top) this.award(p, MATCH_POINTS);
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
