import { isMuted } from "../data/storage";
import { t } from "../i18n";
import { LOBBY_REACTIONS, type ServerMsg } from "../net/protocol";
import type { RoomConnection } from "../net/rooms";
import { h } from "../ui/dom";
import { sfx } from "../ui/sfx";
import type { RoomPerson } from "./liveShell";

// What makes the wait in a room's lobby fun: on the big screen the players walk about a
// meadow (sail, in the ark game), jump and react when their phones say so, a Bible fact
// changes every few seconds, there is music, and everybody fills a bar together by tapping
// their phones, for a Bible reason that fits the game (`LobbyTheme`). Every lobby
// render calls these again (on every state), so what lives longer than one render (the
// walkers, the music, the bar) is kept per connection.

const MUSIC_KEY = "zabible.lobbyMusic";
/** Music on, unless turned off here (or all sound is off and it was never turned on). */
const musicOn = () => {
  const v = localStorage.getItem(MUSIC_KEY);
  return v ? v === "1" : !isMuted();
};

/** Which game the room plays: the shared bar's story, and the scene (the ark game sails). */
export type LobbyTheme = "ark" | "redsea" | "solomon" | "draw" | "party";

/** The bar's look per game: what moves along it (one per few taps), where it gets to, its colours. */
const BAR: Record<LobbyTheme, { tips: string[]; goal: string }> = {
  ark: { tips: ["🐘", "🦒", "🦁", "🐑", "🐒", "🐢", "🐫", "🦓", "🐄", "🐇"], goal: "🚢" },
  redsea: { tips: ["💨"], goal: "🌊" },
  solomon: { tips: ["🧱"], goal: "🏛️" },
  draw: { tips: ["🖌️"], goal: "🧥" },
  party: { tips: ["🎺"], goal: "🏰" },
};

/** The race's runners come without legs too (`runner-body-*`): the lobby draws the legs, walking. */
const bodyOf = (img: string) => (/\/runner-[a-z]+\.webp$/.test(img) ? img.replace(/\/runner-([a-z]+)\.webp$/, "/runner-body-$1.webp") : null);

/** Confetti over the whole screen. */
function confetti(n = 70) {
  const box = h("div", { class: "lf-confetti" });
  const colors = ["#ffd166", "#ef476f", "#06d6a0", "#118ab2", "#a0c4ff", "#f28482"];
  for (let i = 0; i < n; i++) {
    box.append(
      h("i", {
        style: `left:${Math.random() * 100}%;background:${colors[i % colors.length]};--d:${1.6 + Math.random() * 1.4}s;--w:${(Math.random() - 0.5) * 160}px;animation-delay:${Math.random() * 0.5}s`,
      }),
    );
  }
  document.body.append(box);
  setTimeout(() => box.remove(), 3600);
}

/** The shared tap bar: its story, the fill, and something moving along it to the goal. */
function meterView(theme: LobbyTheme, hint: string | null) {
  const text = t.lobbyBar[theme];
  const look = BAR[theme];
  const fill = h("div", { class: "lf-meter-fill" });
  const tip = h("span", { class: "lf-meter-tip" }, look.tips[0]);
  const label = h("b", { class: "lf-meter-title" }, text.title);
  const el = h(
    "div",
    { class: `lf-meter ${theme}` },
    label,
    h("span", { class: "lf-meter-ref" }, text.ref),
    hint ? h("span", { class: "lf-meter-hint" }, hint) : null,
    h("div", { class: "lf-meter-row" }, h("div", { class: "lf-meter-bar" }, fill, tip), h("span", { class: "lf-meter-goal" }, look.goal)),
  );
  return {
    el,
    set(v: number, of: number) {
      const pct = Math.min(100, (v / Math.max(1, of)) * 100);
      fill.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
      tip.style.left = `${pct}%`;
      const next = look.tips[Math.floor(v / 4) % look.tips.length];
      if (tip.textContent !== next) tip.textContent = next;
    },
    done() {
      label.textContent = text.done;
      el.classList.add("full");
      setTimeout(() => {
        label.textContent = text.title;
        el.classList.remove("full");
      }, 2600);
    },
  };
}

// ---- The big screen

interface Walker {
  el: HTMLElement;
  /** Turned to face where it goes. */
  fig: HTMLElement;
  x: number;
  dir: number;
  speed: number;
  rest: number;
  /** Walking in: where it stops. */
  to?: number;
  bot: boolean;
  gone?: boolean;
}

class HostFun {
  readonly scene: HTMLElement;
  readonly fact = h("div", { class: "lf-fact card" });
  readonly meter: ReturnType<typeof meterView>;
  readonly musicBtn: HTMLButtonElement;
  private walkers = new Map<string, Walker>();
  private first = true;
  private audio: HTMLAudioElement | null = null;
  private running = false;
  private last = 0;
  private factOrder: number[] = [];
  private factAt = 0;
  private soundAt = 0;
  private of = 1;

  constructor(conn: RoomConnection, theme: LobbyTheme) {
    this.scene = h("div", { class: `lf-scene${theme === "ark" ? " sea" : ""}` }, h("div", { class: "lf-hills" }));
    this.meter = meterView(theme, t.lobbyTapHint);
    conn.listen((msg) => this.onMsg(msg));
    this.musicBtn = h("button", { class: "btn icon-btn small light lf-music", onclick: () => this.toggleMusic() }) as HTMLButtonElement;
    this.paintMusic();
    this.meter.set(0, 1);
  }

  /** Who is in now (called on every lobby render). */
  sync(people: RoomPerson[]) {
    const size = people.length > 30 ? 40 : people.length > 12 ? 52 : 66;
    this.scene.style.setProperty("--size", `${size}px`);
    const ids = new Set(people.map((p) => p.id));
    for (const [id, w] of this.walkers) {
      if (ids.has(id) || w.gone) continue;
      w.gone = true;
      w.el.classList.add("leaving");
      setTimeout(() => {
        w.el.remove();
        this.walkers.delete(id);
      }, 450);
    }
    for (const p of people) {
      const w = this.walkers.get(p.id);
      if (w) {
        w.el.classList.toggle("off", !p.on);
        continue;
      }
      this.add(p, !this.first);
    }
    this.first = false;
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      requestAnimationFrame((now) => this.frame(now));
    }
    if (musicOn()) this.play();
  }

  private add(p: RoomPerson, entering: boolean) {
    const body = bodyOf(p.img);
    // a runner without legs, and two legs that walk; anything else (an ark) as it is
    const fig = body
      ? h("div", { class: "lf-fig legs" }, h("i", { class: "lf-leg a" }), h("i", { class: "lf-leg b" }), h("img", { src: body, alt: "" }))
      : h("div", { class: "lf-fig" }, h("img", { src: p.img, alt: "" }));
    const lane = Math.random();
    const el = h(
      "div",
      { class: `lf-walker${entering ? " entering" : ""}${p.on ? "" : " off"}`, style: `--pc:${p.css};bottom:${8 + lane * 34}px;z-index:${100 - Math.round(lane * 50)}` },
      h("div", { class: "lf-body" }, fig),
      h("span", { class: "lf-name" }, p.name),
    );
    const fromLeft = Math.random() < 0.5;
    const w: Walker = {
      el,
      fig,
      x: entering ? (fromLeft ? -0.04 : 1.04) : 0.06 + Math.random() * 0.88,
      dir: entering && !fromLeft ? -1 : Math.random() < 0.5 ? -1 : 1,
      speed: entering ? 0.16 : 0.03 + Math.random() * 0.04,
      rest: entering ? 0 : Math.random() * 3,
      to: entering ? 0.1 + Math.random() * 0.8 : undefined,
      bot: p.bot,
    };
    if (entering) this.noise(sfx.join, 0);
    this.walkers.set(p.id, w);
    this.place(w);
    this.scene.append(el);
  }

  private place(w: Walker) {
    w.el.style.left = `${w.x * 100}%`;
    w.fig.style.scale = w.dir < 0 ? "-1 1" : "1 1";
  }

  private frame(now: number) {
    if (!this.scene.isConnected) {
      this.running = false;
      this.audio?.pause();
      return;
    }
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    for (const w of this.walkers.values()) {
      if (w.gone) continue;
      if (w.rest > 0) {
        w.rest -= dt;
        w.el.classList.remove("walking");
        continue;
      }
      w.el.classList.add("walking");
      w.x += w.dir * w.speed * dt;
      if (w.to !== undefined) {
        if ((w.x - w.to) * w.dir >= 0) {
          w.to = undefined;
          w.el.classList.remove("entering");
          w.speed = 0.03 + Math.random() * 0.04;
          w.rest = 1 + Math.random() * 2;
        }
        this.place(w);
        continue;
      }
      if (w.x > 0.96) w.dir = -1;
      if (w.x < 0.04) w.dir = 1;
      // bots have fun too, now and then
      if (w.bot && Math.random() < dt * 0.04) this.jump(w);
      // now and then stop for a while, or turn round
      if (Math.random() < dt * 0.25) {
        w.rest = 1 + Math.random() * 3;
        if (Math.random() < 0.5) w.dir *= -1;
      }
      this.place(w);
    }
    if (now - this.factAt > 10_000) this.nextFact(now);
    requestAnimationFrame((n) => this.frame(n));
  }

  private nextFact(now: number) {
    this.factAt = now;
    const facts = t.lobbyFacts;
    if (!facts.length) return;
    if (!this.factOrder.length) this.factOrder = facts.map((_, i) => i).sort(() => Math.random() - 0.5);
    const [text, ref] = facts[this.factOrder.pop()!] ?? ["", ""];
    this.fact.replaceChildren(
      h(
        "div",
        { class: "lf-fact-in" },
        h("span", { class: "lf-fact-label" }, t.didYouKnow),
        h("p", { class: "lf-fact-text" }, text),
        ref ? h("span", { class: "lf-fact-ref" }, ref) : null,
      ),
    );
  }

  /** A sound, but not a storm of them when many phones tap at once. */
  private noise(play: () => void, gap = 120) {
    const now = performance.now();
    if (now - this.soundAt < gap) return;
    this.soundAt = now;
    play();
  }

  private jump(w: Walker) {
    w.el.classList.remove("jump");
    void w.el.offsetWidth;
    w.el.classList.add("jump");
  }

  private onMsg(msg: ServerMsg) {
    if (msg.t === "fx") {
      const w = this.walkers.get(msg.id);
      if (!w || w.gone) return;
      if (msg.k === "jump") {
        this.jump(w);
        this.noise(sfx.boing);
      } else if (msg.k === "react") {
        const bubble = h("span", { class: "lf-react" }, LOBBY_REACTIONS[msg.e ?? 0] ?? "");
        w.el.append(bubble);
        setTimeout(() => bubble.remove(), 1800);
        this.noise(sfx.pop);
      }
    } else if (msg.t === "meter") {
      this.of = msg.of;
      this.meter.set(msg.v, msg.of);
      if (msg.full && this.scene.isConnected) {
        this.meter.done();
        confetti();
        sfx.end();
        for (const w of this.walkers.values()) this.jump(w);
        setTimeout(() => this.meter.set(0, this.of), 1200);
      }
    }
  }

  // ---- Music

  private play() {
    this.audio ??= Object.assign(new Audio(`${import.meta.env.BASE_URL}audio/lobby.mp3`), { loop: true, volume: 0.35 });
    if (!this.audio.paused) return;
    this.audio.play().catch(() => {
      // no sound before the first touch: start on it
      const retry = () => {
        if (musicOn() && this.scene.isConnected) void this.audio?.play().catch(() => {});
      };
      document.addEventListener("pointerdown", retry, { once: true });
    });
  }

  private toggleMusic() {
    localStorage.setItem(MUSIC_KEY, musicOn() ? "0" : "1");
    if (musicOn()) this.play();
    else this.audio?.pause();
    this.paintMusic();
  }

  private paintMusic() {
    const on = musicOn();
    this.musicBtn.textContent = on ? "🔊" : "🔇";
    this.musicBtn.setAttribute("aria-label", on ? t.musicOn : t.musicOff);
    this.musicBtn.title = on ? t.musicOn : t.musicOff;
    this.musicBtn.classList.toggle("muted", !on);
  }
}

const hosts = new WeakMap<RoomConnection, HostFun>();

/** The big screen's lobby fun for this room (the same parts on every render). */
export function hostFun(conn: RoomConnection, people: RoomPerson[], theme: LobbyTheme): HostFun {
  let fun = hosts.get(conn);
  if (!fun) hosts.set(conn, (fun = new HostFun(conn, theme)));
  fun.sync(people);
  return fun;
}

// ---- The phones

class PlayerFun {
  private pending = 0;
  private flushTimer = 0;
  private v = 0;
  private of = 1;
  private meter: ReturnType<typeof meterView> | null = null;
  private jumpAt = 0;
  private reactAt = 0;

  constructor(
    private conn: RoomConnection,
    private theme: LobbyTheme,
  ) {
    conn.listen((msg) => {
      if (msg.t !== "meter") return;
      this.v = msg.v;
      this.of = msg.of;
      this.meter?.set(this.v + this.pending, this.of);
      if (msg.full && this.meter?.el.isConnected) {
        this.meter.done();
        confetti(40);
        sfx.correct();
        navigator.vibrate?.(120);
        setTimeout(() => this.meter?.set(this.pending, this.of), 1200);
      }
    });
  }

  /** Your character: tap it and it jumps (on the big screen too). */
  sprite(me: RoomPerson): HTMLElement {
    const img = h("img", { class: "live-me-ark", src: me.img, alt: "" });
    const btn = h(
      "button",
      {
        class: "lf-me",
        "aria-label": t.lobbyTapMe,
        onpointerdown: () => {
          btn.classList.remove("jump");
          void btn.offsetWidth;
          btn.classList.add("jump");
          sfx.boing();
          const now = performance.now();
          if (now - this.jumpAt < 200) return;
          this.jumpAt = now;
          this.conn.send({ t: "fx", k: "jump" });
        },
      },
      img,
    );
    return h("div", { class: "lf-me-box" }, btn, h("span", { class: "lf-me-hint" }, t.lobbyTapMe));
  }

  /** Reactions that pop up over your character on the big screen. */
  reactions(): HTMLElement {
    return h(
      "div",
      { class: "lf-reacts", role: "group", "aria-label": t.lobbyReact },
      LOBBY_REACTIONS.map((e, i) => {
        const b = h(
          "button",
          {
            class: "lf-react-btn",
            onclick: () => {
              const now = performance.now();
              if (now - this.reactAt < 250) return;
              this.reactAt = now;
              this.conn.send({ t: "fx", k: "react", e: i });
              sfx.pop();
              const fly = h("span", { class: "lf-react" }, e);
              b.append(fly);
              setTimeout(() => fly.remove(), 1500);
            },
          },
          e,
        );
        return b;
      }),
    );
  }

  /** The shared bar and the big Tap! button. */
  tapGame(): HTMLElement {
    this.meter = meterView(this.theme, null);
    this.meter.set(this.v + this.pending, this.of);
    const btn = h(
      "button",
      {
        class: "btn primary lf-tap",
        onpointerdown: (e: PointerEvent) => {
          e.preventDefault();
          this.pending++;
          this.meter?.set(this.v + this.pending, this.of);
          btn.classList.remove("hit");
          void btn.offsetWidth;
          btn.classList.add("hit");
          this.flushTimer ||= window.setTimeout(() => this.flush(), 250);
        },
      },
      `${BAR[this.theme].tips[0]} ${t.lobbyTapButton}`,
    );
    return h("div", { class: "lf-tapgame" }, this.meter.el, btn);
  }

  private flush() {
    this.flushTimer = 0;
    const n = Math.min(12, this.pending);
    if (!n) return;
    this.pending -= n;
    this.v += n;
    this.conn.send({ t: "fx", k: "tap", n });
    if (this.pending) this.flushTimer = window.setTimeout(() => this.flush(), 250);
  }
}

const players = new WeakMap<RoomConnection, PlayerFun>();

/** A phone's lobby fun for this room. */
export function playerFun(conn: RoomConnection, theme: LobbyTheme): PlayerFun {
  let fun = players.get(conn);
  if (!fun) players.set(conn, (fun = new PlayerFun(conn, theme)));
  return fun;
}
