import type { QuestionSet } from "../../src/data/types";
import { BOT_NAMES, COLORS, MAX_PLAYERS } from "../../src/games/ark/rules";
import { LOBBY_REACTIONS, lobbyTapsGoal, type ClientMsg, type LiveGame, type LiveOptions, type Phase, type PlayerInfo, type RoomState, type ServerMsg } from "../../src/net/protocol";
import { ArkGame } from "./ark";
import { BluffGame } from "./bluff";
import { DonkeyGame } from "./donkey";
import { DrawGame } from "./draw";
import { EmojiGame } from "./emoji";
import { stopTimer, type GameLogic, type Player, type RoomApi } from "./game";
import { IntruderGame } from "./intruder";
import { LikelyGame } from "./likely";
import { RedSeaGame } from "./redsea";
import { ScrollGame } from "./scroll";
import { SolomonGame } from "./solomon";

/** A room (and its code) never lives longer than this. */
const ROOM_MAX_MS = 4 * 60 * 60 * 1000;
/** A room nobody is connected to is deleted after this long. */
const ROOM_IDLE_MS = 30 * 60 * 1000;
/** Joins and leaves are sent to everybody at most this often (big rooms fill up fast). */
const STATE_BATCH_MS = 200;
/** A player who drops out of the lobby is removed after this long without reconnecting. */
const LOBBY_GONE_MS = 20_000;

interface Meta {
  code: string;
  set: QuestionSet;
  /** Missing in rooms made before there were other games: the Ark. */
  game?: LiveGame;
  opts?: LiveOptions;
  hostKey: string;
  created: number;
}

function makeGame(game: LiveGame, room: RoomApi): GameLogic {
  switch (game) {
    case "solomon":
      return new SolomonGame(room);
    case "redsea":
      return new RedSeaGame(room);
    case "draw":
      return new DrawGame(room);
    case "intruder":
      return new IntruderGame(room);
    case "bluff":
      return new BluffGame(room);
    case "likely":
      return new LikelyGame(room);
    case "emoji":
      return new EmojiGame(room);
    case "donkey":
      return new DonkeyGame(room);
    case "scroll":
      return new ScrollGame(room);
    default:
      return new ArkGame(room);
  }
}

/**
 * One live room: who is in it (people and bots), the host's controls and the phases'
 * timer. What happens in each phase is up to the game it plays (ark.ts, solomon.ts, redsea.ts).
 */
export class Room implements DurableObject {
  private meta: Meta | null = null;
  private game: GameLogic | null = null;
  private players = new Map<string, Player>();
  private hosts = new Set<WebSocket>();
  private phase: Phase = "lobby";
  private round = 0;
  private endsAt = 0;
  private phaseTimer: ReturnType<typeof setTimeout> | undefined;
  private stateTimer: ReturnType<typeof setTimeout> | undefined;
  private nextPlayer = 1;
  /** Lobby fun: the shared tap bar, when each player last sent a jump or reaction (to keep it to a few a second). */
  private taps = 0;
  private tapsTimer: ReturnType<typeof setTimeout> | undefined;
  private fxAt = new Map<string, number>();

  constructor(private state: DurableObjectState) {}

  private async load(): Promise<Meta | null> {
    if (!this.meta) this.meta = (await this.state.storage.get<Meta>("meta")) ?? null;
    if (this.meta && !this.game) this.game = makeGame(this.meta.game ?? "ark", this.api(this.meta));
    return this.meta;
  }

  /** What the game may use of the room. */
  private api(meta: Meta): RoomApi {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const room = this;
    return {
      set: meta.set,
      opts: meta.opts ?? {},
      get phase() {
        return room.phase;
      },
      get round() {
        return room.round;
      },
      set round(n: number) {
        room.round = n;
      },
      players: () => [...room.players.values()],
      setPhase: (phase, ms) => room.setPhase(phase, ms),
      left: () => (room.endsAt ? Math.max(0, room.endsAt - Date.now()) : 0),
      broadcast: (msg) => room.broadcast(msg),
      toHosts: (msg) => room.toHosts(msg),
      send: (ws, msg) => room.send(ws, msg),
      broadcastState: () => room.broadcastState(),
    };
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);

    if (url.pathname === "/init") {
      if (await this.load()) return new Response("taken", { status: 409 });
      const { code, set, game, opts } = await req.json<{ code: string; set: QuestionSet; game?: LiveGame; opts?: LiveOptions }>();
      this.meta = { code, set, game: game ?? "ark", opts: opts ?? {}, hostKey: crypto.randomUUID(), created: Date.now() };
      this.game = null;
      await this.state.storage.put("meta", this.meta);
      await this.state.storage.setAlarm(Date.now() + ROOM_IDLE_MS);
      await this.load();
      return Response.json({ code, hostKey: this.meta.hostKey });
    }

    if (url.pathname === "/info") {
      const meta = await this.load();
      if (!meta) return Response.json({ ok: false }, { status: 404 });
      return Response.json({ ok: true, title: meta.set.title, game: meta.game ?? "ark", phase: this.phase, players: this.players.size });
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

  private welcome(meta: Meta, role: "host" | "player", p?: Player): ServerMsg {
    // Truth or Tale's true endings stay in the room: the phones only get each beginning when it is played
    const opts = role === "player" && (meta.opts?.facts || meta.opts?.stories) ? { ...meta.opts, facts: undefined, stories: undefined } : (meta.opts ?? {});
    return { t: "welcome", role, code: meta.code, id: p?.id, token: p?.token, set: meta.set, game: meta.game ?? "ark", opts };
  }

  private connectHost(ws: WebSocket, meta: Meta, key: string) {
    if (key !== meta.hostKey) return this.refuse(ws, "badkey");
    this.hosts.add(ws);
    this.send(ws, this.welcome(meta, "host"));
    this.send(ws, this.stateMsg());
    if (this.phase === "lobby" && this.taps) this.send(ws, this.meterMsg());
    this.game!.connected(ws);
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
    this.send(ws, this.welcome(meta, "player", me));
    this.send(ws, this.stateMsg());
    if (this.phase === "lobby" && this.taps) this.send(ws, this.meterMsg());
    this.stateSoon();
    this.watchIdle();
    this.game!.connected(ws, me);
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

  private addPlayer(name: string, bot: boolean): Player {
    const used = new Set([...this.players.values()].map((p) => p.color));
    let color = 0;
    while (used.has(color) && color < COLORS.length) color++;
    if (color === COLORS.length) color = this.players.size % COLORS.length;
    const p: Player = {
      id: String(this.nextPlayer++),
      name,
      color,
      token: crypto.randomUUID(),
      ws: null,
      bot,
      skill: 0.3 + Math.random() * 0.45,
      score: 0,
      correct: 0,
      totalCorrect: 0,
    };
    this.players.set(p.id, p);
    this.game!.added(p);
    return p;
  }

  private removePlayer(p: Player) {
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
    // drawings are the biggest messages
    if (typeof data !== "string" || data.length > 160_000) return null;
    try {
      const msg = JSON.parse(data);
      return msg && typeof msg.t === "string" ? msg : null;
    } catch {
      return null;
    }
  }

  private onPlayerMsg(p: Player, msg: ClientMsg) {
    if (msg.t === "leave") this.removePlayer(p);
    else if (msg.t === "fx") this.lobbyFx(p, msg);
    else this.game!.playerMsg(p, msg);
  }

  // ---- Lobby fun (while waiting for the host to start)

  private lobbyFx(p: Player, msg: Extract<ClientMsg, { t: "fx" }>) {
    if (this.phase !== "lobby") return;
    const now = Date.now();
    const key = `${p.id} ${msg.k}`;
    if (now - (this.fxAt.get(key) ?? 0) < 180) return;
    this.fxAt.set(key, now);
    if (msg.k === "jump") this.toHosts({ t: "fx", id: p.id, k: "jump" });
    else if (msg.k === "react") {
      const e = Number(msg.e);
      if (Number.isInteger(e) && e >= 0 && e < LOBBY_REACTIONS.length) this.toHosts({ t: "fx", id: p.id, k: "react", e });
    } else if (msg.k === "tap") {
      const n = Math.max(0, Math.min(12, Math.round(Number(msg.n) || 0)));
      if (!n) return;
      this.taps += n;
      // many phones tapping at once: one message for all of them every so often
      this.tapsTimer ??= setTimeout(() => this.sendMeter(), 250);
    }
  }

  private meterMsg(full?: boolean): ServerMsg {
    const people = [...this.players.values()].filter((x) => !x.bot).length;
    return { t: "meter", v: this.taps, of: lobbyTapsGoal(people), ...(full ? { full } : {}) };
  }

  private sendMeter() {
    this.tapsTimer = undefined;
    if (this.phase !== "lobby") return;
    const msg = this.meterMsg();
    const full = msg.t === "meter" && msg.v >= msg.of;
    if (full) this.taps = 0;
    this.broadcast(full ? { ...msg, v: msg.of, full: true } : msg);
  }

  private onHostMsg(msg: ClientMsg) {
    switch (msg.t) {
      case "start":
        if (this.phase === "lobby" && this.players.size >= (this.game!.minPlayers ?? 1)) this.startGame();
        return;
      case "kick": {
        const p = this.players.get(String(msg.id));
        if (!p) return;
        if (p.ws) this.send(p.ws, { t: "kicked" });
        this.removePlayer(p);
        return;
      }
      case "bot":
        if (this.players.size < MAX_PLAYERS && !this.game!.noBots) {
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
      default:
        this.game!.hostMsg?.(msg);
    }
  }

  // ---- Phases

  private setPhase(phase: Phase, ms: number) {
    this.phase = phase;
    this.endsAt = ms ? Date.now() + ms : 0;
    stopTimer(this.phaseTimer);
    if (ms) this.phaseTimer = setTimeout(() => this.game?.advance(), ms);
    this.broadcastState();
  }

  private resetStats() {
    for (const p of this.players.values()) p.score = p.correct = p.totalCorrect = 0;
    this.game!.reset();
  }

  private startGame() {
    this.taps = 0;
    this.fxAt.clear();
    this.resetStats();
    this.game!.start();
  }

  private backToLobby() {
    this.game!.stop();
    for (const p of [...this.players.values()]) if (!p.bot && !p.ws) this.players.delete(p.id);
    this.resetStats();
    this.round = 0;
    this.setPhase("lobby", 0);
  }

  private closeRoom() {
    stopTimer(this.phaseTimer);
    stopTimer(this.stateTimer);
    this.game?.stop();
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
    this.game = null;
    void this.state.storage.deleteAlarm().then(() => this.state.storage.deleteAll());
  }

  // ---- Sending

  private stateMsg(): RoomState {
    const over = this.phase === "end";
    const game = this.game!;
    return {
      t: "state",
      game: this.meta?.game ?? "ark",
      phase: this.phase,
      round: this.round,
      rounds: game.rounds(),
      left: this.endsAt ? Math.max(0, this.endsAt - Date.now()) : 0,
      players: [...this.players.values()].map((p): PlayerInfo => ({
        id: p.id,
        name: p.name,
        color: p.color,
        score: p.score,
        animals: 0,
        correct: p.correct,
        totalCorrect: p.totalCorrect,
        on: p.bot || !!p.ws,
        bot: p.bot,
        ...game.info(p, over),
      })),
      ...game.state(),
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
