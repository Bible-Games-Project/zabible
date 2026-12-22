import type { QuestionSet } from "../../data/types";
import { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { QUIZ_GRACE_MS, type PlayerInfo, type RoomState, type ServerMsg } from "../../net/protocol";
import { saveSession, type LiveSession, type RoomConnection } from "../../net/rooms";
import { hostEnd, hostLobby, liveFrame, playerEnd, playerLobby, type RoomPerson } from "../../screens/liveShell";
import { h, svg } from "../../ui/dom";
import { ANSWER_ICONS } from "../../ui/icons";
import { sfx } from "../../ui/sfx";
import { COLORS } from "../ark/rules";
import { redseaSprite } from "../redsea/runners";
import { playPodium, podiumView, scoreboardView } from "./solomon";

type HostSession = Extract<LiveSession, { role: "host" }>;
type PlayerSession = Extract<LiveSession, { role: "player" }>;

interface Person extends RoomPerson {
  score: number;
  gained: number;
  streak: number;
  best: number;
  time: number;
  /** Original index of the option chosen (-1 none), once the answers are shown. */
  pick: number;
  ans: boolean;
  sprite: HTMLImageElement;
  cheer: string;
  roundCorrect: number;
  /** Place before the last question (for the arrows on the scoreboard). */
  before: number;
}

function toPeople(infos: PlayerInfo[], meId: string | null): Person[] {
  const people = infos.map((p): Person => {
    const [color, css] = COLORS[p.color % COLORS.length];
    const sprite = redseaSprite(`runner-${color}`);
    return {
      id: p.id,
      name: p.name,
      css,
      img: sprite.src,
      sprite,
      cheer: redseaSprite(`runner-cheer-${color}`).src,
      on: p.on,
      bot: p.bot,
      isMe: p.id === meId,
      score: p.score,
      gained: p.gained ?? 0,
      streak: p.streak ?? 0,
      best: p.best ?? 0,
      time: p.time ?? 0,
      pick: p.pick ?? -1,
      ans: !!p.ans,
      roundCorrect: p.correct,
      before: 0,
    };
  });
  // where everybody was before the last question's points
  people
    .slice()
    .sort((a, b) => b.score - b.gained - (a.score - a.gained))
    .forEach((p, i) => (p.before = i));
  return people;
}

/** Most points first; equal points: the quicker one. */
const standings = (people: Person[]) => people.slice().sort((a, b) => b.score - a.score || a.time - b.time);

export const startSolomonHost = (root: HTMLElement, session: HostSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startSolomonLive(root, session, conn, leave);
export const startSolomonPlayer = (root: HTMLElement, session: PlayerSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startSolomonLive(root, session, conn, leave);

/**
 * Solomon's Wisdom in a live room. The room runs the show; the host's screen shows the
 * question, the time and how many have answered, then who chose what and the scoreboard;
 * every phone shows the question too, with the buttons to answer.
 */
function startSolomonLive(root: HTMLElement, session: LiveSession, conn: RoomConnection, leave: (message?: string) => void): () => void {
  const host = session.role === "host";
  const clock = new Clock();
  const frame = liveFrame(root, session, conn, leave, "solomon-game");
  const { stage, overlay } = frame;
  let meId: string | null = null;
  let set: QuestionSet | null = null;
  let state: RoomState | null = null;
  /** The "x/y answered" text of the question on screen. */
  let countEl: HTMLElement | null = null;
  let stopQuestion = () => {};
  let podiumShown = false;
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  conn.onMessage = (msg: ServerMsg) => {
    if (frame.handleExit(msg)) return;
    switch (msg.t) {
      case "welcome":
        set = msg.set;
        if (session.role === "player") {
          meId = msg.id ?? null;
          session.token = msg.token;
          saveSession(session);
        }
        return;
      case "state": {
        const prev = state;
        state = msg;
        // the code would cover the time bar; it shows again on the scoreboard
        frame.codePill?.classList.toggle("hidden", ["lobby", "read", "ask", "reveal"].includes(msg.phase));
        if (prev?.phase !== msg.phase || (msg.sol && prev?.sol?.n !== msg.sol.n)) enterPhase(msg);
        else if (msg.phase === "lobby") showLobby(msg);
        return;
      }
      case "answered":
        setCount(msg.n);
        return;
    }
  };

  const people = (s: RoomState) => toPeople(s.players, meId);
  const racing = (s: RoomState) => s.players.filter((p) => p.on || p.bot).length;
  const setCount = (n: number) => state && countEl && (countEl.textContent = t.solomonAnswered(n, racing(state)));

  function enterPhase(s: RoomState) {
    stopQuestion();
    stopQuestion = () => {};
    countEl = null;
    if (s.phase !== "board") overlay.classList.add("hidden");
    if (s.phase === "lobby") podiumShown = false;
    switch (s.phase) {
      case "lobby":
        return showLobby(s);
      case "intro":
        stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("h2", null, t.games.solomon.title), h("p", null, t.solomonIntro)));
        return;
      case "read":
      case "ask":
      case "reveal":
        return showQuestion(s);
      case "board": {
        const sol = s.sol;
        if (!sol) return;
        overlay.replaceChildren(scoreboardView(standings(people(s)), sol.n, sol.total, host ? 8 : 5, false));
        overlay.classList.remove("hidden");
        return;
      }
      case "end":
        return showEnd(s);
    }
  }

  function showLobby(s: RoomState) {
    const list = people(s);
    stage.replaceChildren(host ? hostLobby(session.code, list, conn, { theme: "solomon" }) : playerLobby(session.code, list, conn, "solomon"));
  }

  /** The question on screen: alone (read), with the answers and the time (ask), or with who chose what (reveal). */
  function showQuestion(s: RoomState) {
    const sol = s.sol;
    const q = sol && set?.questions[sol.qi];
    if (!sol || !q) return;
    const list = people(s);
    const me = list.find((p) => p.isMe);
    const fill = h("div", { class: "quiz-time-fill" });
    const text = h("span", { class: "quiz-time-text" });
    const top = h(
      "div",
      { class: "quiz-top" },
      h("span", { class: "quiz-round" }, t.solomonQuestionOf(sol.n, sol.total)),
      h("div", { class: "quiz-time" }, fill, text),
    );
    const long = q.text.length > 90 ? " long" : "";
    if (s.phase === "read") {
      text.textContent = t.solomonGetReady;
      stage.replaceChildren(
        h("div", { class: "quiz-phase" }, top, h("div", { class: "sol-read" }, h("div", { class: `question-card card pop-in${long}` }, q.text))),
      );
      return;
    }
    const asking = s.phase === "ask";
    let locked = !asking || host || !!me?.ans;
    const buttons = sol.order.map((oi, i) =>
      h(
        host ? "div" : "button",
        { class: `answer answer-${i}`, onclick: () => choose(i) },
        svg(ANSWER_ICONS[i], "answer-icon"),
        h("span", { class: "answer-text" }, q.options[oi]),
        host ? null : h("kbd", { class: "sol-key" }, String(i + 1)),
      ),
    );
    const status = h("div", { class: "sol-status" });
    stage.replaceChildren(
      h(
        "div",
        { class: "quiz-phase" },
        top,
        h(
          "div",
          { class: "question-view" },
          h("div", { class: `question-card card${long}` }, q.text),
          status,
          h("div", { class: `answers count-${q.options.length}` }, buttons),
        ),
      ),
    );
    const disable = () => buttons.forEach((b) => b instanceof HTMLButtonElement && (b.disabled = true));

    if (asking) {
      countEl = h("span", { class: "sol-count" });
      setCount(s.players.filter((p) => p.ans).length);
      if (locked && !host) {
        disable();
        status.replaceChildren(h("span", { class: "sol-locked" }, t.solomonLocked), countEl);
      } else status.replaceChildren(countEl);
      const shownAt = clock.time;
      const left = Math.max(0, (s.left - QUIZ_GRACE_MS) / 1000);
      /** Seconds since the answers appeared, as the room counts them. */
      const elapsed = () => sol.seconds - left + (clock.time - shownAt);
      let lastTick = -1;
      const off = clock.onFrame(() => {
        const l = Math.max(0, sol.seconds - elapsed());
        fill.style.width = `${(l / sol.seconds) * 100}%`;
        fill.classList.toggle("hurry", l <= 5);
        text.textContent = String(Math.ceil(l));
        const sec = Math.ceil(l);
        if (sec <= 5 && sec > 0 && sec !== lastTick && !locked) {
          lastTick = sec;
          sfx.tick();
        }
      });
      const onKey = (e: KeyboardEvent) => {
        const i = Number(e.key) - 1;
        if (i >= 0 && i < buttons.length) choose(i);
      };
      if (!host) window.addEventListener("keydown", onKey);
      stopQuestion = () => {
        off();
        window.removeEventListener("keydown", onKey);
      };
      const count = countEl;
      choose = (i) => {
        if (locked) return;
        locked = true;
        conn.send({ t: "ans", n: sol.n, a: sol.order[i], at: Math.round(elapsed() * 100) / 100 });
        sfx.tap();
        disable();
        buttons.forEach((b, j) => b.classList.add(j === i ? "is-picked" : "is-dim"));
        status.replaceChildren(h("span", { class: "sol-locked pop-in" }, t.solomonLocked), count);
      };
      return;
    }

    // reveal: the right answer, how many chose each one, and how you did
    fill.style.width = "0%";
    text.textContent = "0";
    disable();
    const votes = sol.votes ?? [];
    buttons.forEach((b, i) => {
      const oi = sol.order[i];
      if (oi === sol.correct) b.classList.add("is-correct");
      else b.classList.add(me && oi === me.pick ? "is-wrong" : "is-dim");
      b.append(h("span", { class: "sol-votes" }, String(votes[oi] ?? 0)));
    });
    if (host || !me) {
      sfx.correct();
      return;
    }
    const ok = me.pick === sol.correct;
    ok ? sfx.correct() : sfx.wrong();
    status.replaceChildren(
      h(
        "div",
        { class: `sol-result pop-in ${ok ? "right" : me.pick < 0 ? "none" : "wrong"}` },
        h("b", null, ok ? t.solomonRight : me.pick < 0 ? t.timeUp : t.solomonWrong),
        ok ? h("span", { class: "sol-gain" }, `+${me.gained}`) : null,
        ok && me.streak > 1 ? h("span", { class: "sol-streak" }, t.solomonStreak(me.streak)) : null,
      ),
    );
  }
  let choose = (_i: number) => {};

  function showEnd(s: RoomState) {
    const order = standings(people(s));
    if (!podiumShown) sfx.end();
    if (host) {
      stage.replaceChildren(hostEnd(order, conn, frame.done, podiumView(order, false)));
      if (!podiumShown) playPodium(clock, order.length, () => stage.isConnected);
    } else {
      const me = order.find((p) => p.isMe);
      const right = me ? (s.players.find((x) => x.id === me.id)?.totalCorrect ?? 0) : 0;
      const extra = me
        ? h("p", { class: "muted" }, `${t.solomonBestStreak}: ${me.best} · ${t.solomonAvgTime}: ${right ? `${(me.time / right).toFixed(1)} s` : "–"}`)
        : null;
      stage.replaceChildren(playerEnd(order, conn, frame.done, extra));
    }
    podiumShown = true;
  }

  return () => {
    stopQuestion();
    clock.stop();
    conn.close();
  };
}
