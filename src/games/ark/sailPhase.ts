import type { Clock } from "../../engine/clock";
import { t } from "../../i18n/es";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { ANIMALS, ISLAND_IMG, RARITIES, animalImg, randomAnimal, type Animal } from "./animals";
import { ranked, speedFactor, type Player } from "./players";

const RARITY_COLORS = ["#ffffff", "#3d8bff", "#a259ff", "#ffb400"];
/** Space kept free at the top for the HUD, in CSS pixels. */
const HUD_SPACE = 64;

const islandImg = new Image();
islandImg.src = ISLAND_IMG;
const animalImgs: Record<string, HTMLImageElement> = {};
for (const a of ANIMALS) {
  animalImgs[a.id] = new Image();
  animalImgs[a.id].src = animalImg(a.id);
}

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

interface FloatText {
  text: string;
  color: string;
  x: number;
  y: number;
  born: number;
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
    const wakes: { x: number; y: number; born: number }[] = [];
    const ripples = Array.from({ length: 26 }, () => ({ x: Math.random(), y: Math.random(), phase: Math.random() * 6 }));
    let left = seconds;
    let started = false;
    let finished = false;
    const me = boats[0];

    resize();
    boats.forEach((b, i) => {
      b.x = ((i + 1) / (boats.length + 1)) * W;
      b.y = H - arkW * 1.3;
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
        const value = (s.animal.points + 4) / (d + unit * 0.25) * (0.6 + Math.random() * 0.8);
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
      if (Math.random() < dt * 14) wakes.push({ x: b.x - Math.sin(b.angle) * arkW * 0.7, y: b.y + Math.cos(b.angle) * arkW * 0.7, born: clock.time });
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
          b.p.score += s.animal.points;
          b.p.animals++;
          b.p.counts[s.animal.id] = (b.p.counts[s.animal.id] ?? 0) + 1;
          floats.push({ text: `+${s.animal.points}`, color: b.p.css, x: s.x, y: s.y - islandR, born: clock.time });
          if (b === me) sfx.reveal(s.animal.rarity);
          respawnIn.push(0.6 + Math.random() * 1.2);
          break;
        }
      }
    }

    // ---- Drawing
    function roundRect(x: number, y: number, w: number, hh: number, r: number) {
      ctx.beginPath();
      ctx.roundRect(x, y, w, hh, r);
    }

    function draw() {
      const now = clock.time;
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "#3a9be8");
      g.addColorStop(1, "#1f64b8");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);

      // ripples
      ctx.strokeStyle = "rgba(255,255,255,0.28)";
      ctx.lineWidth = 2.5;
      ctx.lineCap = "round";
      for (const r of ripples) {
        const x = ((r.x * W + now * 12) % (W + 40)) - 20;
        const y = r.y * H + Math.sin(now * 1.5 + r.phase) * 3;
        ctx.beginPath();
        ctx.arc(x, y - 6, 8, Math.PI * 0.2, Math.PI * 0.8);
        ctx.stroke();
      }

      // wakes
      for (let i = wakes.length - 1; i >= 0; i--) {
        const w = wakes[i];
        const age = now - w.born;
        if (age > 0.9) {
          wakes.splice(i, 1);
          continue;
        }
        ctx.fillStyle = `rgba(255,255,255,${0.45 * (1 - age / 0.9)})`;
        ctx.beginPath();
        ctx.arc(w.x, w.y, 3 + age * 10, 0, Math.PI * 2);
        ctx.fill();
      }

      // islands + animals
      for (const s of spots) {
        const age = now - s.born;
        const appear = Math.min(1, age / 0.3);
        const gone = s.takenBy ? Math.min(1, (now - s.takenAt) / 0.35) : 0;
        const scale = appear * (1 - gone);
        if (scale <= 0) continue;
        const r = islandR * scale;
        const bob = Math.sin(now * 2 + s.x) * 2;
        if (s.animal.rarity >= 2) {
          ctx.fillStyle = RARITY_COLORS[s.animal.rarity] + "55";
          ctx.beginPath();
          ctx.arc(s.x, s.y + bob, r * (1.35 + Math.sin(now * 4) * 0.08), 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.drawImage(islandImg, s.x - r, s.y - r + bob, r * 2, r * 2);
        let ax = s.x;
        let ay = s.y - r * 0.35 + bob;
        if (s.takenBy) {
          ax += (s.takenBy.x - s.x) * gone;
          ay += (s.takenBy.y - ay) * gone;
        }
        const size = r * 1.7;
        ctx.drawImage(animalImgs[s.animal.id], ax - size / 2, ay - size / 2, size, size);
        if (!s.takenBy) {
          const label = `${s.animal.points}`;
          ctx.font = `700 ${Math.round(islandR * 0.48)}px Fredoka, sans-serif`;
          const tw = ctx.measureText(label).width + 12;
          const th = islandR * 0.62;
          const lx = s.x - tw / 2;
          const ly = s.y + r * 0.55 + bob;
          ctx.fillStyle = s.animal.rarity ? RARITY_COLORS[s.animal.rarity] : "#23304a";
          roundRect(lx, ly, tw, th, th / 2);
          ctx.fill();
          ctx.fillStyle = s.animal.rarity === 3 ? "#23304a" : "#fff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, s.x, ly + th / 2 + 1);
        }
      }

      // arks
      const arkH = arkW * (220 / 129);
      for (const b of boats) {
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        if (b === me) {
          ctx.fillStyle = "rgba(255,255,255,0.35)";
          ctx.beginPath();
          ctx.ellipse(0, 0, arkW * 0.75, arkH * 0.62, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.drawImage(b.p.sprite, -arkW / 2, -arkH / 2, arkW, arkH);
        ctx.restore();
      }
      // name tags on top of every ark
      for (const b of boats) {
        const name = b.p.isMe ? t.you : b.p.name;
        ctx.font = `700 ${Math.round(arkW * 0.3)}px Fredoka, sans-serif`;
        const tw = ctx.measureText(name).width + 14;
        const th = arkW * 0.42;
        const ty = b.y - arkH * 0.62 - th;
        ctx.fillStyle = b.p.css;
        roundRect(b.x - tw / 2, ty, tw, th, th / 2);
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(name, b.x, ty + th / 2 + 1);
      }

      // floating points
      for (let i = floats.length - 1; i >= 0; i--) {
        const f = floats[i];
        const age = now - f.born;
        if (age > 1) {
          floats.splice(i, 1);
          continue;
        }
        ctx.globalAlpha = 1 - age;
        ctx.font = `700 ${Math.round(islandR * 0.8)}px Fredoka, sans-serif`;
        ctx.lineWidth = 5;
        ctx.strokeStyle = "#fff";
        ctx.textAlign = "center";
        ctx.strokeText(f.text, f.x, f.y - age * 40);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, f.x, f.y - age * 40);
        ctx.globalAlpha = 1;
      }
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
