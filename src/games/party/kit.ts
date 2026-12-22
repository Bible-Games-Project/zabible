import { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import type { LiveGame, LiveOptions, PlayerInfo, RoomState, ServerMsg } from "../../net/protocol";
import { saveSession, type LiveSession, type RoomConnection } from "../../net/rooms";
import { hostEnd, hostLobby, liveFrame, playerEnd, playerLobby, type RoomPerson } from "../../screens/liveShell";
import { h, svg } from "../../ui/dom";
import { ANSWER_ICONS, ICON_CHECK } from "../../ui/icons";
import { sfx } from "../../ui/sfx";
import { COLORS } from "../ark/rules";
import { redseaSprite } from "../redsea/runners";
import { playPodium, podiumView, scoreboardView } from "../solomon/solomon";

/** The phones' time bars run out this much before the room moves on (server/src/party.ts GRACE_MS). */
const GRACE_MS = 800;

export interface Person extends RoomPerson {
  score: number;
  gained: number;
  before: number;
  cheer: string;
  sprite: HTMLImageElement;
  roundCorrect: number;
  totalCorrect: number;
  /** Finished the step on show (undefined: nothing to do in it). */
  done?: boolean;
}

export function toPeople(infos: PlayerInfo[], meId: string | null): Person[] {
  const people = infos.map((p): Person => {
    const [color, css] = COLORS[p.color % COLORS.length];
    const sprite = redseaSprite(`runner-${color}`);
    return {
      sprite,
      roundCorrect: p.correct,
      id: p.id,
      name: p.name,
      css,
      img: sprite.src,
      cheer: redseaSprite(`runner-cheer-${color}`).src,
      on: p.on,
      bot: p.bot,
      isMe: p.id === meId,
      score: p.score,
      gained: p.gained ?? 0,
      before: 0,
      totalCorrect: p.totalCorrect,
      done: p.done,
    };
  });
  people
    .slice()
    .sort((a, b) => b.score - b.gained - (a.score - a.gained))
    .forEach((p, i) => (p.before = i));
  return people;
}

const standings = (people: Person[]) => people.slice().sort((a, b) => b.score - a.score);

type Secret = Extract<ServerMsg, { t: "secret" }>;

/** What a party game's screens get from the kit. */
export interface Party {
  host: boolean;
  conn: RoomConnection;
  clock: Clock;
  stage: HTMLElement;
  meId: string | null;
  opts: LiveOptions;
  /** This round's secret for this phone (null: none yet). */
  secret: Secret | null;
  people(s: RoomState): Person[];
  /** This phone's player (undefined on the host). */
  me(s: RoomState): PlayerInfo | undefined;
  /** Somebody by id. */
  who(s: RoomState, id: string): Person | undefined;
  /** Called when the state changes and the phase stays. */
  onRefresh(fn: ((s: RoomState) => void) | null): void;
  /** Called when the phase ends. */
  onStop(fn: () => void): void;
  /** Seconds left of the step on show. */
  left(s: RoomState): number;
  /** A time bar (ticks in the last seconds while `quiet()` is false; `onEnd` when it runs out). */
  timeBar(seconds: number, left: number, quiet?: () => boolean, onEnd?: () => void): HTMLElement;
  /** A card in the middle of the screen. */
  wait(text: string, extra?: HTMLElement | null): void;
  /** "3/5 ready", kept up to date. */
  count(s: RoomState): HTMLElement;
  /** Host: who has finished (a grid of players). */
  progress(s: RoomState, title: string, seconds: number, top?: HTMLElement | null): void;
  chip(p: Person | undefined, label?: string): HTMLElement | null;
  /** The texts the host hid. */
  hidden(s: RoomState): Set<string>;
  /** Host: a button that hides (or shows again) a text. */
  hideButton(id: string, on: boolean): HTMLElement;
  /** A text box with a Send button and a letter count; Enter sends too. With `words`, a word more can't be typed (`tooMany` is told). */
  textForm(
    placeholder: string,
    max: number,
    send: (text: string) => void,
    limit?: { words: number; tooMany: () => void },
  ): { el: HTMLElement; input: HTMLInputElement };
  /** Answer buttons in the quiz colors. */
  answers(texts: (string | HTMLElement)[], choose: (i: number) => void): HTMLButtonElement[];
  /** Locks answer buttons on the chosen one. */
  markAnswers(buttons: HTMLButtonElement[], i: number): void;
  /** "Sent!" and the count, below a step that is done. */
  sentLine(s: RoomState, text?: string): HTMLElement;
  continueButton(): HTMLElement;
  /** What this phone did this round (a fresh object every round). */
  mine<T extends object>(): T;
}

export interface PartyScreens {
  game: LiveGame;
  title: () => string;
  /** The intro card's line (first round, and the next ones). */
  intro: (first: boolean) => string;
  /** Every phase but lobby, intro, board and end. */
  phase(party: Party, s: RoomState): void;
  /** Phases in which the code in the corner is hidden (players are busy). */
  busy: RoomState["phase"][];
  /** The secret arrived (the phase on show may want it). */
  secret?(party: Party, s: RoomState): void;
  /** The room said something else to this phone. */
  message?(party: Party, msg: ServerMsg, s: RoomState | null): void;
  /** A line under the podium on the phones. */
  endLine?(me: Person): string;
}

/** A party game in a live room: lobby, intro, scoreboard and podium here; the game's own phases in `screens`. */
export function startParty(root: HTMLElement, session: LiveSession, conn: RoomConnection, leave: (message?: string) => void, screens: PartyScreens) {
  const host = session.role === "host";
  const clock = new Clock();
  const frame = liveFrame(root, session, conn, leave, `party-game party-${screens.game}`);
  const { stage, overlay } = frame;
  let state: RoomState | null = null;
  let test = false;
  let refresh: ((s: RoomState) => void) | null = null;
  let stopPhase = () => {};
  let podiumShown = false;
  let mineNow: object = {};
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  const party: Party = {
    host,
    conn,
    clock,
    stage,
    meId: null,
    opts: {},
    secret: null,
    people: (s) => toPeople(s.players, party.meId),
    me: (s) => s.players.find((p) => p.id === party.meId),
    who: (s, id) => party.people(s).find((p) => p.id === id),
    onRefresh: (fn) => (refresh = fn),
    onStop: (fn) => {
      const before = stopPhase;
      stopPhase = () => {
        before();
        fn();
      };
    },
    left: (s) => Math.max(0, (s.left - GRACE_MS) / 1000),
    timeBar(seconds, left, quiet, onEnd) {
      const fill = h("div", { class: "quiz-time-fill" });
      const text = h("span", { class: "quiz-time-text" });
      const el = h("div", { class: "quiz-time" }, fill, text);
      const endsAt = clock.time + left;
      let lastTick = -1;
      let ended = false;
      const off = clock.onFrame(() => {
        if (!el.isConnected) return off();
        const l = Math.max(0, endsAt - clock.time);
        fill.style.width = `${(l / seconds) * 100}%`;
        fill.classList.toggle("hurry", l <= 5);
        text.textContent = String(Math.ceil(l));
        const sec = Math.ceil(l);
        if (quiet && !quiet() && sec <= 5 && sec > 0 && sec !== lastTick) {
          lastTick = sec;
          sfx.tick();
        }
        if (l <= 0 && !ended) {
          ended = true;
          onEnd?.();
        }
      });
      return el;
    },
    wait(text, extra) {
      stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("p", null, text), extra ?? null));
    },
    count(s) {
      const list = s.players.filter((p) => p.done !== undefined);
      return h("span", { class: "sol-count" }, t.drawFinished(list.filter((p) => p.done).length, list.length));
    },
    progress(s, title, seconds, top) {
      const count = h("p", { class: "draw-count" });
      const grid = h("div", { class: "host-quiz-grid" });
      const fill = (x: RoomState) => {
        const list = party.people(x).filter((p) => p.done !== undefined);
        count.textContent = t.drawFinished(list.filter((p) => p.done).length, list.length);
        grid.replaceChildren(
          ...list.map((p) =>
            h(
              "div",
              { class: `host-quiz-row${p.on ? "" : " off"}${p.done ? " done" : ""}`, style: `--pc:${p.css}` },
              h("img", { src: p.img, alt: "" }),
              h("span", { class: "host-player-name" }, p.name),
              p.done ? svg(ICON_CHECK, "draw-check") : h("span", { class: "draw-dots" }, "…"),
            ),
          ),
        );
      };
      fill(s);
      refresh = fill;
      stage.replaceChildren(
        h("div", { class: "host-quiz" }, h("h2", { class: "host-title" }, title), top ?? null, party.timeBar(seconds, party.left(s)), count, grid),
      );
    },
    chip: (p, label) =>
      p
        ? h(
            "span",
            { class: "player-chip", style: `--pc:${p.css}` },
            h("img", { src: p.img, alt: "" }),
            h("b", null, p.isMe ? t.you : p.name),
            label ? h("span", { class: "pt-chip-label" }, label) : null,
          )
        : null,
    hidden: (s) => new Set(s.pt?.hidden ?? []),
    hideButton: (id, on) =>
      h("button", { class: `btn small ${on ? "light" : "danger"} pt-hide`, onclick: () => conn.send({ t: "hide", id, on: !on }) }, on ? t.party.show : t.party.hide),
    textForm(placeholder, max, send, limit) {
      const input = h("input", {
        class: "pt-input",
        type: "text",
        maxlength: String(max),
        placeholder,
        autocomplete: "off",
        enterkeyhint: "send",
      }) as HTMLInputElement;
      const counter = h("span", { class: "pt-count" }, `0/${max}`);
      const shake = () => {
        input.classList.remove("shake");
        void input.offsetWidth;
        input.classList.add("shake");
      };
      input.addEventListener("input", () => {
        if (limit) {
          // the space after the last word is fine; the first letter of one more word is not
          const parts = input.value.split(/\s+/).filter(Boolean);
          if (parts.length > limit.words) {
            input.value = parts.slice(0, limit.words).join(" ") + " ";
            shake();
            limit.tooMany();
          }
        }
        const n = [...input.value].length;
        counter.textContent = `${n}/${max}`;
        counter.classList.toggle("full", n >= max);
        if (n >= max) shake();
      });
      const go = () => {
        const text = input.value.replace(/\s+/g, " ").trim();
        if (!text) return input.focus();
        send(text);
      };
      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          go();
        }
      });
      const el = h("div", { class: "pt-form" }, h("div", { class: "pt-field" }, input, counter), h("button", { class: "btn primary", onclick: go }, t.party.send));
      return { el, input };
    },
    answers: (texts, choose) =>
      texts.map(
        (text, i) =>
          h(
            "button",
            { class: `answer answer-${i % 4}`, onclick: () => choose(i) },
            svg(ANSWER_ICONS[i % 4], "answer-icon"),
            h("span", { class: "answer-text" }, text),
          ) as HTMLButtonElement,
      ),
    markAnswers(buttons, i) {
      buttons.forEach((b, j) => {
        b.disabled = true;
        b.classList.add(j === i ? "is-picked" : "is-dim");
      });
    },
    sentLine(s, text) {
      const line = h("div", { class: "sol-status" }, h("span", { class: "sol-locked pop-in" }, text ?? t.party.sent), party.count(s));
      refresh = (x) => line.lastElementChild?.replaceWith(party.count(x));
      return line;
    },
    mine: <T extends object>() => mineNow as T,
    continueButton: () => h("button", { class: "btn primary", onclick: () => conn.send({ t: "next" }) }, t.drawNext),
  };

  conn.onMessage = (msg: ServerMsg) => {
    if (frame.handleExit(msg)) return;
    switch (msg.t) {
      case "welcome":
        party.opts = msg.opts ?? {};
        test = !!msg.opts?.test;
        if (session.role === "player") {
          party.meId = msg.id ?? null;
          session.token = msg.token;
          saveSession(session);
        }
        return;
      case "state": {
        const prev = state;
        state = msg;
        if (prev?.round !== msg.round || msg.phase === "lobby") {
          if (party.secret && (party.secret.n !== msg.round || msg.phase === "lobby")) party.secret = null;
          if (prev?.round !== msg.round || prev?.phase !== "lobby") mineNow = {};
        }
        frame.codePill?.classList.toggle("hidden", msg.phase === "lobby" || screens.busy.includes(msg.phase));
        if (prev?.phase !== msg.phase || prev?.round !== msg.round || prev?.pt?.k !== msg.pt?.k) enterPhase(msg);
        else if (msg.phase === "lobby") showLobby(msg);
        else refresh?.(msg);
        return;
      }
      case "secret":
        party.secret = msg;
        if (state && state.round === msg.n) screens.secret ? screens.secret(party, state) : enterPhase(state);
        return;
      default:
        screens.message?.(party, msg, state);
    }
  };

  function enterPhase(s: RoomState) {
    stopPhase();
    stopPhase = () => {};
    refresh = null;
    if (s.phase !== "board") overlay.classList.add("hidden");
    if (s.phase === "lobby") podiumShown = false;
    switch (s.phase) {
      case "lobby":
        return showLobby(s);
      case "intro":
        stage.replaceChildren(
          h(
            "div",
            { class: "phase-banner pop-in" },
            h("h2", null, s.round > 1 ? t.roundOf(s.round, s.rounds) : screens.title()),
            h("p", null, screens.intro(s.round <= 1)),
          ),
        );
        return;
      case "board":
        overlay.replaceChildren(scoreboardView(standings(party.people(s)), s.round, s.rounds, host ? 8 : 5, false, t.roundOf(s.round, s.rounds)));
        overlay.classList.remove("hidden");
        return;
      case "end":
        return showEnd(s);
      default:
        return screens.phase(party, s);
    }
  }

  function showLobby(s: RoomState) {
    const list = party.people(s);
    stage.replaceChildren(host ? hostLobby(session.code, list, conn, test ? { bots: true, min: 1 } : { bots: false, min: 3 }) : playerLobby(session.code, list, conn));
  }

  function showEnd(s: RoomState) {
    const order = standings(party.people(s));
    if (!podiumShown) sfx.end();
    if (host) {
      stage.replaceChildren(hostEnd(order, conn, frame.done, podiumView(order, false)));
      if (!podiumShown) playPodium(clock, order.length, () => stage.isConnected);
    } else {
      const me = order.find((p) => p.isMe);
      const line = me && screens.endLine?.(me);
      stage.replaceChildren(playerEnd(order, conn, frame.done, line ? h("p", { class: "muted" }, line) : null));
    }
    podiumShown = true;
  }

  return () => {
    stopPhase();
    clock.stop();
    conn.close();
  };
}

/** A big "+150" (or "no points") for this round, on the phones. */
export function gainedLine(me: PlayerInfo | undefined) {
  const n = me?.gained ?? 0;
  return n ? h("span", { class: "sol-gain" }, `+${n}`) : h("span", { class: "muted" }, t.party.noPoints);
}

/** A result card on the phones: right or wrong, a big line, smaller lines. */
export function resultCard(good: boolean | null, title: string, ...lines: (HTMLElement | string | null)[]) {
  return h(
    "div",
    { class: `draw-results card pop-in pt-result${good === true ? " right" : good === false ? " wrong" : ""}` },
    h("b", { class: "pt-result-title" }, title),
    lines.map((l) => (typeof l === "string" ? h("p", null, l) : l)),
    h("p", { class: "muted" }, t.drawLookUp),
  );
}
