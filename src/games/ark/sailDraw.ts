import { ANIMALS, animalImg, type Animal } from "./animals";

/**
 * Canvas drawing for the sailing phase, shared by solo play (screen pixels) and live
 * rooms (world units under a camera transform).
 */

export const RARITY_COLORS = ["#ffffff", "#3d8bff", "#a259ff", "#ffb400"];

const animalImgs: Record<string, HTMLImageElement> = {};
/** The same animal tinted with sea color: its part under the water. */
const underwater: Record<string, HTMLCanvasElement> = {};
for (const a of ANIMALS) {
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(31,100,184,0.6)";
    g.fillRect(0, 0, c.width, c.height);
    underwater[a.id] = c;
  };
  img.src = animalImg(a.id);
  animalImgs[a.id] = img;
}

export interface DrawSpot {
  animal: Animal;
  x: number;
  y: number;
  born: number;
  /** Whoever picked it up: the animal flies to them. */
  takenBy: { x: number; y: number } | null;
  takenAt: number;
}

export interface DrawArk {
  x: number;
  y: number;
  angle: number;
  sprite: HTMLImageElement;
  css: string;
  label: string;
  me: boolean;
}

export interface FloatText {
  text: string;
  color: string;
  x: number;
  y: number;
  born: number;
}

export interface Wake {
  x: number;
  y: number;
  born: number;
}

/** Ripples are stored in 0..1 coordinates and stretched over the w × h area. */
export interface Ripple {
  x: number;
  y: number;
  phase: number;
}

export const makeRipples = (n: number): Ripple[] =>
  Array.from({ length: n }, () => ({ x: Math.random(), y: Math.random(), phase: Math.random() * 6 }));

export function drawRipples(ctx: CanvasRenderingContext2D, ripples: Ripple[], w: number, h: number, now: number) {
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  for (const r of ripples) {
    const x = ((r.x * w + now * 12) % (w + 40)) - 20;
    const y = r.y * h + Math.sin(now * 1.5 + r.phase) * 3;
    ctx.beginPath();
    ctx.arc(x, y - 6, 8, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }
}

/** Draws the foam behind the arks and forgets the old bits. */
export function drawWakes(ctx: CanvasRenderingContext2D, wakes: Wake[], now: number) {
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
}

/** Adds foam behind a moving ark now and then. */
export function maybeWake(wakes: Wake[], x: number, y: number, angle: number, arkW: number, now: number, dt: number) {
  if (Math.random() < dt * 14) wakes.push({ x: x - Math.sin(angle) * arkW * 0.7, y: y + Math.cos(angle) * arkW * 0.7, born: now });
}

/**
 * The animals swim half under the water: the top of the body above the waterline, the rest
 * seen faintly through the water, a foam ring and ripples around them. When an ark picks
 * one up it jumps out of the water and flies to it. `islandR` is the pickup radius.
 */
export function drawSpots(ctx: CanvasRenderingContext2D, spots: readonly DrawSpot[], now: number, islandR: number) {
  for (const s of spots) {
    const img = animalImgs[s.animal.id];
    const size = islandR * 2.2;
    const bob = Math.sin(now * 2 + s.x) * islandR * 0.05;
    const waterY = s.y + islandR * 0.3 + bob;
    if (s.takenBy) {
      const gone = Math.min(1, (now - s.takenAt) / 0.35);
      if (gone >= 1) continue;
      const k = 1 - gone;
      const ax = s.x + (s.takenBy.x - s.x) * gone;
      const ay = s.y + (s.takenBy.y - s.y) * gone - Math.sin(gone * Math.PI) * islandR;
      ctx.drawImage(img, ax - (size * k) / 2, ay - (size * k) / 2, size * k, size * k);
      // the splash it leaves behind
      ctx.strokeStyle = `rgba(255,255,255,${0.8 * k})`;
      ctx.lineWidth = islandR * 0.08;
      ctx.beginPath();
      ctx.ellipse(s.x, waterY, islandR * (0.7 + gone * 0.6), islandR * (0.2 + gone * 0.15), 0, 0, Math.PI * 2);
      ctx.stroke();
      continue;
    }
    const appear = Math.min(1, (now - s.born) / 0.45);
    // Pops up out of the water when it appears.
    const ay = s.y + bob + (1 - appear) * size * 0.2;
    ctx.globalAlpha = appear;
    const sway = Math.sin(now * 1.6 + s.y) * 0.06;
    const ringW = islandR * 0.85 * (0.4 + appear * 0.6);
    const ringH = ringW * 0.28;

    if (s.animal.rarity >= 2) {
      ctx.fillStyle = RARITY_COLORS[s.animal.rarity] + "66";
      ctx.beginPath();
      const p = 1.5 + Math.sin(now * 4) * 0.12;
      ctx.ellipse(s.x, waterY, ringW * p, ringH * p, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // ripples spreading out
    for (let i = 0; i < 2; i++) {
      const t = (now * 0.6 + i * 0.5 + s.x * 0.01) % 1;
      ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - t) * appear})`;
      ctx.lineWidth = islandR * 0.05;
      ctx.beginPath();
      ctx.ellipse(s.x, waterY, ringW * (1 + t * 0.9), ringH * (1 + t * 0.9), 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    const drawBody = (src: CanvasImageSource, below: boolean) => {
      ctx.save();
      ctx.beginPath();
      if (below) ctx.rect(s.x - size, waterY, size * 2, size);
      else ctx.rect(s.x - size, waterY - size * 2, size * 2, size * 2);
      ctx.clip();
      ctx.translate(s.x, ay);
      ctx.rotate(sway);
      ctx.drawImage(src, -size / 2, -size / 2, size, size);
      ctx.restore();
    };
    // Foam ring at the waterline: its back half behind the animal, its front half in front.
    const foam = (from: number, to: number) => {
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = islandR * 0.09;
      ctx.beginPath();
      ctx.ellipse(s.x, waterY, ringW, ringH, 0, from, to);
      ctx.stroke();
    };
    foam(Math.PI, Math.PI * 2);
    const under = underwater[s.animal.id];
    if (under) {
      ctx.globalAlpha = 0.55 * appear;
      drawBody(under, true);
      ctx.globalAlpha = appear;
    }
    drawBody(img, false);
    foam(0, Math.PI);

    const label = `${s.animal.points}`;
    ctx.font = `700 ${Math.round(islandR * 0.48)}px Fredoka, sans-serif`;
    const tw = ctx.measureText(label).width + 12;
    const th = islandR * 0.62;
    const ly = waterY + ringH + islandR * 0.12;
    ctx.fillStyle = s.animal.rarity ? RARITY_COLORS[s.animal.rarity] : "#23304a";
    ctx.beginPath();
    ctx.roundRect(s.x - tw / 2, ly, tw, th, th / 2);
    ctx.fill();
    ctx.fillStyle = s.animal.rarity === 3 ? "#23304a" : "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, s.x, ly + th / 2 + 1);
    ctx.globalAlpha = 1;
  }
}

/** Arks first, then every name tag on top so no ark hides another one's name. */
export function drawArks(ctx: CanvasRenderingContext2D, arks: DrawArk[], arkW: number) {
  const arkH = arkW * (220 / 129);
  for (const b of arks) {
    ctx.save();
    ctx.translate(b.x, b.y);
    ctx.rotate(b.angle);
    if (b.me) {
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath();
      ctx.ellipse(0, 0, arkW * 0.75, arkH * 0.62, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.drawImage(b.sprite, -arkW / 2, -arkH / 2, arkW, arkH);
    ctx.restore();
  }
  for (const b of arks) {
    if (!b.label) continue;
    ctx.font = `700 ${Math.round(arkW * 0.3)}px Fredoka, sans-serif`;
    const tw = ctx.measureText(b.label).width + 14;
    const th = arkW * 0.42;
    const ty = b.y - arkH * 0.62 - th;
    ctx.fillStyle = b.css;
    ctx.beginPath();
    ctx.roundRect(b.x - tw / 2, ty, tw, th, th / 2);
    ctx.fill();
    ctx.strokeStyle = "#fff";
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(b.label, b.x, ty + th / 2 + 1);
  }
}

/** "+10" texts that float up after a pickup. */
export function drawFloats(ctx: CanvasRenderingContext2D, floats: FloatText[], now: number, size: number) {
  for (let i = floats.length - 1; i >= 0; i--) {
    const f = floats[i];
    const age = now - f.born;
    if (age > 1) {
      floats.splice(i, 1);
      continue;
    }
    ctx.globalAlpha = 1 - age;
    ctx.font = `700 ${Math.round(size * 0.8)}px Fredoka, sans-serif`;
    ctx.lineWidth = 5;
    ctx.strokeStyle = "#fff";
    ctx.textAlign = "center";
    ctx.strokeText(f.text, f.x, f.y - age * 40);
    ctx.fillStyle = f.color;
    ctx.fillText(f.text, f.x, f.y - age * 40);
    ctx.globalAlpha = 1;
  }
}

export function fillSea(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) {
  const g = ctx.createLinearGradient(0, y, 0, y + h);
  g.addColorStop(0, "#3a9be8");
  g.addColorStop(1, "#1f64b8");
  ctx.fillStyle = g;
  ctx.fillRect(x, y, w, h);
}
