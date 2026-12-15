import { ANIMALS, animalImg, type Animal } from "./animals";
import { wrapDelta } from "./rules";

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
  /** Stable per ark: remembers which way it faces between frames. */
  id: string;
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

/** `view` (x0, y0, x1, y1), when given, skips the ripples outside it. */
export function drawRipples(ctx: CanvasRenderingContext2D, ripples: Ripple[], w: number, h: number, now: number, view?: number[]) {
  ctx.strokeStyle = "rgba(255,255,255,0.28)";
  ctx.lineWidth = 2.5;
  ctx.lineCap = "round";
  for (const r of ripples) {
    // Drifts right and comes back in on the left: seamless on a looping sea.
    const x = (r.x * w + now * 12) % w;
    const y = r.y * h + Math.sin(now * 1.5 + r.phase) * 3;
    if (view && (x < view[0] - 10 || x > view[2] + 10 || y < view[1] - 10 || y > view[3] + 10)) continue;
    ctx.beginPath();
    ctx.arc(x, y - 6, 8, Math.PI * 0.2, Math.PI * 0.8);
    ctx.stroke();
  }
}

/** The same sea tint as the animals, for the part of each ark under the water. */
const sunk = new Map<HTMLImageElement, HTMLCanvasElement>();
function sunkArk(img: HTMLImageElement): HTMLCanvasElement | null {
  if (!img.complete || !img.naturalWidth) return null;
  let c = sunk.get(img);
  if (!c) {
    c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    g.globalCompositeOperation = "source-atop";
    g.fillStyle = "rgba(31,100,184,0.6)";
    g.fillRect(0, 0, c.width, c.height);
    sunk.set(img, c);
  }
  return c;
}

/** Which way each ark faces: 1 = right, -1 = left, in between while it turns round. */
const facing = new Map<string, { face: number; want: number; at: number }>();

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
  if (Math.random() < dt * 14) wakes.push({ x: x - Math.sin(angle) * arkW * 0.8, y: y + arkW * 0.2 + Math.cos(angle) * arkW * 0.3, born: now });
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

/** Ark sprite aspect (side view, bow to the right). */
const ARK_SIDE = 199 / 300;

/**
 * Arks are seen from the side like the animals, floating with the hull under the water.
 * They face left or right depending on where they sail and flip round smoothly. Arks first,
 * then every name tag on top so no ark hides another one's name. `arkW` is the old
 * top-down width (the hit size); the side view is drawn wider than that.
 */
export function drawArks(ctx: CanvasRenderingContext2D, arks: DrawArk[], arkW: number, now: number) {
  const w = arkW * 1.75;
  const h = w * ARK_SIDE;
  // Seen from the side, so nearer (lower) arks go in front.
  for (const b of [...arks].sort((a, c) => a.y - c.y)) {
    // Facing: only change side when clearly heading left or right (no flicker going up).
    let f = facing.get(b.id);
    if (!f) facing.set(b.id, (f = { face: 1, want: 1, at: now }));
    const dirX = Math.sin(b.angle);
    if (dirX > 0.25) f.want = 1;
    else if (dirX < -0.25) f.want = -1;
    const dt = Math.min(0.1, Math.max(0, now - f.at));
    f.at = now;
    f.face += Math.sign(f.want - f.face) * Math.min(Math.abs(f.want - f.face), dt * 7);
    const sx = Math.abs(f.face) < 0.08 ? 0.08 * Math.sign(f.want) : f.face;

    const bob = Math.sin(now * 2.2 + b.x * 0.05) * arkW * 0.04;
    const tilt = Math.sin(now * 1.7 + b.y * 0.05) * 0.04;
    const waterY = b.y + h * 0.2;
    if (b.me) {
      ctx.fillStyle = "rgba(255,255,255,0.35)";
      ctx.beginPath();
      ctx.ellipse(b.x, waterY, w * 0.62, h * 0.32, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    const body = (src: CanvasImageSource, below: boolean) => {
      ctx.save();
      ctx.beginPath();
      if (below) ctx.rect(b.x - w, waterY, w * 2, h);
      else ctx.rect(b.x - w, waterY - h * 2, w * 2, h * 2);
      ctx.clip();
      ctx.translate(b.x, b.y + bob);
      ctx.rotate(tilt);
      ctx.scale(sx, 1);
      ctx.drawImage(src, -w / 2, -h / 2, w, h);
      ctx.restore();
    };
    const under = sunkArk(b.sprite);
    if (under) {
      ctx.globalAlpha = 0.55;
      body(under, true);
      ctx.globalAlpha = 1;
    }
    body(b.sprite, false);
    // foam along the waterline
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = arkW * 0.08;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.ellipse(b.x, waterY, w * 0.46, h * 0.1, 0, 0, Math.PI);
    ctx.stroke();
  }
  for (const b of arks) {
    if (!b.label) continue;
    ctx.font = `700 ${Math.round(arkW * 0.3)}px Fredoka, sans-serif`;
    const tw = ctx.measureText(b.label).width + 14;
    const th = arkW * 0.42;
    const ty = b.y - h * 0.62 - th;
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

export interface LoopingSea {
  /** Size of the sea, which loops in both directions. */
  w: number;
  h: number;
  /** The part of the world on the screen: x0, y0, x1, y1 (may go past the edges). */
  view: number[];
  ripples: Ripple[];
  wakes: Wake[];
  spots: readonly DrawSpot[];
  arks: DrawArk[];
  floats: FloatText[];
  arkW: number;
  islandR: number;
  floatSize: number;
  now: number;
}

/**
 * Draws a sea that loops like a donut: whatever is near one edge also shows past the
 * opposite one, so an ark sailing off the right comes back in on the left. Every copy of
 * the sea that touches the view is drawn, layer by layer (arks of all copies are sorted
 * together so the nearer ones stay in front).
 */
export function drawLoopingSea(ctx: CanvasRenderingContext2D, sea: LoopingSea) {
  const { w, h, view, now } = sea;
  const m = sea.arkW * 2;
  const [x0, y0, x1, y1] = [view[0] - m, view[1] - m, view[2] + m, view[3] + m];
  const tiles: [number, number][] = [];
  for (let i = Math.floor(x0 / w); i * w < x1; i++) for (let j = Math.floor(y0 / h); j * h < y1; j++) tiles.push([i * w, j * h]);
  const inView = (x: number, y: number) => x > x0 && x < x1 && y > y0 && y < y1;
  const each = (fn: (ox: number, oy: number) => void) => {
    for (const [ox, oy] of tiles) {
      ctx.save();
      ctx.translate(ox, oy);
      fn(ox, oy);
      ctx.restore();
    }
  };
  each((ox, oy) => drawRipples(ctx, sea.ripples, w, h, now, [x0 - ox, y0 - oy, x1 - ox, y1 - oy]));
  each(() => drawWakes(ctx, sea.wakes, now));
  const spots: DrawSpot[] = [];
  const arks: DrawArk[] = [];
  for (const [ox, oy] of tiles) {
    for (const s of sea.spots) {
      const x = s.x + ox;
      const y = s.y + oy;
      if (!inView(x, y)) continue;
      // A picked-up animal flies the short way to its ark, even across the edge.
      const to = s.takenBy && { x: x + wrapDelta(s.takenBy.x - s.x, w), y: y + wrapDelta(s.takenBy.y - s.y, h) };
      spots.push({ ...s, x, y, takenBy: to });
    }
    for (const a of sea.arks) if (inView(a.x + ox, a.y + oy)) arks.push({ ...a, x: a.x + ox, y: a.y + oy });
  }
  drawSpots(ctx, spots, now, sea.islandR);
  drawArks(ctx, arks, sea.arkW, now);
  each(() => drawFloats(ctx, sea.floats, now, sea.floatSize));
}

/** The camera's rectangle on a minimap of a looping sea: it wraps round the edges too. */
export function drawMiniView(ctx: CanvasRenderingContext2D, x0: number, y0: number, mw: number, mh: number, rx: number, ry: number, rw: number, rh: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(x0, y0, mw, mh);
  ctx.clip();
  ctx.strokeStyle = "rgba(255,255,255,0.6)";
  ctx.lineWidth = 1;
  const sx = ((((rx - x0) % mw) + mw) % mw) + x0;
  const sy = ((((ry - y0) % mh) + mh) % mh) + y0;
  for (const ox of [-mw, 0]) for (const oy of [-mh, 0]) ctx.strokeRect(sx + ox, sy + oy, rw, rh);
  ctx.restore();
}
