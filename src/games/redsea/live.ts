import { Clock } from "../../engine/clock";
import { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n";
import { QUIZ_GRACE_MS, type PlayerInfo, type RoomState, type RunState, type RunnerTuple, type ServerMsg } from "../../net/protocol";
import { saveSession, type LiveSession, type RoomConnection } from "../../net/rooms";
import { hostEnd, hostLobby, hostQuiz, liveFrame, playerEnd, playerLobby, type RoomPerson } from "../../screens/liveShell";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { runQuiz } from "../ark/quizPhase";
import { PATH_W, QUIZ_SECONDS, RUN_SECONDS, buildCourse, type Obstacle } from "./rules";
import { bonusPanel, gridPanel, progressPanel } from "./redsea";
import { runRace, type LiveRunApi, type Race } from "./runPhase";
import { dressRunner, metres, raceOrder, type Runner } from "./runners";
import { applyRun, packRun, simRunner } from "./sim";

type HostSession = Extract<LiveSession, { role: "host" }>;
type PlayerSession = Extract<LiveSession, { role: "player" }>;

type LiveRunner = Runner & { id: string };

/** The room's players as runners (where they are, their bonuses, their last quiz). */
function toRunners(infos: PlayerInfo[], meId: string | null): LiveRunner[] {
  return infos.map((p) => {
    const r = dressRunner(p.name, p.color, 0, simRunner(PATH_W / 2, p.y ?? 0, p.id === meId));
    r.place = p.place ? p.place : null;
    r.jumps = p.jumps ?? 0;
    r.turbos = p.turbos ?? 0;
    r.roundCorrect = p.correct;
    r.totalCorrect = p.totalCorrect;
    r.quizTime = p.qt ?? QUIZ_SECONDS;
    return Object.assign(r, { id: p.id });
  });
}

const toPeople = (infos: PlayerInfo[], meId: string | null): (RoomPerson & { score: number })[] =>
  toRunners(infos, meId).map((r, i) => ({
    id: r.id,
    name: r.name,
    css: r.css,
    img: r.sprite.src,
    on: infos[i].on,
    bot: infos[i].bot,
    isMe: r.isMe,
    score: infos[i].score,
  }));

export const startRedSeaHost = (root: HTMLElement, session: HostSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startRedSeaLive(root, session, conn, leave);
export const startRedSeaPlayer = (root: HTMLElement, session: PlayerSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startRedSeaLive(root, session, conn, leave);

interface Run {
  byId: Map<string, LiveRunner>;
  race: Race;
  api: LiveRunApi | null;
  done: Promise<void>;
}

/**
 * Crossing the Red Sea in a live room. Quizzes on every phone (the host's screen shows how
 * everybody is doing); in the runs each phone moves its own runner over the course everybody
 * shares and the room sends the others' (and the bots'). The host's screen follows the race.
 */
function startRedSeaLive(root: HTMLElement, session: LiveSession, conn: RoomConnection, leave: (message?: string) => void): () => void {
  const host = session.role === "host";
  const clock = new Clock();
  const frame = liveFrame(root, session, conn, leave, "redsea-game");
  const { stage, overlay } = frame;
  let meId: string | null = null;
  let deck: QuestionDeck | null = null;
  let state: RoomState | null = null;
  let run: Run | null = null;
  let course: { seed: number; track: number; obstacles: Obstacle[] } | null = null;
  /** Bumps on every phase change so async steps of an old phase stop. */
  let seq = 0;
  const progress = new Map<string, number>();
  let quizView: ReturnType<typeof hostQuiz> | null = null;
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  conn.onMessage = (msg: ServerMsg) => {
    if (frame.handleExit(msg)) return;
    switch (msg.t) {
      case "welcome":
        if (!deck) deck = new QuestionDeck(msg.set);
        if (session.role === "player") {
          meId = msg.id ?? null;
          session.token = msg.token;
          saveSession(session);
        }
        return;
      case "state": {
        const prev = state?.phase;
        state = msg;
        frame.codePill?.classList.toggle("hidden", msg.phase === "lobby");
        if (prev !== msg.phase) void enterPhase(msg);
        else if (msg.phase === "lobby") showLobby(msg);
        return;
      }
      case "prog":
        progress.set(msg.id, msg.c);
        if (state?.phase === "quiz" && quizView && !quizView.update(msg.id)) showHostQuiz(state);
        return;
      case "race":
        return startRun(msg);
      case "rtick":
        return run && applyTicks(run, msg.r, false);
    }
  };

  const track = (s: RoomState) => s.rs?.track ?? 400;
  const limit = (count: number) => (host ? 12 : count > 9 ? 7 : Infinity);

  async function enterPhase(s: RoomState) {
    const my = ++seq;
    quizView = null;
    if (run && s.phase !== "run") {
      const ending = run;
      run = null;
      ending.api?.stop(stopText(s));
      await ending.done;
      if (my !== seq) return;
    }
    overlay.classList.add("hidden");
    const runners = toRunners(s.players, meId);
    const panel = (el: HTMLElement) => {
      overlay.replaceChildren(el);
      overlay.classList.remove("hidden");
    };
    switch (s.phase) {
      case "lobby":
        return showLobby(s);
      case "intro": {
        const me = runners.find((r) => r.isMe);
        const someoneOver = runners.some((r) => r.place !== null);
        const sub = someoneOver
          ? me?.place
            ? t.redseaWatching
            : t.redseaKeepRunning
          : s.round === 1
            ? t.redseaQuizGrid(QUIZ_SECONDS)
            : t.redseaQuizBonus(QUIZ_SECONDS);
        stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("h2", null, t.redseaRound(s.round)), h("p", null, sub)));
        return;
      }
      case "quiz": {
        if (host) {
          progress.clear();
          for (const p of s.players) progress.set(p.id, p.correct);
          return showHostQuiz(s);
        }
        const seconds = (s.left - QUIZ_GRACE_MS) / 1000;
        if (!deck || seconds < 2) return waitCard(t.joinedLate);
        await runQuiz(stage, clock, deck, seconds, t.redseaRound(s.round), (c, a) => conn.send({ t: "quiz", c, a }));
        if (my === seq) waitCard(t.waitOthers);
        return;
      }
      case "grid":
        return panel(gridPanel(runners, limit(runners.length), false));
      case "bonus":
        return panel(bonusPanel(runners, limit(runners.length), false));
      case "run":
        // the course appears with the "race" message (right after this one)
        return;
      case "standings":
        return panel(progressPanel(runners, t.standingsAfter(s.round), limit(runners.length), track(s), false));
      case "end":
        sfx.end();
        return showEnd(s);
    }
  }

  /** What the run shows when the room stops it. */
  function stopText(s: RoomState): string {
    const first = s.players.find((p) => p.place === 1);
    if (!first) return t.timeUp;
    if (s.rs?.endOnFirst !== false) return first.id === meId ? t.youWon : t.redseaFirstIn(first.name);
    return s.phase === "end" ? t.redseaAllIn : t.timeUp;
  }

  function waitCard(text: string) {
    stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("p", null, text)));
  }

  function showLobby(s: RoomState) {
    const people = toPeople(s.players, meId);
    stage.replaceChildren(host ? hostLobby(session.code, people, conn, { theme: "redsea" }) : playerLobby(session.code, people, conn, "redsea"));
  }

  function showHostQuiz(s: RoomState) {
    quizView = hostQuiz(stage, clock, toPeople(s.players, meId), progress, QUIZ_SECONDS, Math.max(0, (s.left - QUIZ_GRACE_MS) / 1000));
  }

  // ---- Running

  function startRun(msg: Extract<ServerMsg, { t: "race" }>) {
    const s = state;
    // already running (we reconnected): carry on
    if (!s || s.phase !== "run" || run) return;
    if (!course || course.seed !== msg.seed || course.track !== msg.track)
      course = { seed: msg.seed, track: msg.track, obstacles: buildCourse(msg.seed, msg.track) };
    const runners = toRunners(s.players, meId);
    const me = runners.find((r) => r.isMe);
    const byId = new Map(runners.map((r) => [r.id, r]));
    const race: Race = { time: msg.rt, finishers: 0, track: msg.track };
    const current: Run = { byId, race, api: null, done: Promise.resolve() };
    applyTicks(current, msg.runners, true);
    overlay.classList.add("hidden");
    run = current;
    current.done = runRace(stage, clock, runners, course.obstacles, race, Math.max(1, Math.min(RUN_SECONDS, (msg.left - msg.startIn) / 1000)), {
      hint: s.round === 1,
      bonuses: s.round > 1,
      endOnFirst: s.rs?.endOnFirst ?? true,
      live: {
        startIn: msg.startIn / 1000,
        spectator: host || !me,
        remote: new Set(runners.filter((r) => !r.isMe)),
        send: me ? (r) => conn.send({ t: "run", s: packRun(r) }) : undefined,
        ready: (api) => (current.api = api),
      },
    });
  }

  /** Where the room says everybody is. Your own runner only takes its place and, at the start, where it stands. */
  function applyTicks(r: Run, tuples: RunnerTuple[], start: boolean) {
    for (const tuple of tuples) {
      const runner = r.byId.get(tuple[0]);
      if (!runner) continue;
      const s = tuple.slice(1, 11) as RunState;
      const place = tuple[11];
      if (place > 0) {
        runner.place = place;
        r.race.finishers = Math.max(r.race.finishers, place);
      }
      if (runner.isMe && !start) continue;
      const to = { x: runner.x, y: runner.y };
      applyRun(runner, s, to);
      runner.tx = to.x;
      runner.ty = to.y;
      runner.jumps = s[8];
      runner.turbos = s[9];
      if (start) {
        runner.x = to.x;
        runner.y = to.y;
        runner.aimX = to.x;
      }
    }
  }

  // ---- End

  function showEnd(s: RoomState) {
    const order = toPeople(s.players, meId).sort((a, b) => b.score - a.score);
    if (host) return void stage.replaceChildren(hostEnd(order, conn, frame.done));
    const runners = toRunners(s.players, meId);
    const me = runners.find((r) => r.isMe);
    const extra = me
      ? h(
          "p",
          { class: "muted" },
          `${t.redseaRacePlace}: ${raceOrder(runners).indexOf(me) + 1}/${runners.length} · ${t.redseaDistance}: ${metres(me, track(s))} m`,
        )
      : null;
    stage.replaceChildren(playerEnd(order, conn, frame.done, extra));
  }

  return () => {
    seq++;
    clock.stop();
    conn.close();
  };
}
