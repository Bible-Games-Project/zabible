import { ANIMALS, ISLAND_IMG, animalImg, type Animal } from "./animals";

/**
 * Canvas drawing for the sailing phase, shared by solo play (screen pixels) and live
 * rooms (world units under a camera transform).
 */

export const RARITY_COLORS = ["#ffffff", "#3d8bff", "#a259ff", "#ffb400"];

const islandImg = new Image();
islandImg.src = ISLAND_IMG;
const animalImgs: Record<string, HTMLImageElement> = {};
for (const a of ANIMALS) {
  animalImgs[a.id] = new Image();
  animalImgs[a.id].src = animalImg(a.id);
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

export function drawSpots(ctx: CanvasRenderingContext2D, spots: readonly DrawSpot[], now: number, islandR: number) {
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
    // Pixel-art animals: no smoothing, so the pixels stay crisp when scaled.
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(animalImgs[s.animal.id], ax - size / 2, ay - size / 2, size, size);
    ctx.imageSmoothingEnabled = true;
    if (!s.takenBy) {
      const label = `${s.animal.points}`;
      ctx.font = `700 ${Math.round(islandR * 0.48)}px Fredoka, sans-serif`;
      const tw = ctx.measureText(label).width + 12;
      const th = islandR * 0.62;
      const lx = s.x - tw / 2;
      const ly = s.y + r * 0.55 + bob;
      ctx.fillStyle = s.animal.rarity ? RARITY_COLORS[s.animal.rarity] : "#23304a";
      ctx.beginPath();
      ctx.roundRect(lx, ly, tw, th, th / 2);
      ctx.fill();
      ctx.fillStyle = s.animal.rarity === 3 ? "#23304a" : "#fff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, s.x, ly + th / 2 + 1);
    }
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
