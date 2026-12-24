import {
  CHECK_LOCK_MS,
  SCROLL_CHECK_COST,
  SCROLL_DEFAULT_ROUNDS,
  SCROLL_DEFAULT_SECONDS,
  SCROLL_DONE_POINTS,
  SCROLL_FIRST_POINTS,
  SCROLL_MIN_POINTS,
  SCROLL_PIECES,
  SCROLL_SECOND_POINTS,
  SCROLL_SLOT_POINTS,
  SCROLL_TRIBES,
  scrollTeams,
} from "../../src/games/party/rules";
import type { ClientMsg, PartyState, ScrollTeam } from "../../src/net/protocol";
import { stopLoop, type Player } from "./game";
import { ALL_IN_MS, PartyGame, pickOne, shuffle, type PartyFields } from "./party";

const REVEAL_MS = 12_000;
/** Bots (test mode) think about their scroll this often. */
const BOT_TICK_MS = 1400;

interface Fields extends PartyFields {
  /** Their team (index), and the pieces they hold. */
  team: number;
  own: number[];
}
type P = Player & Fields;

interface Team {
  tribe: number;
  story: number;
  /** order[piece] = the event's place in the story: pieces are shuffled so their number says nothing. */
  order: number[];
  /** slots[place] = piece, or -1. */
  slots: number[];
  members: string[];
  checks: number;
  /** Seconds it took (0: not finished), finishing place, pieces in place at the last check (-1: none since). */
  done: number;
  place: number;
  ok: number;
  lockUntil: number;
  points: number;
}

/**
 * The Broken Scroll. Teams (named after tribes of Israel) each get a Bible story cut into pieces,
 * shared out among their phones; nobody sees the others' pieces until they are put in the scroll,
 * so the team has to talk. When the scroll is full, they check it: right, or how many pieces are in
 * their place. Quick teams with few wrong checks win the most.
 */
export class ScrollGame extends PartyGame<Fields> {
  protected readonly people = 3;
  private teams: Team[] = [];
  private used = new Set<number>();
  private revealed = false;
  private loop?: ReturnType<typeof setInterval>;

  private get stories() {
    return this.room.opts.stories ?? [];
  }
  private get seconds() {
    return Math.max(30, Math.min(300, Number(this.room.opts.seconds) || SCROLL_DEFAULT_SECONDS));
  }

  protected fresh() {
    return { team: -1, own: [] as number[] };
  }

  protected countRounds() {
    this.used.clear();
    return Math.max(1, Math.min(10, Number(this.room.opts.rounds) || SCROLL_DEFAULT_ROUNDS));
  }

  protected stepOpen() {
    return this.room.phase === "build";
  }

  protected newRound() {
    this.teams = [];
    this.revealed = false;
    super.newRound();
  }

  stop() {
    stopLoop(this.loop);
    this.loop = undefined;
  }

  private text(team: Team, piece: number) {
    return this.stories[team.story]?.[2 + team.order[piece]] ?? "?";
  }

  private view(team: Team): ScrollTeam {
    const story = this.stories[team.story] ?? [];
    const out: ScrollTeam = {
      t: team.tribe,
      title: story[0] ?? "",
      ref: story[1] ?? "",
      m: team.members,
      sl: team.slots.map((k) => (k < 0 ? null : [k, this.text(team, k)])),
      c: team.checks,
      d: team.done,
      pl: team.place,
      ok: team.ok,
      lk: Math.max(0, team.lockUntil - Date.now()),
    };
    if (this.revealed) {
      out.ans = story.slice(2, 2 + SCROLL_PIECES);
      out.pts = team.points;
    }
    return out;
  }

  protected partyState(): PartyState {
    const phase = this.room.phase;
    if (phase === "build") return { seconds: this.seconds, sc: this.teams.map((x) => this.view(x)) };
    if (this.revealed && (phase === "reveal" || phase === "board" || phase === "end")) return { sc: this.teams.map((x) => this.view(x)) };
    return {};
  }

  private secret(p: P) {
    const team = this.teams[p.team];
    return { t: "secret" as const, n: this.room.round, own: p.own, tx: team ? p.own.map((k) => this.text(team, k)) : [] };
  }

  connected(ws: WebSocket, player?: Player) {
    const p = player as P | undefined;
    if (p?.inRound && p.team >= 0 && (this.room.phase === "build" || this.room.phase === "reveal")) this.room.send(ws, this.secret(p));
  }

  protected beginRound() {
    this.seat();
    const people = shuffle(this.playing());
    const count = Math.min(scrollTeams(people.length), Math.max(1, this.stories.length));
    // a different story for each team, not played yet if possible
    let free = this.stories.map((_, i) => i).filter((i) => !this.used.has(i));
    if (free.length < count) {
      this.used.clear();
      free = this.stories.map((_, i) => i);
    }
    const stories = shuffle(free).slice(0, count);
    const tribes = shuffle(SCROLL_TRIBES.map((_, i) => i)).slice(0, count);
    this.teams = stories.map((story, i) => {
      this.used.add(story);
      return {
        tribe: tribes[i],
        story,
        order: shuffle(Array.from({ length: SCROLL_PIECES }, (_, k) => k)),
        slots: Array.from({ length: SCROLL_PIECES }, () => -1),
        members: [],
        checks: 0,
        done: 0,
        place: 0,
        ok: -1,
        lockUntil: 0,
        points: 0,
      };
    });
    people.forEach((p, i) => {
      p.team = i % count;
      this.teams[p.team].members.push(p.id);
    });
    // the pieces go round the team; with more people than pieces, some are held by two
    for (const [ti, team] of this.teams.entries()) {
      const members = people.filter((p) => p.team === ti);
      for (let k = 0; k < Math.max(SCROLL_PIECES, members.length); k++) members[k % members.length].own.push(k % SCROLL_PIECES);
    }
    this.step(
      "build",
      this.seconds,
      people.filter((p) => !p.bot),
    );
    for (const p of people) if (p.ws) this.room.send(p.ws, this.secret(p));
    this.stop();
    if (people.some((p) => p.bot)) this.loop = setInterval(() => this.botTick(), BOT_TICK_MS);
  }

  /** Puts piece k in slot s (-1: out of the scroll). A piece already in the slot goes where k was (or back to its holders). */
  private place(team: Team, k: number, s: number) {
    const from = team.slots.indexOf(k);
    if (s < 0) {
      if (from >= 0) team.slots[from] = -1;
    } else {
      const other = team.slots[s];
      team.slots[s] = k;
      if (from >= 0) team.slots[from] = from === s ? k : other;
    }
    team.ok = -1;
  }

  private inPlace = (team: Team) => team.slots.filter((k, i) => k >= 0 && team.order[k] === i).length;

  private check(team: Team) {
    if (team.done || team.slots.includes(-1) || Date.now() < team.lockUntil) return;
    const right = this.inPlace(team);
    if (right === SCROLL_PIECES) {
      team.done = Math.max(1, Math.round((Date.now() - this.phaseStart) / 1000));
      team.place = this.teams.filter((x) => x.done).length;
      for (const p of this.playing()) if (p.team === this.teams.indexOf(team)) p.done = true;
    } else {
      team.checks++;
      team.ok = right;
      team.lockUntil = Date.now() + CHECK_LOCK_MS;
    }
    this.room.broadcastState();
    if (this.teams.every((x) => x.done)) this.room.setPhase("build", ALL_IN_MS);
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (!p.inRound || ("n" in msg && msg.n !== this.room.round) || this.room.phase !== "build") return;
    const team = this.teams[p.team];
    if (!team || team.done) return;
    if (msg.t === "place") {
      const k = Math.floor(Number(msg.k));
      const s = Math.floor(Number(msg.s));
      if (!(k >= 0 && k < SCROLL_PIECES && s >= -1 && s < SCROLL_PIECES)) return;
      // a piece still in somebody's hand can only be placed by who holds it; once in the scroll, anybody in the team moves it
      if (team.slots.indexOf(k) < 0 && !p.own.includes(k)) return;
      this.place(team, k, s);
      return this.room.broadcastState();
    }
    if (msg.t === "check") this.check(team);
  }

  /** Bots put their pieces in their place, fix wrong ones, and check a full scroll. */
  private botTick() {
    if (this.room.phase !== "build") return;
    let changed = false;
    for (const [ti, team] of this.teams.entries()) {
      if (team.done) continue;
      const bots = this.playing().filter((p) => p.bot && p.team === ti);
      if (!bots.length || Math.random() < 0.35) continue;
      const bot = pickOne(bots);
      const mine = bot.own.filter((k) => team.slots.indexOf(k) < 0);
      if (mine.length) {
        const k = pickOne(mine);
        this.place(team, k, team.order[k]);
        changed = true;
      } else if (!team.slots.includes(-1)) {
        if (Date.now() < team.lockUntil) continue;
        const wrong = team.slots.findIndex((k, i) => team.order[k] !== i);
        if (wrong < 0 || Math.random() < 0.4) this.check(team);
        else {
          this.place(team, team.order.indexOf(wrong), wrong);
          changed = true;
        }
      }
    }
    if (changed) this.room.broadcastState();
  }

  protected next() {
    const phase = this.room.phase;
    if (phase === "build") return this.reveal();
    if (phase === "reveal") return this.afterRound();
  }

  private reveal() {
    this.stop();
    const multi = this.teams.length > 1;
    for (const team of this.teams) {
      if (team.done) {
        const left = Math.max(0, this.seconds - team.done);
        team.points =
          Math.max(SCROLL_MIN_POINTS, SCROLL_DONE_POINTS + left * SCROLL_SECOND_POINTS - team.checks * SCROLL_CHECK_COST) +
          (multi && team.place === 1 ? SCROLL_FIRST_POINTS : 0);
      } else team.points = this.inPlace(team) * SCROLL_SLOT_POINTS;
    }
    for (const p of this.playing()) {
      const team = this.teams[p.team];
      if (team) this.award(p, team.points, !!team.done);
    }
    this.revealed = true;
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
