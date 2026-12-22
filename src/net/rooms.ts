import type { QuestionSet } from "../data/types";
import type { ClientMsg, LiveGame, LiveOptions, ServerMsg } from "./protocol";

/** Room server (see server/). Override with VITE_ROOMS_URL to test against `wrangler dev`. */
export const ROOMS_URL: string = (import.meta.env.VITE_ROOMS_URL as string | undefined) || "https://zabible-rooms.biblegamesproject.workers.dev";

export async function createRoom(set: QuestionSet, game: LiveGame, opts: LiveOptions): Promise<{ code: string; hostKey: string }> {
  const res = await fetch(`${ROOMS_URL}/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ set, game, opts }),
  });
  if (!res.ok) throw new Error(`createRoom ${res.status}`);
  return res.json();
}

export type ConnStatus = "connecting" | "open" | "lost";

/**
 * WebSocket to one room that reconnects by itself until it is closed, the room tells
 * us we are out (kicked, closed, error) or we give up after a long while.
 */
export class RoomConnection {
  onMessage: (msg: ServerMsg) => void = () => {};
  onStatus: (status: ConnStatus) => void = () => {};
  /** Extra listeners (the lobby's fun), told before onMessage. */
  private listeners = new Set<(msg: ServerMsg) => void>();
  private ws: WebSocket | null = null;
  private done = false;
  private tries = 0;
  private retry = 0;

  constructor(
    readonly code: string,
    /** Called before every (re)connection, so a token received later is reused. */
    private params: () => Record<string, string>,
  ) {
    this.open();
  }

  private open() {
    if (this.done) return;
    this.onStatus("connecting");
    const url = `${ROOMS_URL.replace(/^http/, "ws")}/rooms/${this.code}/ws?${new URLSearchParams(this.params())}`;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.tries = 0;
      this.onStatus("open");
    };
    ws.onmessage = (e) => {
      let msg: ServerMsg;
      try {
        msg = JSON.parse(e.data);
      } catch {
        return;
      }
      if (msg.t === "error" || msg.t === "kicked" || msg.t === "closed") this.done = true;
      for (const fn of this.listeners) fn(msg);
      this.onMessage(msg);
    };
    ws.onclose = () => {
      if (this.ws !== ws || this.done) return;
      this.onStatus("lost");
      if (++this.tries > 40) {
        this.done = true;
        this.onMessage({ t: "error", code: "notfound" });
        return;
      }
      this.retry = window.setTimeout(() => this.open(), Math.min(4000, 300 * 2 ** this.tries));
    };
  }

  /** Hears every message too; returns how to stop. */
  listen(fn: (msg: ServerMsg) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  close() {
    this.done = true;
    clearTimeout(this.retry);
    this.ws?.close();
    this.ws = null;
  }
}

// ---- Remember the room this tab is in, so a reload brings you back to it.

export type LiveSession = { role: "host"; code: string; hostKey: string } | { role: "player"; code: string; name: string; token?: string };

const SESSION_KEY = "zabible.live";

export function saveSession(s: LiveSession) {
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(s));
}

export function loadSession(): LiveSession | null {
  try {
    return JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null");
  } catch {
    return null;
  }
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY);
}

const NAME_KEY = "zabible.name";
export const lastName = () => localStorage.getItem(NAME_KEY) ?? "";
export const rememberName = (name: string) => localStorage.setItem(NAME_KEY, name);
