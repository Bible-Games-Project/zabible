import { renderSVG } from "uqr";
import { publicBase } from "../data/share";
import type { Clock } from "../engine/clock";
import { MAX_PLAYERS } from "../games/ark/rules";
import { t } from "../i18n";
import type { ServerMsg } from "../net/protocol";
import { RoomConnection, clearSession, type LiveSession } from "../net/rooms";
import { confirmDialog, h, svg } from "../ui/dom";
import { ICON_BACK, ICON_BOLT, ICON_TRASH } from "../ui/icons";
import { hostFun, playerFun, type LobbyTheme } from "./lobbyFun";

/** "123 456" reads better than "123456". */
export const prettyCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;

/** Somebody in a room as the lobby, the quiz rows and the ranking show them. */
export interface RoomPerson {
  id: string;
  name: string;
  css: string;
  img: string;
  on: boolean;
  bot: boolean;
  isMe: boolean;
}

/** Small "Reconnecting…" pill shown while the connection is down. */
export function statusPill(): { el: HTMLElement; set: (lost: boolean) => void } {
  const el = h("div", { class: "live-status hidden" }, t.reconnecting);
  return { el, set: (lost) => el.classList.toggle("hidden", !lost) };
}

export interface LiveFrame {
  stage: HTMLElement;
  overlay: HTMLElement;
  /** Host: the code in the corner (hidden in the lobby, where it is big). */
  codePill: HTMLElement | null;
  /** Out of the room (closes the connection). */
  done(message?: string): void;
  /** The room said we are out (kicked, closed, not found…): true when it was that. */
  handleExit(msg: ServerMsg): boolean;
}

/** The screen of a live room: back button, stage, overlay for panels, the connection's status. */
export function liveFrame(root: HTMLElement, session: LiveSession, conn: RoomConnection, leave: (message?: string) => void, cls: string): LiveFrame {
  const host = session.role === "host";
  const stage = h("div", { class: "ark-game-stage" });
  const overlay = h("div", { class: "ark-overlay hidden" });
  const status = statusPill();
  const codePill = host ? h("div", { class: "live-code-pill" }, h("span", null, t.roomCode), h("b", null, prettyCode(session.code))) : null;
  const quitBtn = h(
    "button",
    {
      class: "btn icon-btn small light ark-quit",
      "aria-label": host ? t.closeRoom : t.leave,
      onclick: async () => {
        if (!(await confirmDialog(host ? t.confirmCloseRoom : t.confirmLeaveRoom, host ? t.closeRoom : t.leave, t.cancel))) return;
        conn.send({ t: host ? "close" : "leave" });
        done();
      },
    },
    svg(ICON_BACK),
  );
  root.append(h("div", { class: `game ark-game live ${cls}${host ? " host" : ""}` }, quitBtn, codePill, stage, overlay, status.el));
  conn.onStatus = (s) => status.set(s === "lost");

  function done(message?: string) {
    conn.close();
    clearSession();
    leave(message);
  }

  function handleExit(msg: ServerMsg): boolean {
    const message = exitMessage(msg, host);
    if (message === undefined) return false;
    done(message);
    return true;
  }

  return { stage, overlay, codePill, done, handleExit };
}

/** What to tell somebody the room has thrown out (undefined: the message is not about that). */
export function exitMessage(msg: ServerMsg, host: boolean): string | undefined {
  if (host) return msg.t === "error" || msg.t === "closed" ? t.hostLost : undefined;
  if (msg.t === "kicked") return t.kicked;
  if (msg.t === "closed") return t.roomClosed;
  if (msg.t === "error") return msg.code === "full" ? t.roomFull : msg.code === "badname" ? t.roomBadName : t.roomNotFound;
  return undefined;
}

/** The host's lobby: the code and QR to join, who is in, bots (unless the game has none), start (with at least `min` people). */
export function hostLobby(code: string, people: RoomPerson[], conn: RoomConnection, opts: { bots?: boolean; min?: number; theme?: LobbyTheme } = {}): HTMLElement {
  const min = opts.min ?? 1;
  const joinLink = `${publicBase()}#join=${code}`;
  const site = new URL(publicBase()).host;
  const fun = hostFun(conn, people, opts.theme ?? "party");
  const missing = Math.max(0, min - people.length);
  return h(
    "div",
    { class: "host-lobby lf-lobby" },
    h(
      "div",
      { class: "host-join card pop-in" },
      h("p", { class: "host-join-text" }, t.joinAt(site)),
      h("div", { class: "host-code" }, prettyCode(code)),
      h("div", { class: "host-qr", innerHTML: renderSVG(joinLink, { border: 1 }) }),
      h("p", { class: "muted" }, t.orScan),
    ),
    h(
      "div",
      { class: "host-players card pop-in" },
      h("h2", null, people.length ? t.playersInRoom(people.length) : t.waitingPlayers),
      h(
        "div",
        { class: "host-player-grid" },
        people.map((p) =>
          h(
            "div",
            { class: `host-player${p.on ? "" : " off"}`, style: `--pc:${p.css}` },
            h("img", { src: p.img, alt: "" }),
            h("span", { class: "host-player-name" }, p.name),
            p.bot ? h("span", { class: "badge" }, t.bot) : null,
            h("button", { class: "kick", "aria-label": `${t.kick} ${p.name}`, onclick: () => conn.send({ t: "kick", id: p.id }) }, svg(ICON_TRASH)),
          ),
        ),
      ),
      people.length || min > 1 ? h("p", { class: `host-need lf-need${missing ? "" : " ready"}` }, missing ? t.lobbyNeed(missing) : t.lobbyReady) : null,
      h(
        "div",
        { class: "row end" },
        opts.bots === false
          ? null
          : h("button", { class: "btn light", disabled: people.length >= MAX_PLAYERS, onclick: () => conn.send({ t: "bot" }) }, t.addBot),
        h("button", { class: "btn primary big", disabled: people.length < min, onclick: () => conn.send({ t: "start" }) }, t.startGame),
      ),
    ),
    h("div", { class: "lf-side" }, h("div", { class: "card lf-meter-card pop-in" }, fun.meter.el), fun.fact),
    fun.scene,
    fun.musicBtn,
  );
}

/** A player's lobby: you're in, wait for the host. */
export function playerLobby(code: string, people: RoomPerson[], conn: RoomConnection, theme: LobbyTheme = "party"): HTMLElement {
  const me = people.find((p) => p.isMe);
  const fun = playerFun(conn, theme);
  return h(
    "div",
    { class: "live-lobby card pop-in" },
    h("span", { class: "live-code-small" }, prettyCode(code)),
    me ? fun.sprite(me) : null,
    h("h2", null, t.youreIn),
    me ? h("p", { class: "live-me-name", style: `--pc:${me.css}` }, me.name) : null,
    h("p", { class: "muted" }, t.waitForHost),
    fun.reactions(),
    fun.tapGame(),
    h("p", { class: "live-count" }, t.playersInRoom(people.length)),
    h(
      "div",
      { class: "live-chips" },
      people.map((p) => h("span", { class: `live-chip${p.isMe ? " me" : ""}`, style: `--pc:${p.css}` }, p.name)),
    ),
  );
}

/** The host's screen while everybody answers on their phones: right answers so far, and the time. */
export function hostQuiz(stage: HTMLElement, clock: Clock, people: RoomPerson[], progress: Map<string, number>, seconds: number, left: number) {
  const row = (p: RoomPerson) => {
    const c = progress.get(p.id) ?? 0;
    return h(
      "div",
      { class: `host-quiz-row${p.on ? "" : " off"}`, style: `--pc:${p.css}` },
      h("img", { src: p.img, alt: "" }),
      h("span", { class: "host-player-name" }, p.name),
      svg(ICON_BOLT, c ? "bolt on" : "bolt"),
      h("b", null, String(c)),
    );
  };
  const rows = new Map(people.map((p) => [p.id, row(p)]));
  const fill = h("div", { class: "quiz-time-fill" });
  const text = h("span", { class: "quiz-time-text" });
  const view = h(
    "div",
    { class: "host-quiz" },
    h("h2", { class: "host-title" }, t.answering),
    h("div", { class: "quiz-time" }, fill, text),
    h("div", { class: "host-quiz-grid" }, [...rows.values()]),
  );
  stage.replaceChildren(view);
  const endsAt = clock.time + left;
  const off = clock.onFrame(() => {
    if (!view.isConnected) return off();
    const l = Math.max(0, endsAt - clock.time);
    fill.style.width = `${(l / seconds) * 100}%`;
    fill.classList.toggle("hurry", l <= 5);
    text.textContent = String(Math.ceil(l));
  });
  return {
    /** Somebody got another one right (false: not on this screen, draw it again). */
    update(id: string): boolean {
      const old = rows.get(id);
      const p = people.find((x) => x.id === id);
      if (!old || !p) return false;
      const fresh = row(p);
      rows.set(id, fresh);
      old.replaceWith(fresh);
      fresh.classList.add("bump");
      return true;
    },
  };
}

/** Final ranking rows (already in order), long lists cut to the top ones plus "me". */
export function rankRows(people: (RoomPerson & { score: number })[], limit: number): HTMLElement[] {
  return people
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => i < limit || p.isMe)
    .map(({ p, i }) =>
      h(
        "div",
        { class: `rank-row${p.isMe ? " me" : ""}`, style: `--pc:${p.css}` },
        h("span", { class: `place place-${i + 1}` }, String(i + 1)),
        h("img", { src: p.img, alt: "" }),
        h("span", { class: "rank-name" }, p.isMe ? t.you : p.name),
        h("b", null, String(p.score)),
      ),
    );
}

/** The end of a game, on the host's screen: the winner, the ranking, play again or close (and `side`, a podium, next to it). */
export function hostEnd(order: (RoomPerson & { score: number })[], conn: RoomConnection, done: () => void, side?: HTMLElement): HTMLElement {
  const winner = order[0];
  const card = h(
    "div",
    { class: "card results-card pop-in" },
    h("h1", null, winner ? t.winnerIs(winner.name) : t.resultsTitle),
    side ? null : winner ? h("img", { class: "live-me-ark", src: winner.img, alt: "" }) : null,
    h("div", { class: "ranking" }, h("h2", null, t.ranking), rankRows(order, 30)),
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
  );
  return h("div", { class: "live-end" }, side ? h("div", { class: "live-end-row" }, side, card) : card);
}

/** The end of a game, on a phone: your place and points, the ranking. */
export function playerEnd(order: (RoomPerson & { score: number })[], conn: RoomConnection, done: () => void, extra?: HTMLElement | null): HTMLElement {
  const me = order.find((p) => p.isMe);
  const place = me ? order.indexOf(me) + 1 : 0;
  return h(
    "div",
    { class: "live-end" },
    h(
      "div",
      { class: "card results-card pop-in" },
      h("h1", null, place === 1 ? t.youWon : place ? t.yourPlace(place) : t.resultsTitle),
      me ? h("div", { class: "big-score" }, String(me.score), h("small", null, t.points)) : null,
      extra ?? null,
      h("div", { class: "ranking" }, h("h2", null, t.ranking), rankRows(order, 10)),
      h("p", { class: "muted" }, t.waitNextGame),
      h("button", { class: "btn light", onclick: () => (conn.send({ t: "leave" }), done()) }, t.leave),
    ),
  );
}
