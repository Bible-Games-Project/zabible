import type { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { h, svg } from "../../ui/dom";
import { ICON_BOLT } from "../../ui/icons";
import { sfx } from "../../ui/sfx";
import {
  HITS,
  HIT_OF,
  INK_TIME,
  JUMP_TIME,
  PATH_W,
  REVERSED_TIME,
  RUNNER_R,
  BRAKE,
  RUN_SPEED,
  SAFE,
  SAND_PULL,
  SAND_SLOW,
  SIDE_SPEED,
  SPIT_BACK,
  SPLASH_HALF,
  TURBO_BOOST,
  TURBO_TIME,
  WEED_SLOW,
  blocksX,
  hits,
  obstacleAt,
  rng,
  type HitKind,
  type Obstacle,
  type ObstaclePos,
} from "./rules";
import { metres, raceOrder, redseaSprite, type Runner } from "./runners";

/** The race clock runs only while running, so the obstacles carry on where they stopped. */
export interface Race {
  time: number;
  finishers: number;
  /** World y of the far shore (the length chosen for this race). */
  track: number;
}

export interface RunOptions {
  /** First run: how to move. */
  hint: boolean;
  /** Bonus buttons (every run after the first quiz). */
  bonuses: boolean;
  /** The race is over as soon as somebody reaches the far shore. */
  endOnFirst: boolean;
}

/** A jump: an arc over a little hurdle. */
export const ICON_JUMP = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="M3 19c3-11 12-13 16-7"/><path fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" d="M15 11.5l4.3.8.6-4.3"/><path fill="currentColor" d="M9 18h6v3H9z"/></svg>`;

const SAND = "#f3d79c";
const SAND_DARK = "rgba(196,150,80,0.35)";
const SKIN = "#f5aa63";
const SHOE = "#6e4931";
const SOLE = "#9a6a45";
/** Squashed by a boulder: share of the stun when you swap from in front of the rock to past it (while invisible). */
const SQUASH_SWAP = 0.4;
const CONFETTI = ["#ef4d5a", "#3d8bff", "#ffd23f", "#2fb760", "#9b59f6", "#ff8a1f", "#ffffff"];
/** What each obstacle looks like (water jets and quicksand are drawn in code). */
const SPRITE: Partial<Record<Obstacle["kind"], string>> = {
  crab: "crab",
  boulder: "boulder",
  fish: "fish",
  weed: "seaweed",
  jelly: "jelly",
  octopus: "octopus",
};

/** A spot on the far shore for each finishing place: rows in front of Moses, the winner in the middle. */
function shoreSpot(place: number, track: number): { x: number; y: number } {
  const i = (place - 1) % 35;
  const row = Math.floor(i / 7);
  const col = i % 7;
  const off = col === 0 ? 0 : (col % 2 ? -1 : 1) * Math.ceil(col / 2);
  return {
    x: PATH_W / 2 + off * 46 + (row % 2) * 23,
    y: track + 50 + row * 24,
  };
}

/** How much each kind of obstacle worries the rivals when they pick a lane. */
const DANGER: Record<Obstacle["kind"], number> = {
  weed: 0.6,
  sand: 1.6,
  jelly: 2,
  crab: 2.5,
  octopus: 2.5,
  turtle: 3,
  splash: 3,
  fish: 3,
  boulder: 3.5,
};

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: string;
  born: number;
  spin: number;
}

/**
 * One running phase: everybody runs up the dry path between the walls of water at the same
 * speed, dodging what crosses it; each obstacle has its own penalty. With `bonuses`, the
 * jump and turbo buttons show (keys Q and E). Resolves when the time runs out, or a few
 * seconds after you (or, with `endOnFirst`, anybody; or, once you are over, the last one)
 * reach the far shore, to celebrate with Moses. If you are already over, you watch the others.
 */
export function runRace(root: HTMLElement, clock: Clock, runners: Runner[], course: Obstacle[], race: Race, seconds: number, opts: RunOptions): Promise<void> {
  return new Promise((resolve) => {
    const me = runners.find((r) => r.isMe)!;
    const TRACK = race.track;
    const MOSES_Y = TRACK + 165;
    /** You are over already: the camera follows the others. */
    const watching = me.place !== null;
    const showHint = opts.hint && !watching;
    const bonuses = opts.bonuses && !watching;
    const canvas = h("canvas", { class: "sail-canvas" });
    const timeEl = h("span", { class: "hud-time" });
    const distEl = h("span", { class: "hud-value" });
    const banner = h("div", { class: "sail-banner" });

    function bonusButton(kind: "jump" | "turbo", icon: string, label: string, key: string) {
      const count = h("span", { class: "bonus-count" });
      const btn = h(
        "button",
        {
          class: `bonus-btn ${kind}`,
          type: "button",
          tabindex: "-1",
          "aria-label": label,
          onpointerdown: (e: PointerEvent) => {
            e.preventDefault();
            useBonus(me, kind);
          },
        },
        svg(icon, "bonus-icon"),
        count,
        h("span", { class: "bonus-label" }, label),
        h("kbd", null, key),
      );
      return { btn, count };
    }
    const jumpBtn = bonusButton("jump", ICON_JUMP, t.redseaJump, "Q");
    const turboBtn = bonusButton("turbo", ICON_BOLT, t.redseaTurbo, "E");
    const hasBonus = me.jumps > 0 || me.turbos > 0;
    const hintText = watching ? t.redseaWatching : showHint ? t.redseaHint : bonuses && hasBonus ? t.redseaBonusHint : null;
    root.replaceChildren(
      h(
        "div",
        { class: "sail-phase redsea-phase" },
        canvas,
        h(
          "div",
          { class: "sail-hud" },
          h("div", { class: "hud-pill" }, h("span", { class: "hud-label" }, t.redseaDistance), distEl),
          h("div", { class: "hud-pill time" }, timeEl),
        ),
        banner,
        hintText ? h("div", { class: `sail-hint${bonuses ? " above-bonus" : ""}` }, hintText) : null,
        bonuses ? jumpBtn.btn : null,
        bonuses ? turboBtn.btn : null,
      ),
    );

    const ctx = canvas.getContext("2d")!;
    let W = 0;
    let H = 0;
    let s = 1; // pixels per world unit
    let left0 = 0; // screen x of the path's left edge
    let camY = me.y;
    /** A crowd: name tags only on you and the three in front, smaller dots on the progress bar. */
    const crowd = runners.length > 8;
    let leaders = new Set<Runner>();
    for (const r of runners) {
      r.pace = 0;
      r.vx = 0;
      r.hit = null;
      r.stun = r.safe = r.knock = r.reversed = r.inked = r.turbo = r.jump = 0;
      r.spitFrom = null;
      if (r.squashTo !== null) r.y = r.squashTo;
      r.squashTo = null;
      if (r.place !== null) Object.assign(r, shoreSpot(r.place, TRACK));
    }
    /** Little clouds of sand where feet land, confetti, and the words that pop up when you are hit. */
    const puffs: { x: number; y: number; born: number }[] = [];
    const bits: Bit[] = [];
    let pop: { text: string; born: number } | null = null;
    /** Ink on your screen: blots (fractions of the screen) while you are inked. */
    let blots: { x: number; y: number; r: number }[] = [];
    /** Turtles chewing somebody, until this race time. */
    const chewing = new Map<Obstacle, number>();

    /** Canvas pixels per CSS pixel. */
    let dpr = 1;
    /**
     * Little pictures drawn once and then stamped with one drawImage: shadows, progress dots and runner bodies
     * already shrunk to their size on screen. With 99 rivals this keeps a frame cheap; they look the same.
     */
    const stamps = new Map<unknown, HTMLCanvasElement>();
    function stamp(key: unknown, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
      let c = stamps.get(key);
      if (!c) {
        c = document.createElement("canvas");
        c.width = Math.max(1, Math.ceil(w * dpr));
        c.height = Math.max(1, Math.ceil(h * dpr));
        const g = c.getContext("2d")!;
        g.scale(dpr, dpr);
        paint(g);
        stamps.set(key, c);
      }
      return c;
    }

    function resize() {
      const rect = canvas.getBoundingClientRect();
      W = rect.width;
      H = rect.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      stamps.clear();
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const pathPx = Math.min(W * 0.76, Math.max(300, H * 0.78), 620);
      s = pathPx / PATH_W;
      left0 = (W - pathPx) / 2;
    }
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const sx = (x: number) => left0 + x * s;
    const sy = (y: number) => H * 0.72 - (y - camY) * s;

    // ---- Input: drag to move across, or ← → (A/D); ↓ (S) waits; Q jumps, E turbo.
    const keys = new Set<string>();
    let pointerX: number | null = null;
    const hideHint = () => root.querySelector(".sail-hint")?.remove();
    const toPath = (e: PointerEvent) => (e.clientX - canvas.getBoundingClientRect().left - left0) / s;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointerX = toPath(e);
      if (showHint) hideHint();
    };
    const onMove = (e: PointerEvent) => {
      if (pointerX !== null) pointerX = toPath(e);
    };
    const onUp = () => (pointerX = null);
    const KEYMAP: Record<string, string> = {
      ArrowLeft: "l",
      a: "l",
      ArrowRight: "r",
      d: "r",
      ArrowDown: "d",
      s: "d",
    };
    const onKey = (e: KeyboardEvent) => {
      const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
      if (bonuses && (key === "q" || key === "e")) {
        e.preventDefault();
        if (e.type === "keydown" && !e.repeat) useBonus(me, key === "q" ? "jump" : "turbo");
        return;
      }
      const k = KEYMAP[key];
      if (!k) return;
      e.preventDefault();
      if (e.type === "keydown") keys.add(k);
      else keys.delete(k);
      if (showHint) hideHint();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);

    /** Uses a jump or a turbo (not while knocked down, nor twice at once). */
    function useBonus(r: Runner, kind: "jump" | "turbo") {
      if (!running() || r.place !== null || r.stun > 0) return;
      if (kind === "jump") {
        if (r.jumps <= 0 || r.jump > 0) return;
        r.jumps--;
        r.jump = JUMP_TIME;
      } else {
        if (r.turbos <= 0 || r.turbo > 0) return;
        r.turbos--;
        r.turbo = TURBO_TIME;
      }
      if (r.isMe) {
        sfx.reveal(kind === "jump" ? 0 : 2);
        hideHint();
        renderBonus();
      }
    }

    function renderBonus() {
      if (!bonuses) return;
      for (const [b, n, on] of [
        [jumpBtn, me.jumps, me.jump > 0],
        [turboBtn, me.turbos, me.turbo > 0],
      ] as const) {
        b.count.textContent = String(n);
        b.btn.classList.toggle("empty", n <= 0 && !on);
        b.btn.classList.toggle("on", on);
        b.btn.classList.toggle("ready", n > 0 && !on && me.stun <= 0 && me.place === null);
      }
    }

    /** Obstacles near a stretch of the path (the course is sorted by y). */
    function near(y0: number, y1: number): Obstacle[] {
      const out: Obstacle[] = [];
      for (const o of course) {
        if (o.y > y1 + 60) break;
        if (o.y >= y0 - 60) out.push(o);
      }
      return out;
    }

    // ---- Rival brains: look ahead, pick the lane with the least trouble; jump or speed up now and then.
    function rethink(r: Runner) {
      r.think = 0.12 + (1 - r.dodge) * 0.35 + Math.random() * 0.1;
      if (r.inked > 0) {
        // can't see: runs about at random
        if (Math.random() < 0.5) r.aimX = RUNNER_R + Math.random() * (PATH_W - 2 * RUNNER_R);
        r.brake = false;
        return;
      }
      if (Math.random() > r.dodge * 1.1) return; // a slip: keeps the old plan
      const speed = RUN_SPEED * (r.turbo > 0 ? TURBO_BOOST : 1);
      const ahead = near(r.y, r.y + speed * 1.1 + 80);
      let best = r.x;
      let bestCost = Infinity;
      let nowDanger = 0;
      let soon = 0; // danger right in front, in the next moment
      for (let i = 0; i <= 10; i++) {
        const lane = RUNNER_R + 6 + ((PATH_W - 2 * RUNNER_R - 12) * i) / 10;
        let danger = 0;
        for (const o of ahead) {
          const dy = o.y - r.y;
          if (dy < -20) continue;
          const at = race.time + Math.max(0, dy) / speed + Math.abs(lane - r.x) / SIDE_SPEED / 2;
          if (blocksX(o, obstacleAt(o, at), lane, RUNNER_R + 14)) {
            danger += DANGER[o.kind];
            if (Math.abs(lane - r.x) < PATH_W / 20 && dy < speed * 0.35 && o.kind !== "weed") soon = Math.max(soon, DANGER[o.kind]);
          }
        }
        const cost = danger + (Math.abs(lane - r.x) / PATH_W) * 0.8;
        if (cost < bestCost) {
          bestCost = cost;
          best = lane;
        }
        if (Math.abs(lane - r.x) < PATH_W / 20) nowDanger = Math.max(nowDanger, danger);
      }
      r.aimX = best;
      if (soon >= 2 && Math.random() < r.dodge) useBonus(r, "jump");
      else if (nowDanger === 0 && Math.random() < 0.12) useBonus(r, "turbo");
      // Everything is dangerous: wait a moment for it to pass.
      r.brake = bestCost >= 3 && nowDanger >= 3 && r.jump <= 0 && Math.random() < r.dodge;
    }

    // ---- Simulation
    /** Over the line: walks to their spot on the shore, then celebrates there. */
    function stepFinished(r: Runner, dt: number) {
      const to = shoreSpot(r.place!, TRACK);
      const dx = to.x - r.x;
      const dy = to.y - r.y;
      const d = Math.hypot(dx, dy);
      const v = Math.min(d / dt, 130);
      if (d > 0.5) {
        r.x += (dx / d) * v * dt;
        r.y += (dy / d) * v * dt;
      }
      r.pace += (v - r.pace) * (1 - Math.exp(-6 * dt));
      advanceStride(r, dt);
    }
    const cheering = (r: Runner) => r.place !== null && r.pace < 20;

    function step(r: Runner, dt: number) {
      if (r.place !== null) return stepFinished(r, dt);
      const x0 = r.x;
      const y0 = r.y;
      r.safe = Math.max(0, r.safe - dt);
      r.reversed = Math.max(0, r.reversed - dt);
      r.inked = Math.max(0, r.inked - dt);
      r.turbo = Math.max(0, r.turbo - dt);
      r.jump = Math.max(0, r.jump - dt);
      if (r.stun > 0) {
        r.stun -= dt;
        if (r.squashTo !== null && (r.stun <= r.stunMax * (1 - SQUASH_SWAP) || r.stun <= 0)) {
          r.y = r.squashTo;
          r.squashTo = null;
        }
        if (r.stun <= 0) {
          r.stun = 0;
          r.hit = null;
          r.spitFrom = null;
        }
      }
      let wantVx = 0;
      let brake = false;
      if (r.isMe) {
        const dir = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
        if (dir) wantVx = dir * SIDE_SPEED;
        else if (pointerX !== null) wantVx = Math.max(-SIDE_SPEED, Math.min(SIDE_SPEED, (pointerX - r.x) * 7));
        brake = keys.has("d");
      } else {
        r.think -= dt;
        if (r.think <= 0 && r.stun <= 0) rethink(r);
        wantVx = Math.max(-SIDE_SPEED, Math.min(SIDE_SPEED, (r.aimX - r.x) * 6));
        brake = r.brake;
      }
      // a jellyfish sting swaps left and right
      if (r.reversed > 0) wantVx = -wantVx;
      if (r.stun > 0) r.vx *= Math.exp(-3 * dt);
      else r.vx += (wantVx - r.vx) * (1 - Math.exp(-12 * dt));
      if (r.knock > 0) {
        const back = Math.min(r.knock, 900 * dt);
        r.y = Math.max(-400, r.y - back);
        r.knock -= back;
      }
      let slow = 1;
      const close = near(r.y - 60, r.y + 60);
      if (r.jump <= 0) {
        for (const o of close) {
          const p = obstacleAt(o, race.time);
          const dx = p.x - r.x;
          if (o.kind === "weed") {
            if (Math.hypot(dx, (o.y - r.y) * 0.8) < o.r) slow = Math.min(slow, WEED_SLOW);
          } else if (o.kind === "sand") {
            // quicksand pulls you towards its middle and slows you down on it
            const d = Math.hypot(dx, (o.y - r.y) * 1.3);
            if (d < o.r * 1.6 && r.stun <= 0) r.x += Math.sign(dx) * Math.min(Math.abs(dx), SAND_PULL * (1 - d / (o.r * 1.6)) * dt);
            if (d < o.r) slow = Math.min(slow, SAND_SLOW);
          }
          if (r.safe <= 0 && r.stun <= 0 && hits(o, p, r.x, r.y)) {
            hitRunner(r, o, p);
            break;
          }
        }
      }
      if (r.stun <= 0) r.y += RUN_SPEED * (r.turbo > 0 ? TURBO_BOOST : 1) * slow * (brake ? BRAKE : 1) * dt;
      r.x = Math.max(RUNNER_R + 4, Math.min(PATH_W - RUNNER_R - 4, r.x + r.vx * dt));
      // a turtle with its mouth shut is a rock you have to go round
      if (r.jump <= 0 && !(r.hit === "eaten" && r.stun > 0))
        for (const o of close) {
          if (o.kind !== "turtle") continue;
          const dx = r.x - o.x;
          if (Math.abs(dx) >= o.r * 1.2 || r.y <= o.y - o.r * 0.4 || r.y >= o.y + o.r * 0.6) continue;
          if (y0 <= o.y - o.r * 0.4) {
            r.y = o.y - o.r * 0.4;
            r.x += (dx < 0 ? -1 : 1) * SIDE_SPEED * 0.5 * dt;
          } else r.x = o.x + (dx < 0 ? -1 : 1) * o.r * 1.2;
        }
      const v = r.stun > 0 ? 0 : Math.max(0, r.y - y0) / dt + (Math.abs(r.x - x0) / dt) * 0.5;
      r.pace += (v - r.pace) * (1 - Math.exp(-10 * dt));
      advanceStride(r, dt);
      if (r.y >= TRACK) {
        r.y = TRACK;
        r.finishedAt = race.time;
        r.place = ++race.finishers;
        r.stun = r.turbo = r.jump = r.reversed = r.inked = r.safe = r.knock = 0;
        r.hit = null;
        if (Math.abs(r.y - camY) < 900) confetti(r.x, TRACK, r.isMe ? 60 : 18);
        if (r.isMe) sfx.end();
      }
    }

    function hitRunner(r: Runner, o: Obstacle, p: ObstaclePos) {
      const kind: HitKind = HIT_OF[o.kind]!;
      const { stop, back } = HITS[kind];
      r.hit = kind;
      r.stun = r.stunMax = stop;
      r.safe = stop + SAFE;
      r.knock = back;
      r.turbo = 0;
      r.vx = 0;
      switch (kind) {
        case "slap":
          r.vx = p.dir * SIDE_SPEED * 1.1;
          break;
        case "wash":
          r.vx = p.dir * SIDE_SPEED * 0.6;
          break;
        case "eaten":
          // swallowed whole, then spat out a good way back
          r.spitFrom = { x: o.x, y: o.y };
          r.y = o.y - SPIT_BACK;
          chewing.set(o, race.time + stop * 0.55);
          break;
        case "sting":
          r.reversed = REVERSED_TIME;
          break;
        case "ink":
          r.inked = INK_TIME;
          r.aimX = Math.random() * PATH_W;
          if (r.isMe)
            blots = Array.from({ length: 6 }, (_, i) => ({
              x: (i % 2 ? 0.6 : 0.15) + Math.random() * 0.25,
              y: 0.15 + (i / 6) * 0.7 + Math.random() * 0.06,
              r: 0.07 + Math.random() * 0.06,
            }));
          break;
        case "sink":
          r.x = p.x;
          r.y = o.y;
          break;
        case "squash":
          // the rock rolls over you: you fade out and fade in again lying flat just past it
          r.squashTo = Math.max(r.y, o.y + o.r + 16);
          break;
      }
      if (r.isMe) {
        sfx.wrong();
        pop = { text: t.redseaHits[kind], born: clock.time };
        renderBonus();
      }
    }

    /** Moves the run cycle on with the speed; each foot that lands kicks up a little sand. */
    function advanceStride(r: Runner, dt: number) {
      const step0 = Math.floor(r.stride / Math.PI);
      r.stride += dt * Math.PI * 2 * (1.2 + r.pace / 110) * Math.min(1, r.pace / 25);
      const landed = Math.floor(r.stride / Math.PI) !== step0;
      if (landed && r.pace > 40 && r.jump <= 0 && Math.abs(r.y - camY) < 900 && puffs.length < 160) {
        const side = Math.floor(r.stride / Math.PI) % 2 ? 1 : -1;
        puffs.push({ x: r.x + side * 4, y: r.y, born: clock.time });
      }
    }

    function confetti(x: number, y: number, n: number) {
      for (let i = 0; i < n && bits.length < 400; i++) {
        const a = Math.PI * (0.15 + Math.random() * 0.7);
        const v = 180 + Math.random() * 260;
        bits.push({
          x,
          y,
          vx: Math.cos(a) * v,
          vy: Math.sin(a) * v,
          color: CONFETTI[i % CONFETTI.length],
          born: clock.time,
          spin: Math.random() * 6,
        });
      }
    }

    // ---- Drawing
    // ---- Drawing
    function drawWalls(now: number) {
      // deep water everywhere, the dry path is painted on top
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, "#164f97");
      g.addColorStop(Math.max(0.01, left0 / W - 0.02), "#2f86d6");
      g.addColorStop(Math.min(0.99, (left0 + PATH_W * s) / W + 0.02), "#2f86d6");
      g.addColorStop(1, "#164f97");
      ctx.fillStyle = g;
      // only the sides: the sand covers the middle (its wavy edge moves at most 8 units either way)
      const inL = Math.max(0, Math.min(W, Math.ceil(sx(9))));
      const inR = Math.max(inL, Math.min(W, Math.floor(sx(PATH_W - 9))));
      ctx.fillRect(0, 0, inL, H);
      ctx.fillRect(inR, 0, W - inR, H);
      // bubbles rising inside the walls of water, and soft light ripples
      const y0 = camY - (H * 0.3) / s - 200;
      const y1 = camY + (H * 0.72) / s + 200;
      for (let band = Math.floor(y0 / 120); band * 120 < y1; band++) {
        const rnd = rng(band * 7919 + 13);
        for (const side of [-1, 1]) {
          const depth = 24 + rnd() * Math.max(30, left0 / s - 40);
          const x = side < 0 ? sx(-depth) : sx(PATH_W + depth);
          const speed = 18 + rnd() * 22;
          const u = ((rnd() * 120 + now * speed) % 120) / 120;
          const y = sy(band * 120 + u * 120);
          ctx.globalAlpha = Math.sin(u * Math.PI);
          const wob = Math.sin(now * 2 + band * 3 + side) * 4 * s;
          const r = (2.5 + rnd() * 4) * s;
          ctx.strokeStyle = "rgba(255,255,255,0.45)";
          ctx.fillStyle = "rgba(255,255,255,0.12)";
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(x + wob, y, r, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          if (rnd() < 0.6) {
            ctx.fillStyle = "rgba(255,255,255,0.55)";
            ctx.beginPath();
            ctx.arc(x + wob - r * 0.35, y - r * 0.35, r * 0.25, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;
          // a light ripple
          if (rnd() < 0.5) {
            const lx = side < 0 ? sx(-30 - rnd() * Math.max(20, left0 / s - 60)) : sx(PATH_W + 30 + rnd() * Math.max(20, left0 / s - 60));
            const ly = sy(band * 120 + rnd() * 120);
            ctx.strokeStyle = "rgba(255,255,255,0.12)";
            ctx.lineWidth = 3 * s;
            ctx.beginPath();
            for (let i = 0; i <= 6; i++) ctx.lineTo(lx + (i - 3) * 8 * s, ly + Math.sin(i * 1.3 + now * 1.5 + band) * 3 * s);
            ctx.stroke();
          }
        }
      }
    }

    /** Wavy edge of a wall of water at world y. */
    const edge = (y: number, side: number, now: number) => Math.sin(y * 0.018 + now * 2.2 + side) * 5 + Math.sin(y * 0.047 - now * 1.3) * 3;

    function drawPath(now: number) {
      const yTop = camY + (H * 0.72) / s + 40;
      const yBot = camY - (H * 0.28) / s - 40;
      // dry sea floor between the walls
      ctx.fillStyle = SAND;
      ctx.beginPath();
      for (let y = yBot; y <= yTop; y += 16) ctx.lineTo(sx(edge(y, 0, now)), sy(y));
      for (let y = yTop; y >= yBot; y -= 16) ctx.lineTo(sx(PATH_W + edge(y, 2, now)), sy(y));
      ctx.fill();
      // sand ripples and shells
      ctx.strokeStyle = SAND_DARK;
      ctx.lineWidth = 2.5 * s;
      ctx.lineCap = "round";
      for (let band = Math.floor(yBot / 70); band * 70 < yTop; band++) {
        const rnd = rng(band * 104729 + 3);
        const y = band * 70 + rnd() * 30;
        const x = 20 + rnd() * (PATH_W - 100);
        const len = 40 + rnd() * 50;
        ctx.beginPath();
        for (let i = 0; i <= 8; i++) ctx.lineTo(sx(x + (len * i) / 8), sy(y + Math.sin(i * 0.9) * 4));
        ctx.stroke();
        if (rnd() < 0.5) {
          ctx.fillStyle = rnd() < 0.5 ? "#fff3dc" : "#f5b7a5";
          ctx.beginPath();
          ctx.arc(sx(20 + rnd() * (PATH_W - 40)), sy(band * 70 + rnd() * 70), 3.2 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // start line and the far shore
      if (sy(0) > -20 && sy(0) < H + 20) {
        ctx.fillStyle = "rgba(255,255,255,0.7)";
        ctx.fillRect(sx(0), sy(0) - 3 * s, PATH_W * s, 6 * s);
      }
      if (sy(TRACK) > -40) {
        ctx.fillStyle = "#8fd46a";
        ctx.fillRect(0, 0, W, sy(TRACK + 30));
        ctx.fillStyle = "#79c257";
        for (let i = 0; i < 9; i++) {
          ctx.beginPath();
          ctx.arc((W * (i + 0.5)) / 9, sy(TRACK + 30), W / 18 + 6, Math.PI, 0);
          ctx.fill();
        }
        // finish band: gold and white squares
        const n = 12;
        const cw = (PATH_W * s) / n;
        for (let r = 0; r < 2; r++)
          for (let i = 0; i < n; i++) {
            ctx.fillStyle = (i + r) % 2 ? "#ffd23f" : "#ffffff";
            ctx.fillRect(sx(0) + i * cw, sy(TRACK) - (r + 1) * cw * 0.5, cw, cw * 0.5);
          }
      }
      // foam where the water stands up like a wall
      for (const side of [0, 1]) {
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 6 * s;
        ctx.beginPath();
        for (let y = yBot; y <= Math.min(yTop, TRACK + 30); y += 12) ctx.lineTo(sx(side ? PATH_W + edge(y, 2, now) : edge(y, 0, now)), sy(y));
        ctx.stroke();
        ctx.strokeStyle = "rgba(255,255,255,0.35)";
        ctx.lineWidth = 3 * s;
        ctx.beginPath();
        for (let y = yBot; y <= Math.min(yTop, TRACK + 30); y += 12) ctx.lineTo(sx((side ? PATH_W + 14 : -14) + edge(y, side * 2 + 1, now) * 1.4), sy(y));
        ctx.stroke();
      }
    }

    function drawSprite(img: HTMLImageElement, x: number, y: number, size: number, flip = 1, rot = 0, alpha = 1, shrunk = false) {
      if (!img.complete || !img.naturalWidth) return;
      const w = size;
      const hh = (size * img.naturalHeight) / img.naturalWidth;
      // a body always drawn at the same size: shrink it once (smoothly) instead of every frame
      const src = shrunk
        ? stamp(img, w, hh, (g) => {
            g.imageSmoothingQuality = "high";
            g.drawImage(img, 0, 0, w, hh);
          })
        : img;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(flip, 1);
      ctx.drawImage(src, -w / 2, -hh, w, hh);
      ctx.restore();
    }

    /** A runner shadow: one stamp, shrunk while they are in the air. */
    function runnerShadow(x: number, y: number, k: number) {
      const r = RUNNER_R * 1.1 * s;
      const c = stamp("shadow", r * 2 + 2, r * 0.7 + 2, (g) => {
        g.fillStyle = "rgba(90,60,20,0.22)";
        g.beginPath();
        g.ellipse(r + 1, r * 0.35 + 1, r, r * 0.35, 0, 0, Math.PI * 2);
        g.fill();
      });
      const w = (r * 2 + 2) * k;
      const hh = (r * 0.7 + 2) * k;
      ctx.drawImage(c, x - w / 2, y - hh / 2, w, hh);
    }
    function shadow(x: number, y: number, r: number, a = 0.18) {
      ctx.fillStyle = `rgba(90,60,20,${a})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    function drawPuffs(now: number) {
      for (let i = puffs.length - 1; i >= 0; i--) {
        const age = now - puffs[i].born;
        if (age > 0.4) {
          puffs.splice(i, 1);
          continue;
        }
        const u = age / 0.4;
        ctx.fillStyle = `rgba(222,190,130,${0.55 * (1 - u)})`;
        for (const dx of [-1, 1]) {
          ctx.beginPath();
          ctx.arc(sx(puffs[i].x + dx * (3 + u * 9)), sy(puffs[i].y) - u * 6 * s, (2.5 + u * 5) * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    /**
     * A jet bursting from a wall: water (first the wall bulges and drips) or octopus ink (the
     * octopus swells up instead).
     */
    function drawJet(p: ObstaclePos, y: number, now: number, ink: boolean) {
      const wall = sx(p.dir > 0 ? 0 : PATH_W);
      const th = SPLASH_HALF * s;
      if (p.warn && !ink) {
        const R = (8 + p.warn * 20) * s;
        ctx.fillStyle = "rgba(80,165,240,0.95)";
        ctx.beginPath();
        ctx.ellipse(wall, y - th * 0.7, R, R * 0.8, 0, -Math.PI / 2, Math.PI / 2, p.dir < 0);
        ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.9)";
        ctx.lineWidth = 3 * s;
        ctx.stroke();
        ctx.fillStyle = "#dff1ff";
        for (let i = 0; i < 3; i++) {
          const u = (now * 2.2 + i / 3) % 1;
          ctx.beginPath();
          ctx.arc(wall + p.dir * (R + u * 18 * s), y - th * 0.7 - Math.sin(u * Math.PI) * 14 * s + (i - 1) * 8 * s, 2.6 * s, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      if (p.lift <= 0) return;
      const tip = sx(p.x);
      const x0 = Math.min(wall, tip);
      const len = Math.abs(tip - wall);
      // wet sand under the jet, then the jet itself, a little above the ground
      ctx.fillStyle = ink ? "rgba(50,20,70,0.25)" : "rgba(60,110,160,0.2)";
      ctx.beginPath();
      ctx.roundRect(x0, y - th * 0.45, len, th * 0.9, th * 0.45);
      ctx.fill();
      const g = ctx.createLinearGradient(0, y - th * 1.9, 0, y);
      g.addColorStop(0, ink ? "#7a4b9c" : "#8fd0ff");
      g.addColorStop(1, ink ? "#2c1840" : "#2f86d6");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.roundRect(x0, y - th * 1.9, len, th * 1.7, th * 0.85);
      ctx.fill();
      ctx.fillStyle = ink ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.5)";
      for (let i = 0; i < 3; i++) {
        const u = (now * 3 + i / 3) % 1;
        ctx.beginPath();
        ctx.roundRect(wall + (tip - wall) * u * 0.8 - (p.dir < 0 ? 22 * s : 0), y - th * (1.45 - i * 0.25), 22 * s, 3 * s, 1.5 * s);
        ctx.fill();
      }
      // foam (or ink blobs) at the front
      ctx.fillStyle = ink ? "#4a2a66" : "#ffffff";
      for (let i = 0; i < 5; i++) {
        const a = now * 9 + i * 1.7;
        ctx.beginPath();
        ctx.arc(
          tip - p.dir * (i % 2) * 6 * s + Math.cos(a) * 3 * s,
          y - th * (0.4 + (i / 4) * 1.2) + Math.sin(a) * 2 * s,
          (6 + (i % 3) * 2.5) * s,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }
    }

    function nameTag(r: Runner, x: number, y: number) {
      const label = r.isMe ? t.you : r.name;
      ctx.font = `700 ${Math.round(12 * Math.max(1, s))}px Fredoka, sans-serif`;
      const tw = ctx.measureText(label).width + 12;
      const th = 18 * Math.max(1, s);
      const ty = y - RUNNER_R * 5.2 * s - th;
      ctx.fillStyle = r.css;
      ctx.beginPath();
      ctx.roundRect(x - tw / 2, ty, tw, th, th / 2);
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x, ty + th / 2 + 1);
    }

    /** Everybody's progress on a bar along the right side. */
    function drawProgress() {
      const x = W - 22;
      const top = 70;
      const bottom = H - 30;
      ctx.lineCap = "round";
      ctx.strokeStyle = "rgba(255,255,255,0.45)";
      ctx.lineWidth = 8;
      ctx.beginPath();
      ctx.moveTo(x, top);
      ctx.lineTo(x, bottom);
      ctx.stroke();
      ctx.fillStyle = "#8fd46a";
      ctx.beginPath();
      ctx.arc(x, top, 9, 0, Math.PI * 2);
      ctx.fill();
      // everybody else first, you on top
      for (const r of runners) if (!r.isMe) progressDot(r, x, bottom - (bottom - top) * Math.min(1, r.y / TRACK));
      progressDot(me, x, bottom - (bottom - top) * Math.min(1, me.y / TRACK));
    }
    function progressDot(r: Runner, x: number, y: number) {
      const rad = r.isMe ? 9 : crowd ? 4 : 6;
      const lw = crowd && !r.isMe ? 1.2 : 2.5;
      const half = rad + lw;
      const c = stamp(`dot|${r.css}|${rad}|${lw}`, half * 2, half * 2, (g) => {
        g.fillStyle = r.css;
        g.strokeStyle = "#fff";
        g.lineWidth = lw;
        g.beginPath();
        g.arc(half, half, rad, 0, Math.PI * 2);
        g.fill();
        g.stroke();
      });
      ctx.drawImage(c, x - half, y - half, half * 2, half * 2);
    }

    /** Quicksand: a sunken patch of darker sand slowly swirling. */
    function drawSand(o: Obstacle, now: number) {
      const x = sx(o.x);
      const y = sy(o.y);
      const rx = o.r * 1.25 * s;
      const ry = rx * 0.77;
      const g = ctx.createRadialGradient(x, y, 0, x, y, rx);
      g.addColorStop(0, "#b98a45");
      g.addColorStop(0.6, "#d6ad68");
      g.addColorStop(1, "rgba(230,196,130,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(120,80,30,0.45)";
      ctx.lineWidth = 2.2 * s;
      ctx.lineCap = "round";
      for (let arm = 0; arm < 3; arm++) {
        ctx.beginPath();
        for (let i = 0; i <= 16; i++) {
          const u = i / 16;
          const a = now * 1.6 + arm * ((Math.PI * 2) / 3) + u * 4.2;
          const rr = (1 - u) * 0.85 + 0.08;
          ctx.lineTo(x + Math.cos(a) * rx * rr, y + Math.sin(a) * ry * rr);
        }
        ctx.stroke();
      }
    }

    /** The turtle sits still; it opens its mouth (a red patch in front warns you) and snaps it shut. */
    function drawTurtle(o: Obstacle, p: ObstaclePos, now: number) {
      const x = sx(p.x);
      const y = sy(o.y);
      const chew = (chewing.get(o) ?? -1) > race.time;
      if ((p.warn ?? 0) > 0 || p.bite) {
        ctx.fillStyle = `rgba(239,77,90,${p.bite ? 0.32 : 0.1 + (p.warn ?? 0) * 0.18})`;
        ctx.beginPath();
        ctx.roundRect(x - o.r * 1.3 * s, y, o.r * 2.6 * s, o.r * 2.2 * s, o.r * 0.6 * s);
        ctx.fill();
      }
      shadow(x, y, o.r * 1.4 * s, 0.22);
      const open = !p.bite && !chew && p.lift > 0.35;
      const img = redseaSprite(open ? "turtle-open" : "turtle-shut");
      const shake = chew ? Math.sin(now * 40) * 2.5 * s : 0;
      ctx.save();
      ctx.translate(x + shake, y + 6 * s);
      if (p.bite) ctx.scale(1.08, 0.9);
      else if (chew) ctx.scale(1 + Math.sin(now * 18) * 0.05, 1 - Math.sin(now * 18) * 0.05);
      else if (open) ctx.scale(1, 1 + p.lift * 0.06);
      drawSprite(img, 0, 0, o.r * 2.9 * s);
      ctx.restore();
    }

    /** Octopus hiding in the wall: swells up before it squirts ink across the path. */
    function drawOctopus(o: Obstacle, p: ObstaclePos, now: number) {
      const y = sy(o.y);
      const x = sx(p.dir > 0 ? -6 : PATH_W + 6);
      const puff = 1 + (p.warn ?? 0) * 0.18 + p.lift * 0.05;
      drawSprite(redseaSprite("octopus"), x, y + 10 * s + Math.sin(now * 3 + o.y) * 3 * s, 64 * s * puff, p.dir, p.dir * 0.12);
    }

    /** Squashed: fades out where the rock caught you, then back in just past it. */
    function squashFade(r: Runner) {
      if (r.hit !== "squash" || r.stun <= 0) return 1;
      const u = 1 - r.stun / r.stunMax;
      if (u < 0.12) return 1;
      if (u < SQUASH_SWAP) return 1 - (u - 0.12) / (SQUASH_SWAP - 0.12);
      return Math.min(1, (u - SQUASH_SWAP) / 0.25);
    }

    /** A runner hit by something: how it shows depends on what hit them. */
    function drawHitRunner(r: Runner, x: number, y: number, now: number) {
      const u = r.stunMax > 0 ? 1 - r.stun / r.stunMax : 1;
      const k = RUNNER_R * s;
      switch (r.hit) {
        case "pinch": {
          // hopping about holding a foot
          const hop = Math.abs(Math.sin(now * 14)) * 9 * s;
          ctx.save();
          ctx.translate(x, y - hop);
          ctx.rotate(Math.sin(now * 14) * 0.18);
          drawRunner(r, 0, 0, now, 1);
          ctx.restore();
          break;
        }
        case "squash": {
          // flat as a pancake, then pops back up
          const back = Math.max(0, (u - 0.7) / 0.3);
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(1.4 - back * 0.4, 0.35 + back * 0.65);
          drawRunner(r, 0, 0, now, 1);
          ctx.restore();
          break;
        }
        case "slap": {
          ctx.save();
          ctx.translate(x, y);
          ctx.scale(Math.cos(u * Math.PI * 6), 1);
          drawRunner(r, 0, 0, now, 1);
          ctx.restore();
          break;
        }
        case "wash": {
          ctx.save();
          ctx.translate(x, y);
          ctx.rotate(Math.sin(now * 10) * 0.12 - 0.15);
          drawRunner(r, 0, 0, now, 1);
          ctx.restore();
          ctx.fillStyle = "#6fc0ff";
          for (let i = 0; i < 5; i++) {
            const v = (now * 1.8 + i / 5) % 1;
            ctx.beginPath();
            ctx.arc(x + (i - 2) * k * 0.6, y - k * 3.8 + v * k * 3.5, 2.8 * s, 0, Math.PI * 2);
            ctx.fill();
          }
          break;
        }
        case "eaten": {
          // inside the turtle, then flying out of its mouth back down the path
          if (u < 0.55 || !r.spitFrom) return;
          const v = (u - 0.55) / 0.45;
          const fx = sx(r.spitFrom.x + (r.x - r.spitFrom.x) * v);
          const fy = sy(r.spitFrom.y + (r.y - r.spitFrom.y) * v) - Math.sin(v * Math.PI) * 70 * s;
          ctx.save();
          ctx.translate(fx, fy);
          ctx.rotate(v * Math.PI * 2);
          drawRunner(r, 0, 0, now, 1);
          ctx.restore();
          break;
        }
        case "sting": {
          drawRunner(r, x + Math.sin(now * 45) * 3 * s, y, now, 1);
          ctx.strokeStyle = "#ffe14a";
          ctx.lineWidth = 2.5 * s;
          ctx.lineJoin = "round";
          for (let i = 0; i < 3; i++) {
            const a = now * 5 + (i * Math.PI * 2) / 3;
            const zx = x + Math.cos(a) * k * 1.5;
            const zy = y - k * 2.5 + Math.sin(a) * k * 1.2;
            ctx.beginPath();
            ctx.moveTo(zx - 4 * s, zy - 7 * s);
            ctx.lineTo(zx + 3 * s, zy - 2 * s);
            ctx.lineTo(zx - 3 * s, zy + 2 * s);
            ctx.lineTo(zx + 4 * s, zy + 7 * s);
            ctx.stroke();
          }
          break;
        }
        case "ink":
          drawRunner(r, x, y, now, 1);
          break;
        case "sink": {
          // sinks to the waist, then climbs out
          const depth = (u < 0.3 ? u / 0.3 : u > 0.75 ? (1 - u) / 0.25 : 1) * k * 2.3;
          ctx.save();
          ctx.beginPath();
          ctx.rect(x - k * 3, y - k * 6, k * 6, k * 6);
          ctx.clip();
          drawRunner(r, x + Math.sin(now * 8) * 1.5 * s, y + depth, now, 1);
          ctx.restore();
          ctx.strokeStyle = "rgba(150,105,45,0.8)";
          ctx.lineWidth = 3 * s;
          ctx.beginPath();
          ctx.ellipse(x, y, k * 1.3, k * 0.45, 0, 0, Math.PI * 2);
          ctx.stroke();
          break;
        }
        default:
          drawRunner(r, x, y, now, 1);
      }
    }

    function drawThings(now: number) {
      const yBot = camY - (H * 0.28) / s - 80;
      const yTop = camY + (H * 0.72) / s + 120;
      const items: { y: number; draw: () => void }[] = [];
      const tags: { me: boolean; draw: () => void }[] = [];
      const ground = near(yBot, yTop);
      // things lying on the ground first: seaweed and quicksand
      for (const o of ground) if (o.kind === "sand") drawSand(o, now);
      for (const o of ground) if (o.kind === "weed") drawSprite(redseaSprite("seaweed"), sx(o.x), sy(o.y) + o.r * 0.6 * s, o.r * 2.3 * s);
      drawPuffs(now);
      for (const o of ground) {
        if (o.kind === "weed" || o.kind === "sand") continue;
        const p = obstacleAt(o, race.time);
        const x = sx(p.x);
        const y = sy(o.y);
        items.push({
          y: o.y,
          draw: () => {
            switch (o.kind) {
              case "turtle":
                return drawTurtle(o, p, now);
              case "splash":
                return drawJet(p, y, now, false);
              case "octopus":
                drawJet(p, y, now, true);
                return drawOctopus(o, p, now);
              case "crab":
                shadow(x, y, o.r * 1.1 * s);
                return drawSprite(redseaSprite("crab"), x, y + 4 * s, o.r * 2.6 * s, 1, Math.sin(now * 14 + o.y) * 0.08);
              case "jelly": {
                // floats and pulses, its sting crackling
                const bob = 6 + Math.sin(now * 3 + o.y) * 4;
                shadow(x, y, o.r * 0.9 * s, 0.15);
                ctx.save();
                ctx.translate(x, y - bob * s);
                ctx.scale(1 + p.lift * 0.1, 1 - p.lift * 0.08);
                drawSprite(redseaSprite("jelly"), 0, 0, o.r * 2.6 * s, p.dir);
                ctx.restore();
                return;
              }
              case "boulder": {
                shadow(x, y, o.r * 1.1 * s, 0.25);
                const img = redseaSprite("boulder");
                ctx.save();
                ctx.translate(x, y - o.r * s);
                ctx.rotate(p.x / o.r);
                if (img.complete && img.naturalWidth) ctx.drawImage(img, -o.r * 1.2 * s, -o.r * 1.2 * s, o.r * 2.4 * s, o.r * 2.4 * s);
                ctx.restore();
                return;
              }
              default:
                shadow(x, y, o.r * s * (1 - p.lift * 0.3), 0.2);
                drawSprite(redseaSprite(SPRITE[o.kind] ?? "fish"), x, y - p.lift * 26 * s + 4 * s, o.r * 2.6 * s, p.dir, -p.dir * (p.lift - 0.5) * 0.5);
            }
          },
        });
      }
      if (MOSES_Y - 40 < yTop && MOSES_Y > yBot)
        items.push({
          y: MOSES_Y,
          draw: () => {
            const x = sx(PATH_W / 2);
            const y = sy(MOSES_Y);
            const hop = Math.abs(Math.sin(now * 3.2)) * 8 * s;
            shadow(x, y, 34 * s, 0.22);
            drawSprite(redseaSprite("moses-cheer"), x, y - hop, 95 * s, 1, Math.sin(now * 1.6) * 0.06);
          },
        });
      for (const r of runners) {
        if (r.y < yBot || r.y > yTop) continue;
        items.push({
          y: r.y,
          draw: () => {
            const x = sx(r.x);
            const y = sy(r.y);
            const hidden = r.hit === "eaten" && r.stun > 0;
            const fade = squashFade(r);
            if (fade <= 0) return;
            ctx.globalAlpha = fade;
            const air = r.jump > 0 ? Math.sin((1 - r.jump / JUMP_TIME) * Math.PI) * 34 * s : 0;
            if (r.isMe && !hidden) {
              ctx.fillStyle = "rgba(255,255,255,0.55)";
              ctx.beginPath();
              ctx.ellipse(x, y, RUNNER_R * 1.9 * s, RUNNER_R * 0.75 * s, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            if (!hidden) runnerShadow(x, y, 1 - air / (60 * s));
            if (r.turbo > 0) drawTurbo(x, y - air, now);
            if (cheering(r)) drawCheer(r, x, y, now);
            else if (r.stun > 0 && r.hit) drawHitRunner(r, x, y, now);
            else drawRunner(r, x, y - air, now, r.safe > 0 && Math.floor(now * 12) % 2 ? 0.45 : 1, true);
            if (r.hit === "ink" || r.inked > 0) drawInkOn(x, y - air);
            if (r.reversed > 0) badge(x, y - air);
            ctx.globalAlpha = 1;
            if (hidden) return;
            if (!crowd || r.isMe || leaders.has(r))
              tags.push({
                me: r.isMe,
                draw: () => {
                  ctx.globalAlpha = fade;
                  nameTag(r, x, y - air);
                  ctx.globalAlpha = 1;
                },
              });
          },
        });
      }
      items.sort((a, b) => b.y - a.y).forEach((i) => i.draw());
      drawBits(now);
      // tags on top of everybody, yours last so it is never hidden
      tags.sort((a, b) => Number(a.me) - Number(b.me)).forEach((tag) => tag.draw());
    }

    /** On the far shore: jumping for joy with the arms up. */
    function drawCheer(r: Runner, x: number, y: number, now: number) {
      const ph = r.stride + (r.place ?? 0) * 0.7;
      const hop = Math.abs(Math.sin(now * 6 + ph)) * 12 * s;
      drawSprite(r.cheer, x, y - hop, RUNNER_R * 2.9 * s * (105 / 92) * 1.13, 1, Math.sin(now * 3 + ph) * 0.08);
    }

    /** Speed lines behind a runner on turbo. */
    function drawTurbo(x: number, y: number, now: number) {
      const k = RUNNER_R * s;
      ctx.fillStyle = "rgba(255,210,63,0.35)";
      ctx.beginPath();
      ctx.ellipse(x, y - k * 1.8, k * 1.6, k * 2.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 2.5 * s;
      ctx.lineCap = "round";
      for (let i = 0; i < 5; i++) {
        const v = (now * 4 + i * 0.37) % 1;
        const lx = x + (i - 2) * k * 0.55;
        const ly = y + v * k * 2.5;
        ctx.beginPath();
        ctx.moveTo(lx, ly);
        ctx.lineTo(lx, ly + k * 1.2);
        ctx.stroke();
      }
    }

    function drawInkOn(x: number, y: number) {
      const k = RUNNER_R * s;
      ctx.fillStyle = "rgba(44,24,64,0.85)";
      for (const [dx, dy, rr] of [
        [-0.5, -3.6, 0.45],
        [0.45, -2.8, 0.35],
        [-0.2, -1.8, 0.3],
      ]) {
        ctx.beginPath();
        ctx.arc(x + dx * k, y + dy * k, rr * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    /** Left and right swapped: a little ⇄ sign over the head. */
    function badge(x: number, y: number) {
      const by = y - RUNNER_R * 6.6 * s;
      ctx.fillStyle = "#c04fd8";
      ctx.beginPath();
      ctx.arc(x, by, 11 * Math.max(1, s), 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = `700 ${Math.round(14 * Math.max(1, s))}px Fredoka, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText("⇄", x, by + 1);
    }

    function drawBits(now: number) {
      for (let i = bits.length - 1; i >= 0; i--) {
        const b = bits[i];
        const age = now - b.born;
        if (age > 2.2) {
          bits.splice(i, 1);
          continue;
        }
        ctx.save();
        ctx.globalAlpha = Math.min(1, (2.2 - age) * 2);
        ctx.translate(sx(b.x), sy(b.y));
        ctx.rotate(b.spin + age * 8);
        ctx.fillStyle = b.color;
        ctx.fillRect(-4 * s, -2.5 * s, 8 * s, 5 * s * Math.abs(Math.cos(age * 9 + b.spin)) + 1);
        ctx.restore();
      }
    }

    function moveBits(dt: number) {
      for (const b of bits) {
        b.vy -= 420 * dt;
        b.vx *= Math.exp(-1.5 * dt);
        b.vy = Math.max(b.vy, -110);
        b.x += b.vx * dt;
        b.y += b.vy * dt;
      }
    }

    /** What just got you, in big letters over your runner. */
    function drawPop(now: number) {
      if (!pop) return;
      const age = now - pop.born;
      if (age > 1.6) {
        pop = null;
        return;
      }
      const x = Math.max(90, Math.min(W - 90, sx(me.x)));
      const y = sy(me.y) - RUNNER_R * 7 * s - age * 30;
      ctx.save();
      ctx.globalAlpha = Math.min(1, (1.6 - age) * 3);
      ctx.font = `800 ${Math.round(20 * Math.max(1, s))}px Fredoka, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 6;
      ctx.lineJoin = "round";
      ctx.strokeStyle = "#3b2a1a";
      ctx.strokeText(pop.text, x, y);
      ctx.fillStyle = "#fff";
      ctx.fillText(pop.text, x, y);
      ctx.restore();
    }

    /** Octopus ink all over your screen while it lasts. */
    function drawInkScreen() {
      if (me.inked <= 0 || !blots.length) return;
      ctx.save();
      ctx.globalAlpha = Math.min(1, me.inked / 0.8) * 0.88;
      ctx.fillStyle = "#2c1840";
      const m = Math.min(W, H);
      for (const b of blots) {
        const bx = b.x * W;
        const by = b.y * H;
        ctx.beginPath();
        ctx.arc(bx, by, b.r * m, 0, Math.PI * 2);
        for (let i = 0; i < 5; i++) {
          const a = i * 1.3 + b.r * 40;
          ctx.moveTo(bx + Math.cos(a) * b.r * m * 1.3, by + Math.sin(a) * b.r * m * 1.3);
          ctx.arc(bx + Math.cos(a) * b.r * m * 1.3, by + Math.sin(a) * b.r * m * 1.3, b.r * m * 0.28, 0, Math.PI * 2);
        }
        ctx.fill();
      }
      ctx.restore();
    }

    /** Stride poses: the legs are the same for every runner (same skin and shoes), so each pose is a stamp. */
    const POSES = 32;
    /**
     * A runner seen from behind: the body bobs (highest between steps) and sways towards the
     * foot on the ground, while the legs take turns: the foot kicking back shows its sole.
     * In the air (a jump) both feet are tucked up. `stamped`: plain running, drawn from stamps
     * (a hit runner is stretched and squashed, so it is painted from the full-size picture).
     */
    function drawRunner(r: Runner, x: number, y: number, now: number, alpha: number, stamped = false) {
      const size = RUNNER_R * 2.9 * s;
      const k = size / 92; // screen pixels per pixel of the 92×160 sprite
      const jumping = r.jump > 0;
      const amp = r.stun > 0 || jumping ? 0 : Math.round(Math.min(1, r.pace / 50) * 8) / 8;
      const pose = Math.round((r.stride / (Math.PI * 2)) * POSES) % POSES;
      const sn = Math.sin((pose / POSES) * Math.PI * 2);
      const ox = amp * sn * 1.6; // body offset, in sprite pixels
      const oy = -amp * (1 - Math.abs(sn)) * 6;
      const lean = jumping ? 0 : amp * sn * 0.07 + (r.vx / SIDE_SPEED) * 0.12;
      const lifts = jumping ? [0.75, 0.75] : [0, 1].map((i) => (amp * Math.max(0, (i ? -sn : sn) + 0.2)) / 1.2);
      const legs = (front: boolean) => {
        // the stamp: 48×52 sprite pixels, with the feet at (24, 50)
        const paint = (g: CanvasRenderingContext2D) => {
          for (const i of [0, 1]) if (lifts[i] > 0.4 === front) paintLeg(g, i, lifts[i], ox, oy);
        };
        if (!stamped) {
          ctx.translate(x, y);
          ctx.scale(k, k);
          paint(ctx);
          return;
        }
        const key = `legs|${front}|${jumping ? "jump" : pose + "|" + amp}`;
        const c = stamp(key, 48 * k, 52 * k, (g) => {
          g.scale(k, k);
          g.translate(24, 50);
          paint(g);
        });
        ctx.drawImage(c, x - 24 * k, y - 50 * k, 48 * k, 52 * k);
      };
      ctx.save();
      ctx.globalAlpha = alpha;
      legs(false);
      ctx.restore();
      drawSprite(r.body, x + ox * k, y + oy * k, size, 1, lean, alpha, stamped);
      ctx.save();
      ctx.globalAlpha = alpha;
      legs(true);
      ctx.restore();
    }
    /** One leg in sprite pixels, the feet at (0, 0) and the body moved by (ox, oy). */
    function paintLeg(g: CanvasRenderingContext2D, i: number, lift: number, ox: number, oy: number) {
      const hipX = ox + (i ? 8 : -8);
      const hipY = oy - 36;
      const footX = hipX + (i ? -1 : 1) * lift * 3;
      const fw = 13 + lift * 4;
      const fh = 9 + lift * 12;
      const footTop = -4 - lift * 22 - fh;
      if (footTop > hipY) {
        g.fillStyle = SKIN;
        g.beginPath();
        g.moveTo(hipX - 5, hipY);
        g.lineTo(hipX + 5, hipY);
        g.lineTo(footX + 4.5, footTop + 2);
        g.lineTo(footX - 4.5, footTop + 2);
        g.fill();
      }
      g.fillStyle = SHOE;
      g.beginPath();
      g.roundRect(footX - fw / 2, footTop, fw, fh, Math.min(fw, fh) / 2);
      g.fill();
      if (lift > 0.35) {
        // the sole, kicking back towards you
        g.fillStyle = SOLE;
        g.beginPath();
        g.roundRect(footX - fw / 2 + 2.5, footTop + 2.5, fw - 5, fh - 5, Math.min(fw, fh) / 2 - 2.5);
        g.fill();
      }
    }

    function draw(now: number) {
      drawWalls(now);
      drawPath(now);
      drawThings(now);
      drawInkScreen();
      drawPop(now);
      drawProgress();
    }

    let left = seconds;
    let started = false;
    /** You crossed (the others run on a moment while you celebrate) or the time is up (all stop). */
    let crossed = false;
    let timeUp = false;
    let lastTick = -1;
    let hudTimer = 0;
    const running = () => started && !crossed && !timeUp;
    function renderHud() {
      const secs = Math.ceil(left);
      timeEl.textContent = `0:${String(secs).padStart(2, "0")}`;
      timeEl.parentElement!.classList.toggle("hurry", secs <= 5 && started);
      distEl.textContent = `${metres(me, TRACK)} m`;
      renderBonus();
    }

    function end(text: string, hold: number) {
      banner.textContent = text;
      banner.className = "sail-banner show";
      void clock.wait(hold).then(() => {
        cleanup();
        resolve();
      });
    }

    const off = clock.onFrame((dt) => {
      if (started) {
        if (!timeUp) {
          left = Math.max(0, left - dt);
          race.time += dt;
          for (const r of runners) step(r, dt);
        } else for (const r of runners) if (r.place !== null) stepFinished(r, dt);
        if (!crossed && !timeUp) {
          const sec = Math.ceil(left);
          if (sec <= 5 && sec > 0 && sec !== lastTick) {
            lastTick = sec;
            sfx.tick();
          }
        }
        if (!crossed && !timeUp) {
          // somebody (or everybody) is over: a few seconds of celebration on the shore, then stop
          let text: string | null = null;
          const first = runners.find((r) => r.place === 1);
          if (!watching && me.place !== null) text = me.place === 1 && opts.endOnFirst ? t.youWon : t.redseaYouCrossed;
          else if (opts.endOnFirst && first) text = t.redseaFirstIn(first.name);
          else if (runners.every((r) => r.place !== null)) text = t.redseaAllIn;
          if (text) {
            crossed = true;
            end(text, 3.4);
            banner.classList.add("high"); // above the celebration, not over Moses
          }
        }
        if (!crossed && !timeUp && left <= 0) {
          timeUp = true;
          if (!crossed) {
            sfx.end();
            end(t.timeUp, 1.6);
          }
        }
        // a little confetti over Moses while you celebrate
        if (crossed && Math.random() < dt * 14) confetti(PATH_W / 2 + (Math.random() - 0.5) * 160, MOSES_Y - 20, 3);
        moveBits(dt);
      }
      // the camera follows you smoothly; on the far shore it settles on the celebration
      const [target, rate] = focus();
      camY += (target - camY) * (1 - Math.exp(-rate * dt));
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 0.15;
        if (crowd) leaders = new Set(raceOrder(runners).slice(0, 3));
        renderHud();
      }
      draw(clock.time);
    });

    /** Where the camera looks, and how quickly it gets there. */
    function focus(): [number, number] {
      if (crossed || (!watching && me.place !== null)) return [TRACK + 150, 2.5];
      if (!watching) return [Math.min(TRACK - 60, me.y), 6];
      // watching: the one in front of those still running
      let lead: Runner | null = null;
      for (const r of runners) if (r.place === null && (!lead || r.y > lead.y)) lead = r;
      return lead ? [Math.min(TRACK - 60, lead.y), 3] : [TRACK + 150, 2.5];
    }
    camY = focus()[0];

    function cleanup() {
      off();
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    }

    // 3-2-1, then run
    void (async () => {
      renderHud();
      for (const n of ["3", "2", "1"]) {
        banner.textContent = n;
        banner.className = "sail-banner show";
        sfx.tick();
        await clock.wait(0.6);
        banner.className = "sail-banner";
        await clock.wait(0.1);
      }
      banner.textContent = t.redseaGo;
      banner.className = "sail-banner show";
      sfx.correct();
      started = true;
      await clock.wait(0.7);
      if (running()) banner.className = "sail-banner";
      if (hintText && !showHint) void clock.wait(4).then(hideHint);
    })();
  });
}
