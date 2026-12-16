import {
  ARK_H,
  ARK_W,
  ISLAND_R,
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
  type PickTuple,
  type PlayerInfo,
  type ServerMsg,
  type SpotTuple,
} from "../../src/net/protocol";
import { stopLoop, stopTimer, type GameLogic, type Player, type RoomApi } from "./game";

const TICK_MS = 50;
const INTRO_MS = 3500;
const SPEEDS_MS = 4500;
const STANDINGS_MS = 6000;

interface Spot {
  i: number;
  a: string;
  x: number;
  y: number;
  born: number;
}

interface ArkFields {
  animals: number;
  counts: Record<string, number>;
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
}
type P = Player & ArkFields;

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Noah's Ark in a room. The room owns the phases and their timers, the animals on the water,
 * the pickups and the scores. Players answer the quiz on their own device and steer
 * their own ark; the room checks that their moves are possible.
 */
export class ArkGame implements GameLogic {
  private botTimers: ReturnType<typeof setTimeout>[] = [];
  private world = worldSize(1);
  private spots: Spot[] = [];
  private nextSpot = 1;
  private respawns: number[] = [];
  private sailStart = 0;
  private loop: ReturnType<typeof setInterval> | undefined;
  private tickCount = 0;
  private picks: PickTuple[] = [];
  private spawned: SpotTuple[] = [];

  constructor(private room: RoomApi) {}

  private list = () => this.room.players() as P[];

  rounds() {
    return ROUNDS;
  }

  added(player: Player) {
    const p = Object.assign(player, {
      animals: 0,
      counts: {},
      x: 0,
      y: 0,
      r: 0,
      speed: speedFactor(0) * SPEED_UNIT,
      lastPos: 0,
      tx: null,
      ty: null,
      think: 0,
      target: null,
    } satisfies ArkFields);
    if (this.room.phase === "sail") this.placeLate(p);
  }

  info(player: Player, over: boolean): Partial<PlayerInfo> {
    const p = player as P;
    return { animals: p.animals, counts: over ? p.counts : undefined };
  }

  state() {
    return {};
  }

  connected(ws: WebSocket) {
    if (this.room.phase === "sail") this.room.send(ws, this.sailMsg());
  }

  playerMsg(player: Player, msg: ClientMsg) {
    const p = player as P;
    switch (msg.t) {
      case "quiz": {
        if (this.room.phase !== "quiz") return;
        const c = Math.max(0, Math.min(200, Math.floor(Number(msg.c) || 0)));
        if (c <= p.correct) return;
        p.correct = c;
        this.room.toHosts({ t: "prog", id: p.id, c });
        return;
      }
      case "pos":
        if (this.room.phase === "sail" && Date.now() >= this.sailStart) this.movePlayer(p, msg.x, msg.y, msg.r);
        return;
    }
  }

  reset() {
    for (const p of this.list()) {
      p.animals = 0;
      p.counts = {};
    }
  }

  stop() {
    stopLoop(this.loop);
    this.loop = undefined;
    this.botTimers.forEach(stopTimer);
    this.botTimers = [];
  }

  start() {
    this.room.round = 1;
    this.room.setPhase("intro", INTRO_MS);
  }

  advance() {
    switch (this.room.phase) {
      case "intro":
        for (const p of this.list()) p.correct = 0;
        this.room.setPhase("quiz", QUIZ_SECONDS * 1000 + QUIZ_GRACE_MS);
        this.playBotQuiz();
        return;
      case "quiz":
        this.botTimers.forEach(stopTimer);
        this.botTimers = [];
        for (const p of this.list()) p.totalCorrect += p.correct;
        this.room.setPhase("speeds", SPEEDS_MS);
        return;
      case "speeds":
        this.startSail();
        return;
      case "sail":
        this.stopSail();
        if (this.room.round < ROUNDS) this.room.setPhase("standings", STANDINGS_MS);
        else this.room.setPhase("end", 0);
        return;
      case "standings":
        this.room.round++;
        this.room.setPhase("intro", INTRO_MS - 1000);
        return;
    }
  }

  /** Bots "answer" during the quiz so the host screen shows them making progress. */
  private playBotQuiz() {
    for (const p of this.list()) {
      if (!p.bot) continue;
      const target = simulateBotCorrect(p.skill);
      for (let k = 1; k <= target; k++) {
        const at = ((k - 0.5 + Math.random() * 0.5) / target) * QUIZ_SECONDS * 1000 * 0.95;
        this.botTimers.push(
          setTimeout(() => {
            p.correct = k;
            this.room.toHosts({ t: "prog", id: p.id, c: k });
          }, at),
        );
      }
    }
  }

  // ---- Sailing

  private startSail() {
    const list = this.list();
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
    this.room.setPhase("sail", SAIL_COUNTDOWN_MS + SAIL_SECONDS * 1000);
    this.room.broadcast(this.sailMsg());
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
        this.spots.every((s) => seaDist(s.x, s.y, x, y, w, h) > ISLAND_R * 2.6) && this.list().every((p) => seaDist(p.x, p.y, x, y, w, h) > ARK_W * 2);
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
    const max = ((p.speed * dt) / 1000) * 1.3 + 24;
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
      const value = (((animalById(s.a)?.points ?? 1) * pairBonus + 4) / (d + SPEED_UNIT * 0.25)) * (0.6 + Math.random() * 0.8);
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
    for (const p of this.list()) {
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
    this.room.broadcast({ t: "tick", b: this.boats(), p: this.picks, s: this.spawned });
    this.picks = [];
    this.spawned = [];
  }

  private boats(): BoatTuple[] {
    return this.list().map((p) => [p.id, round1(p.x), round1(p.y), Math.round(p.r * 100) / 100]);
  }

  private sailMsg(): ServerMsg {
    const now = Date.now();
    return {
      t: "sail",
      w: this.world.w,
      h: this.world.h,
      startIn: Math.max(0, this.sailStart - now),
      left: this.room.left(),
      spots: this.spots.map((s) => [s.i, s.a, s.x, s.y]),
      boats: this.boats(),
      speeds: this.list().map((p) => [p.id, p.speed]),
    };
  }
}
