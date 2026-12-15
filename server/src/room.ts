import type { QuestionSet } from "../../src/data/types";
import {
  ARK_H,
  ARK_W,
  BOT_NAMES,
  COLORS,
  ISLAND_R,
  MAX_PLAYERS,
  PICK_DIST,
  QUIZ_SECONDS,
  ROUNDS,
  SAIL_SECONDS,
  SPEED_UNIT,
  animalById,
  pickPoints,
  randomAnimal,
  scatterStarts,
  seaDist,
  simulateBotCorrect,
  speedFactor,
  wrapCoord,
  wrapDelta,
  wantedSpots,
  worldSize,
} from "../../src/games/ark/rules";
import {
  QUIZ_GRACE_MS,
  SAIL_COUNTDOWN_MS,
  type BoatTuple,
  type ClientMsg,
  type Phase,
  type PickTuple,
  type PlayerInfo,
  type RoomState,
  type ServerMsg,
  type SpotTuple,
} from "../../src/net/protocol";

/** A room (and its code) never lives longer than this. */
const ROOM_MAX_MS = 4 * 60 * 60 * 1000;
/** A room nobody is connected to is deleted after this long. */
const ROOM_IDLE_MS = 30 * 60 * 1000;
/** Joins and leaves are sent to everybody at most this often (big rooms fill up fast). */
const STATE_BATCH_MS = 200;
/** A player who drops out of the lobby is removed after this long without reconnecting. */
const LOBBY_GONE_MS = 20_000;
const TICK_MS = 50;
const INTRO_MS = 3500;
const SPEEDS_MS = 4500;
const STANDINGS_MS = 6000;

interface Meta {
  code: string;
  set: QuestionSet;
  hostKey: string;
  created: number;
}

interface Spot {
  i: number;
  a: string;
  x: number;
  y: number;
  born: number;
}

interface P {
  id: string;
  name: string;
  color: number;
  token: string;
  ws: WebSocket | null;
  bot: boolean;
  skill: number;
  score: number;
  animals: number;
  counts: Record<string, number>;
  correct: number;
  totalCorrect: number;
  x: number;
  y: number;
  r: number;
  speed: number;
  lastPos: number;
  // bots only
  tx: number | null;
  ty: number | null;
  think: number;
  target: Spot | null;
  goneTimer?: ReturnType<typeof setTimeout>;
}

const stopTimer = (t: ReturnType<typeof setTimeout> | undefined) => t !== undefined && clearTimeout(t);
const stopLoop = (t: ReturnType<typeof setInterval> | undefined) => t !== undefined && clearInterval(t);
const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * One live room. The room owns the phases and their timers, the animals on the water,
 * the pickups and the scores. Players answer the quiz on their own device and steer
 * their own ark; the room checks that their moves are possible.
 */
export class Room implements DurableObject {
  private meta: Meta | null = null;
  private players = new Map<string, P>();
  private hosts = new Set<WebSocket>();
  private phase: Phase = "lobby";
  private round = 0;
  private endsAt = 0;
  private phaseTimer: ReturnType<typeof setTimeout> | undefined;
  private stateTimer: ReturnType<typeof setTimeout> | undefined;
  private botTimers: ReturnType<typeof setTimeout>[] = [];
  private nextPlayer = 1;

  // sailing
  private world = worldSize(1);
  private spots: Spot[] = [];
  private nextSpot = 1;
  private respawns: number[] = [];
  private sailStart = 0;
  private loop: ReturnType<typeof setInterval> | undefined;
  private tickCount = 0;
  private picks: PickTuple[] = [];
  private spawned: SpotTuple[] = [];

  constructor(private state: DurableObjectState) {}

  private async load(): Promise<Meta | null> {
    if (!this.meta) this.meta = (await this.state.storage.get<Meta>("meta")) ?? null;
    return this.meta;
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/init") {
      if (await this.load()) return new Response("taken", { status: 409 });
      const { code, set } = await req.json<{ code: string; set: QuestionSet }>();
      this.meta = { code, set, hostKey: crypto.randomUUID(), created: Date.now() };
      await this.state.storage.put("meta", this.meta);
      await this.state.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      return Response.json({ code, hostKey: this.meta.hostKey });
    }

    if (url.pathname === "/info") {
      const meta = await this.load();
      if (!meta) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, title: meta.set.title, phase: this.phase, players: this.players.size });
    }

    const pair = new WebSocketPair();
    const [client, ws] = Object.values(pair);
    ws.accept();
    const meta = await this.load();
    const q = url.searchParams;
    if (!meta) this.refuse(ws, "notfound");
    else if (q.get("role") === "host") this.connectHost(ws, meta, q.get("key") ?? "");
    else this.connectPlayer(ws, meta, q.get("name") ?? "", q.get("token") ?? "");
    return new Response(null, { status: 101, webSocket: client });
  }

  async alarm() {
    const meta = await this.load();
    if (!meta) return;
    const deadline = meta.created + ROOM_MAX_MS;
    if (Date.now() >= deadline || this.connections() === 0) this.closeRoom();
    else await this.state.storage.setAlarm(deadline);
  }

  private connections(): number {
    let n = this.hosts.size;
    for (const p of this.players.values()) if (p.ws) n++;
    return n;
  }

  /** Somebody connected or left: (re)arm the alarm that deletes forgotten rooms. */
  private watchIdle() {
    if (!this.meta) return;
    const deadline = this.meta.created + ROOM_MAX_MS;
    const at = this.connections() ? deadline : Math.min(deadline, Date.now() + ROOM_IDLE_MS);
    void this.state.storage.setAlarm(at);
  }

  // ---- Connections

  private refuse(ws: WebSocket, code: "notfound" | "full" | "badkey" | "badname") {
    this.send(ws, { t: "error", code });
    ws.close(4000, code);
  }

  private connectHost(ws: WebSocket, meta: Meta, key: string) {
    if (key !== meta.hostKey) return this.refuse(ws, "badkey");
    this.hosts.add(ws);
    this.send(ws, { t: "welcome", role: "host", code: meta.code, set: meta.set });
    this.send(ws, this.stateMsg());
    if (this.phase === "sail") this.send(ws, this.sailMsg());
    ws.addEventListener("message", (e) => {
      const msg = this.parse(e.data);
      if (msg) this.onHostMsg(msg);
    });
    this.watchIdle();
    const gone = () => {
      this.hosts.delete(ws);
      this.watchIdle();
    };
    ws.addEventListener("close", gone);
    ws.addEventListener("error", gone);
  }

  private connectPlayer(ws: WebSocket, meta: Meta, rawName: string, token: string) {
    let p = token ? [...this.players.values()].find((x) => x.token === token) : undefined;
    if (p) {
      if (p.ws) p.ws.close(4001, "replaced");
      stopTimer(p.goneTimer);
    } else {
      if (this.players.size >= MAX_PLAYERS) return this.refuse(ws, "full");
      const name = this.uniqueName(rawName.replace(/\s+/g, " ").trim().slice(0, 16));
      if (!name) return this.refuse(ws, "badname");
      p = this.addPlayer(name, false);
    }
    const me = p;
    me.ws = ws;
    this.send(ws, { t: "welcome", role: "player", code: meta.code, id: me.id, token: me.token, set: meta.set });
    this.send(ws, this.stateMsg());
    this.stateSoon();
    this.watchIdle();
    if (this.phase === "sail") this.send(ws, this.sailMsg());
    ws.addEventListener("message", (e) => {
      const msg = this.parse(e.data);
      if (msg && this.players.get(me.id) === me) this.onPlayerMsg(me, msg);
    });
    const gone = () => {
      if (me.ws !== ws) return;
      me.ws = null;
      if (this.phase === "lobby") me.goneTimer = setTimeout(() => !me.ws && this.removePlayer(me), LOBBY_GONE_MS);
      this.watchIdle();
      this.stateSoon();
    };
    ws.addEventListener("close", gone);
    ws.addEventListener("error", gone);
  }

  private uniqueName(name: string): string {
    if (!name) return "";
    const taken = new Set([...this.players.values()].map((p) => p.name.toLowerCase()));
    let candidate = name;
    for (let n = 2; taken.has(candidate.toLowerCase()); n++) candidate = `${name} ${n}`;
    return candidate;
  }

  private addPlayer(name: string, bot: boolean): P {
    const used = new Set([...this.players.values()].map((p) => p.color));
    let color = 0;
    while (used.has(color) && color < COLORS.length) color++;
    if (color === COLORS.length) color = this.players.size % COLORS.length;
    const p: P = {
      id: String(this.nextPlayer++),
      name,
      color,
      token: crypto.randomUUID(),
      ws: null,
      bot,
      skill: 0.3 + Math.random() * 0.45,
      score: 0,
      animals: 0,
      counts: {},
      correct: 0,
      totalCorrect: 0,
      x: 0,
      y: 0,
      r: 0,
      speed: speedFactor(0) * SPEED_UNIT,
      lastPos: 0,
      tx: null,
      ty: null,
      think: 0,
      target: null,
    };
    this.players.set(p.id, p);
    if (this.phase === "sail") this.placeLate(p);
    return p;
  }

  private removePlayer(p: P) {
    if (this.players.get(p.id) !== p) return;
    stopTimer(p.goneTimer);
    this.players.delete(p.id);
    if (p.ws) {
      const ws = p.ws;
      p.ws = null;
      ws.close(1000, "removed");
    }
    this.watchIdle();
    this.stateSoon();
  }

  private parse(data: unknown): ClientMsg | null {
    if (typeof data !== "string" || data.length > 2000) return null;
    try {
      const msg = JSON.parse(data);
      return msg && typeof msg.t === "string" ? msg : null;
    } catch {
      return null;
    }
  }

  private onPlayerMsg(p: P, msg: ClientMsg) {
    switch (msg.t) {
      case "quiz": {
        if (this.phase !== "quiz") return;
        const c = Math.max(0, Math.min(200, Math.floor(Number(msg.c) || 0)));
        if (c <= p.correct) return;
        p.correct = c;
        this.toHosts({ t: "prog", id: p.id, c });
        return;
      }
      case "pos":
        if (this.phase === "sail" && Date.now() >= this.sailStart) this.movePlayer(p, msg.x, msg.y, msg.r);
        return;
      case "leave":
        this.removePlayer(p);
        return;
    }
  }

  private onHostMsg(msg: ClientMsg) {
    switch (msg.t) {
      case "start":
        if (this.phase === "lobby" && this.players.size > 0) this.startGame();
        return;
      case "kick": {
        const p = this.players.get(String(msg.id));
        if (!p) return;
        if (p.ws) this.send(p.ws, { t: "kicked" });
        this.removePlayer(p);
        return;
      }
      case "bot":
        if (this.players.size < MAX_PLAYERS) {
          const free = BOT_NAMES.filter((n) => ![...this.players.values()].some((p) => p.name === n));
          this.addPlayer(this.uniqueName(free[Math.floor(Math.random() * free.length)] ?? "Bot"), true);
          this.broadcastState();
        }
        return;
      case "again":
        if (this.phase === "end") this.backToLobby();
        return;
      case "close":
        this.closeRoom();
        return;
    }
  }

  // ---- Phases

  private setPhase(phase: Phase, ms: number) {
    this.phase = phase;
    this.endsAt = ms ? Date.now() + ms : 0;
    stopTimer(this.phaseTimer);
    if (ms) this.phaseTimer = setTimeout(() => this.advance(), ms);
    this.broadcastState();
  }

  private resetStats() {
    for (const p of this.players.values()) {
      p.score = p.animals = p.correct = p.totalCorrect = 0;
      p.counts = {};
    }
  }

  private startGame() {
    this.resetStats();
    this.round = 1;
    this.setPhase("intro", INTRO_MS);
  }

  private advance() {
    switch (this.phase) {
      case "intro":
        for (const p of this.players.values()) p.correct = 0;
        this.setPhase("quiz", QUIZ_SECONDS * 1000 + QUIZ_GRACE_MS);
        this.playBotQuiz();
        return;
      case "quiz":
        this.botTimers.forEach(stopTimer);
        this.botTimers = [];
        for (const p of this.players.values()) p.totalCorrect += p.correct;
        this.setPhase("speeds", SPEEDS_MS);
        return;
      case "speeds":
        this.startSail();
        return;
      case "sail":
        this.stopSail();
        if (this.round < ROUNDS) this.setPhase("standings", STANDINGS_MS);
        else this.setPhase("end", 0);
        return;
      case "standings":
        this.round++;
        this.setPhase("intro", INTRO_MS - 1000);
        return;
    }
  }

  /** Bots "answer" during the quiz so the host screen shows them making progress. */
  private playBotQuiz() {
    for (const p of this.players.values()) {
      if (!p.bot) continue;
      const target = simulateBotCorrect(p.skill);
      for (let k = 1; k <= target; k++) {
        const at = ((k - 0.5 + Math.random() * 0.5) / target) * QUIZ_SECONDS * 1000 * 0.95;
        this.botTimers.push(
          setTimeout(() => {
            p.correct = k;
            this.toHosts({ t: "prog", id: p.id, c: k });
          }, at),
        );
      }
    }
  }

  private backToLobby() {
    for (const p of [...this.players.values()]) if (!p.bot && !p.ws) this.players.delete(p.id);
    this.resetStats();
    this.round = 0;
    this.setPhase("lobby", 0);
  }

  private closeRoom() {
    stopTimer(this.phaseTimer);
    stopTimer(this.stateTimer);
    stopLoop(this.loop);
    this.botTimers.forEach(stopTimer);
    const bye = JSON.stringify({ t: "closed" } satisfies ServerMsg);
    for (const ws of [...this.hosts, ...[...this.players.values()].map((p) => p.ws)]) {
      if (!ws) continue;
      try {
        ws.send(bye);
        ws.close(1000, "closed");
      } catch {
        /* already gone */
      }
    }
    this.hosts.clear();
    this.players.clear();
    this.phase = "lobby";
    this.meta = null;
    void this.state.storage.deleteAlarm().then(() => this.state.storage.deleteAll());
  }

  // ---- Sailing

  private startSail() {
    const list = [...this.players.values()];
    this.world = worldSize(list.length);
    const { w, h } = this.world;
    this.spots = [];
    this.respawns = [];
    this.picks = [];
    this.spawned = [];
    this.sailStart = Date.now() + SAIL_COUNTDOWN_MS;
    const starts = scatterStarts(list.length, w, h, ARK_H);
    list.forEach((p, i) => {
      [p.x, p.y] = starts[i];
      p.r = Math.random() * Math.PI * 2;
      p.speed = speedFactor(p.correct) * SPEED_UNIT;
      p.lastPos = this.sailStart;
      p.tx = p.ty = null;
      p.target = null;
      p.think = Math.random() * 0.3;
    });
    for (let i = 0; i < wantedSpots(list.length); i++) this.spawn(false);
    this.setPhase("sail", SAIL_COUNTDOWN_MS + SAIL_SECONDS * 1000);
    this.broadcast(this.sailMsg());
    this.tickCount = 0;
    stopLoop(this.loop);
    this.loop = setInterval(() => this.step(), TICK_MS);
  }

  /** Somebody joined while sailing: put them anywhere, at minimum speed. */
  private placeLate(p: P) {
    [[p.x, p.y]] = scatterStarts(1, this.world.w, this.world.h, ARK_H);
    p.speed = speedFactor(0) * SPEED_UNIT;
    p.lastPos = Date.now();
  }

  private stopSail() {
    stopLoop(this.loop);
    this.loop = undefined;
    this.flushTick();
  }

  private spawn(announce: boolean) {
    const { w, h } = this.world;
    const m = ISLAND_R + 20;
    for (let attempt = 0; attempt < 30; attempt++) {
      const x = m + Math.random() * (w - 2 * m);
      const y = m + Math.random() * (h - 2 * m);
      const clear =
        this.spots.every((s) => seaDist(s.x, s.y, x, y, w, h) > ISLAND_R * 2.6) &&
        [...this.players.values()].every((p) => seaDist(p.x, p.y, x, y, w, h) > ARK_W * 2);
      if (clear || attempt === 29) {
        const spot: Spot = { i: this.nextSpot++, a: randomAnimal().id, x: Math.round(x), y: Math.round(y), born: Date.now() };
        this.spots.push(spot);
        if (announce) this.spawned.push([spot.i, spot.a, spot.x, spot.y]);
        return;
      }
    }
  }

  private movePlayer(p: P, x: number, y: number, r: number) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const now = Date.now();
    const dt = Math.min(600, Math.max(0, now - p.lastPos));
    p.lastPos = now;
    const max = (p.speed * dt) / 1000 * 1.3 + 24;
    // The sea loops: measure the move the short way round, through the edge.
    const { w, h } = this.world;
    const dx = wrapDelta(x - p.x, w);
    const dy = wrapDelta(y - p.y, h);
    const d = Math.hypot(dx, dy);
    const k = d > max ? max / d : 1;
    p.x = wrapCoord(p.x + dx * k, w);
    p.y = wrapCoord(p.y + dy * k, h);
    if (Number.isFinite(r)) p.r = r;
    this.checkPicks(p, now);
  }

  private checkPicks(p: P, now: number) {
    const reach = PICK_DIST + (p.bot ? 0 : 8);
    for (let k = this.spots.length - 1; k >= 0; k--) {
      const s = this.spots[k];
      if (now - s.born < 250 || seaDist(s.x, s.y, p.x, p.y, this.world.w, this.world.h) > reach) continue;
      this.spots.splice(k, 1);
      const got = pickPoints(animalById(s.a)?.points ?? 0, p.counts[s.a] ?? 0);
      p.score += got.points;
      p.animals++;
      p.counts[s.a] = (p.counts[s.a] ?? 0) + 1;
      this.picks.push([s.i, p.id, got.points]);
      this.respawns.push(now + 600 + Math.random() * 1200);
      this.respawns.sort((a, b) => a - b);
    }
  }

  private rethink(p: P) {
    p.think = 0.35 + Math.random() * 0.4;
    if (p.target && this.spots.includes(p.target) && Math.random() < 0.75) return;
    let best: Spot | null = null;
    let bestValue = -1;
    for (const s of this.spots) {
      const d = seaDist(s.x, s.y, p.x, p.y, this.world.w, this.world.h);
      const pairBonus = (p.counts[s.a] ?? 0) % 2 ? 2 : 1;
      const value = ((animalById(s.a)?.points ?? 1) * pairBonus + 4) / (d + SPEED_UNIT * 0.25) * (0.6 + Math.random() * 0.8);
      if (value > bestValue) {
        bestValue = value;
        best = s;
      }
    }
    p.target = best;
    if (best) {
      p.tx = best.x;
      p.ty = best.y;
    }
  }

  private moveBot(p: P, dt: number) {
    if (p.tx === null || p.ty === null) return;
    const { w, h } = this.world;
    const dx = wrapDelta(p.tx - p.x, w);
    const dy = wrapDelta(p.ty - p.y, h);
    const len = Math.hypot(dx, dy);
    if (len < 2) return;
    const step = Math.min(p.speed * dt, len);
    p.x = wrapCoord(p.x + (dx / len) * step, w);
    p.y = wrapCoord(p.y + (dy / len) * step, h);
    let diff = Math.atan2(dy, dx) + Math.PI / 2 - p.r;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    p.r += diff * Math.min(1, dt * 10);
  }

  private step() {
    const now = Date.now();
    if (now < this.sailStart) return;
    const dt = TICK_MS / 1000;
    for (const p of this.players.values()) {
      if (!p.bot) continue;
      p.think -= dt;
      if (p.think <= 0 || (p.target && !this.spots.includes(p.target))) this.rethink(p);
      this.moveBot(p, dt);
      this.checkPicks(p, now);
    }
    while (this.respawns.length && this.respawns[0] <= now) {
      this.respawns.shift();
      this.spawn(true);
    }
    if (++this.tickCount % 2 === 0) this.flushTick();
  }

  private flushTick() {
    this.broadcast({ t: "tick", b: this.boats(), p: this.picks, s: this.spawned });
    this.picks = [];
    this.spawned = [];
  }

  private boats(): BoatTuple[] {
    return [...this.players.values()].map((p) => [p.id, round1(p.x), round1(p.y), Math.round(p.r * 100) / 100]);
  }

  private sailMsg(): ServerMsg {
    const now = Date.now();
    return {
      t: "sail",
      w: this.world.w,
      h: this.world.h,
      startIn: Math.max(0, this.sailStart - now),
      left: Math.max(0, this.endsAt - now),
      spots: this.spots.map((s) => [s.i, s.a, s.x, s.y]),
      boats: this.boats(),
      speeds: [...this.players.values()].map((p) => [p.id, p.speed]),
    };
  }

  // ---- Sending

  private stateMsg(): RoomState {
    const over = this.phase === "end";
    return {
      t: "state",
      phase: this.phase,
      round: this.round,
      rounds: ROUNDS,
      left: this.endsAt ? Math.max(0, this.endsAt - Date.now()) : 0,
      players: [...this.players.values()].map(
        (p): PlayerInfo => ({
          id: p.id,
          name: p.name,
          color: p.color,
          score: p.score,
          animals: p.animals,
          correct: p.correct,
          totalCorrect: p.totalCorrect,
          on: p.bot || !!p.ws,
          bot: p.bot,
          counts: over ? p.counts : undefined,
        }),
      ),
    };
  }

  private broadcastState() {
    stopTimer(this.stateTimer);
    this.stateTimer = undefined;
    this.broadcast(this.stateMsg());
  }

  /** Batches the state messages of many joins/leaves in a row. */
  private stateSoon() {
    if (this.stateTimer !== undefined) return;
    this.stateTimer = setTimeout(() => {
      this.stateTimer = undefined;
      this.broadcastState();
    }, STATE_BATCH_MS);
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* socket already closed */
    }
  }

  private toHosts(msg: ServerMsg) {
    const text = JSON.stringify(msg);
    for (const ws of this.hosts) {
      try {
        ws.send(text);
      } catch {
        this.hosts.delete(ws);
      }
    }
  }

  private broadcast(msg: ServerMsg) {
    this.toHosts(msg);
    const text = JSON.stringify(msg);
    for (const p of this.players.values()) {
      if (!p.ws) continue;
      try {
        p.ws.send(text);
      } catch {
        /* the close handler cleans up */
      }
    }
  }
}
