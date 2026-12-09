import { t } from "../../../i18n/es";
import type { PlayerInfo } from "../../../net/protocol";
import { h } from "../../../ui/dom";
import { makePlayer, ranked, type Player } from "../players";

/** A room player shaped like a solo Player, so the solo panels can show it. */
export type LivePlayer = Player & { id: string; on: boolean; bot: boolean };

export function toPlayers(infos: PlayerInfo[], meId: string | null): LivePlayer[] {
  return infos.map((p) => {
    const lp = makePlayer(p.name, p.color, p.id === meId) as LivePlayer;
    lp.id = p.id;
    lp.on = p.on;
    lp.bot = p.bot;
    lp.score = p.score;
    lp.animals = p.animals;
    lp.counts = p.counts ?? {};
    lp.roundCorrect = p.correct;
    lp.totalCorrect = p.totalCorrect;
    return lp;
  });
}

/** Final scoreboard rows, longest lists cut to the top ones plus "me". */
export function rankingRows(players: LivePlayer[], limit: number): HTMLElement[] {
  const order = ranked(players);
  return order
    .map((p, i) => ({ p, i }))
    .filter(({ p, i }) => i < limit || p.isMe)
    .map(({ p, i }) =>
      h(
        "div",
        { class: `rank-row${p.isMe ? " me" : ""}`, style: `--pc:${p.css}` },
        h("span", { class: `place place-${i + 1}` }, String(i + 1)),
        h("img", { src: p.sprite.src, alt: "" }),
        h("span", { class: "rank-name" }, p.isMe ? t.you : p.name),
        h("b", null, String(p.score)),
      ),
    );
}

/** Small "Reconnecting…" pill shown while the connection is down. */
export function statusPill(): { el: HTMLElement; set: (lost: boolean) => void } {
  const el = h("div", { class: "live-status hidden" }, t.reconnecting);
  return { el, set: (lost) => el.classList.toggle("hidden", !lost) };
}

/** "123 456" reads better than "123456". */
export const prettyCode = (code: string) => `${code.slice(0, 3)} ${code.slice(3)}`;
