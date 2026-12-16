import { t } from "../../i18n";
import { h, svg } from "../../ui/dom";
import { ERASER, H, PENS, SIZES, W, type Drawing, type Stroke } from "./rules";

const ICON_UNDO = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;
const ICON_CLEAR = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;
const ICON_ERASER = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M15.1 3.6a2 2 0 0 1 2.8 0l2.5 2.5a2 2 0 0 1 0 2.8L11.8 17.5H19a1 1 0 1 1 0 2H8.6a2 2 0 0 1-1.4-.6L3.6 15.3a2 2 0 0 1 0-2.8zm-6.4 6.4-3.7 3.9 3.6 3.6h2.5l1.9-1.9z"/></svg>`;

/** Points of a stroke drawn so far (for drawings that appear little by little). */
const strokePoints = (s: Stroke) => (s.length - 2) / 2;

/** Paints a drawing on a context whose size is the board times `scale`; `upto` limits how many points (all by default). */
export function paint(ctx: CanvasRenderingContext2D, d: Drawing, scale: number, upto = Infinity) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, W * scale, H * scale);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  let left = upto;
  for (const s of d) {
    if (left <= 0) break;
    const n = Math.min(strokePoints(s), left);
    left -= n;
    paintStroke(ctx, s, scale, n);
  }
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, n = strokePoints(s)) {
  const color = PENS[s[0]] ?? PENS[0];
  const width = (SIZES[s[1]] ?? SIZES[1]) * scale;
  const x = (i: number) => s[2 + i * 2] * scale;
  const y = (i: number) => s[3 + i * 2] * scale;
  if (n < 1) return;
  if (n === 1 || (n === 2 && x(0) === x(1) && y(0) === y(1))) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x(0), y(0), width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x(0), y(0));
  // smooth: curves through the midpoints
  for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  ctx.lineTo(x(n - 1), y(n - 1));
  ctx.stroke();
}

/** A canvas that keeps itself sharp at whatever size CSS gives it. `draw(ctx, scale)` repaints it. */
function sharpCanvas(cls: string, draw: (ctx: CanvasRenderingContext2D, scale: number) => void) {
  const canvas = h("canvas", { class: cls, width: W, height: H }) as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  let scale = 1;
  const fit = () => {
    const box = canvas.getBoundingClientRect();
    if (!box.width) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.round(box.width * dpr);
    if (w !== canvas.width) {
      canvas.width = w;
      canvas.height = Math.round((w * H) / W);
    }
    scale = canvas.width / W;
    draw(ctx, scale);
  };
  const ro = new ResizeObserver(fit);
  ro.observe(canvas);
  return { canvas, ctx, scale: () => scale, redraw: () => draw(ctx, scale), fit };
}

/** A drawing to look at. With `animate`, it draws itself in that many seconds. */
export function drawingView(d: Drawing, animate = 0, cls = ""): HTMLCanvasElement {
  const total = d.reduce((n, s) => n + strokePoints(s), 0);
  let shown = animate ? 0 : total;
  const view = sharpCanvas(`drawing ${cls}`.trim(), (ctx, scale) => paint(ctx, d, scale, shown));
  if (animate && total) {
    const start = performance.now();
    const step = (now: number) => {
      shown = Math.ceil((total * (now - start)) / (animate * 1000));
      view.redraw();
      if (shown < total && view.canvas.isConnected !== false) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  return view.canvas;
}

export interface DrawPad {
  el: HTMLElement;
  drawing(): Drawing;
  /** Locked: shows the drawing, no more changes. */
  lock(on: boolean): void;
}

/** The board to draw on, with the pens, the sizes, the eraser, undo and clear. `changed` runs after every stroke. */
export function drawPad(start: Drawing, changed: (d: Drawing) => void): DrawPad {
  const strokes: Drawing = start.map((s) => s.slice());
  let color = 0;
  let size = 1;
  let current: Stroke | null = null;
  let locked = false;
  const view = sharpCanvas("draw-board", (ctx, scale) => paint(ctx, strokes, scale));
  const { canvas } = view;

  const toBoard = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  };
  const clampPt = ([x, y]: [number, number]): [number, number] => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];

  canvas.addEventListener("pointerdown", (e) => {
    if (locked || current) return;
    e.preventDefault();
    canvas.setPointerCapture(e.pointerId);
    const [x, y] = clampPt(toBoard(e));
    current = [color, size, x, y];
    strokes.push(current);
    paintStroke(view.ctx, current, view.scale());
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!current) return;
    const events = e.getCoalescedEvents?.() ?? [e];
    for (const ev of events.length ? events : [e]) {
      const [x, y] = clampPt(toBoard(ev));
      const lx = current[current.length - 2];
      const ly = current[current.length - 1];
      if (Math.hypot(x - lx, y - ly) < 4) continue;
      current.push(x, y);
    }
    // repaint only the last bit of the stroke
    const n = strokePoints(current);
    if (n >= 2) {
      const tail: Stroke = [current[0], current[1], ...current.slice(Math.max(2, current.length - 6))];
      paintStroke(view.ctx, tail, view.scale());
    }
  });
  const end = () => {
    if (!current) return;
    current = null;
    view.redraw();
    changed(strokes);
  };
  canvas.addEventListener("pointerup", end);
  canvas.addEventListener("pointercancel", end);
  canvas.addEventListener("lostpointercapture", end);

  const swatches = PENS.slice(0, ERASER).map((c, i) =>
    h("button", {
      class: "pen-swatch",
      style: `--c:${c}`,
      "aria-label": c,
      onclick: () => {
        color = i;
        refresh();
      },
    }),
  );
  const eraser = h(
    "button",
    {
      class: "pen-tool",
      "aria-label": t.drawEraser,
      title: t.drawEraser,
      onclick: () => {
        color = ERASER;
        refresh();
      },
    },
    svg(ICON_ERASER),
  );
  const sizes = SIZES.map((s, i) =>
    h(
      "button",
      {
        class: "pen-size",
        "aria-label": `${s}`,
        onclick: () => {
          size = i;
          refresh();
        },
      },
      h("span", { style: `--d:${Math.max(4, Math.round(s / 2.2))}px` }),
    ),
  );
  const undo = h(
    "button",
    {
      class: "pen-tool",
      "aria-label": t.drawUndo,
      title: t.drawUndo,
      onclick: () => {
        if (locked || !strokes.length) return;
        strokes.pop();
        view.redraw();
        changed(strokes);
      },
    },
    svg(ICON_UNDO),
  );
  const clear = h(
    "button",
    {
      class: "pen-tool",
      "aria-label": t.drawClear,
      title: t.drawClear,
      onclick: () => {
        if (locked || !strokes.length) return;
        strokes.length = 0;
        view.redraw();
        changed(strokes);
      },
    },
    svg(ICON_CLEAR),
  );
  const refresh = () => {
    swatches.forEach((b, i) => b.classList.toggle("on", i === color));
    eraser.classList.toggle("on", color === ERASER);
    sizes.forEach((b, i) => {
      b.classList.toggle("on", i === size);
      b.style.setProperty("--c", color === ERASER ? "#c3d3e6" : PENS[color]);
    });
  };
  refresh();

  const tools = h(
    "div",
    { class: "draw-tools" },
    h("div", { class: "pen-colors" }, swatches),
    h("div", { class: "pen-row" }, h("div", { class: "pen-sizes" }, sizes), eraser, undo, clear),
  );
  const el = h("div", { class: "draw-pad" }, h("div", { class: "draw-board-wrap" }, canvas), tools);
  return {
    el,
    drawing: () => strokes,
    lock(on) {
      locked = on;
      el.classList.toggle("locked", on);
      if (on) end();
    },
  };
}
