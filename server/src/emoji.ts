import {
  COMPOSE_DEFAULT_SECONDS,
  EMOJIS,
  EMOJI_CHOICES,
  EMOJI_DEFAULT_ROUNDS,
  EMOJI_GUESS_SECONDS,
  MAX_TELLERS,
  TELLER_POINTS,
  cleanStory,
  emojiGuessPoints,
} from "../../src/games/party/rules";
import type { ClientMsg, PartyState } from "../../src/net/protocol";
import type { Player } from "./game";
import { PartyGame, pickOne, shuffle, type PartyFields } from "./party";

const REVEAL_MS = 5000;

interface Fields extends PartyFields {
  /** The scene they tell this round (-1 they only guess) and their story. */
  scene: number;
  story: number[];
  /** The scene they chose for the story on show (-1 none), seconds it took. */
  pick: number;
  at: number;
}
type P = Player & Fields;

/**
 * Bible Emojis. A few players get a Bible scene each and tell it with emojis only; then the stories
 * are shown one by one and the others pick which scene it is, out of 4. Points for guessing (more
 * when quick), and for the teller, for every player who got it.
 */
export class EmojiGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private used = new Set<number>();
  /** Stories told per player (whoever told fewest tells next, when there are many). */
  private told = new Map<string, number>();
  /** This round's stories in the order shown (player ids), the one on show, its options. */
  private stories: string[] = [];
  private k = 0;
  private options: number[] = [];
  private revealed = false;

  private get scenes() {
    return this.room.opts.scenes ?? [];
  }
  private get seconds() {
    return Math.max(30, Math.min(180, Number(this.room.opts.seconds) || COMPOSE_DEFAULT_SECONDS));
  }
  private author = () => this.playing().find((p) => p.id === this.stories[this.k]);

  protected fresh() {
    return { scene: -1, story: [], pick: -1, at: 0 };
  }

  protected countRounds() {
    this.used.clear();
    this.told.clear();
    return Math.max(1, Math.min(5, Number(this.room.opts.rounds) || EMOJI_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    return this.room.phase === "compose" || this.room.phase === "show";
  }

  protected newRound() {
    this.stories = [];
    this.k = 0;
    this.options = [];
    this.revealed = false;
    super.newRound();
  }

  protected partyState(): PartyState {
    const phase = this.room.phase;
    if (phase === "compose") return { seconds: this.seconds };
    const author = this.author();
    const story = (): PartyState => ({ k: this.k, of: this.stories.length, author: author?.id ?? "", seq: author?.story ?? [], o: this.options });
    if (phase === "show") return { ...story(), seconds: EMOJI_GUESS_SECONDS };
    if (phase === "reveal" && this.revealed)
      return {
        ...story(),
        right: author?.scene ?? -1,
        picks: this.playing()
          .filter((p) => p.pick >= 0 && p !== author)
          .map((p) => [p.id, p.pick]),
      };
    return {};
  }

  connected(ws: WebSocket, player?: Player) {
    const p = player as P | undefined;
    if (p?.inRound && p.scene >= 0 && this.room.phase === "compose") this.room.send(ws, { t: "secret", n: this.room.round, s: p.scene, e: p.story });
  }

  private freeScene() {
    let free = this.scenes.map((_, i) => i).filter((i) => !this.used.has(i));
    if (!free.length) {
      this.used.clear();
      free = this.scenes.map((_, i) => i);
    }
    const s = pickOne(free);
    this.used.add(s);
    return s;
  }

  // ---- Telling the stories

  protected beginRound() {
    this.seat();
    const people = this.playing();
    const tellers = shuffle(people)
      .sort((a, b) => (this.told.get(a.id) ?? 0) - (this.told.get(b.id) ?? 0))
      .slice(0, MAX_TELLERS);
    for (const p of tellers) {
      p.scene = this.freeScene();
      this.told.set(p.id, (this.told.get(p.id) ?? 0) + 1);
      if (p.bot) p.story = shuffle(EMOJIS.map((_, i) => i)).slice(0, 4 + Math.floor(Math.random() * 3));
    }
    this.step(
      "compose",
      this.seconds,
      tellers.filter((p) => !p.bot),
    );
    for (const p of tellers) if (p.ws) this.room.send(p.ws, { t: "secret", n: this.room.round, s: p.scene, e: [] });
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round)) return;
    const phase = this.room.phase;
    if (msg.t === "emo" && phase === "compose" && p.scene >= 0 && !p.done) {
      p.story = cleanStory(msg.e);
      if (msg.done && p.story.length) this.finished(p);
      return;
    }
    if (msg.t === "pick" && phase === "show" && !p.done && p !== this.author()) {
      const a = Math.floor(Number(msg.a));
      if (!(a >= 0 && a < this.options.length)) return;
      p.pick = this.options[a];
      p.at = this.elapsed(msg.at, EMOJI_GUESS_SECONDS);
      return this.finished(p);
    }
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "compose") {
      this.stories = shuffle(this.playing().filter((p) => p.scene >= 0 && p.story.length)).map((p) => p.id);
      this.k = 0;
      return this.show();
    }
    if (phase === "show") return this.reveal();
    if (phase === "reveal") {
      this.k++;
      return this.show();
    }
  }

  // ---- Guessing them, one by one

  private show() {
    const author = this.author();
    if (this.k >= this.stories.length || !author) return this.afterRound();
    this.revealed = false;
    const others = shuffle(this.scenes.map((_, i) => i).filter((i) => i !== author.scene)).slice(0, EMOJI_CHOICES - 1);
    this.options = shuffle([author.scene, ...others]);
    const guessers = this.playing().filter((p) => p !== author);
    for (const p of guessers) {
      p.pick = -1;
      p.at = 0;
      if (p.bot) {
        p.pick = Math.random() < p.skill ? author.scene : pickOne(this.options);
        p.at = 2 + Math.random() * 8;
      }
    }
    this.step(
      "show",
      EMOJI_GUESS_SECONDS,
      guessers.filter((p) => !p.bot),
    );
  }

  private reveal() {
    const author = this.author();
    if (author) {
      const guessers = this.playing().filter((p) => p !== author);
      let right = 0;
      for (const p of guessers)
        if (p.pick === author.scene) {
          right++;
          this.award(p, emojiGuessPoints(p.at));
        }
      if (guessers.length) this.award(author, Math.round((TELLER_POINTS * right) / guessers.length), false);
    }
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
