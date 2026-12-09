import { renderSVG } from "uqr";
import { publicBase } from "../../../data/share";
import { Clock } from "../../../engine/clock";
import { t } from "../../../i18n";
import type { RoomState, ServerMsg } from "../../../net/protocol";
import { RoomConnection, clearSession, type LiveSession } from "../../../net/rooms";
import { confirmDialog, h, svg } from "../../../ui/dom";
import { ICON_BACK, ICON_BOLT, ICON_TRASH } from "../../../ui/icons";
import { sfx } from "../../../ui/sfx";
import { speedsPanel, standingsPanel } from "../panels";
import { ranked } from "../players";
import { MAX_PLAYERS, QUIZ_SECONDS } from "../rules";
import { prettyCode, rankingRows, statusPill, toPlayers } from "./common";
import { liveSail, type LiveSailView } from "./sail";

type HostSession = Extract<LiveSession, { role: "host" }>;

/**
 * The host's screen (a laptop, a TV, a tablet): shows the code to join, runs the room
 * and shows the whole sea while everybody plays on their phones.
 */
export function startLiveHost(root: HTMLElement, session: HostSession, leave: (message?: string) => void): () => void {
  const clock = new Clock();
  let state: RoomState | null = null;
  let sail: LiveSailView | null = null;
  let seq = 0;
  const progress = new Map<string, number>();

  const joinLink = `${publicBase()}#join=${session.code}`;
  const site = new URL(publicBase()).host;

  const stage = h("div", { class: "ark-game-stage" });
  const overlay = h("div", { class: "ark-overlay hidden" });
  const status = statusPill();
  const codePill = h("div", { class: "live-code-pill" }, h("span", null, t.roomCode), h("b", null, prettyCode(session.code)));
  const quitBtn = h(
    "button",
    {
      class: "btn icon-btn small light ark-quit",
      "aria-label": t.closeRoom,
      onclick: async () => {
        if (!(await confirmDialog(t.confirmCloseRoom, t.closeRoom, t.cancel))) return;
        conn.send({ t: "close" });
        done();
      },
    },
    svg(ICON_BACK),
  );
  root.append(h("div", { class: "game ark-game live host" }, quitBtn, codePill, stage, overlay, status.el));
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  const conn = new RoomConnection(session.code, () => ({ role: "host", key: session.hostKey }));
  conn.onStatus = (s) => status.set(s === "lost");
  conn.onMessage = onMessage;

  function done(message?: string) {
    conn.close();
    clearSession();
    leave(message);
  }

  function onMessage(msg: ServerMsg) {
    switch (msg.t) {
      case "state": {
        const prev = state?.phase;
        state = msg;
        sail?.setPlayers(msg.players);
        codePill.classList.toggle("hidden", msg.phase === "lobby");
        if (prev !== msg.phase) void enterPhase(msg);
        else if (msg.phase === "lobby") showLobby();
        else if (msg.phase === "quiz") showQuiz(false);
        return;
      }
      case "prog":
        progress.set(msg.id, msg.c);
        if (state?.phase === "quiz") updateQuizRow(msg.id);
        return;
      case "sail":
        if (state?.phase !== "sail") return;
        sail?.destroy();
        overlay.classList.add("hidden");
        sail = liveSail(stage, clock, msg, state.players, null, () => {}, false);
        return;
      case "tick":
        sail?.tick(msg);
        return;
      case "error":
      case "closed":
        return done(t.hostLost);
    }
  }

  const players = () => toPlayers(state?.players ?? [], null);

  async function enterPhase(s: RoomState) {
    const my = ++seq;
    if (sail && s.phase !== "sail") {
      sail.timeUp();
      await clock.wait(1.3);
      sail.destroy();
      sail = null;
      if (my !== seq) return;
    }
    overlay.classList.add("hidden");
    switch (s.phase) {
      case "lobby":
        return showLobby();
      case "intro":
        stage.replaceChildren(
          h("div", { class: "phase-banner pop-in" }, h("h2", null, t.roundOf(s.round, s.rounds)), h("p", null, t.arkQuizIntro(QUIZ_SECONDS))),
        );
        return;
      case "quiz":
        progress.clear();
        for (const p of s.players) progress.set(p.id, p.correct);
        return showQuiz(true);
      case "speeds":
        overlay.replaceChildren(speedsPanel(players(), null));
        overlay.classList.remove("hidden");
        return;
      case "sail":
        return;
      case "standings":
        overlay.replaceChildren(standingsPanel(players(), t.standingsAfter(s.round), null));
        overlay.classList.remove("hidden");
        return;
      case "end":
        sfx.end();
        return showEnd();
    }
  }

  // ---- Lobby

  function showLobby() {
    const list = players();
    stage.replaceChildren(
      h(
        "div",
        { class: "host-lobby" },
        h(
          "div",
          { class: "host-join card pop-in" },
          h("p", { class: "host-join-text" }, t.joinAt(site)),
          h("div", { class: "host-code" }, prettyCode(session.code)),
          h("div", { class: "host-qr", innerHTML: renderSVG(joinLink, { border: 1 }) }),
          h("p", { class: "muted" }, t.orScan),
        ),
        h(
          "div",
          { class: "host-players card pop-in" },
          h("h2", null, list.length ? t.playersInRoom(list.length) : t.waitingPlayers),
          h(
            "div",
            { class: "host-player-grid" },
            list.map((p) =>
              h(
                "div",
                { class: `host-player${p.on ? "" : " off"}`, style: `--pc:${p.css}` },
                h("img", { src: p.sprite.src, alt: "" }),
                h("span", { class: "host-player-name" }, p.name),
                p.bot ? h("span", { class: "badge" }, t.bot) : null,
                h(
                  "button",
                  { class: "kick", "aria-label": `${t.kick} ${p.name}`, onclick: () => conn.send({ t: "kick", id: p.id }) },
                  svg(ICON_TRASH),
                ),
              ),
            ),
          ),
          h(
            "div",
            { class: "row end" },
            h("button", { class: "btn light", disabled: list.length >= MAX_PLAYERS, onclick: () => conn.send({ t: "bot" }) }, t.addBot),
            h("button", { class: "btn primary big", disabled: !list.length, onclick: () => conn.send({ t: "start" }) }, t.startGame),
          ),
        ),
      ),
    );
  }

  // ---- Quiz: everybody's live progress

  let quizRows = new Map<string, HTMLElement>();
  function quizRow(id: string): HTMLElement {
    const p = players().find((x) => x.id === id);
    const c = progress.get(id) ?? 0;
    return h(
      "div",
      { class: `host-quiz-row${p?.on ? "" : " off"}`, style: `--pc:${p?.css}` },
      p ? h("img", { src: p.sprite.src, alt: "" }) : null,
      h("span", { class: "host-player-name" }, p?.name ?? "?"),
      svg(ICON_BOLT, c ? "bolt on" : "bolt"),
      h("b", null, String(c)),
    );
  }
  function updateQuizRow(id: string) {
    const old = quizRows.get(id);
    const row = quizRow(id);
    quizRows.set(id, row);
    if (old) {
      old.replaceWith(row);
      row.classList.add("bump");
    } else showQuiz(false);
  }
  function showQuiz(fresh: boolean) {
    if (!state) return;
    const endsAt = clock.time + (fresh ? QUIZ_SECONDS : Math.max(0, state.left / 1000 - 0.8));
    quizRows = new Map(state.players.map((p) => [p.id, quizRow(p.id)]));
    const fill = h("div", { class: "quiz-time-fill" });
    const text = h("span", { class: "quiz-time-text" });
    stage.replaceChildren(
      h(
        "div",
        { class: "host-quiz" },
        h("h2", { class: "host-title" }, t.answering),
        h("div", { class: "quiz-time" }, fill, text),
        h("div", { class: "host-quiz-grid" }, [...quizRows.values()]),
      ),
    );
    const mine = seq;
    const off = clock.onFrame(() => {
      if (seq !== mine || !fill.isConnected) return off();
      const left = Math.max(0, endsAt - clock.time);
      fill.style.width = `${(left / QUIZ_SECONDS) * 100}%`;
      fill.classList.toggle("hurry", left <= 5);
      text.textContent = String(Math.ceil(left));
    });
  }

  // ---- End

  function showEnd() {
    const list = players();
    const winner = ranked(list)[0];
    stage.replaceChildren(
      h(
        "div",
        { class: "live-end" },
        h(
          "div",
          { class: "card results-card pop-in" },
          h("h1", null, winner ? t.winnerIs(winner.name) : t.resultsTitle),
          winner ? h("img", { class: "live-me-ark", src: winner.sprite.src, alt: "" }) : null,
          h("div", { class: "ranking" }, h("h2", null, t.ranking), rankingRows(list, 30)),
          h(
            "div",
            { class: "results-actions" },
            h("button", { class: "btn primary big", onclick: () => conn.send({ t: "again" }) }, t.playAgainRoom),
            h(
              "button",
              {
                class: "btn light",
                onclick: () => {
                  conn.send({ t: "close" });
                  done();
                },
              },
              t.closeRoom,
            ),
          ),
        ),
      ),
    );
  }

  return () => {
    seq++;
    sail?.destroy();
    clock.stop();
    conn.close();
  };
}
