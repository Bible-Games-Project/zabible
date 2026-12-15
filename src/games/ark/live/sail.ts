import type { Clock } from "../../../engine/clock";
import { t } from "../../../i18n";
import type { ClientMsg, PlayerInfo, ServerMsg } from "../../../net/protocol";
import { h } from "../../../ui/dom";
import { sfx } from "../../../ui/sfx";
import { animalById, arkSprite } from "../animals";
import { ranked } from "../players";
import { ARK_W, COLORS, ISLAND_R, seaDist, wrapCoord, wrapDelta } from "../rules";
import { gliding, steerKeys, steerTo } from "../steer";
import { drawLoopingSea, drawMiniView, fillSea, makeRipples, maybeWake, type DrawSpot, type FloatText, type Wake } from "../sailDraw";

type SailMsg = Extract<ServerMsg, { t: "sail" }>;
type TickMsg = Extract<ServerMsg, { t: "tick" }>;

const HUD_SPACE = 64;
const SEND_EVERY = 0.1;

interface Boat {
  id: string;
  x: number;
  y: number;
  angle: number;
  /** Last position from the server; remote arks glide towards it. */
  tx: number;
  ty: number;
  ta: number;
}

interface Spot extends DrawSpot {
  id: number;
}

export interface LiveSailView {
  tick(msg: TickMsg): void;
  /** Fresh player list (names, colors, scores) from the room. */
  setPlayers(players: PlayerInfo[]): void;
  /** Animals I picked up this round. */
  myCounts: Record<string, number>;
  /** Shows "¡Tiempo!" and stops steering. */
  timeUp(): void;
  destroy(): void;
}

const wrap = (a: number) => {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
};

/**
 * The live sea. With meId it is a player's view: the camera follows your ark and you
 * steer it. Without it (the host) the camera shows the whole sea.
 */
export function liveSail(
  root: HTMLElement,
  clock: Clock,
  snap: SailMsg,
  players: PlayerInfo[],
  meId: string | null,
  send: (msg: ClientMsg) => void,
  showHint: boolean,
): LiveSailView {
  const W0 = snap.w;
  const H0 = snap.h;
  const canvas = h("canvas", { class: "sail-canvas" });
  const timeEl = h("span", { class: "hud-time" });
  const scoreEl = h("span", { class: "hud-value" });
  const board = h("div", { class: "sail-board" });
  const banner = h("div", { class: "sail-banner" });
  root.replaceChildren(
    h(
      "div",
      { class: `sail-phase${meId ? "" : " host-view"}` },
      canvas,
      h(
        "div",
        { class: "sail-hud" },
        meId ? h("div", { class: "hud-pill" }, h("span", { class: "hud-label" }, t.points), scoreEl) : null,
        h("div", { class: "hud-pill time" }, timeEl),
      ),
      board,
      banner,
      showHint && meId ? h("div", { class: "sail-hint" }, t.arkSteerHint) : null,
    ),
  );
  const ctx = canvas.getContext("2d")!;

  const info = new Map(players.map((p) => [p.id, { ...p }]));
  const speeds = new Map(snap.speeds);
  const boats = new Map<string, Boat>();
  const addBoat = (id: string, x: number, y: number, r: number) => boats.set(id, { id, x, y, angle: r, tx: x, ty: y, ta: r });
  for (const [id, x, y, r] of snap.boats) addBoat(id, x, y, r);
  const spots = new Map<number, Spot>();
  const addSpot = (id: number, a: string, x: number, y: number, born: number) => {
    const animal = animalById(a);
    if (animal) spots.set(id, { id, animal, x, y, born, takenBy: null, takenAt: 0 });
  };
  for (const [id, a, x, y] of snap.spots) addSpot(id, a, x, y, clock.time - 1);
  const floats: FloatText[] = [];
  const wakes: Wake[] = [];
  const ripples = makeRipples(Math.round((W0 * H0) / 45000));
  const myCounts: Record<string, number> = {};

  const startAt = clock.time + snap.startIn / 1000;
  const endAt = clock.time + snap.left / 1000;
  let over = false;

  // ---- Screen and camera
  let W = 0;
  let H = 0;
  let dpr = 1;
  let zoom = 1;
  let camX = W0 / 2;
  let camY = H0 / 2;
  const top = () => (meId ? HUD_SPACE : HUD_SPACE + 8);
  function resize() {
    const rect = canvas.getBoundingClientRect();
    W = rect.width;
    H = rect.height;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    const vw = W;
    const vh = H - top();
    const fit = Math.min(vw / W0, vh / H0) * 0.97;
    // A player never sees more than the whole sea (it loops, so it would show twice).
    zoom = meId ? Math.max(vw / W0, vh / H0, Math.min(Math.min(vw, vh) / 620, 0.8)) : fit;
  }
  /** A player's camera stays on their ark (the sea loops, there is no edge); the host sees it all. */
  function follow() {
    const me = meId ? boats.get(meId) : undefined;
    camX = me ? me.x : W0 / 2;
    camY = me ? me.y : H0 / 2;
  }
  const toWorld = (sx: number, sy: number): [number, number] => [(sx - W / 2) / zoom + camX, (sy - top() - (H - top()) / 2) / zoom + camY];

  // ---- Steering (players only)
  const keys = new Set<string>();
  let pointer: [number, number] | null = null;
  let target: [number, number] | null = null;
  const KEYMAP: Record<string, string> = { ArrowUp: "u", w: "u", ArrowDown: "d", s: "d", ArrowLeft: "l", a: "l", ArrowRight: "r", d: "r" };
  const hideHint = () => root.querySelector(".sail-hint")?.remove();
  const local = (e: PointerEvent): [number, number] => {
    const r = canvas.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    pointer = local(e);
    target = null;
    hideHint();
  };
  const onMove = (e: PointerEvent) => {
    if (pointer) pointer = local(e);
  };
  const onUp = () => (pointer = null);
  const onKey = (e: KeyboardEvent) => {
    const k = KEYMAP[e.key.length === 1 ? e.key.toLowerCase() : e.key];
    if (!k) return;
    e.preventDefault();
    if (e.type === "keydown") keys.add(k);
    else keys.delete(k);
    hideHint();
  };
  if (meId) {
    canvas.addEventListener("pointerdown", onDown);
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerup", onUp);
    canvas.addEventListener("pointercancel", onUp);
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKey);
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  function steerMe(dt: number) {
    const me = meId ? boats.get(meId) : undefined;
    if (!me) return;
    const speed = speeds.get(me.id) ?? 64;
    let moved = false;
    if (keys.size || gliding(me)) {
      moved = steerKeys(me, keys, speed, dt);
      target = null;
    } else {
      if (pointer) {
        // Aim at the copy of the finger's point nearest the last aim (it stays put through an edge).
        const [x, y] = toWorld(...pointer);
        target = target ? [target[0] + wrapDelta(x - target[0], W0), target[1] + wrapDelta(y - target[1], H0)] : [x, y];
      }
      if (target) moved = steerTo(me, target[0], target[1], speed, dt);
    }
    if (!moved) return;
    // The sea loops: off one side, back in on the other (the target comes along).
    const nx = wrapCoord(me.x, W0);
    const ny = wrapCoord(me.y, H0);
    if (target) target = [target[0] + nx - me.x, target[1] + ny - me.y];
    me.x = nx;
    me.y = ny;
    me.tx = me.x;
    me.ty = me.y;
    maybeWake(wakes, me.x, me.y, me.angle, ARK_W, clock.time, dt);
  }

  // ---- HUD
  const nameOf = (id: string) => (id === meId ? t.you : (info.get(id)?.name ?? "?"));
  const cssOf = (id: string) => COLORS[(info.get(id)?.color ?? 0) % COLORS.length][1];
  function renderHud() {
    const left = clock.time < startAt ? endAt - startAt : Math.max(0, endAt - clock.time);
    const secs = Math.ceil(left);
    timeEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    timeEl.parentElement!.classList.toggle("hurry", secs <= 5 && clock.time >= startAt);
    if (meId) scoreEl.textContent = String(info.get(meId)?.score ?? 0);
    const order = ranked([...info.values()]);
    const limit = meId ? 5 : 10;
    board.replaceChildren(
      ...order
        .map((p, i) => ({ p, i }))
        .filter(({ p, i }) => i < limit || p.id === meId)
        .map(({ p, i }) =>
          h(
            "div",
            { class: `board-row${p.id === meId ? " me" : ""}`, style: `--pc:${cssOf(p.id)}` },
            h("span", { class: "board-place" }, String(i + 1)),
            h("span", { class: "board-name" }, nameOf(p.id)),
            h("b", null, String(p.score)),
          ),
        ),
    );
  }

  // ---- Frame loop
  let sendIn = 0;
  let lastSent = "";
  let lastCount = -1;
  let hudIn = 0;
  let sailShown = false;
  const off = clock.onFrame((dt) => {
    const now = clock.time;
    // countdown
    if (now < startAt) {
      const n = Math.ceil(startAt - now);
      if (n !== lastCount && n <= 3) {
        lastCount = n;
        banner.textContent = String(n);
        banner.className = "sail-banner show";
        sfx.tick();
      }
    } else if (!sailShown && !over) {
      sailShown = true;
      banner.textContent = t.arkSail;
      banner.className = "sail-banner show";
      sfx.correct();
      void clock.wait(0.7).then(() => !over && (banner.className = "sail-banner"));
    }
    const sailing = now >= startAt && !over;
    if (sailing) {
      steerMe(dt);
      sendIn -= dt;
      const me = meId ? boats.get(meId) : undefined;
      if (me && sendIn <= 0) {
        sendIn = SEND_EVERY;
        const msg = `${Math.round(me.x)},${Math.round(me.y)}`;
        if (msg !== lastSent) {
          lastSent = msg;
          send({ t: "pos", x: Math.round(me.x * 10) / 10, y: Math.round(me.y * 10) / 10, r: Math.round(me.angle * 100) / 100 });
        }
      }
      const secLeft = Math.ceil(endAt - now);
      if (secLeft <= 5 && secLeft > 0 && secLeft !== lastCount) {
        lastCount = secLeft;
        sfx.tick();
      }
    }
    // remote arks glide to their last known place
    const k = 1 - Math.exp(-dt * 12);
    for (const b of boats.values()) {
      if (b.id === meId) continue;
      // the short way, through the edge when they sailed off one side
      const mx = wrapDelta(b.tx - b.x, W0) * k;
      const my = wrapDelta(b.ty - b.y, H0) * k;
      b.x = wrapCoord(b.x + mx, W0);
      b.y = wrapCoord(b.y + my, H0);
      b.angle += wrap(b.ta - b.angle) * k;
      if (Math.hypot(mx, my) > 0.3) maybeWake(wakes, b.x, b.y, b.angle, ARK_W, now, dt);
    }
    // forget islands whose pickup animation ended
    for (const [id, s] of spots) if (s.takenBy && now - s.takenAt > 0.4) spots.delete(id);
    hudIn -= dt;
    if (hudIn <= 0) {
      hudIn = 0.2;
      renderHud();
    }
    draw();
  });

  function draw() {
    const now = clock.time;
    follow();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (meId) fillSea(ctx, 0, 0, W, H);
    else {
      ctx.fillStyle = "#174f8f";
      ctx.fillRect(0, 0, W, H);
    }
    ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, dpr * (W / 2 - camX * zoom), dpr * (top() + (H - top()) / 2 - camY * zoom));
    // The host sees the whole sea as a framed rectangle: whatever crosses an edge shows on both sides.
    if (!meId) {
      ctx.save();
      fillSea(ctx, 0, 0, W0, H0);
      ctx.beginPath();
      ctx.rect(0, 0, W0, H0);
      ctx.clip();
    }
    // On the host's whole-sea view a big room makes arks tiny: keep them readable.
    const grow = meId ? 1 : Math.max(1, Math.min(3, 24 / (ARK_W * zoom)));
    // Name tags: everybody nearby on a phone; on the host only the leaders when it is crowded.
    const tagged = meId || boats.size <= 16 ? null : new Set(ranked([...info.values()]).slice(0, 5).map((p) => p.id));
    const arks = [...boats.values()]
      .filter((b) => info.has(b.id))
      .map((b) => {
        const p = info.get(b.id)!;
        const label = !tagged || tagged.has(b.id) ? nameOf(b.id) : "";
        return { id: b.id, x: b.x, y: b.y, angle: b.angle, sprite: arkSprite(COLORS[p.color % COLORS.length][0]), css: cssOf(b.id), label, me: b.id === meId };
      });
    drawLoopingSea(ctx, {
      w: W0,
      h: H0,
      view: meId ? [...toWorld(0, 0), ...toWorld(W, H)] : [0, 0, W0, H0],
      ripples,
      wakes,
      spots: [...spots.values()],
      arks,
      floats,
      arkW: ARK_W * grow,
      islandR: ISLAND_R * Math.min(grow, 1.8),
      floatSize: ISLAND_R * (meId ? 1 : 1.6 * grow),
      now,
    });
    if (!meId) ctx.restore();
    if (meId) drawMinimap();
  }

  /** Small map in a corner when the sea is bigger than the screen. */
  function drawMinimap() {
    const vw = W / zoom;
    const vh = (H - top()) / zoom;
    if (vw >= W0 * 0.98 && vh >= H0 * 0.98) return;
    const mw = Math.min(120, W * 0.3);
    const s = mw / W0;
    const mh = H0 * s;
    const x0 = 10;
    const y0 = H - mh - 10;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "rgba(12,48,96,0.72)";
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x0, y0, mw, mh, 6);
    ctx.fill();
    ctx.stroke();
    for (const sp of spots.values()) {
      if (sp.takenBy || sp.animal.rarity < 2) continue;
      ctx.fillStyle = "#ffd23f";
      ctx.fillRect(x0 + sp.x * s - 1.5, y0 + sp.y * s - 1.5, 3, 3);
    }
    for (const b of boats.values()) {
      if (b.id === meId) continue;
      ctx.fillStyle = cssOf(b.id);
      ctx.fillRect(x0 + b.x * s - 1.5, y0 + b.y * s - 1.5, 3, 3);
    }
    drawMiniView(ctx, x0, y0, mw, mh, x0 + (camX - vw / 2) * s, y0 + (camY - vh / 2) * s, vw * s, vh * s);
    const me = boats.get(meId!);
    if (me) {
      ctx.fillStyle = cssOf(me.id);
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x0 + me.x * s, y0 + me.y * s, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }

  return {
    myCounts,
    tick(msg) {
      const now = clock.time;
      const seen = new Set<string>();
      for (const [id, x, y, r] of msg.b) {
        seen.add(id);
        const b = boats.get(id);
        if (!b) addBoat(id, x, y, r);
        else if (id === meId) {
          // The room corrected us (e.g. we reconnected): jump to where it says.
          if (seaDist(b.x, b.y, x, y, W0, H0) > 90) Object.assign(b, { x, y, tx: x, ty: y });
        } else Object.assign(b, { tx: x, ty: y, ta: r });
      }
      for (const id of boats.keys()) if (!seen.has(id)) boats.delete(id);
      for (const [sid, pid, pts] of msg.p) {
        const s = spots.get(sid);
        const p = info.get(pid);
        if (!s || s.takenBy) continue;
        s.takenBy = boats.get(pid) ?? { x: s.x, y: s.y };
        s.takenAt = now;
        const pair = pts > s.animal.points;
        if (p) {
          p.score += pts;
          p.animals++;
        }
        floats.push({ text: pair ? t.pairPoints(pts) : `+${pts}`, color: cssOf(pid), x: s.x, y: s.y - ISLAND_R, born: now });
        if (pid === meId) {
          myCounts[s.animal.id] = (myCounts[s.animal.id] ?? 0) + 1;
          pair ? sfx.correct() : sfx.reveal(s.animal.rarity);
        }
      }
      for (const [id, a, x, y] of msg.s) addSpot(id, a, x, y, now);
    },
    setPlayers(list) {
      info.clear();
      for (const p of list) info.set(p.id, { ...p });
    },
    timeUp() {
      if (over) return;
      over = true;
      sfx.end();
      banner.textContent = t.timeUp;
      banner.className = "sail-banner show";
    },
    destroy() {
      off();
      ro.disconnect();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKey);
    },
  };
}
