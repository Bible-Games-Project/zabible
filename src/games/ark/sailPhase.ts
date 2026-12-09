import type { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { randomAnimal, type Animal } from "./animals";
import { ranked, speedFactor, type Player } from "./players";
import { pickPoints, scatterStarts } from "./rules";
import { drawArks, drawFloats, drawRipples, drawSpots, drawWakes, fillSea, makeRipples, maybeWake, type FloatText, type Wake } from "./sailDraw";

/** Space kept free at the top for the HUD, in CSS pixels. */
const HUD_SPACE = 64;

interface Boat {
  p: Player;
  x: number;
  y: number;
  angle: number;
  speed: number;
  tx: number | null;
  ty: number | null;
  /** Rivals: seconds until they rethink their target. */
  think: number;
  target: Spot | null;
}

interface Spot {
  animal: Animal;
  x: number;
  y: number;
  born: number;
  takenBy: Boat | null;
  takenAt: number;
}

/**
 * Top-down sailing: every ark moves at the speed earned in the quiz and picks up
 * animals standing on little islands. Resolves when the time runs out.
 */
export function runSail(root: HTMLElement, clock: Clock, players: Player[], seconds: number, showHint: boolean): Promise<void> {
  return new Promise((resolve) => {
    const canvas = h("canvas", { class: "sail-canvas" });
    const timeEl = h("span", { class: "hud-time" });
    const scoreEl = h("span", { class: "hud-value" });
    const board = h("div", { class: "sail-board" });
    const banner = h("div", { class: "sail-banner" });
    root.replaceChildren(
      h(
        "div",
        { class: "sail-phase" },
        canvas,
        h(
          "div",
          { class: "sail-hud" },
          h("div", { class: "hud-pill" }, h("span", { class: "hud-label" }, t.points), scoreEl),
          h("div", { class: "hud-pill time" }, timeEl),
        ),
        board,
        banner,
        showHint ? h("div", { class: "sail-hint" }, t.arkSteerHint) : null,
      ),
    );

    const ctx = canvas.getContext("2d")!;
    let W = 0;
    let H = 0;
    let unit = 0; // short side of the arena
    let arkW = 0;
    let islandR = 0;

    function resize() {
      const rect = canvas.getBoundingClientRect();
      const oldW = W || rect.width;
      const oldH = H || rect.height;
      W = rect.width;
      H = rect.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      unit = Math.min(W, H - HUD_SPACE);
      arkW = Math.max(34, Math.min(64, unit * 0.11));
      islandR = Math.max(22, Math.min(42, unit * 0.068));
      // Keep everything in the same relative place when the window changes size.
      for (const b of boats) {
        b.x *= W / oldW;
        b.y *= H / oldH;
      }
      for (const s of spots) {
        s.x *= W / oldW;
        s.y *= H / oldH;
      }
      for (const b of boats) b.speed = speedFactor(b.p.roundCorrect) * unit;
    }

    const boats: Boat[] = players.map((p) => ({ p, x: 0, y: 0, angle: 0, speed: 0, tx: null, ty: null, think: 0, target: null }));
    const spots: Spot[] = [];
    const floats: FloatText[] = [];
    const wakes: Wake[] = [];
    const ripples = makeRipples(26);
    let left = seconds;
    let started = false;
    let finished = false;
    const me = boats[0];

    resize();
    // Everybody starts somewhere different each round.
    scatterStarts(boats.length, W, H - HUD_SPACE, arkW).forEach(([x, y], i) => {
      boats[i].x = x;
      boats[i].y = y + HUD_SPACE;
      boats[i].angle = Math.random() * Math.PI * 2;
    });

    // ---- Animals on islands
    const wanted = () => Math.max(6, Math.min(12, Math.round((W * (H - HUD_SPACE)) / (150 * 150))));

    function spawn() {
      for (let attempt = 0; attempt < 30; attempt++) {
        const x = islandR + 8 + Math.random() * (W - 2 * islandR - 16);
        const y = HUD_SPACE + islandR + 10 + Math.random() * (H - HUD_SPACE - 2 * islandR - 20);
        const clear =
          spots.every((s) => s.takenBy || Math.hypot(s.x - x, s.y - y) > islandR * 2.6) &&
          boats.every((b) => Math.hypot(b.x - x, b.y - y) > arkW * 2);
        if (clear || attempt === 29) {
          spots.push({ animal: randomAnimal(), x, y, born: clock.time, takenBy: null, takenAt: 0 });
          return;
        }
      }
    }
    for (let i = 0; i < wanted(); i++) spawn();
    let respawnIn: number[] = [];

    // ---- Input: drag or tap to steer, or arrows / WASD
    const keys = new Set<string>();
    let dragging = false;
    const pointTo = (e: PointerEvent) => {
      const r = canvas.getBoundingClientRect();
      me.tx = e.clientX - r.left;
      me.ty = e.clientY - r.top;
    };
    const onDown = (e: PointerEvent) => {
      dragging = true;
      canvas.setPointerCapture(e.pointerId);
      pointTo(e);
      root.querySelector(".sail-hint")?.remove();
    };
    const onMove = (e: PointerEvent) => dragging && pointTo(e);
    const onUp = () => (dragging = false);
    const KEYMAP: Record<string, string> = { ArrowUp: "u", w: "u", ArrowDown: "d", s: "d", ArrowLeft: "l", a: "l", ArrowRight: "r", d: "r" };
    const onKey = (e: KeyboardEvent) => {
      const k = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!k) return;
      e.preventDefault();
      if (e.type === "keydown") keys.add(k);
      else keys.delete(k);
      root.querySelector(".sail-hint")?.remove();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    // ---- Rival brains
    function rethink(b: Boat) {
      b.think = 0.35 + Math.random() * 0.4;
      if (b.target && !b.target.takenBy && Math.random() < 0.75) return;
      let best: Spot | null = null;
      let bestValue = -1;
      for (const s of spots) {
        if (s.takenBy) continue;
        const d = Math.hypot(s.x - b.x, s.y - b.y);
        const pairBonus = (b.p.counts[s.animal.id] ?? 0) % 2 ? 2 : 1;
        const value = (s.animal.points * pairBonus + 4) / (d + unit * 0.25) * (0.6 + Math.random() * 0.8);
        if (value > bestValue) {
          bestValue = value;
          best = s;
        }
      }
      b.target = best;
      if (best) {
        b.tx = best.x;
        b.ty = best.y;
      }
    }

    // ---- Simulation
    function moveBoat(b: Boat, dt: number) {
      let dx = 0;
      let dy = 0;
      let toPoint = false;
      if (b === me && keys.size) {
        dx = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
        dy = (keys.has("d") ? 1 : 0) - (keys.has("u") ? 1 : 0);
        b.tx = b.ty = null;
      } else if (b.tx !== null && b.ty !== null) {
        dx = b.tx - b.x;
        dy = b.ty - b.y;
        toPoint = true;
        if (Math.hypot(dx, dy) < 2) dx = dy = 0;
      }
      const len = Math.hypot(dx, dy);
      if (!len) return;
      const step = toPoint ? Math.min(b.speed * dt, len) : b.speed * dt;
      b.x += (dx / len) * step;
      b.y += (dy / len) * step;
      b.x = Math.max(arkW / 2, Math.min(W - arkW / 2, b.x));
      b.y = Math.max(HUD_SPACE * 0.6, Math.min(H - arkW * 0.8, b.y));
      const goal = Math.atan2(dy, dx) + Math.PI / 2;
      let diff = goal - b.angle;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      b.angle += diff * Math.min(1, dt * 10);
      maybeWake(wakes, b.x, b.y, b.angle, arkW, clock.time, dt);
    }

    function separate() {
      for (let i = 0; i < boats.length; i++)
        for (let j = i + 1; j < boats.length; j++) {
          const a = boats[i];
          const b = boats[j];
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const d = Math.hypot(dx, dy) || 1;
          const min = arkW * 0.95;
          if (d < min) {
            const push = (min - d) / 2;
            a.x -= (dx / d) * push;
            a.y -= (dy / d) * push;
            b.x += (dx / d) * push;
            b.y += (dy / d) * push;
          }
        }
    }

    function pickups() {
      for (const s of spots) {
        if (s.takenBy || clock.time - s.born < 0.25) continue;
        for (const b of boats) {
          if (Math.hypot(s.x - b.x, s.y - b.y) > islandR + arkW * 0.45) continue;
          s.takenBy = b;
          s.takenAt = clock.time;
          const got = pickPoints(s.animal.points, b.p.counts[s.animal.id] ?? 0);
          b.p.score += got.points;
          b.p.animals++;
          b.p.counts[s.animal.id] = (b.p.counts[s.animal.id] ?? 0) + 1;
          floats.push({ text: got.pair ? t.pairPoints(got.points) : `+${got.points}`, color: b.p.css, x: s.x, y: s.y - islandR, born: clock.time });
          if (b === me) got.pair ? sfx.correct() : sfx.reveal(s.animal.rarity);
          respawnIn.push(0.6 + Math.random() * 1.2);
          break;
        }
      }
    }

    // ---- Drawing
    function draw() {
      const now = clock.time;
      fillSea(ctx, 0, 0, W, H);
      drawRipples(ctx, ripples, W, H, now);
      drawWakes(ctx, wakes, now);
      drawSpots(ctx, spots, now, islandR);
      drawArks(
        ctx,
        boats.map((b) => ({ x: b.x, y: b.y, angle: b.angle, sprite: b.p.sprite, css: b.p.css, label: b.p.isMe ? t.you : b.p.name, me: b === me })),
        arkW,
      );
      drawFloats(ctx, floats, now, islandR);
    }

    function renderHud() {
      const secs = Math.ceil(left);
      timeEl.textContent = `0:${String(secs).padStart(2, "0")}`;
      timeEl.parentElement!.classList.toggle("hurry", secs <= 5 && started);
      scoreEl.textContent = String(me.p.score);
      board.replaceChildren(
        ...ranked(players).map((p, i) =>
          h(
            "div",
            { class: `board-row${p.isMe ? " me" : ""}`, style: `--pc:${p.css}` },
            h("span", { class: "board-place" }, String(i + 1)),
            h("span", { class: "board-name" }, p.isMe ? t.you : p.name),
            h("b", null, String(p.score)),
          ),
        ),
      );
    }

    let lastTick = -1;
    let boardTimer = 0;
    const off = clock.onFrame((dt) => {
      if (started && !finished) {
        left = Math.max(0, left - dt);
        for (const b of boats) {
          if (!b.p.isMe) {
            b.think -= dt;
            if (b.think <= 0 || (b.target && b.target.takenBy)) rethink(b);
          }
          moveBoat(b, dt);
        }
        separate();
        pickups();
        respawnIn = respawnIn.map((s) => s - dt);
        while (respawnIn.length && respawnIn[0] <= 0) {
          respawnIn.shift();
          spawn();
        }
        // forget islands that finished their pickup animation
        for (let i = spots.length - 1; i >= 0; i--) if (spots[i].takenBy && clock.time - spots[i].takenAt > 0.4) spots.splice(i, 1);
        const sec = Math.ceil(left);
        if (sec <= 5 && sec > 0 && sec !== lastTick) {
          lastTick = sec;
          sfx.tick();
        }
        if (left <= 0) {
          finished = true;
          sfx.end();
          banner.textContent = t.timeUp;
          banner.className = "sail-banner show";
          void clock.wait(1.4).then(() => {
            cleanup();
            resolve();
          });
        }
      }
      boardTimer -= dt;
      if (boardTimer <= 0) {
        boardTimer = 0.2;
        renderHud();
      }
      draw();
    });

    function cleanup() {
      off();
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    }

    // 3-2-1 before sailing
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
      banner.textContent = t.arkSail;
      banner.className = "sail-banner show";
      sfx.correct();
      started = true;
      await clock.wait(0.7);
      if (!finished) banner.className = "sail-banner";
    })();
  });
}
