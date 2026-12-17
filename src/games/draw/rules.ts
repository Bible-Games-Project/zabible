/**
 * Draw the Word: rules shared by the phones and the room server (no DOM here).
 *
 * A drawing is a list of strokes; a stroke is [colour, style, x0, y0, x1, y1, …] with the
 * points on a W × H board (whole numbers), so it is small to send and looks the same at
 * any size. The style is size + SIZES.length × tool (tool 0 = the round pen, so older
 * drawings still read the same). Line, rectangle and ellipse keep two points (the corners);
 * a fill keeps one (it paints the area around it, like a paint bucket).
 */

export type Stroke = number[];
export type Drawing = Stroke[];

/** The board, in drawing units (4:3). */
export const W = 1000;
export const H = 750;

/** Pen colours; the last one is the eraser (paper white). */
export const PENS = ["#23304a", "#ef4d5a", "#ff8a3d", "#ffc928", "#33c26a", "#1e9e8f", "#3d8bff", "#8b5cf6", "#f78fb3", "#9a6235", "#f2c7a5", "#ffffff"];
export const ERASER = PENS.length - 1;
/** Pen widths in drawing units. */
export const SIZES = [6, 14, 30, 60];

/** Tools, in the order of the buttons. */
export const TOOLS = ["pen", "square", "line", "rect", "ellipse", "fill"] as const;
export type Tool = (typeof TOOLS)[number];
export const toolIndex = (tool: Tool) => TOOLS.indexOf(tool);
export const styleOf = (size: number, tool: Tool) => size + SIZES.length * toolIndex(tool);
export const strokeSize = (s: Stroke) => s[1] % SIZES.length;
export const strokeTool = (s: Stroke): Tool => TOOLS[Math.floor(s[1] / SIZES.length)] ?? "pen";
/** How many points a stroke of this tool keeps (0: as many as drawn). */
export const toolPoints = (tool: Tool) => (tool === "fill" ? 1 : tool === "line" || tool === "rect" || tool === "ellipse" ? 2 : 0);
/** Fills cost the phones some work to paint: a drawing has at most this many. */
export const MAX_FILLS = 60;

/** Limits so one drawing stays a reasonable message. */
export const MAX_STROKES = 600;
export const MAX_NUMBERS = 14000;

export const ROUND_STEPS = [1, 2, 3, 4, 5];
export const DRAW_SECOND_STEPS = [60, 90, 120, 180];
export const DEFAULT_ROUNDS = 3;
export const DEFAULT_DRAW_SECONDS = 90;
/** The phones send the drawing when their time is up: the room waits this long for it. */
export const DRAW_GRACE_MS = 1500;
/** Seconds to choose which scene a drawing is. */
export const GUESS_SECONDS = 25;
/** How many scenes the guesser chooses from. */
export const CHOICES = 3;

/** Points: a right guess (more when quick), and for the artist of a drawing someone guessed. */
export const GUESS_POINTS = 100;
export const SPEED_POINTS = 50;
export const ARTIST_POINTS = 100;

export const guessPoints = (at: number) => GUESS_POINTS + Math.round(SPEED_POINTS * Math.max(0, 1 - at / GUESS_SECONDS));

/** A drawing as the room accepts it: known colours and sizes, points on the board, within the limits. */
export function cleanDrawing(raw: unknown): Drawing | null {
  if (!Array.isArray(raw)) return null;
  const out: Drawing = [];
  let numbers = 0;
  let fills = 0;
  for (const s of raw.slice(0, MAX_STROKES)) {
    if (!Array.isArray(s) || s.length < 4) continue;
    const color = Math.floor(Number(s[0]));
    const style = Math.floor(Number(s[1]));
    if (!(color >= 0 && color < PENS.length) || !(style >= 0 && style < SIZES.length * TOOLS.length)) continue;
    const stroke: Stroke = [color, style];
    const tool = strokeTool(stroke);
    const keep = toolPoints(tool);
    if (tool === "fill" && ++fills > MAX_FILLS) continue;
    for (let i = 2; i + 1 < s.length; i += 2) {
      const x = Number(s[i]);
      const y = Number(s[i + 1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      stroke.push(Math.max(0, Math.min(W, Math.round(x))), Math.max(0, Math.min(H, Math.round(y))));
    }
    if (stroke.length < 4 || (keep && stroke.length < 2 + keep * 2)) continue;
    if (keep) stroke.length = 2 + keep * 2;
    numbers += stroke.length;
    if (numbers > MAX_NUMBERS) break;
    out.push(stroke);
  }
  return out;
}

/** Did they draw anything at all (an eraser alone is nothing)? */
export const hasInk = (d: Drawing | null | undefined) => !!d && d.some((s) => s[0] !== ERASER);
