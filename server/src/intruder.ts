import {
  CATCH_POINTS,
  CLUE_DEFAULT_SECONDS,
  cleanClue,
  ESCAPE_POINTS,
  INTRUDER_DEFAULT_ROUNDS,
  VOTE_SECONDS,
  WORD_CHOICES,
  WORD_GUESS_SECONDS,
  WORD_POINTS,
  caughtIntruders,
  intrudersFor,
} from "../../src/games/party/rules";
import type { ClientMsg, PartyState } from "../../src/net/protocol";
import type { Player } from "./game";
import { PartyGame, pickOne, shuffle, type PartyFields } from "./party";

const REVEAL_MS = 14_000;

interface Fields extends PartyFields {
  intruder: boolean;
  clue: string;
  /** Who they voted for ("" nobody). */
  vote: string;
  /** Intruders: the character they guessed (-1 none). */
  guess: number;
}
type P = Player & Fields;

/**
 * The Intruder. Every round everybody gets the same Bible character on their phone, except the
 * intruders, who only know they are intruders. Everybody writes a clue (the intruders bluff), then
 * votes for who they think the intruder is. Then the intruders try to guess the character.
 */
export class IntruderGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private word = -1;
  private used = new Set<number>();
  private options: number[] = [];
  private revealed = false;

  private get words() {
    return this.room.opts.words ?? [];
  }
  private get seconds() {
    return Math.max(20, Math.min(120, Number(this.room.opts.seconds) || CLUE_DEFAULT_SECONDS));
  }

  protected fresh() {
    return { intruder: false, clue: "", vote: "", guess: -1 };
  }

  protected countRounds() {
    this.used.clear();
    return Math.max(1, Math.min(10, Number(this.room.opts.rounds) || INTRUDER_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    const phase = this.room.phase;
    return phase === "clue" || phase === "vote";
  }

  protected newRound() {
    this.word = -1;
    this.options = [];
    this.revealed = false;
    super.newRound();
  }

  protected partyState(): PartyState {
    const phase = this.room.phase;
    const clues = (): [string, string][] => this.playing().map((p) => [p.id, p.clue]);
    if (phase === "clue") return { seconds: this.seconds };
    if (phase === "vote") return { seconds: VOTE_SECONDS, clues: clues() };
    if (phase === "guess") return { seconds: WORD_GUESS_SECONDS, clues: clues() };
    if (phase === "reveal" || (this.revealed && (phase === "board" || phase === "end"))) {
      const intr = this.playing().filter((p) => p.intruder);
      return {
        clues: clues(),
        votes: this.votes(),
        intr: intr.map((p) => p.id),
        caught: this.caught(),
        word: this.word,
        wg: intr.filter((p) => p.guess >= 0).map((p) => [p.id, p.guess]),
      };
    }
    return {};
  }

  private votes = (): [string, string][] => this.playing().filter((p) => p.vote).map((p) => [p.id, p.vote]);

  private caught() {
    const tally = new Map<string, number>();
    for (const p of this.playing()) if (p.vote) tally.set(p.vote, (tally.get(p.vote) ?? 0) + 1);
    return caughtIntruders(
      this.playing()
        .filter((p) => p.intruder)
        .map((p) => p.id),
      tally,
    );
  }

  private secret(p: P) {
    return { t: "secret" as const, n: this.room.round, w: p.intruder ? -1 : this.word, o: p.intruder && this.room.phase === "guess" ? this.options : undefined };
  }

  connected(ws: WebSocket, player?: Player) {
    const p = player as P | undefined;
    if (p?.inRound && ["clue", "vote", "guess", "reveal"].includes(this.room.phase)) this.room.send(ws, this.secret(p));
  }

  // ---- Clues

  protected beginRound() {
    this.seat();
    const people = this.playing();
    let free = this.words.map((_, i) => i).filter((i) => !this.used.has(i));
    if (!free.length) {
      this.used.clear();
      free = this.words.map((_, i) => i);
    }
    this.word = pickOne(free);
    this.used.add(this.word);
    const intruders = new Set(shuffle(people).slice(0, intrudersFor(people.length)));
    for (const p of people) p.intruder = intruders.has(p);
    // bots (test mode) give one of the character's clues; an intruder bot a vague word
    const hints = (this.room.opts.hints?.[this.word] ?? "").split(",").map((x) => cleanClue(x)).filter(Boolean);
    const vague = this.room.opts.vague ?? [];
    const taken = new Set<string>();
    for (const p of people) {
      if (!p.bot) continue;
      const pool = (p.intruder ? vague : hints).filter((x) => !taken.has(x));
      p.clue = pool.length ? pickOne(pool) : "?";
      taken.add(p.clue);
    }
    this.step("clue", this.seconds, people.filter((p) => !p.bot));
    for (const p of people) if (p.ws) this.room.send(p.ws, this.secret(p));
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round)) return;
    const phase = this.room.phase;
    if (msg.t === "txt" && phase === "clue" && !p.done) {
      const clue = cleanClue(msg.text);
      if (!clue) return;
      p.clue = clue;
      return this.finished(p);
    }
    if (msg.t === "vote" && phase === "vote" && !p.done) {
      const target = this.playing().find((x) => x.id === String(msg.id));
      if (!target || target === p) return;
      p.vote = target.id;
      return this.finished(p);
    }
    if (msg.t === "pick" && phase === "guess" && p.intruder && p.guess < 0) {
      const a = Math.floor(Number(msg.a));
      if (!(a >= 0 && a < this.options.length)) return;
      p.guess = this.options[a];
      return this.finished(p);
    }
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "clue") return this.startVote();
    if (phase === "vote") return this.startGuess();
    if (phase === "guess") return this.reveal();
    if (phase === "reveal") return this.afterRound();
  }

  // ---- Voting

  private startVote() {
    const people = this.playing();
    // a bot suspects an intruder now and then (more often when it is skilled)
    for (const p of people) {
      if (!p.bot) continue;
      const suspects = people.filter((x) => x !== p && x.intruder && !p.intruder);
      p.vote = (suspects.length && Math.random() < p.skill * 0.6 ? pickOne(suspects) : pickOne(people.filter((x) => x !== p))).id;
    }
    this.step(
      "vote",
      VOTE_SECONDS,
      people.filter((p) => !p.bot),
    );
  }

  // ---- The intruders guess the character

  private startGuess() {
    const intruders = this.playing().filter((p) => p.intruder);
    const others = shuffle(this.words.map((_, i) => i).filter((i) => i !== this.word)).slice(0, WORD_CHOICES - 1);
    this.options = shuffle([this.word, ...others]);
    for (const p of intruders) if (p.bot) p.guess = Math.random() < p.skill ? this.word : pickOne(this.options);
    if (intruders.every((p) => p.bot || !p.ws)) return this.reveal();
    this.step(
      "guess",
      WORD_GUESS_SECONDS,
      intruders.filter((p) => !p.bot),
    );
    for (const p of intruders) if (p.ws) this.room.send(p.ws, this.secret(p));
  }

  // ---- Reveal

  private reveal() {
    const people = this.playing();
    const caught = new Set(this.caught());
    for (const p of people) {
      if (p.intruder) {
        if (!caught.has(p.id)) this.award(p, ESCAPE_POINTS);
        if (p.guess === this.word) this.award(p, WORD_POINTS);
      } else if (people.some((x) => x.intruder && x.id === p.vote)) this.award(p, CATCH_POINTS);
    }
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
