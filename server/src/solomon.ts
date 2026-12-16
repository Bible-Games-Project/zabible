import { READ_SECONDS, answerPoints, botAnswer } from "../../src/games/solomon/rules";
import { QUIZ_GRACE_MS, type ClientMsg, type PlayerInfo, type RoomState } from "../../src/net/protocol";
import { stopTimer, type GameLogic, type Player, type RoomApi } from "./game";

const INTRO_MS = 4000;
const REVEAL_MS = 3800;
const BOARD_MS = 5000;
/** Everybody answered: the answers show after this little pause. */
const ALL_IN_MS = 400;
/** "How many answered" goes out at most this often. */
const COUNT_MS = 250;

interface SolFields {
  /** This question: the option chosen (original index, -1 none), seconds it took, points won. */
  pick: number;
  at: number;
  gained: number;
  streak: number;
  best: number;
  /** Seconds spent on right answers: breaks a tie in points. */
  time: number;
}
type P = Player & SolFields;

function shuffle<T>(items: T[]): T[] {
  const a = items.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/**
 * Solomon's Wisdom in a room: the classic quiz show. Everybody gets the same question at the
 * same time (on the big screen and on the phones); right answers score more the sooner they
 * come, plus a bonus for answers in a row.
 */
export class SolomonGame implements GameLogic {
  private queue: number[] = [];
  private total = 0;
  private qi = 0;
  private order: number[] = [];
  private askStart = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private countTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private room: RoomApi) {}

  private list = () => this.room.players() as P[];
  private get seconds() {
    return Math.max(5, Math.min(120, Number(this.room.opts.seconds) || 20));
  }
  private get question() {
    return this.room.set.questions[this.qi];
  }

  rounds() {
    return this.total;
  }

  added(player: Player) {
    Object.assign(player, { pick: -1, at: 0, gained: 0, streak: 0, best: 0, time: 0 } satisfies SolFields);
  }

  info(player: Player): Partial<PlayerInfo> {
    const p = player as P;
    const shown = this.room.phase !== "ask" && this.room.phase !== "read";
    return {
      ans: this.room.phase === "ask" ? p.pick >= 0 : undefined,
      pick: shown ? p.pick : undefined,
      gained: p.gained,
      streak: p.streak,
      best: p.best,
      time: Math.round(p.time * 10) / 10,
    };
  }

  state(): Partial<RoomState> {
    const phase = this.room.phase;
    if (phase === "lobby" || phase === "intro" || !this.question) return {};
    const revealed = phase !== "read" && phase !== "ask";
    return {
      sol: {
        n: this.room.round,
        total: this.total,
        qi: this.qi,
        order: this.order,
        seconds: this.seconds,
        correct: revealed ? this.question.correct : undefined,
        votes: revealed ? this.question.options.map((_, i) => this.list().filter((p) => p.pick === i).length) : undefined,
      },
    };
  }

  connected() {}

  reset() {
    for (const p of this.list()) this.added(p);
  }

  stop() {
    this.timers.forEach(stopTimer);
    this.timers = [];
    stopTimer(this.countTimer);
    this.countTimer = undefined;
  }

  start() {
    const n = this.room.set.questions.length;
    const want = Number(this.room.opts.questions) || 0;
    this.total = want > 0 ? Math.min(want, n) : n;
    this.queue = shuffle(Array.from({ length: n }, (_, i) => i));
    this.room.round = 0;
    this.room.setPhase("intro", INTRO_MS);
  }

  advance() {
    switch (this.room.phase) {
      case "intro":
      case "board":
        return this.next();
      case "read":
        return this.ask();
      case "ask":
        return this.reveal();
      case "reveal":
        if (this.room.round < this.total) this.room.setPhase("board", BOARD_MS);
        else this.room.setPhase("end", 0);
        return;
    }
  }

  /** The next question, alone on screen for a moment. */
  private next() {
    this.room.round++;
    this.qi = this.queue.pop() ?? 0;
    this.order = shuffle(this.question.options.map((_, i) => i));
    for (const p of this.list()) {
      p.pick = -1;
      p.at = 0;
      p.gained = 0;
    }
    this.room.setPhase("read", READ_SECONDS * 1000);
  }

  private ask() {
    this.askStart = Date.now();
    this.room.setPhase("ask", this.seconds * 1000 + QUIZ_GRACE_MS);
    const q = this.question;
    const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correct);
    for (const p of this.list()) {
      if (!p.bot) continue;
      const a = botAnswer(p.skill, this.seconds);
      const pick = a.right || !wrong.length ? q.correct : wrong[Math.floor(Math.random() * wrong.length)];
      this.timers.push(setTimeout(() => this.answer(p, pick, a.at), a.at * 1000));
    }
  }

  playerMsg(player: Player, msg: ClientMsg) {
    if (msg.t !== "ans" || this.room.phase !== "ask" || msg.n !== this.room.round) return;
    const a = Math.floor(Number(msg.a));
    if (!(a >= 0 && a < this.question.options.length)) return;
    // the phone's own timing (fair on a slow connection), but never earlier than the room allows
    const elapsed = (Date.now() - this.askStart) / 1000;
    const at = Math.max(Math.max(0, elapsed - 2), Math.min(elapsed, Number(msg.at) || elapsed));
    this.answer(player as P, a, Math.min(at, this.seconds));
  }

  private answer(p: P, pick: number, at: number) {
    if (this.room.phase !== "ask" || p.pick >= 0) return;
    p.pick = pick;
    p.at = at;
    this.countSoon();
    const waiting = this.list().some((x) => x.pick < 0 && (x.bot || x.ws));
    if (!waiting) {
      this.stop();
      this.room.setPhase("ask", ALL_IN_MS);
    }
  }

  private countSoon() {
    if (this.countTimer !== undefined) return;
    this.countTimer = setTimeout(() => {
      this.countTimer = undefined;
      if (this.room.phase === "ask") this.room.broadcast({ t: "answered", n: this.list().filter((p) => p.pick >= 0).length });
    }, COUNT_MS);
  }

  /** Time is up (or everybody answered): score everybody and show who chose what. */
  private reveal() {
    this.stop();
    const q = this.question;
    for (const p of this.list()) {
      if (p.pick === q.correct) {
        p.streak++;
        p.best = Math.max(p.best, p.streak);
        p.gained = answerPoints(p.at, this.seconds, p.streak);
        p.score += p.gained;
        p.totalCorrect++;
        p.correct = 1;
        p.time += p.at;
      } else {
        p.streak = 0;
        p.gained = 0;
        p.correct = 0;
      }
    }
    this.room.setPhase("reveal", REVEAL_MS);
  }
}
