/**
 * How an ark moves, shared by solo play and live rooms. `angle` is where the bow points
 * (0 = up, clockwise in radians), like the sprite's rotation.
 */
export interface Steerable {
  x: number;
  y: number;
  angle: number;
  /** Current velocity with the keys (world units per second), for smooth speeding up and gliding. */
  vx?: number;
  vy?: number;
}

/** How fast the bow turns when sailing to a tapped point (radians per second). */
const AIM_TURN = 5;
/** Keys: how quickly the velocity catches up with the keys (higher = snappier), and the bow. */
const KEY_ACCEL = 5;
const KEY_GLIDE = 2.6;
const KEY_BOW = 9;

export const wrapAngle = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

function forward(b: Steerable, dist: number) {
  const h = b.angle - Math.PI / 2;
  b.x += Math.cos(h) * dist;
  b.y += Math.sin(h) * dist;
}

/**
 * Keys ("l", "r", "u", "d") say where on the screen to go, two at once for a diagonal.
 * The ark has momentum: its velocity eases towards the keys, so changing direction makes a
 * soft curve with no stop, and letting go glides to a halt. The bow follows the velocity.
 * Call it every frame while keys are held or the ark still glides (`gliding`). Returns
 * whether it moved.
 */
export function steerKeys(b: Steerable, keys: ReadonlySet<string>, speed: number, dt: number): boolean {
  const dx = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
  const dy = (keys.has("d") ? 1 : 0) - (keys.has("u") ? 1 : 0);
  const len = Math.hypot(dx, dy);
  const wantX = len ? (dx / len) * speed : 0;
  const wantY = len ? (dy / len) * speed : 0;
  const k = 1 - Math.exp(-(len ? KEY_ACCEL : KEY_GLIDE) * dt);
  const vx = (b.vx ?? 0) + (wantX - (b.vx ?? 0)) * k;
  const vy = (b.vy ?? 0) + (wantY - (b.vy ?? 0)) * k;
  const v = Math.hypot(vx, vy);
  if (!len && v < speed * 0.03) {
    b.vx = b.vy = 0;
    return false;
  }
  b.vx = vx;
  b.vy = vy;
  b.x += vx * dt;
  b.y += vy * dt;
  if (v > speed * 0.05) {
    const diff = wrapAngle(Math.atan2(vy, vx) + Math.PI / 2 - b.angle);
    b.angle = wrapAngle(b.angle + diff * (1 - Math.exp(-KEY_BOW * dt)));
  }
  return true;
}

/** True while an ark that was steered with the keys is still gliding to a halt. */
export const gliding = (b: Steerable) => Math.hypot(b.vx ?? 0, b.vy ?? 0) > 0;

/** Sails towards a point: the bow turns smoothly and the ark slows down in sharp turns. */
export function steerTo(b: Steerable, tx: number, ty: number, speed: number, dt: number): boolean {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const len = Math.hypot(dx, dy);
  b.vx = b.vy = 0;
  if (len < 2) return false;
  const diff = wrapAngle(Math.atan2(dy, dx) + Math.PI / 2 - b.angle);
  const k = AIM_TURN * dt;
  b.angle = wrapAngle(b.angle + Math.max(-k, Math.min(k, diff)));
  const step = Math.min(len, speed * dt * Math.max(0.3, Math.cos(diff)));
  if (len < speed * 0.3) {
    // Nearly there: go straight to it instead of circling around it.
    b.x += (dx / len) * step;
    b.y += (dy / len) * step;
  } else forward(b, step);
  return true;
}
