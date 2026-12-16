import { startLiveHost as arkHost } from "../games/ark/live/host";
import { startLivePlayer as arkPlayer } from "../games/ark/live/player";
import { startDrawHost, startDrawPlayer } from "../games/draw/live";
import { startRedSeaHost, startRedSeaPlayer } from "../games/redsea/live";
import { startSolomonHost, startSolomonPlayer } from "../games/solomon/live";
import { t } from "../i18n";
import type { LiveGame } from "../net/protocol";
import { RoomConnection, clearSession, type LiveSession } from "../net/rooms";
import { h } from "../ui/dom";
import { exitMessage } from "./liveShell";

/** A game's live screen; it takes over the connection (and gets the welcome again). */
export type LiveStart<S extends LiveSession = LiveSession> = (
  root: HTMLElement,
  session: S,
  conn: RoomConnection,
  leave: (message?: string) => void,
) => () => void;
type Host = Extract<LiveSession, { role: "host" }>;
type Player = Extract<LiveSession, { role: "player" }>;

const SCREENS: Record<LiveGame, { host: LiveStart<Host>; player: LiveStart<Player> }> = {
  ark: { host: arkHost, player: arkPlayer },
  redsea: { host: startRedSeaHost, player: startRedSeaPlayer },
  solomon: { host: startSolomonHost, player: startSolomonPlayer },
  draw: { host: startDrawHost, player: startDrawPlayer },
};

/**
 * A live room, as host or player: connects, and when the room says which game it plays,
 * hands the screen and the connection to that game.
 */
export function startLive(root: HTMLElement, session: LiveSession, leave: (message?: string) => void): () => void {
  const conn = new RoomConnection(session.code, (): Record<string, string> =>
    session.role === "host"
      ? { role: "host", key: session.hostKey }
      : { role: "player", name: session.name, ...(session.token ? { token: session.token } : {}) },
  );
  const waiting = h(
    "div",
    { class: "game ark-game live" },
    h("div", { class: "ark-game-stage" }, h("div", { class: "phase-banner" }, h("p", null, t.connecting))),
  );
  root.append(waiting);
  let stop: (() => void) | null = null;

  conn.onMessage = (msg) => {
    if (msg.t === "welcome") {
      waiting.remove();
      const screens = SCREENS[msg.game ?? "ark"] ?? SCREENS.ark;
      stop = session.role === "host" ? screens.host(root, session, conn, leave) : screens.player(root, session, conn, leave);
      conn.onMessage(msg);
      return;
    }
    const message = exitMessage(msg, session.role === "host");
    if (message === undefined) return;
    conn.close();
    clearSession();
    leave(message);
  };

  return () => (stop ? stop() : conn.close());
}
