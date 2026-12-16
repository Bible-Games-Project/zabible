import { simulateBotCorrect } from "../../src/games/ark/rules";
import {
  MAX_ROUNDS,
  PATH_W,
  QUIZ_SECONDS,
  RUN_SECONDS,
  RUN_SPEED,
  TURBO_BOOST,
  UNITS_PER_METRE,
  buildCourse,
  finalScores,
  type Obstacle,
} from "../../src/games/redsea/rules";
import {
  HIT_KINDS,
  PER_ROW,
  ROW_GAP,
  botQuizTime,
  giveBonuses,
  lineUp,
  makeSim,
  packRun,
  raceOrder,
  resetRunState,
  simRunner,
  type Race,
  type Sim,
  type SimRunner,
} from "../../src/games/redsea/sim";
import { QUIZ_GRACE_MS, type ClientMsg, type PlayerInfo, type RoomState, type RunState, type RunnerTuple, type ServerMsg } from "../../src/net/protocol";
import { stopLoop, stopTimer, type GameLogic, type Player, type RoomApi } from "./game";

const TICK_MS = 50;
/** The 3-2-1 before every run (part of the run phase). */
const COUNTDOWN_MS = 2500;
/** Somebody (or everybody) is over: the run goes on this long for the celebration. */
const CELEBRATE_MS = 3400;
const GRID_MS = 5000;
const BONUS_MS = 6000;
const STANDINGS_MS = 3500;

interface RsFields extends SimRunner {
  /** People: the last state their phone sent, and when. */
  last: RunState | null;
  lastAt: number;
}
type P = Player & RsFields;

const finite = (s: unknown): s is RunState => Array.isArray(s) && s.length === 10 && s.every((n) => typeof n === "number" && Number.isFinite(n));

/**
 * Crossing the Red Sea in a room. The quizzes are like the Ark's (everybody on their phone);
 * in the runs every phone moves its own runner over the same course (same seed, same race
 * clock) and tells the room where it is; the room runs the bots with the same rules,
 * hands out the places and sends everybody's runners to everybody.
 */
export class RedSeaGame implements GameLogic {
  private course: Obstacle[] = [];
  private seed = 0;
  private race: Race = { time: 0, finishers: 0, track: 400 * UNITS_PER_METRE };
  private sim: Sim<P> | null = null;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private loop: ReturnType<typeof setInterval> | undefined;
  private quizStart = 0;
  private runStart = 0;
  /** Race clock when the current run started. */
  private rt0 = 0;
  private lastStep = 0;
  private tickCount = 0;
  private ending = false;

  constructor(private room: RoomApi) {}

  private list = () => this.room.players() as P[];
  private get track() {
    const t = Number(this.room.opts.track) || 400 * UNITS_PER_METRE;
    return Math.max(50 * UNITS_PER_METRE, Math.min(5000 * UNITS_PER_METRE, t));
  }
  private get endOnFirst() {
    return this.room.opts.endOnFirst !== false;
  }

  rounds() {
    return 0;
  }

  added(player: Player) {
    const p = player as P;
    const others = this.list().filter((x) => x !== p && "y" in x);
    // late: at the back of the pack, in the middle of the path
    const y = this.room.phase === "lobby" || !others.length ? 0 : Math.min(...others.map((x) => x.y)) - 30;
    Object.assign(p, simRunner(PATH_W / 2, y, false), { last: null, lastAt: 0 });
    p.dodge = 0.5 + p.skill * 0.5;
  }

  info(player: Player): Partial<PlayerInfo> {
    const p = player as P;
    return { y: Math.round(p.y), place: p.place ?? 0, jumps: p.jumps, turbos: p.turbos, qt: Math.round(p.quizTime * 10) / 10 };
  }

  state(): Partial<RoomState> {
    return { rs: { track: this.track, endOnFirst: this.endOnFirst } };
  }

  connected(ws: WebSocket) {
    if (this.room.phase === "run") this.room.send(ws, this.raceMsg());
  }

  reset() {
    for (const p of this.list()) this.added(p);
  }

  stop() {
    this.timers.forEach(stopTimer);
    this.timers = [];
    stopLoop(this.loop);
    this.loop = undefined;
  }

  start() {
    this.seed = Math.floor(Math.random() * 1e9);
    this.race = { time: 0, finishers: 0, track: this.track };
    this.course = buildCourse(this.seed, this.race.track);
    this.sim = makeSim<P>(this.course, this.race);
    // on the start line, in the order they came in (the first quiz sorts them out)
    const list = this.list();
    const across = Math.min(PER_ROW, list.length);
    list.forEach((p, i) => {
      this.added(p);
      const row = Math.floor(i / PER_ROW);
      p.x = (PATH_W * ((i % PER_ROW) + 1 + (row % 2) * 0.5)) / (across + 1);
      p.y = -row * ROW_GAP;
      p.aimX = p.x;
    });
    this.room.round = 0;
    this.nextRound();
  }

  /** Still running somebody who can still arrive (a person who left cannot). */
  private over(): boolean {
    if (this.race.finishers > 0 && this.endOnFirst) return true;
    const racing = this.list().filter((p) => p.bot || p.ws);
    return racing.length > 0 && racing.every((p) => p.place !== null);
  }

  private nextRound() {
    this.room.round++;
    if (this.room.round > MAX_ROUNDS || this.over()) return this.finish();
    this.room.setPhase("intro", this.room.round === 1 ? 3000 : this.race.finishers ? 2500 : 2200);
  }

  advance() {
    switch (this.room.phase) {
      case "intro":
        if (this.race.finishers === 0) return this.startQuiz();
        return this.startRun();
      case "quiz":
        return this.endQuiz();
      case "grid":
      case "bonus":
        return this.startRun();
      case "run":
        return this.endRun();
      case "standings":
        return this.nextRound();
    }
  }

  // ---- Quiz

  private startQuiz() {
    for (const p of this.list()) {
      p.correct = 0;
      p.quizTime = QUIZ_SECONDS;
    }
    this.quizStart = Date.now();
    this.room.setPhase("quiz", QUIZ_SECONDS * 1000 + QUIZ_GRACE_MS);
    for (const p of this.list()) {
      if (!p.bot) continue;
      const target = simulateBotCorrect(p.skill);
      const last = botQuizTime(p.skill);
      for (let k = 1; k <= target; k++) {
        const at = (k / target) * Math.max(1, last) * 1000;
        this.timers.push(
          setTimeout(() => {
            p.correct = k;
            p.quizTime = at / 1000;
            this.room.toHosts({ t: "prog", id: p.id, c: k });
          }, at),
        );
      }
    }
  }

  private endQuiz() {
    this.stop();
    for (const p of this.list()) {
      p.roundCorrect = p.correct;
      p.totalCorrect += p.correct;
    }
    if (this.room.round === 1) {
      lineUp(this.list());
      this.room.setPhase("grid", GRID_MS);
    } else {
      for (const p of this.list()) if (p.place === null) giveBonuses(p);
      this.room.setPhase("bonus", BONUS_MS);
    }
  }

  // ---- Running

  private startRun() {
    for (const p of this.list()) {
      resetRunState(p);
      p.last = null;
      p.lastAt = 0;
    }
    this.ending = false;
    this.rt0 = this.race.time;
    this.runStart = Date.now() + COUNTDOWN_MS;
    this.lastStep = this.runStart;
    this.tickCount = 0;
    this.room.setPhase("run", COUNTDOWN_MS + RUN_SECONDS * 1000);
    this.room.broadcast(this.raceMsg());
    stopLoop(this.loop);
    this.loop = setInterval(() => this.step(), TICK_MS);
  }

  private step() {
    const now = Date.now();
    if (now < this.runStart || !this.sim) return;
    const dt = Math.min(0.2, (now - this.lastStep) / 1000);
    this.lastStep = now;
    this.race.time = this.rt0 + Math.min(RUN_SECONDS, (now - this.runStart) / 1000);
    for (const p of this.list()) if (p.bot && p.place === null) this.sim.step(p, dt, null);
    if (!this.ending && this.over()) {
      // a few seconds on the shore, then the run (and the race) is over
      this.ending = true;
      this.room.setPhase("run", CELEBRATE_MS);
    }
    if (++this.tickCount % 2 === 0) this.room.broadcast({ t: "rtick", r: this.runners() });
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    if (msg.t === "quiz") {
      if (this.room.phase !== "quiz") return;
      const c = Math.max(0, Math.min(200, Math.floor(Number(msg.c) || 0)));
      if (c <= p.correct) return;
      p.correct = c;
      p.quizTime = Math.min(QUIZ_SECONDS, (Date.now() - this.quizStart) / 1000);
      this.room.toHosts({ t: "prog", id: p.id, c });
      return;
    }
    if (msg.t !== "run" || this.room.phase !== "run" || p.place !== null || !finite(msg.s)) return;
    const now = Date.now();
    if (now < this.runStart) return;
    const s = msg.s.slice() as RunState;
    // nobody runs faster than the rules allow (a little slack for the network)
    const dt = Math.min(1, (now - (p.lastAt || this.runStart)) / 1000);
    p.lastAt = now;
    const maxY = p.y + RUN_SPEED * TURBO_BOOST * dt * 1.5 + 40;
    s[0] = Math.max(0, Math.min(PATH_W, s[0]));
    s[1] = Math.max(-400, Math.min(maxY, s[1]));
    s[2] = s[2] >= 0 && s[2] < HIT_KINDS.length ? Math.floor(s[2]) : -1;
    s[8] = Math.max(0, Math.min(p.jumps, Math.floor(s[8])));
    s[9] = Math.max(0, Math.min(p.turbos, Math.floor(s[9])));
    p.last = s;
    p.x = s[0];
    p.y = s[1];
    p.jumps = s[8];
    p.turbos = s[9];
    if (p.y >= this.race.track && this.sim) this.sim.finish(p);
  }

  private endRun() {
    stopLoop(this.loop);
    this.loop = undefined;
    this.race.time = this.rt0 + RUN_SECONDS;
    this.room.broadcast({ t: "rtick", r: this.runners() });
    if (this.over()) this.finish();
    else this.room.setPhase("standings", STANDINGS_MS);
  }

  /** Right answers + race place for everybody, then the end. */
  private finish() {
    this.stop();
    for (const e of finalScores(raceOrder(this.list()), (p) => p.totalCorrect)) e.p.score = e.score;
    this.room.setPhase("end", 0);
  }

  private runners(): RunnerTuple[] {
    return this.list().map((p) => {
      const s = !p.bot && p.last ? p.last : packRun(p);
      return [p.id, ...s, p.place ?? 0] as RunnerTuple;
    });
  }

  private raceMsg(): ServerMsg {
    return {
      t: "race",
      seed: this.seed,
      track: this.race.track,
      // somebody joining in the middle of a run starts on the clock where it is now
      rt: this.rt0 + Math.max(0, Math.min(RUN_SECONDS, (Date.now() - this.runStart) / 1000)),
      startIn: Math.max(0, this.runStart - Date.now()),
      left: this.room.left(),
      runners: this.runners(),
    };
  }
}
