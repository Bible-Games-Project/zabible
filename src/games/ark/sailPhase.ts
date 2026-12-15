import type { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { randomAnimal, type Animal } from "./animals";
import { topAndMe } from "./panels";
import { ranked, speedFactor, type Player } from "./players";
import { ARK_W, ISLAND_R, SPEED_UNIT, pickPoints, scatterStarts, seaDist, wantedSpots, worldSize, wrapCoord, wrapDelta } from "./rules";
import { gliding, steerKeys, steerTo } from "./steer";
import { drawLoopingSea, drawMiniView, fillSea, makeRipples, maybeWake, type FloatText, type Wake } from "./sailDraw";

/** Space kept free at the top for the HUD, in CSS pixels. */
const HUD_SPACE = 64;
/** Up to this many arks the sea fits the screen; more and it grows, with a camera that follows you. */
const FIT_PLAYERS = 8;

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
    // Screen size, and the sea (world) size. A small game's sea is the screen itself;
    // a big one is a larger sea seen through a camera that follows your ark.
    const big = players.length > FIT_PLAYERS;
    let W = 0;
    let H = 0;
    let dpr = 1;
    let WW = 0;
    let WH = 0;
    let zoom = 1;
    let camX = 0;
    let camY = 0;
    let unit = SPEED_UNIT; // short side of the arena: sets the speeds
    let arkW = ARK_W;
    let islandR = ISLAND_R;
    if (big) ({ w: WW, h: WH } = worldSize(players.length));

    function resize() {
      const rect = canvas.getBoundingClientRect();
      W = rect.width;
      H = rect.height;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      const vh = H - HUD_SPACE;
      if (big) {
        // Never show more than the whole sea (it loops, so you would see it twice).
        zoom = Math.max(W / WW, vh / WH, Math.min(Math.min(W, vh) / 620, 0.8));
        return;
      }
      const oldW = WW || W;
      const oldH = WH || vh;
      WW = W;
      WH = vh;
      unit = Math.min(WW, WH);
      arkW = Math.max(34, Math.min(64, unit * 0.11));
      islandR = Math.max(22, Math.min(42, unit * 0.068));
      // Keep everything in the same relative place when the window changes size.
      for (const b of boats) {
        b.x *= WW / oldW;
        b.y *= WH / oldH;
      }
      for (const s of spots) {
        s.x *= WW / oldW;
        s.y *= WH / oldH;
      }
      for (const b of boats) b.speed = speedFactor(b.p.roundCorrect) * unit;
    }

    /** Camera on your ark (the sea loops, so it never stops at an edge); a small sea just sits under the HUD. */
    function follow() {
      camX = big ? me.x : WW / 2;
      camY = big ? me.y : WH / 2;
    }
    const toWorld = (sx: number, sy: number): [number, number] => [(sx - W / 2) / zoom + camX, (sy - HUD_SPACE - (H - HUD_SPACE) / 2) / zoom + camY];

    const boats: Boat[] = players.map((p) => ({ p, x: 0, y: 0, angle: 0, speed: 0, tx: null, ty: null, think: 0, target: null }));
    const spots: Spot[] = [];
    const floats: FloatText[] = [];
    const wakes: Wake[] = [];
    const ripples = makeRipples(big ? Math.round((WW * WH) / 45000) : 26);
    let left = seconds;
    let started = false;
    let finished = false;
    const me = boats[0];

    resize();
    for (const b of boats) b.speed = speedFactor(b.p.roundCorrect) * unit;
    // Everybody starts somewhere different each round.
    scatterStarts(boats.length, WW, WH, arkW).forEach(([x, y], i) => {
      boats[i].x = x;
      boats[i].y = y;
      boats[i].angle = Math.random() * Math.PI * 2;
    });

    // ---- Animals on islands
    const wanted = () => (big ? wantedSpots(players.length) : Math.max(6, Math.min(12, Math.round((WW * WH) / (150 * 150)))));

    function spawn() {
      // A big sea has no visible edge; on a small one keep the animals whole on the screen.
      const mx = big ? 0 : islandR + 8;
      const my = big ? 0 : islandR + 10;
      for (let attempt = 0; attempt < 30; attempt++) {
        const x = mx + Math.random() * (WW - 2 * mx);
        const y = my + Math.random() * (WH - 2 * my);
        const clear =
          spots.every((s) => s.takenBy || seaDist(s.x, s.y, x, y, WW, WH) > islandR * 2.6) &&
          boats.every((b) => seaDist(b.x, b.y, x, y, WW, WH) > arkW * 2);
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
    // Where the finger is on the screen: while it is down the target follows it (the camera moves).
    let pointer: [number, number] | null = null;
    // While the finger stays down, keep aiming at the copy of that point nearest the last aim
    // (after the ark goes through an edge the screen point is the same, the world one is not).
    const aim = () => {
      if (!pointer) return;
      let [x, y] = toWorld(...pointer);
      if (me.tx !== null && me.ty !== null) {
        x = me.tx + wrapDelta(x - me.tx, WW);
        y = me.ty + wrapDelta(y - me.ty, WH);
      }
      me.tx = x;
      me.ty = y;
    };
    const local = (e: PointerEvent): [number, number] => {
      const r = canvas.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointer = local(e);
      me.tx = me.ty = null;
      aim();
      root.querySelector(".sail-hint")?.remove();
    };
    const onMove = (e: PointerEvent) => {
      if (pointer) pointer = local(e);
    };
    const onUp = () => (pointer = null);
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
        const d = seaDist(s.x, s.y, b.x, b.y, WW, WH);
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
    /** Moves an ark to x, y on the looping sea; your target moves with you through the edge. */
    function place(b: Boat, x: number, y: number) {
      const nx = wrapCoord(x, WW);
      const ny = wrapCoord(y, WH);
      if (b.tx !== null && b.ty !== null) {
        b.tx += nx - x;
        b.ty += ny - y;
      }
      b.x = nx;
      b.y = ny;
    }

    function moveBoat(b: Boat, dt: number) {
      let moved = false;
      if (b === me && pointer) aim();
      if (b === me && (keys.size || gliding(b))) {
        moved = steerKeys(b, keys, b.speed, dt);
        b.tx = b.ty = null;
      } else if (b.tx !== null && b.ty !== null) {
        // Rivals take the short way to their animal, through the edge if that is nearer.
        const tx = b === me ? b.tx : b.x + wrapDelta(b.tx - b.x, WW);
        const ty = b === me ? b.ty : b.y + wrapDelta(b.ty - b.y, WH);
        moved = steerTo(b, tx, ty, b.speed, dt);
      }
      if (!moved) return;
      place(b, b.x, b.y);
      maybeWake(wakes, b.x, b.y, b.angle, arkW, clock.time, dt);
    }

    function separate() {
      for (let i = 0; i < boats.length; i++)
        for (let j = i + 1; j < boats.length; j++) {
          const a = boats[i];
          const b = boats[j];
          const dx = wrapDelta(b.x - a.x, WW);
          const dy = wrapDelta(b.y - a.y, WH);
          // Arks are long and low from the side: keep them further apart sideways.
          const d = Math.hypot(dx / 1.6, dy) || 1;
          const min = arkW * 0.8;
          if (d < min) {
            const push = (min - d) / 2;
            place(a, a.x - (dx / d) * push, a.y - (dy / d) * push);
            place(b, b.x + (dx / d) * push, b.y + (dy / d) * push);
          }
        }
    }

    function pickups() {
      for (const s of spots) {
        if (s.takenBy || clock.time - s.born < 0.25) continue;
        const reach = islandR + arkW * 0.45;
        for (const b of boats) {
          const dx = Math.abs(wrapDelta(s.x - b.x, WW));
          const dy = Math.abs(wrapDelta(s.y - b.y, WH));
          if (dx > reach || dy > reach || Math.hypot(dx, dy) > reach) continue;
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
      follow();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      fillSea(ctx, 0, 0, W, H);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * (W / 2 - camX * zoom), dpr * (HUD_SPACE + (H - HUD_SPACE) / 2 - camY * zoom));
      drawLoopingSea(ctx, {
        w: WW,
        h: WH,
        view: [...toWorld(0, 0), ...toWorld(W, H)],
        ripples,
        wakes,
        spots,
        arks: boats.map((b, i) => ({ id: String(i), x: b.x, y: b.y, angle: b.angle, sprite: b.p.sprite, css: b.p.css, label: b.p.isMe ? t.you : b.p.name, me: b === me })),
        floats,
        arkW,
        islandR,
        floatSize: islandR,
        now,
      });
      if (big) drawMinimap();
    }

    /** Small map in a corner: everybody's ark, the best animals and what the camera sees. */
    function drawMinimap() {
      const vw = W / zoom;
      const vh = (H - HUD_SPACE) / zoom;
      if (vw >= WW * 0.98 && vh >= WH * 0.98) return;
      const mw = Math.min(130, W * 0.32);
      const k = mw / WW;
      const mh = WH * k;
      const x0 = 10;
      const y0 = H - mh - 10;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = "rgba(12,48,96,0.72)";
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(x0, y0, mw, mh, 6);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = "#ffd23f";
      for (const sp of spots) if (!sp.takenBy && sp.animal.rarity >= 2) ctx.fillRect(x0 + sp.x * k - 1.5, y0 + sp.y * k - 1.5, 3, 3);
      for (const b of boats) {
        if (b === me) continue;
        ctx.fillStyle = b.p.css;
        ctx.fillRect(x0 + b.x * k - 1.5, y0 + b.y * k - 1.5, 3, 3);
      }
      drawMiniView(ctx, x0, y0, mw, mh, x0 + (camX - vw / 2) * k, y0 + (camY - vh / 2) * k, vw * k, vh * k);
      ctx.fillStyle = me.p.css;
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x0 + me.x * k, y0 + me.y * k, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    function renderHud() {
      const secs = Math.ceil(left);
      timeEl.textContent = `0:${String(secs).padStart(2, "0")}`;
      timeEl.parentElement!.classList.toggle("hurry", secs <= 5 && started);
      scoreEl.textContent = String(me.p.score);
      // A crowded sea shows the leaders and you.
      board.replaceChildren(
        ...topAndMe(ranked(players), big ? 5 : Infinity).map(({ p, i }) =>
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
