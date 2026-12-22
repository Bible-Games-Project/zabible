import { BLUFF_DEFAULT_ROUNDS, FOOL_POINTS, PICK_SECONDS, TALE_MAX, TRUTH_POINTS, WRITE_DEFAULT_SECONDS, cleanText, sameText } from "../../src/games/party/rules";
import type { ClientMsg, PartyState } from "../../src/net/protocol";
import type { Player } from "./game";
import { PartyGame, pickOne, shuffle, type PartyFields } from "./party";

const REVEAL_MS = 12_000;

interface Fields extends PartyFields {
  /** The ending they made up ("" none). */
  tale: string;
  /** The answer they chose (index into the options, -1 none). */
  pick: number;
}
type P = Player & Fields;

/**
 * Truth or Tale. The beginning of a true but surprising Bible fact is shown; everybody makes up an
 * ending. Then the true ending and the made-up ones are shown together and everybody picks the true
 * one. Points for finding it, and for every player your made-up ending fooled.
 */
export class BluffGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private order: number[] = [];
  /** The answers on show: the truth first in `authors`' terms is `truth`. */
  private options: string[] = [];
  private authors: string[][] = [];
  private truth = -1;
  private revealed = false;

  private get facts() {
    return this.room.opts.facts ?? [];
  }
  private get fact() {
    return this.facts[this.order[this.room.round - 1]] ?? ["", "", ""];
  }
  private get seconds() {
    return Math.max(20, Math.min(120, Number(this.room.opts.seconds) || WRITE_DEFAULT_SECONDS));
  }

  protected fresh() {
    return { tale: "", pick: -1 };
  }

  protected countRounds() {
    this.order = shuffle(this.facts.map((_, i) => i));
    return Math.max(1, Math.min(this.facts.length, Number(this.room.opts.rounds) || BLUFF_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    return this.room.phase === "write" || this.room.phase === "vote";
  }

  protected newRound() {
    this.options = [];
    this.authors = [];
    this.truth = -1;
    this.revealed = false;
    super.newRound();
  }

  /** The answers as the phones see them: the hidden ones blank. */
  private shown = () => this.options.map((o, i) => (this.hidden.has(String(i)) ? "" : o));

  protected partyState(): PartyState {
    const phase = this.room.phase;
    const q: [string, string] = [this.fact[0], this.fact[2]];
    if (phase === "write") return { seconds: this.seconds, q };
    if (phase === "vote") return { seconds: PICK_SECONDS, q, opts: this.shown() };
    if (this.revealed && (phase === "reveal" || phase === "board" || phase === "end"))
      return {
        q,
        opts: this.shown(),
        truth: this.truth,
        authors: this.authors,
        picks: this.playing()
          .filter((p) => p.pick >= 0)
          .map((p) => [p.id, p.pick]),
      };
    return {};
  }

  private own = (p: P) => this.authors.flatMap((ids, i) => (ids.includes(p.id) ? [i] : []));

  connected(ws: WebSocket, player?: Player) {
    const p = player as P | undefined;
    if (p?.inRound && this.room.phase === "vote") this.room.send(ws, { t: "secret", n: this.room.round, own: this.own(p) });
  }

  // ---- Writing

  protected beginRound() {
    this.seat();
    const people = this.playing();
    const others = this.facts.filter((f) => !sameText(f[1], this.fact[1]));
    for (const p of people) if (p.bot && others.length) p.tale = pickOne(others)[1];
    this.step(
      "write",
      this.seconds,
      people.filter((p) => !p.bot),
    );
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round)) return;
    const phase = this.room.phase;
    if (msg.t === "txt" && phase === "write" && !p.done) {
      const tale = cleanText(msg.text, TALE_MAX);
      if (!tale) return;
      if (sameText(tale, this.fact[1])) {
        if (p.ws) this.room.send(p.ws, { t: "nope", n: this.room.round });
        return;
      }
      p.tale = tale;
      return this.finished(p);
    }
    if (msg.t === "pick" && phase === "vote" && !p.done) {
      const a = Math.floor(Number(msg.a));
      if (!(a >= 0 && a < this.options.length) || this.hidden.has(String(a)) || this.authors[a].includes(p.id)) return;
      p.pick = a;
      return this.finished(p);
    }
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "write") return this.startVote();
    if (phase === "vote") return this.reveal();
    if (phase === "reveal") return this.afterRound();
  }

  // ---- Choosing the true ending

  private startVote() {
    const people = this.playing();
    const answers: { text: string; ids: string[] }[] = [{ text: this.fact[1], ids: [] }];
    for (const p of shuffle(people)) {
      if (!p.tale) continue;
      const same = answers.find((a) => sameText(a.text, p.tale));
      if (same) same.ids.push(p.id);
      else answers.push({ text: p.tale, ids: [p.id] });
    }
    const mixed = shuffle(answers);
    this.options = mixed.map((a) => a.text);
    this.authors = mixed.map((a) => a.ids);
    this.truth = mixed.findIndex((a) => a.ids.length === 0 && a.text === this.fact[1]);
    for (const p of people) {
      if (!p.bot) continue;
      const free = this.options.map((_, i) => i).filter((i) => !this.authors[i].includes(p.id));
      p.pick = Math.random() < p.skill ? this.truth : pickOne(free);
    }
    this.step(
      "vote",
      PICK_SECONDS,
      people.filter((p) => !p.bot),
    );
    for (const p of people) if (p.ws) this.room.send(p.ws, { t: "secret", n: this.room.round, own: this.own(p) });
  }

  /** The host hid an answer while choosing: whoever chose it chooses again. */
  protected hiddenChanged(id: string, on: boolean) {
    if (!on || this.room.phase !== "vote") return;
    for (const p of this.playing()) if (String(p.pick) === id && !p.bot) Object.assign(p, { pick: -1, done: false });
  }

  // ---- Reveal

  private reveal() {
    const people = this.playing();
    for (const p of people) {
      if (p.pick === this.truth) this.award(p, TRUTH_POINTS);
      else if (p.pick >= 0 && !this.hidden.has(String(p.pick)))
        for (const id of this.authors[p.pick]) {
          const author = people.find((x) => x.id === id);
          if (author) this.award(author, FOOL_POINTS, false);
        }
    }
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
