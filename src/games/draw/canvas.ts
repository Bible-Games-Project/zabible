import { t } from "../../i18n";
import { h, svg } from "../../ui/dom";
import { ERASER, H, MAX_FILLS, PENS, SIZES, TOOLS, W, strokeSize, strokeTool, styleOf, toolPoints, type Drawing, type Stroke, type Tool } from "./rules";

const ICON_UNDO = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" d="M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>`;
const ICON_CLEAR = `<svg viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/></svg>`;
const ICON_ERASER = `<svg viewBox="0 0 24 24"><path fill="currentColor" d="M15.1 3.6a2 2 0 0 1 2.8 0l2.5 2.5a2 2 0 0 1 0 2.8L11.8 17.5H19a1 1 0 1 1 0 2H8.6a2 2 0 0 1-1.4-.6L3.6 15.3a2 2 0 0 1 0-2.8zm-6.4 6.4-3.7 3.9 3.6 3.6h2.5l1.9-1.9z"/></svg>`;

const ICON = (inner: string) => `<svg viewBox="0 0 24 24">${inner}</svg>`;
const LINE = `fill="none" stroke="currentColor" stroke-width="2.6"`;
const TOOL_ICONS: Record<Tool, string> = {
  pen: ICON(`<path ${LINE} stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round" d="M4 17c2.5-7 5-7 7-2.5s4.5 4 9-7.5"/>`),
  square: ICON(`<path ${LINE} stroke-width="3.6" stroke-linecap="square" d="M5 17 9.5 8l5 8L19 7"/>`),
  line: ICON(`<path ${LINE} stroke-linecap="round" d="M5 19 19 5"/>`),
  rect: ICON(`<rect ${LINE} x="4" y="6" width="16" height="12" rx="1"/>`),
  ellipse: ICON(`<circle ${LINE} cx="12" cy="12" r="8"/>`),
  fill: ICON(
    `<path fill="currentColor" d="M10.6 3.3a1 1 0 0 1 1.4 0l7.6 7.6a1 1 0 0 1 0 1.4l-6.4 6.4a2.5 2.5 0 0 1-3.5 0L4.3 13.3a2.5 2.5 0 0 1 0-3.5L9 5.1 7.6 3.7A1 1 0 1 1 9 2.3zM10.4 6.5l-4.7 4.7h10.7l1.1-1.1z"/><path fill="currentColor" d="M20.5 14.5s2 2.4 2 3.6a2 2 0 0 1-4 0c0-1.2 2-3.6 2-3.6z"/>`,
  ),
};
const TOOL_LABELS = (): Record<Tool, string> => ({
  pen: t.drawPen,
  square: t.drawSquarePen,
  line: t.drawLine,
  rect: t.drawRect,
  ellipse: t.drawEllipse,
  fill: t.drawFill,
});

/** Points of a stroke drawn so far (for drawings that appear little by little). */
const strokePoints = (s: Stroke) => (s.length - 2) / 2;

/** Paints a drawing on a context whose size is the board times `scale`; `upto` limits how many points (all by default). */
export function paint(ctx: CanvasRenderingContext2D, d: Drawing, scale: number, upto = Infinity) {
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  paintMore(ctx, d, scale, 0, upto);
}

/** Paints the points from `from` to `upto` over a canvas that already shows the first `from` (drawings that appear little by little). */
function paintMore(ctx: CanvasRenderingContext2D, d: Drawing, scale: number, from: number, upto: number) {
  let at = 0;
  for (const s of d) {
    if (at >= upto) break;
    const n = strokePoints(s);
    // a stroke still growing is painted again from its start (it covers itself)
    if (at + n > from) paintStroke(ctx, s, scale, Math.min(n, upto - at));
    at += n;
  }
}

function paintStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number, n = strokePoints(s)) {
  const color = PENS[s[0]] ?? PENS[0];
  const tool = strokeTool(s);
  const width = SIZES[strokeSize(s)] * scale;
  const x = (i: number) => s[2 + i * 2] * scale;
  const y = (i: number) => s[3 + i * 2] * scale;
  if (n < 1) return;
  if (tool === "fill") return floodFill(ctx, x(0), y(0), color);
  const square = tool === "square" || tool === "rect";
  ctx.lineCap = square ? "square" : "round";
  ctx.lineJoin = square ? "miter" : "round";
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = width;
  if (toolPoints(tool) === 2) {
    if (n < 2) return;
    const [x0, y0, x1, y1] = [x(0), y(0), x(1), y(1)];
    ctx.beginPath();
    if (tool === "line") {
      ctx.moveTo(x0, y0);
      ctx.lineTo(x1, y1);
    } else if (tool === "rect") ctx.rect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
    else ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.abs(x1 - x0) / 2, Math.abs(y1 - y0) / 2, 0, 0, Math.PI * 2);
    ctx.stroke();
    return;
  }
  if (n === 1 || (n === 2 && x(0) === x(1) && y(0) === y(1))) {
    ctx.beginPath();
    if (square) ctx.rect(x(0) - width / 2, y(0) - width / 2, width, width);
    else ctx.arc(x(0), y(0), width / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.beginPath();
  ctx.moveTo(x(0), y(0));
  // smooth: curves through the midpoints
  for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(x(i), y(i), (x(i) + x(i + 1)) / 2, (y(i) + y(i + 1)) / 2);
  ctx.lineTo(x(n - 1), y(n - 1));
  ctx.stroke();
}

/** Paint bucket: fills the area of similar colour around (px, py), a little past its soft edge so no light seam is left. */
function floodFill(ctx: CanvasRenderingContext2D, px: number, py: number, color: string) {
  const { width: w, height: h } = ctx.canvas;
  const x0 = Math.max(0, Math.min(w - 1, Math.floor(px)));
  const y0 = Math.max(0, Math.min(h - 1, Math.floor(py)));
  const img = ctx.getImageData(0, 0, w, h);
  const px32 = new Uint32Array(img.data.buffer);
  const data = img.data;
  const c = parseInt(color.slice(1), 16);
  const [r1, g1, b1] = [(c >> 16) & 255, (c >> 8) & 255, c & 255];
  const p0 = y0 * w + x0;
  const [r0, g0, b0] = [data[p0 * 4], data[p0 * 4 + 1], data[p0 * 4 + 2]];
  if (Math.abs(r0 - r1) + Math.abs(g0 - g1) + Math.abs(b0 - b1) < 8) return;
  const TOLERANCE = 110;
  const mask = new Uint8Array(w * h);
  const like = (p: number) => !mask[p] && Math.abs(data[p * 4] - r0) + Math.abs(data[p * 4 + 1] - g0) + Math.abs(data[p * 4 + 2] - b0) <= TOLERANCE;
  const stack = [p0];
  while (stack.length) {
    let p = stack.pop()!;
    if (!like(p)) continue;
    const row = p - (p % w);
    while (p > row && like(p - 1)) p--;
    let up = false;
    let down = false;
    for (; p < row + w && like(p); p++) {
      mask[p] = 1;
      if (p >= w) {
        const a = like(p - w);
        if (a && !up) stack.push(p - w);
        up = a;
      }
      if (p < w * (h - 1)) {
        const b = like(p + w);
        if (b && !down) stack.push(p + w);
        down = b;
      }
    }
  }
  // grow the area by a pixel or two over the soft edge of the lines around it
  const grow = Math.max(1, Math.round(w / 700));
  let edge = mask;
  for (let g = 0; g < grow; g++) {
    const next = edge.slice();
    for (let y = 0; y < h; y++)
      for (let x = 0, p = y * w; x < w; x++, p++)
        if (!edge[p] && ((x > 0 && edge[p - 1]) || (x < w - 1 && edge[p + 1]) || (y > 0 && edge[p - w]) || (y < h - 1 && edge[p + w]))) next[p] = 1;
    edge = next;
  }
  const value = new Uint32Array(new Uint8Array([r1, g1, b1, 255]).buffer)[0];
  for (let p = 0; p < edge.length; p++) if (edge[p]) px32[p] = value;
  ctx.putImageData(img, 0, 0);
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
      const before = shown;
      shown = Math.min(total, Math.ceil((total * (now - start)) / (animate * 1000)));
      if (shown > before) paintMore(view.ctx, d, view.scale(), before, shown);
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

/** The board to draw on, with the pens, tools, sizes, the eraser, undo and clear. `changed` runs after every stroke. */
export function drawPad(start: Drawing, changed: (d: Drawing) => void): DrawPad {
  const strokes: Drawing = start.map((s) => s.slice());
  let color = 0;
  let size = 1;
  let tool: Tool = "pen";
  let current: Stroke | null = null;
  let locked = false;
  const view = sharpCanvas("draw-board", (ctx, scale) => paint(ctx, strokes, scale));
  const { canvas } = view;
  /** The board before the stroke being drawn, so the stroke (or shape) can be painted again as it changes. */
  const before = h("canvas") as HTMLCanvasElement;
  const beforeCtx = before.getContext("2d")!;
  const keepBefore = () => {
    if (before.width !== canvas.width || before.height !== canvas.height) {
      before.width = canvas.width;
      before.height = canvas.height;
    }
    beforeCtx.drawImage(canvas, 0, 0);
  };
  const paintCurrent = () => {
    if (!current) return;
    // the canvas may have been resized since the stroke began: rebuild what was under it
    if (before.width !== canvas.width) {
      paint(view.ctx, strokes.slice(0, -1), view.scale());
      keepBefore();
    }
    view.ctx.drawImage(before, 0, 0);
    paintStroke(view.ctx, current, view.scale());
  };

  const toBoard = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * W), Math.round(((e.clientY - r.top) / r.height) * H)];
  };
  const clampPt = ([x, y]: [number, number]): [number, number] => [Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y))];

  canvas.addEventListener("pointerdown", (e) => {
    if (locked || current) return;
    e.preventDefault();
    const [x, y] = clampPt(toBoard(e));
    if (tool === "fill") {
      if (strokes.filter((s) => strokeTool(s) === "fill").length >= MAX_FILLS) return;
      const fill: Stroke = [color, styleOf(0, "fill"), x, y];
      strokes.push(fill);
      paintStroke(view.ctx, fill, view.scale());
      changed(strokes);
      return;
    }
    canvas.setPointerCapture(e.pointerId);
    current = toolPoints(tool) === 2 ? [color, styleOf(size, tool), x, y, x, y] : [color, styleOf(size, tool), x, y];
    keepBefore();
    strokes.push(current);
    paintCurrent();
  });
  canvas.addEventListener("pointermove", (e) => {
    if (!current) return;
    if (toolPoints(strokeTool(current)) === 2) {
      const [x, y] = clampPt(toBoard(e));
      current[4] = x;
      current[5] = y;
    } else {
      const events = e.getCoalescedEvents?.() ?? [e];
      for (const ev of events.length ? events : [e]) {
        const [x, y] = clampPt(toBoard(ev));
        const lx = current[current.length - 2];
        const ly = current[current.length - 1];
        if (Math.hypot(x - lx, y - ly) < 4) continue;
        current.push(x, y);
      }
    }
    paintCurrent();
  });
  const end = () => {
    if (!current) return;
    paintCurrent();
    current = null;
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
  const toolButton = (label: string, icon: string, onclick: () => void) =>
    h("button", { class: "pen-tool", "aria-label": label, title: label, onclick }, svg(icon));
  const labels = TOOL_LABELS();
  let lastColor = 0;
  const tools = TOOLS.map((k) =>
    toolButton(labels[k], TOOL_ICONS[k], () => {
      tool = k;
      // the eraser is for pens: picking a shape or the bucket brings the last colour back
      if (color === ERASER && k !== "pen" && k !== "square") color = lastColor;
      refresh();
    }),
  );
  const eraser = toolButton(t.drawEraser, ICON_ERASER, () => {
    if (color !== ERASER) lastColor = color;
    color = ERASER;
    if (tool !== "pen" && tool !== "square") tool = "pen";
    refresh();
  });
  const sizes = SIZES.map((s, i) =>
    h(
      "button",
      {
        class: "pen-size",
        "aria-label": `${s}`,
        onclick: () => {
          size = i;
          if (tool === "fill") tool = "pen";
          refresh();
        },
      },
      h("span", { style: `--d:${Math.max(4, Math.round(s / 2.2))}px` }),
    ),
  );
  const undo = toolButton(t.drawUndo, ICON_UNDO, () => {
    if (locked || current || !strokes.length) return;
    strokes.pop();
    view.redraw();
    changed(strokes);
  });
  const clear = toolButton(t.drawClear, ICON_CLEAR, () => {
    if (locked || current || !strokes.length) return;
    strokes.length = 0;
    view.redraw();
    changed(strokes);
  });
  const refresh = () => {
    swatches.forEach((b, i) => b.classList.toggle("on", i === color));
    tools.forEach((b, i) => {
      b.classList.toggle("on", TOOLS[i] === tool && color !== ERASER);
      b.style.setProperty("--c", color === ERASER ? "" : PENS[color]);
    });
    eraser.classList.toggle("on", color === ERASER);
    sizes.forEach((b, i) => {
      b.classList.toggle("on", i === size && tool !== "fill");
      b.classList.toggle("square", tool === "square" || tool === "rect");
      b.style.setProperty("--c", color === ERASER ? "#c3d3e6" : PENS[color]);
    });
  };
  refresh();

  const toolbar = h(
    "div",
    { class: "draw-tools" },
    h("div", { class: "pen-colors" }, swatches),
    h("div", { class: "pen-row pen-kinds" }, tools, eraser),
    h("div", { class: "pen-row" }, h("div", { class: "pen-sizes" }, sizes), undo, clear),
  );
  const el = h("div", { class: "draw-pad" }, h("div", { class: "draw-board-wrap" }, canvas), toolbar);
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
