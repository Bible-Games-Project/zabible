import { addToAlbum } from "../../../data/storage";
import { Clock } from "../../../engine/clock";
import { QuestionDeck } from "../../../engine/deck";
import { animalName, t } from "../../../i18n";
import { QUIZ_GRACE_MS, type PlayerInfo, type RoomState, type ServerMsg } from "../../../net/protocol";
import { RoomConnection, clearSession, saveSession, type LiveSession } from "../../../net/rooms";
import { confirmDialog, h, svg } from "../../../ui/dom";
import { ICON_BACK } from "../../../ui/icons";
import { ANIMALS, RARITIES, animalImg } from "../animals";
import { speedsPanel, standingsPanel } from "../panels";
import { ranked } from "../players";
import { runQuiz } from "../quizPhase";
import { QUIZ_SECONDS } from "../rules";
import { liveSail, type LiveSailView } from "./sail";
import { prettyCode, rankingRows, statusPill, toPlayers } from "./common";

type PlayerSession = Extract<LiveSession, { role: "player" }>;

/** A player's phone in a live room. leave() is called when they are out of the room. */
export function startLivePlayer(root: HTMLElement, session: PlayerSession, leave: (message?: string) => void): () => void {
  const clock = new Clock();
  let meId: string | null = null;
  let deck: QuestionDeck | null = null;
  let state: RoomState | null = null;
  let sail: LiveSailView | null = null;
  /** Bumps on every phase change so async steps of an old phase stop. */
  let seq = 0;
  let albumSaved = false;
  let sailedRounds = 0;

  const stage = h("div", { class: "ark-game-stage" });
  const overlay = h("div", { class: "ark-overlay hidden" });
  const status = statusPill();
  const quitBtn = h(
    "button",
    {
      class: "btn icon-btn small light ark-quit",
      "aria-label": t.leave,
      onclick: async () => {
        if (!(await confirmDialog(t.confirmLeaveRoom, t.leave, t.cancel))) return;
        conn.send({ t: "leave" });
        done();
      },
    },
    svg(ICON_BACK),
  );
  root.append(h("div", { class: "game ark-game live" }, quitBtn, stage, overlay, status.el));
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  const conn = new RoomConnection(session.code, () => ({ role: "player", name: session.name, ...(session.token ? { token: session.token } : {}) }));
  conn.onStatus = (s) => status.set(s === "lost");
  conn.onMessage = onMessage;

  function done(message?: string) {
    conn.close();
    clearSession();
    leave(message);
  }

  const players = () => toPlayers(state?.players ?? [], meId);

  function onMessage(msg: ServerMsg) {
    switch (msg.t) {
      case "welcome":
        meId = msg.id ?? null;
        session.token = msg.token;
        saveSession(session);
        if (!deck) deck = new QuestionDeck(msg.set);
        return;
      case "state": {
        const prev = state?.phase;
        state = msg;
        sail?.setPlayers(msg.players);
        if (prev !== msg.phase) void enterPhase(msg);
        else if (msg.phase === "lobby") showLobby();
        return;
      }
      case "sail":
        if (state?.phase !== "sail") return;
        sail?.destroy();
        overlay.classList.add("hidden");
        sail = liveSail(stage, clock, msg, state.players, meId, (m) => conn.send(m), sailedRounds++ === 0);
        return;
      case "tick":
        sail?.tick(msg);
        return;
      case "error":
        return done(
          msg.code === "full" ? t.roomFull : msg.code === "badname" ? t.roomBadName : t.roomNotFound,
        );
      case "kicked":
        return done(t.kicked);
      case "closed":
        return done(t.roomClosed);
    }
  }

  async function enterPhase(s: RoomState) {
    const my = ++seq;
    const roundLabel = t.roundOf(s.round, s.rounds);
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
        albumSaved = false;
        sailedRounds = 0;
        return showLobby();
      case "intro":
        stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("h2", null, roundLabel), h("p", null, t.arkQuizIntro(QUIZ_SECONDS))));
        return;
      case "quiz": {
        const seconds = (s.left - QUIZ_GRACE_MS) / 1000;
        if (!deck || seconds < 2) return waitCard(t.joinedLate);
        await runQuiz(stage, clock, deck, seconds, roundLabel, (c, a) => conn.send({ t: "quiz", c, a }));
        if (my === seq) waitCard(t.waitOthers);
        return;
      }
      case "speeds":
        overlay.replaceChildren(speedsPanel(players(), null, 10));
        overlay.classList.remove("hidden");
        return;
      case "sail":
        // The sea appears when the "sail" message arrives (right after this one).
        return;
      case "standings":
        overlay.replaceChildren(standingsPanel(players(), t.standingsAfter(s.round), null, 10));
        overlay.classList.remove("hidden");
        return;
      case "end":
        return showEnd(s.players);
    }
  }

  function waitCard(text: string) {
    stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("p", null, text)));
  }

  function showLobby() {
    const list = players();
    const me = list.find((p) => p.isMe);
    stage.replaceChildren(
      h(
        "div",
        { class: "live-lobby card pop-in" },
        h("span", { class: "live-code-small" }, prettyCode(session.code)),
        me ? h("img", { class: "live-me-ark", src: me.sprite.src, alt: "" }) : null,
        h("h2", null, t.youreIn),
        me ? h("p", { class: "live-me-name", style: `--pc:${me.css}` }, me.name) : null,
        h("p", { class: "muted" }, t.waitForHost),
        h("p", { class: "live-count" }, t.playersInRoom(list.length)),
        h(
          "div",
          { class: "live-chips" },
          list.map((p) => h("span", { class: `live-chip${p.isMe ? " me" : ""}`, style: `--pc:${p.css}` }, p.name)),
        ),
      ),
    );
  }

  function showEnd(infos: PlayerInfo[]) {
    const list = toPlayers(infos, meId);
    const me = list.find((p) => p.isMe);
    const counts = me?.counts ?? {};
    const discovered = albumSaved ? [] : addToAlbum(counts);
    albumSaved = true;
    const place = me ? ranked(list).indexOf(me) + 1 : 0;
    stage.replaceChildren(
      h(
        "div",
        { class: "live-end" },
        h(
          "div",
          { class: "card results-card pop-in" },
          h("h1", null, place === 1 ? t.youWon : place ? t.yourPlace(place) : t.resultsTitle),
          me ? h("div", { class: "big-score" }, String(me.score), h("small", null, t.points)) : null,
          h("div", { class: "ranking" }, h("h2", null, t.ranking), rankingRows(list, 10)),
          Object.keys(counts).length
            ? h(
                "div",
                { class: "gallery" },
                ANIMALS.filter((a) => counts[a.id])
                  .sort((a, b) => b.points - a.points)
                  .map((a) =>
                    h(
                      "figure",
                      { class: `tone-${RARITIES[a.rarity].tone}${discovered.includes(a.id) ? " new" : ""}` },
                      discovered.includes(a.id) ? h("span", { class: "new-badge" }, t.newBadge) : null,
                      h("img", { src: animalImg(a.id), alt: "" }),
                      h("figcaption", null, `${animalName(a.id)} ×${counts[a.id]}`),
                    ),
                  ),
              )
            : null,
          h("p", { class: "muted" }, t.waitNextGame),
          h("button", { class: "btn light", onclick: () => (conn.send({ t: "leave" }), done()) }, t.leave),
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
