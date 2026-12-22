import { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { QUIZ_GRACE_MS, type DrawItem, type PlayerInfo, type RoomState, type ServerMsg } from "../../net/protocol";
import { saveSession, type LiveSession, type RoomConnection } from "../../net/rooms";
import { hostEnd, hostLobby, liveFrame, playerEnd, playerLobby, type RoomPerson } from "../../screens/liveShell";
import { h, svg } from "../../ui/dom";
import { ANSWER_ICONS, ICON_CHECK } from "../../ui/icons";
import { sfx } from "../../ui/sfx";
import { COLORS } from "../ark/rules";
import { redseaSprite } from "../redsea/runners";
import { playPodium, podiumView, scoreboardView } from "../solomon/solomon";
import { drawPad, drawingView } from "./canvas";
import { DRAW_GRACE_MS, GUESS_SECONDS, type Drawing } from "./rules";

type HostSession = Extract<LiveSession, { role: "host" }>;
type PlayerSession = Extract<LiveSession, { role: "player" }>;

interface Person extends RoomPerson {
  score: number;
  /** Points won in this round (after the guesses), and the place before them. */
  gained: number;
  before: number;
  sprite: HTMLImageElement;
  cheer: string;
  roundCorrect: number;
  totalCorrect: number;
  /** Finished drawing / chose a scene (undefined: not playing this part). */
  done?: boolean;
}

function toPeople(infos: PlayerInfo[], meId: string | null, items: DrawItem[] = []): Person[] {
  const people = infos.map((p): Person => {
    const [color, css] = COLORS[p.color % COLORS.length];
    const sprite = redseaSprite(`runner-${color}`);
    const gained = items.reduce((n, it) => n + (it.a === p.id && !it.v ? it.ap : 0) + (it.g === p.id ? it.gp : 0), 0);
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
      gained,
      before: 0,
      roundCorrect: p.correct,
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

export const startDrawHost = (root: HTMLElement, session: HostSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startDrawLive(root, session, conn, leave);
export const startDrawPlayer = (root: HTMLElement, session: PlayerSession, conn: RoomConnection, leave: (message?: string) => void) =>
  startDrawLive(root, session, conn, leave);

/** A time bar that empties in `seconds`, starting with `left` seconds to go. */
function timeBar(clock: Clock, seconds: number, left: number, onTick?: (left: number) => void) {
  const fill = h("div", { class: "quiz-time-fill" });
  const text = h("span", { class: "quiz-time-text" });
  const el = h("div", { class: "quiz-time" }, fill, text);
  const endsAt = clock.time + left;
  const off = clock.onFrame(() => {
    if (!el.isConnected) return off();
    const l = Math.max(0, endsAt - clock.time);
    fill.style.width = `${(l / seconds) * 100}%`;
    fill.classList.toggle("hurry", l <= 5);
    text.textContent = String(Math.ceil(l));
    onTick?.(l);
  });
  return el;
}

/**
 * Draw the Word in a live room. Phones: draw your scene, then guess somebody else's drawing.
 * The host's screen: who has finished, then every drawing of the round (the host can cancel
 * one with letters or numbers), the scoreboard and the podium.
 */
function startDrawLive(root: HTMLElement, session: LiveSession, conn: RoomConnection, leave: (message?: string) => void): () => void {
  const host = session.role === "host";
  const clock = new Clock();
  const frame = liveFrame(root, session, conn, leave, "draw-game");
  const { stage, overlay } = frame;
  let meId: string | null = null;
  let scenes: [string, string][] = [];
  /** Test mode room: bots allowed, one person can start. */
  let test = false;
  let state: RoomState | null = null;
  /** This round's scene and drawing on this phone. */
  let mine: { n: number; s: number; d: Drawing; sent: boolean } | null = null;
  /** The drawing to guess on this phone. */
  let guess: { n: number; d: Drawing; o: number[]; pick?: number } | null = null;
  /** Hosts: every drawing of the round, by artist. */
  let shown: { n: number; d: Map<string, Drawing> } | null = null;
  /** Updates the screen of the phase on show when the state changes without changing phase. */
  let refresh: ((s: RoomState) => void) | null = null;
  let stopPhase = () => {};
  let podiumShown = false;
  stage.append(h("div", { class: "phase-banner" }, h("p", null, t.connecting)));

  conn.onMessage = (msg: ServerMsg) => {
    if (frame.handleExit(msg)) return;
    switch (msg.t) {
      case "welcome":
        scenes = msg.opts?.scenes ?? [];
        test = !!msg.opts?.test;
        if (session.role === "player") {
          meId = msg.id ?? null;
          session.token = msg.token;
          saveSession(session);
        }
        return;
      case "state": {
        const prev = state;
        state = msg;
        frame.codePill?.classList.toggle("hidden", ["lobby", "draw", "guess"].includes(msg.phase));
        if (prev?.phase !== msg.phase || prev?.round !== msg.round) enterPhase(msg);
        else if (msg.phase === "lobby") showLobby(msg);
        else refresh?.(msg);
        return;
      }
      case "dprompt":
        if (!mine || mine.n !== msg.n) mine = { n: msg.n, s: msg.s, d: msg.d ?? [], sent: false };
        if (state?.phase === "draw" && state.round === msg.n) enterPhase(state);
        return;
      case "dguess":
        guess = { n: msg.n, d: msg.d, o: msg.o, pick: msg.pick };
        if (state?.phase === "guess" && state.round === msg.n) enterPhase(state);
        return;
      case "dshow":
        shown = { n: msg.n, d: new Map(msg.d) };
        if (state && (state.phase === "reveal" || state.phase === "board") && state.round === msg.n) showGallery(state, true);
        return;
    }
  };

  const people = (s: RoomState) => toPeople(s.players, meId, s.dr?.items);
  const scene = (i: number) => scenes[i] ?? ["?", ""];

  function enterPhase(s: RoomState) {
    stopPhase();
    stopPhase = () => {};
    refresh = null;
    if (s.phase !== "board") overlay.classList.add("hidden");
    if (s.phase === "lobby") podiumShown = false;
    switch (s.phase) {
      case "lobby":
        return showLobby(s);
      case "intro": {
        const dr = s.dr;
        stage.replaceChildren(
          h(
            "div",
            { class: "phase-banner pop-in" },
            h("h2", null, dr && dr.n > 1 ? t.roundOf(dr.n, dr.total) : t.games.draw.title),
            h("p", null, dr && dr.n > 1 ? t.drawNextRound : t.drawIntro),
          ),
        );
        return;
      }
      case "draw":
        return host ? showProgress(s, t.drawEveryone) : showDraw(s);
      case "guess":
        return host ? showProgress(s, t.drawGuessing) : showGuess(s);
      case "reveal":
        return host ? showGallery(s, false) : showResult(s);
      case "board": {
        const dr = s.dr;
        if (!dr) return;
        overlay.replaceChildren(scoreboardView(standings(people(s)), dr.n, dr.total, host ? 8 : 5, false, t.roundOf(dr.n, dr.total)));
        overlay.classList.remove("hidden");
        if (host) refresh = (x) => showGallery(x, true);
        return;
      }
      case "end":
        return showEnd(s);
    }
  }

  function showLobby(s: RoomState) {
    const list = people(s);
    stage.replaceChildren(
      host ? hostLobby(session.code, list, conn, test ? { bots: true, min: 1, theme: "draw" } : { bots: false, min: 2, theme: "draw" }) : playerLobby(session.code, list, conn, "draw"),
    );
  }

  function waitCard(text: string, extra?: HTMLElement | null) {
    stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("p", null, text), extra ?? null));
  }

  // ---- Host: who has finished

  function showProgress(s: RoomState, title: string) {
    const seconds = s.phase === "draw" ? (s.dr?.seconds ?? 90) : GUESS_SECONDS;
    const left = Math.max(0, (s.left - (s.phase === "draw" ? DRAW_GRACE_MS : QUIZ_GRACE_MS)) / 1000);
    const count = h("p", { class: "draw-count" });
    const grid = h("div", { class: "host-quiz-grid" });
    const fill = (x: RoomState) => {
      const list = people(x).filter((p) => p.done !== undefined);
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
      h(
        "div",
        { class: "host-quiz" },
        h("h2", { class: "host-title" }, title),
        s.phase === "draw" ? h("p", { class: "draw-rule" }, t.drawNoLetters) : null,
        timeBar(clock, seconds, left),
        count,
        grid,
      ),
    );
  }

  // ---- Phone: drawing

  function showDraw(s: RoomState) {
    const dr = s.dr;
    const me = s.players.find((p) => p.id === meId);
    if (!dr || !mine || mine.n !== s.round) return waitCard(me?.done === undefined && !mine ? t.drawWaitRound : t.connecting);
    const my = mine;
    const [text, ref] = scene(my.s);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const send = (done: boolean) => {
      clearTimeout(timer);
      timer = undefined;
      conn.send({ t: "drw", n: my.n, d: my.d, done });
    };
    const pad = drawPad(my.d, (d) => {
      my.d = d.map((x) => x.slice());
      // the room keeps the latest drawing (if time runs out or the phone reconnects)
      if (timer === undefined) timer = setTimeout(() => send(false), 1200);
    });
    const status = h("div", { class: "draw-status" });
    const finish = () => {
      if (my.sent) return;
      my.sent = true;
      my.d = pad.drawing().map((x) => x.slice());
      send(true);
      sfx.tap();
      lockUp();
    };
    const doneBtn = h("button", { class: "btn primary big draw-done", onclick: finish }, t.drawDone);
    const lockUp = () => {
      pad.lock(true);
      doneBtn.remove();
      status.replaceChildren(h("span", { class: "sol-locked pop-in" }, t.drawSent), countText(s));
      refresh = (x) => status.lastElementChild?.replaceWith(countText(x));
    };
    const left = Math.max(0, (s.left - DRAW_GRACE_MS) / 1000);
    let lastTick = -1;
    const bar = timeBar(clock, dr.seconds, left, (l) => {
      const sec = Math.ceil(l);
      if (sec <= 5 && sec > 0 && sec !== lastTick && !my.sent) {
        lastTick = sec;
        sfx.tick();
      }
      if (l <= 0 && !my.sent) finish();
    });
    stage.replaceChildren(
      h(
        "div",
        { class: "draw-phase" },
        h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.roundOf(dr.n, dr.total)), bar),
        h(
          "div",
          { class: "draw-scene card pop-in" },
          h("span", { class: "draw-scene-label" }, t.drawYourScene),
          h("b", { class: "draw-scene-text" }, text),
          ref ? h("span", { class: "draw-scene-ref" }, ref) : null,
          h("span", { class: "draw-rule small" }, t.drawNoLetters),
        ),
        pad.el,
        h("div", { class: "draw-foot" }, status, doneBtn),
      ),
    );
    if (my.sent) lockUp();
    stopPhase = () => {
      // time is up on the room's side: whatever is drawn goes now
      if (!my.sent && timer !== undefined) send(false);
      clearTimeout(timer);
    };
  }

  const countText = (s: RoomState) => {
    const list = s.players.filter((p) => p.done !== undefined);
    return h("span", { class: "sol-count" }, t.drawFinished(list.filter((p) => p.done).length, list.length));
  };

  // ---- Phone: guessing

  function showGuess(s: RoomState) {
    const me = s.players.find((p) => p.id === meId);
    if (!guess || guess.n !== s.round) return waitCard(me?.done === undefined ? t.drawNothingToGuess : t.connecting);
    const g = guess;
    let locked = g.pick !== undefined;
    const shownAt = clock.time;
    const left = Math.max(0, (s.left - QUIZ_GRACE_MS) / 1000);
    const elapsed = () => GUESS_SECONDS - left + (clock.time - shownAt);
    const status = h("div", { class: "sol-status" });
    const buttons = g.o.map((si, i) =>
      h(
        "button",
        { class: `answer answer-${i}`, onclick: () => choose(i) },
        svg(ANSWER_ICONS[i], "answer-icon"),
        h("span", { class: "answer-text" }, scene(si)[0]),
      ),
    );
    const mark = (i: number) => {
      buttons.forEach((b, j) => {
        b.disabled = true;
        b.classList.add(j === i ? "is-picked" : "is-dim");
      });
      status.replaceChildren(h("span", { class: "sol-locked pop-in" }, t.solomonLocked), countText(s));
      refresh = (x) => status.lastElementChild?.replaceWith(countText(x));
    };
    const choose = (i: number) => {
      if (locked) return;
      locked = true;
      g.pick = i;
      conn.send({ t: "dpick", n: g.n, a: i, at: Math.round(elapsed() * 100) / 100 });
      sfx.tap();
      mark(i);
    };
    let lastTick = -1;
    const bar = timeBar(clock, GUESS_SECONDS, left, (l) => {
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
    window.addEventListener("keydown", onKey);
    stopPhase = () => window.removeEventListener("keydown", onKey);
    stage.replaceChildren(
      h(
        "div",
        { class: "draw-phase guess" },
        h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.drawGuessTitle), bar),
        h("div", { class: "draw-board-wrap view" }, drawingView(g.d, 2)),
        status,
        h("div", { class: "answers draw-answers count-3" }, buttons),
      ),
    );
    if (g.pick !== undefined) mark(g.pick);
  }

  // ---- Every drawing of the round

  /** Host: the gallery (again, keeping the drawings still, when `quiet`). */
  function showGallery(s: RoomState, quiet: boolean) {
    const dr = s.dr;
    if (!dr?.items) return;
    const list = people(s);
    const who = (id: string) => list.find((p) => p.id === id);
    const chip = (p: Person | undefined) =>
      p ? h("span", { class: "player-chip", style: `--pc:${p.css}` }, h("img", { src: p.img, alt: "" }), h("b", null, p.name)) : null;
    const cards = dr.items.map((it) => {
      const d = shown?.n === dr.n ? shown.d.get(it.a) : undefined;
      const ok = !!it.g && it.pick === it.s;
      const guesser = who(it.g);
      return h(
        "div",
        { class: `draw-card card${it.v ? " void" : ""}${ok ? " ok" : ""}` },
        h(
          "div",
          { class: "draw-card-pic" },
          d ? drawingView(d, quiet ? 0 : 1.6) : h("div", { class: "draw-empty" }, it.empty ? t.drawEmpty : "…"),
          it.v ? h("span", { class: "draw-void-stamp" }, t.drawVoided) : null,
        ),
        h("b", { class: "draw-card-scene" }, scene(it.s)[0]),
        h("div", { class: "draw-card-who" }, chip(who(it.a)), it.ap && !it.v ? h("span", { class: "sol-gain small" }, `+${it.ap}`) : null),
        h(
          "div",
          { class: "draw-card-guess" },
          guesser
            ? [
                h("span", { class: `draw-mark ${ok ? "right" : "wrong"}` }, ok ? "✓" : "✗"),
                chip(guesser),
                it.gp ? h("span", { class: "sol-gain small" }, `+${it.gp}`) : null,
                !ok && it.pick >= 0 ? h("span", { class: "draw-picked" }, `“${scene(it.pick)[0]}”`) : null,
              ]
            : h("span", { class: "muted" }, t.drawNobodyGuessed),
        ),
        it.empty || !it.ap
          ? null
          : h(
              "button",
              { class: `btn small ${it.v ? "light" : "danger"} draw-void-btn`, onclick: () => conn.send({ t: "dvoid", id: it.a, on: !it.v }) },
              it.v ? t.drawUnvoid : t.drawVoid,
            ),
      );
    });
    const view = h(
      "div",
      { class: "draw-gallery" },
      h(
        "div",
        { class: "draw-gallery-head" },
        h("h2", { class: "host-title" }, t.drawRevealTitle(dr.n)),
        h("button", { class: "btn primary", onclick: () => conn.send({ t: "next" }) }, t.drawNext),
      ),
      h("p", { class: "draw-void-hint" }, t.drawVoidHint),
      h("div", { class: "draw-gallery-grid" }, cards),
    );
    const scroll = stage.querySelector(".draw-gallery")?.scrollTop ?? 0;
    stage.replaceChildren(view);
    view.scrollTop = scroll;
    if (!quiet) sfx.reveal(1);
    refresh = (x) => showGallery(x, true);
  }

  /** Phone: how your drawing and your guess went. */
  function showResult(s: RoomState) {
    const items = s.dr?.items ?? [];
    const list = people(s);
    const name = (id: string) => list.find((p) => p.id === id)?.name ?? "?";
    const myItem = items.find((it) => it.a === meId);
    const myGuess = items.find((it) => it.g === meId);
    const rows: HTMLElement[] = [];
    if (myItem) {
      const ok = !!myItem.g && myItem.pick === myItem.s;
      const line = myItem.empty
        ? t.drawEmpty
        : myItem.v
          ? t.drawVoidedYou
          : !myItem.g
            ? t.drawNobodyHad
            : ok
              ? t.drawGuessedIt(name(myItem.g))
              : t.drawMissedIt(name(myItem.g));
      rows.push(
        h(
          "div",
          { class: `draw-res${ok && !myItem.v ? " right" : ""}` },
          h("span", { class: "draw-res-label" }, t.drawYourDrawing),
          mine && mine.n === s.round && !myItem.empty ? h("div", { class: "draw-res-pic" }, drawingView(mine.d)) : null,
          h("b", null, line),
          ok && !myItem.v ? h("span", { class: "sol-gain" }, `+${myItem.ap}`) : null,
        ),
      );
    }
    if (myGuess) {
      const ok = myGuess.pick === myGuess.s;
      rows.push(
        h(
          "div",
          { class: `draw-res${ok ? " right" : " wrong"}` },
          h("span", { class: "draw-res-label" }, t.drawYourGuess),
          h("b", null, ok ? t.solomonRight : myGuess.pick < 0 ? t.timeUp : t.solomonWrong),
          ok ? h("span", { class: "sol-gain" }, `+${myGuess.gp}`) : h("span", null, t.drawItWas(scene(myGuess.s)[0])),
        ),
      );
    }
    if (!rows.length) return waitCard(t.drawLookUp);
    const good = (myGuess ? myGuess.pick === myGuess.s : true) && (!myItem || (!!myItem.ap && !myItem.v));
    good ? sfx.correct() : sfx.wrong();
    stage.replaceChildren(h("div", { class: "draw-results card pop-in" }, rows, h("p", { class: "muted" }, t.drawLookUp)));
  }

  // ---- End

  function showEnd(s: RoomState) {
    const order = standings(people(s));
    if (!podiumShown) sfx.end();
    if (host) {
      stage.replaceChildren(hostEnd(order, conn, frame.done, podiumView(order, false)));
      if (!podiumShown) playPodium(clock, order.length, () => stage.isConnected);
    } else {
      const me = order.find((p) => p.isMe);
      const extra = me ? h("p", { class: "muted" }, `${t.drawRightGuesses}: ${me.totalCorrect}`) : null;
      stage.replaceChildren(playerEnd(order, conn, frame.done, extra));
    }
    podiumShown = true;
  }

  return () => {
    stopPhase();
    clock.stop();
    conn.close();
  };
}
