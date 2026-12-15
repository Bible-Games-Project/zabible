import type { Clock } from "../../engine/clock";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import {
  DIZZY,
  KNOCK_BACK,
  PATH_W,
  RUNNER_R,
  SAFE,
  SIDE_SPEED,
  TRACK,
  WEED_SLOW,
  obstacleAt,
  rng,
  runSpeed,
  type Obstacle,
} from "./rules";
import { metres, raceOrder, redseaSprite, type Runner } from "./runners";

/** The race clock runs only while running, so the obstacles carry on where they stopped. */
export interface Race {
  time: number;
  finishers: number;
}

const SPRITES = { crab: "crab", boulder: "boulder", fish: "fish", weed: "seaweed" } as const;
const SAND = "#f3d79c";
const SAND_DARK = "rgba(196,150,80,0.35)";

/**
 * One running phase: every runner goes up the dry path between the walls of water at the
 * speed earned in the quiz, dodging what moves across it. Resolves when the time runs out,
 * or soon after you reach the far shore.
 */
export function runRace(
  root: HTMLElement,
  clock: Clock,
  runners: Runner[],
  course: Obstacle[],
  race: Race,
  seconds: number,
  showHint: boolean,
): Promise<void> {
  return new Promise((resolve) => {
    const canvas = h("canvas", { class: "sail-canvas" });
    const timeEl = h("span", { class: "hud-time" });
    const distEl = h("span", { class: "hud-value" });
    const banner = h("div", { class: "sail-banner" });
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
        showHint ? h("div", { class: "sail-hint" }, t.redseaHint) : null,
      ),
    );

    const ctx = canvas.getContext("2d")!;
    let W = 0;
    let H = 0;
    let s = 1; // pixels per world unit
    let left0 = 0; // screen x of the path's left edge
    const me = runners.find((r) => r.isMe)!;
    let camY = me.y;
    /** A crowd: name tags only on you and the three in front, smaller dots on the progress bar. */
    const crowd = runners.length > 8;
    let leaders = new Set<Runner>();

    function resize() {
      const rect = canvas.getBoundingClientRect();
      W = rect.width;
      H = rect.height;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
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

    // ---- Input: drag to move across, or ← → (A/D); ↓ (S) waits.
    const keys = new Set<string>();
    let pointerX: number | null = null;
    const hideHint = () => root.querySelector(".sail-hint")?.remove();
    const toPath = (e: PointerEvent) => (e.clientX - canvas.getBoundingClientRect().left - left0) / s;
    const onDown = (e: PointerEvent) => {
      canvas.setPointerCapture(e.pointerId);
      pointerX = toPath(e);
      hideHint();
    };
    const onMove = (e: PointerEvent) => {
      if (pointerX !== null) pointerX = toPath(e);
    };
    const onUp = () => (pointerX = null);
    const KEYMAP: Record<string, string> = { ArrowLeft: "l", a: "l", ArrowRight: "r", d: "r", ArrowDown: "d", s: "d", ArrowUp: "u", w: "u" };
    const onKey = (e: KeyboardEvent) => {
      const k = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
      if (!k) return;
      e.preventDefault();
      if (e.type === "keydown") keys.add(k);
      else keys.delete(k);
      hideHint();
    };
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);

    /** Obstacles near a stretch of the path (the course is sorted by y). */
    function near(y0: number, y1: number): Obstacle[] {
      const out: Obstacle[] = [];
      for (const o of course) {
        if (o.y > y1 + 60) break;
        if (o.y >= y0 - 60) out.push(o);
      }
      return out;
    }

    // ---- Rival brains: look ahead, pick the lane with the least trouble.
    function rethink(r: Runner) {
      r.think = 0.12 + (1 - r.dodge) * 0.35 + Math.random() * 0.1;
      if (Math.random() > r.dodge * 1.1) return; // a slip: keeps the old plan
      const speed = runSpeed(r.roundCorrect);
      const ahead = near(r.y, r.y + speed * 1.1 + 80);
      let best = r.x;
      let bestCost = Infinity;
      let nowDanger = 0;
      for (let i = 0; i <= 10; i++) {
        const lane = RUNNER_R + 6 + ((PATH_W - 2 * RUNNER_R - 12) * i) / 10;
        let danger = 0;
        for (const o of ahead) {
          const dy = o.y - r.y;
          if (dy < -20) continue;
          const at = race.time + Math.max(0, dy) / Math.max(40, speed) + Math.abs(lane - r.x) / SIDE_SPEED / 2;
          const ox = obstacleAt(o, at).x;
          if (Math.abs(ox - lane) < o.r + RUNNER_R + 14) danger += o.kind === "weed" ? 0.6 : 3;
        }
        const cost = danger + (Math.abs(lane - r.x) / PATH_W) * 0.8;
        if (cost < bestCost) {
          bestCost = cost;
          best = lane;
        }
        if (Math.abs(lane - r.x) < PATH_W / 20) nowDanger = Math.max(nowDanger, danger);
      }
      r.aimX = best;
      // Everything is dangerous: wait a moment for it to pass.
      r.brake = bestCost >= 3 && nowDanger >= 3 && Math.random() < r.dodge;
    }

    // ---- Simulation
    function step(r: Runner, dt: number) {
      if (r.place !== null) {
        // Over the line: walk on a little up the beach.
        r.y = Math.min(TRACK + 120, r.y + 60 * dt);
        return;
      }
      r.safe = Math.max(0, r.safe - dt);
      let wantVx = 0;
      let brake = false;
      if (r.isMe) {
        const dir = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
        if (dir) wantVx = dir * SIDE_SPEED;
        else if (pointerX !== null) wantVx = Math.max(-SIDE_SPEED, Math.min(SIDE_SPEED, (pointerX - r.x) * 7));
        brake = keys.has("d");
      } else {
        r.think -= dt;
        if (r.think <= 0) rethink(r);
        wantVx = Math.max(-SIDE_SPEED, Math.min(SIDE_SPEED, (r.aimX - r.x) * 6));
        brake = r.brake;
      }
      r.vx += (wantVx - r.vx) * (1 - Math.exp(-12 * dt));
      if (r.knock > 0) {
        const back = Math.min(r.knock, KNOCK_BACK * 5 * dt);
        r.y = Math.max(0, r.y - back);
        r.knock -= back;
      }
      if (r.dizzy > 0) {
        r.dizzy -= dt;
        r.vx *= 0.8;
      } else {
        let onWeed = false;
        const close = near(r.y - 40, r.y + 40);
        for (const o of close) {
          const p = obstacleAt(o, race.time);
          const d = Math.hypot(p.x - r.x, (o.y - r.y) * 0.8);
          if (o.kind === "weed") {
            if (d < o.r) onWeed = true;
          } else if (r.safe <= 0 && d < o.r + RUNNER_R * 0.85) {
            r.knock = KNOCK_BACK;
            r.dizzy = DIZZY;
            r.safe = SAFE;
            r.vx = (r.x < p.x ? -1 : 1) * SIDE_SPEED * 0.6;
            if (r.isMe) sfx.wrong();
            break;
          }
        }
        if (r.dizzy <= 0) r.y += runSpeed(r.roundCorrect) * (onWeed ? WEED_SLOW : 1) * (brake ? 0.15 : 1) * dt;
      }
      r.x = Math.max(RUNNER_R + 4, Math.min(PATH_W - RUNNER_R - 4, r.x + r.vx * dt));
      if (r.y >= TRACK) {
        r.y = TRACK;
        r.finishedAt = race.time;
        r.place = ++race.finishers;
        if (r.isMe) sfx.end();
      }
    }

    // ---- Drawing
    function drawWalls(now: number) {
      // deep water everywhere, the dry path is painted on top
      const g = ctx.createLinearGradient(0, 0, W, 0);
      g.addColorStop(0, "#164f97");
      g.addColorStop(Math.max(0.01, left0 / W - 0.02), "#2f86d6");
      g.addColorStop(Math.min(0.99, (left0 + PATH_W * s) / W + 0.02), "#2f86d6");
      g.addColorStop(1, "#164f97");
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // fish swimming inside the walls
      const y0 = camY - (H * 0.3) / s - 200;
      const y1 = camY + (H * 0.72) / s + 200;
      for (let band = Math.floor(y0 / 160); band * 160 < y1; band++) {
        const rnd = rng(band * 7919 + 13);
        const side = rnd() < 0.5 ? -1 : 1;
        const depth = 30 + rnd() * Math.max(40, left0 / s - 30);
        const wob = Math.sin(now * (0.6 + rnd()) + band) * 30;
        const x = side < 0 ? sx(-depth + wob) : sx(PATH_W + depth + wob);
        const y = sy(band * 160 + rnd() * 160);
        const size = (10 + rnd() * 12) * s;
        const dir = Math.cos(now * (0.6 + rnd()) + band) > 0 ? 1 : -1;
        ctx.fillStyle = "rgba(10,40,90,0.35)";
        ctx.beginPath();
        ctx.ellipse(x, y, size, size * 0.45, 0, 0, Math.PI * 2);
        ctx.moveTo(x - dir * size * 0.8, y);
        ctx.lineTo(x - dir * size * 1.5, y - size * 0.45);
        ctx.lineTo(x - dir * size * 1.5, y + size * 0.45);
        ctx.fill();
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

    function drawSprite(img: HTMLImageElement, x: number, y: number, size: number, flip = 1, rot = 0, alpha = 1) {
      if (!img.complete || !img.naturalWidth) return;
      const w = size;
      const hh = (size * img.naturalHeight) / img.naturalWidth;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(x, y);
      ctx.rotate(rot);
      ctx.scale(flip, 1);
      ctx.drawImage(img, -w / 2, -hh, w, hh);
      ctx.restore();
    }

    function shadow(x: number, y: number, r: number, a = 0.18) {
      ctx.fillStyle = `rgba(90,60,20,${a})`;
      ctx.beginPath();
      ctx.ellipse(x, y, r, r * 0.35, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    function drawThings(now: number) {
      const yBot = camY - (H * 0.28) / s - 80;
      const yTop = camY + (H * 0.72) / s + 80;
      const items: { y: number; draw: () => void }[] = [];
      const tags: { me: boolean; draw: () => void }[] = [];
      for (const o of near(yBot, yTop)) {
        const p = obstacleAt(o, race.time);
        const x = sx(p.x);
        const y = sy(o.y);
        const img = redseaSprite(SPRITES[o.kind]);
        if (o.kind === "weed") {
          drawSprite(img, x, y + o.r * 0.6 * s, o.r * 2.3 * s);
          continue;
        }
        items.push({
          y: o.y,
          draw: () => {
            if (o.kind === "crab") {
              shadow(x, y, o.r * 1.1 * s);
              drawSprite(img, x, y + 4 * s, o.r * 2.6 * s, 1, Math.sin(now * 14 + o.y) * 0.08);
            } else if (o.kind === "boulder") {
              shadow(x, y, o.r * 1.1 * s, 0.25);
              ctx.save();
              ctx.translate(x, y - o.r * s);
              ctx.rotate(p.x / o.r);
              if (img.complete && img.naturalWidth) ctx.drawImage(img, -o.r * 1.2 * s, -o.r * 1.2 * s, o.r * 2.4 * s, o.r * 2.4 * s);
              ctx.restore();
            } else {
              shadow(x, y, o.r * s * (1 - p.lift * 0.3), 0.2);
              drawSprite(img, x, y - p.lift * 26 * s + 4 * s, o.r * 2.6 * s, p.dir, -p.dir * (p.lift - 0.5) * 0.5);
            }
          },
        });
      }
      for (const r of runners) {
        if (r.y < yBot || r.y > yTop) continue;
        items.push({
          y: r.y,
          draw: () => {
            const x = sx(r.x);
            const y = sy(r.y);
            const running = r.dizzy <= 0 && r.place === null;
            const hop = running ? Math.abs(Math.sin(now * 13 + r.x)) * 5 * s : 0;
            if (r.isMe) {
              ctx.fillStyle = "rgba(255,255,255,0.55)";
              ctx.beginPath();
              ctx.ellipse(x, y, RUNNER_R * 1.9 * s, RUNNER_R * 0.75 * s, 0, 0, Math.PI * 2);
              ctx.fill();
            }
            shadow(x, y, RUNNER_R * 1.1 * s, 0.22);
            const blink = r.safe > 0 && r.dizzy <= 0 && Math.floor(now * 12) % 2 ? 0.45 : 1;
            const wobble = r.dizzy > 0 ? Math.sin(now * 25) * 0.25 : Math.sin(now * 13 + r.x) * 0.06 + (r.vx / SIDE_SPEED) * 0.12;
            drawSprite(r.sprite, x, y - hop, RUNNER_R * 2.9 * s, 1, wobble, blink);
            if (r.dizzy > 0) {
              // little stars going round the head
              ctx.fillStyle = "#ffd23f";
              for (let i = 0; i < 3; i++) {
                const a = now * 6 + (i * Math.PI * 2) / 3;
                ctx.beginPath();
                ctx.arc(x + Math.cos(a) * RUNNER_R * s, y - RUNNER_R * 4.6 * s + Math.sin(a) * 4 * s, 3.5 * s, 0, Math.PI * 2);
                ctx.fill();
              }
            }
            if (!crowd || r.isMe || leaders.has(r)) tags.push({ me: r.isMe, draw: () => nameTag(r, x, y) });
          },
        });
      }
      items.sort((a, b) => b.y - a.y).forEach((i) => i.draw());
      // tags on top of everybody, yours last so it is never hidden
      tags.sort((a, b) => Number(a.me) - Number(b.me)).forEach((tag) => tag.draw());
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
      for (const r of [...runners].sort((a, b) => Number(a.isMe) - Number(b.isMe))) {
        const y = bottom - (bottom - top) * Math.min(1, r.y / TRACK);
        ctx.fillStyle = r.css;
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = crowd && !r.isMe ? 1.2 : 2.5;
        ctx.beginPath();
        ctx.arc(x, y, r.isMe ? 9 : crowd ? 4 : 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    }

    function draw(now: number) {
      drawWalls(now);
      drawPath(now);
      drawThings(now);
      drawProgress();
    }

    let left = seconds;
    let started = false;
    let finished = false;
    let lastTick = -1;
    let hudTimer = 0;
    function renderHud() {
      const secs = Math.ceil(left);
      timeEl.textContent = `0:${String(secs).padStart(2, "0")}`;
      timeEl.parentElement!.classList.toggle("hurry", secs <= 5 && started);
      distEl.textContent = `${metres(me)} m`;
    }

    function end(text: string) {
      finished = true;
      banner.textContent = text;
      banner.className = "sail-banner show";
      void clock.wait(1.6).then(() => {
        cleanup();
        resolve();
      });
    }

    const off = clock.onFrame((dt) => {
      if (started && !finished) {
        left = Math.max(0, left - dt);
        race.time += dt;
        for (const r of runners) step(r, dt);
        const sec = Math.ceil(left);
        if (sec <= 5 && sec > 0 && sec !== lastTick) {
          lastTick = sec;
          sfx.tick();
        }
        if (me.place !== null) end(t.redseaYouCrossed);
        else if (left <= 0) {
          sfx.end();
          end(t.timeUp);
        }
      }
      // the camera follows you smoothly, a little ahead
      camY += (Math.min(TRACK - 60, me.y) - camY) * (1 - Math.exp(-6 * dt));
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 0.15;
        if (crowd) leaders = new Set(raceOrder(runners).slice(0, 3));
        renderHud();
      }
      draw(clock.time);
    });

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
      if (!finished) banner.className = "sail-banner";
    })();
  });
}
