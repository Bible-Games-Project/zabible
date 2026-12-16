import {
  ARTIST_POINTS,
  CHOICES,
  DEFAULT_DRAW_SECONDS,
  DEFAULT_ROUNDS,
  DRAW_GRACE_MS,
  GUESS_SECONDS,
  cleanDrawing,
  guessPoints,
  hasInk,
  type Drawing,
} from "../../src/games/draw/rules";
import { QUIZ_GRACE_MS, type ClientMsg, type DrawItem, type PlayerInfo, type RoomState } from "../../src/net/protocol";
import type { GameLogic, Player, RoomApi } from "./game";

const INTRO_MS = 4000;
const NEXT_INTRO_MS = 2500;
const BOARD_MS = 5500;
/** Everybody is finished: the phase ends after this little pause. */
const ALL_IN_MS = 600;

interface DrawFields {
  /** Scene to draw this round (index into the scenes, -1 none) and the drawing so far. */
  scene: number;
  drawing: Drawing | null;
  finished: boolean;
  /** Draws in this round (was here when it started, or arrived during it). */
  inRound: boolean;
  /** Whose drawing to guess ("" none), the scenes offered, the one chosen (-1 none), seconds it took. */
  target: string;
  options: number[];
  pick: number;
  at: number;
}
type P = Player & DrawFields;

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Each guesser gets one drawing, never their own, at random. Several random tries, then
 * clashes are fixed by swapping with another pair. Returns [guesser, artist] pairs.
 */
export function assign<T>(artists: T[], guessers: T[]): [T, T][] {
  let best: [T, T][] = [];
  for (let attempt = 0; attempt < 30; attempt++) {
    const a = shuffle(artists);
    const g = shuffle(guessers);
    const n = Math.min(a.length, g.length);
    const pairs: [T, T][] = [];
    for (let i = 0; i < n; i++) pairs.push([g[i], a[i]]);
    // swap the artists of a clashing pair with any pair where both stay fine
    for (const pair of pairs) {
      if (pair[0] !== pair[1]) continue;
      const other = pairs.find((q) => q !== pair && q[1] !== pair[0] && q[0] !== pair[1]);
      if (other) [pair[1], other[1]] = [other[1], pair[1]];
    }
    // an artist nobody else could take, swapped for one left out
    const left = a.slice(n);
    for (const pair of pairs) {
      if (pair[0] !== pair[1]) continue;
      const i = left.findIndex((x) => x !== pair[0]);
      if (i >= 0) [pair[1], left[i]] = [left[i], pair[1]];
    }
    const good = pairs.filter(([g2, a2]) => g2 !== a2);
    if (good.length > best.length) best = good;
    if (best.length === n) break;
  }
  return best;
}

/**
 * Draw the Word in a room. Every round each person draws a Bible scene on their phone;
 * then every drawing goes to somebody else, who picks which of three scenes it is. A right
 * guess scores for the guesser and for the artist. The phones never know the right scene
 * of somebody else's drawing until the answers are in.
 */
export class DrawGame implements GameLogic {
  readonly minPlayers = 2;
  readonly noBots = true;
  private total = DEFAULT_ROUNDS;
  private used = new Set<number>();
  private items: DrawItem[] = [];
  private guessStart = 0;

  constructor(private room: RoomApi) {}

  private list = () => this.room.players() as P[];
  private get scenes() {
    return this.room.opts.scenes ?? [];
  }
  private get seconds() {
    return Math.max(30, Math.min(300, Number(this.room.opts.seconds) || DEFAULT_DRAW_SECONDS));
  }

  rounds() {
    return this.total;
  }

  added(player: Player) {
    Object.assign(player, { scene: -1, drawing: null, finished: false, inRound: false, target: "", options: [], pick: -1, at: 0 } satisfies DrawFields);
  }

  info(player: Player): Partial<PlayerInfo> {
    const p = player as P;
    const phase = this.room.phase;
    if (phase === "draw") return { done: p.inRound ? p.finished : undefined };
    if (phase === "guess") return { done: p.target ? p.pick >= 0 : undefined };
    return {};
  }

  state(): Partial<RoomState> {
    const phase = this.room.phase;
    if (phase === "lobby") return {};
    const shown = phase === "reveal" || phase === "board" || phase === "end";
    return { dr: { n: this.room.round, total: this.total, seconds: this.seconds, items: shown ? this.items : undefined } };
  }

  connected(ws: WebSocket, player?: Player) {
    const phase = this.room.phase;
    if (!player) {
      if (phase === "reveal" || phase === "board") this.room.send(ws, this.showMsg());
      return;
    }
    const p = player as P;
    if (phase === "draw") {
      // arrived while everybody draws: draw too
      if (!p.inRound) this.giveScene(p);
      this.room.send(ws, { t: "dprompt", n: this.room.round, s: p.scene, d: p.drawing ?? undefined });
    } else if (phase === "guess" && p.target) {
      const d = this.list().find((x) => x.id === p.target)?.drawing;
      if (d) this.room.send(ws, { t: "dguess", n: this.room.round, d, o: p.options, pick: p.pick >= 0 ? p.options.indexOf(p.pick) : undefined });
    }
  }

  reset() {
    for (const p of this.list()) this.added(p);
    this.items = [];
  }

  stop() {}

  start() {
    this.total = Math.max(1, Math.min(10, Number(this.room.opts.rounds) || DEFAULT_ROUNDS));
    this.used.clear();
    this.items = [];
    this.room.round = 0;
    this.nextRound();
  }

  advance() {
    switch (this.room.phase) {
      case "intro":
        return this.startDraw();
      case "draw":
        return this.startGuess();
      case "guess":
        return this.reveal();
      case "reveal":
        if (this.room.round < this.total) this.room.setPhase("board", BOARD_MS);
        else this.room.setPhase("end", 0);
        return;
      case "board":
        return this.nextRound();
    }
  }

  private nextRound() {
    this.room.round++;
    this.items = [];
    for (const p of this.list()) this.added(p);
    this.room.setPhase("intro", this.room.round === 1 ? INTRO_MS : NEXT_INTRO_MS);
  }

  // ---- Drawing

  /** A scene nobody has had yet in this game (when they run out, any not taken this round). */
  private giveScene(p: P) {
    const n = this.scenes.length;
    let free = Array.from({ length: n }, (_, i) => i).filter((i) => !this.used.has(i));
    if (!free.length) {
      const now = new Set(this.list().map((x) => x.scene));
      this.used = new Set([...this.used].filter((i) => now.has(i)));
      free = Array.from({ length: n }, (_, i) => i).filter((i) => !this.used.has(i));
    }
    p.scene = free.length ? free[Math.floor(Math.random() * free.length)] : Math.floor(Math.random() * n);
    this.used.add(p.scene);
    p.inRound = true;
    p.drawing = null;
    p.finished = false;
  }

  private startDraw() {
    const people = this.list().filter((p) => p.ws);
    for (const p of people) this.giveScene(p);
    this.room.setPhase("draw", this.seconds * 1000 + DRAW_GRACE_MS);
    for (const p of people) if (p.ws) this.room.send(p.ws, { t: "dprompt", n: this.room.round, s: p.scene });
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (msg.t === "drw") {
      if (this.room.phase !== "draw" || msg.n !== this.room.round || !p.inRound || p.finished) return;
      const d = cleanDrawing(msg.d);
      if (!d) return;
      p.drawing = d;
      if (msg.done) {
        p.finished = true;
        this.room.broadcastState();
        this.endSoonIfAllIn((x) => !x.inRound || x.finished);
      }
      return;
    }
    if (msg.t === "dpick") {
      if (this.room.phase !== "guess" || msg.n !== this.room.round || !p.target || p.pick >= 0) return;
      const a = Math.floor(Number(msg.a));
      if (!(a >= 0 && a < p.options.length)) return;
      // the phone's own timing (fair on a slow connection), but never earlier than the room allows
      const elapsed = (Date.now() - this.guessStart) / 1000;
      p.at = Math.min(GUESS_SECONDS, Math.max(Math.max(0, elapsed - 2), Math.min(elapsed, Number(msg.at) || elapsed)));
      p.pick = p.options[a];
      this.room.broadcastState();
      this.endSoonIfAllIn((x) => !x.target || x.pick >= 0);
    }
  }

  /** Everybody connected is finished: the phase ends now. */
  private endSoonIfAllIn(finished: (p: P) => boolean) {
    if (this.list().every((x) => !x.ws || finished(x))) this.room.setPhase(this.room.phase, ALL_IN_MS);
  }

  // ---- Guessing

  private startGuess() {
    const list = this.list();
    const artists = list.filter((p) => p.inRound && hasInk(p.drawing));
    const guessers = list.filter((p) => p.ws);
    const pairs = assign(artists, guessers);
    if (!pairs.length) return this.reveal();
    for (const [g, a] of pairs) {
      const decoys = shuffle(this.scenes.map((_, i) => i).filter((i) => i !== a.scene)).slice(0, CHOICES - 1);
      g.target = a.id;
      g.options = shuffle([a.scene, ...decoys]);
      g.pick = -1;
      g.at = 0;
    }
    this.guessStart = Date.now();
    this.room.setPhase("guess", GUESS_SECONDS * 1000 + QUIZ_GRACE_MS);
    for (const [g, a] of pairs) if (g.ws && a.drawing) this.room.send(g.ws, { t: "dguess", n: this.room.round, d: a.drawing, o: g.options });
  }

  /** The answers are in: score them and show every drawing. */
  private reveal() {
    const list = this.list();
    this.items = list
      .filter((p) => p.inRound)
      .map((a) => {
        const g = list.find((x) => x.target === a.id);
        const ok = !!g && g.pick === a.scene;
        const item: DrawItem = { a: a.id, g: g?.id ?? "", s: a.scene, pick: g ? g.pick : -1, ap: ok ? ARTIST_POINTS : 0, gp: ok && g ? guessPoints(g.at) : 0 };
        if (!hasInk(a.drawing)) item.empty = true;
        if (ok && g) {
          g.score += item.gp;
          g.correct++;
          g.totalCorrect++;
          a.score += item.ap;
        }
        return item;
      });
    this.room.setPhase("reveal", Math.min(45_000, 10_000 + this.items.length * 1500));
    this.room.toHosts(this.showMsg());
  }

  private showMsg() {
    const list = this.list();
    const d: [string, Drawing][] = [];
    for (const item of this.items) {
      const drawing = list.find((p) => p.id === item.a)?.drawing;
      if (drawing && !item.empty) d.push([item.a, drawing]);
    }
    return { t: "dshow" as const, n: this.room.round, d };
  }

  hostMsg(msg: ClientMsg) {
    const phase = this.room.phase;
    if (msg.t === "next" && (phase === "reveal" || phase === "board")) return this.advance();
    if (msg.t !== "dvoid" || (phase !== "reveal" && phase !== "board")) return;
    const item = this.items.find((i) => i.a === String(msg.id));
    const artist = item && this.list().find((p) => p.id === item.a);
    if (!item || !artist || !!item.v === !!msg.on) return;
    item.v = !!msg.on;
    artist.score += item.v ? -item.ap : item.ap;
    this.room.broadcastState();
  }
}
