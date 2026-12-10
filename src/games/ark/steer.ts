/**
 * How an ark moves, shared by solo play and live rooms. `angle` is where the bow points
 * (0 = up, clockwise in radians), like the sprite's rotation.
 */
export interface Steerable {
  x: number;
  y: number;
  angle: number;
}

/** How fast the bow turns towards where you steer (radians per second). */
const KEY_TURN = 7;
const AIM_TURN = 5;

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
 * Keys ("l", "r", "u", "d") say where on the screen to go, two at once for a diagonal. The
 * bow swings round to it quickly but smoothly, so the ark curves instead of snapping and
 * tapping a key between two others gives any heading. Returns whether it moved.
 */
export function steerKeys(b: Steerable, keys: ReadonlySet<string>, speed: number, dt: number): boolean {
  const dx = (keys.has("r") ? 1 : 0) - (keys.has("l") ? 1 : 0);
  const dy = (keys.has("d") ? 1 : 0) - (keys.has("u") ? 1 : 0);
  if (!dx && !dy) return false;
  const diff = wrapAngle(Math.atan2(dy, dx) + Math.PI / 2 - b.angle);
  const k = KEY_TURN * dt;
  b.angle = wrapAngle(b.angle + Math.max(-k, Math.min(k, diff)));
  // Slower while turning round hard, full speed once it points the right way.
  forward(b, speed * dt * Math.max(0.35, Math.cos(diff)));
  return true;
}

/** Sails towards a point: the bow turns smoothly and the ark slows down in sharp turns. */
export function steerTo(b: Steerable, tx: number, ty: number, speed: number, dt: number): boolean {
  const dx = tx - b.x;
  const dy = ty - b.y;
  const len = Math.hypot(dx, dy);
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
