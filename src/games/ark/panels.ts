import { t } from "../../i18n";
import { h, svg } from "../../ui/dom";
import { ICON_BOLT } from "../../ui/icons";
import { ranked, type Player } from "./players";

/** Most bolts drawn one by one; past that the rest show as "+n". */
const MAX_BOLT_ICONS = 12;

/** One lightning bolt per right answer (a grey one when there are none yet). */
export function boltMeter(correct: number): HTMLElement {
  const shown = Math.min(correct, MAX_BOLT_ICONS);
  return h(
    "div",
    { class: "bolts", "aria-label": `${t.arkSpeed}: ${correct}` },
    correct ? Array.from({ length: shown }, () => svg(ICON_BOLT, "bolt on")) : svg(ICON_BOLT, "bolt"),
    correct > shown ? h("span", { class: "bolts-more" }, `+${correct - shown}`) : null,
  );
}

/** What a panel row needs from a player: El Arca's players and the Red Sea runners both fit. */
export interface PanelPlayer {
  name: string;
  css: string;
  isMe: boolean;
  sprite: HTMLImageElement;
  roundCorrect: number;
}

export function playerChip(p: PanelPlayer): HTMLElement {
  return h(
    "span",
    { class: "player-chip", style: `--pc:${p.css}` },
    h("img", { src: p.sprite.src, alt: "" }),
    h("b", null, p.isMe ? t.you : p.name),
  );
}

/** The first `limit` entries plus "me" (big rooms show a shortened list on phones). */
export function topAndMe<T extends PanelPlayer>(list: T[], limit: number): { p: T; i: number }[] {
  return list.map((p, i) => ({ p, i })).filter(({ p, i }) => i < limit || p.isMe);
}

/** After the quiz: everybody's right answers and resulting speed. */
export function speedsPanel(players: PanelPlayer[], hint: string | null = t.tapToContinue, limit = Infinity, title = t.arkSpeedsTitle): HTMLElement {
  const order = players.length > limit ? [...players].sort((a, b) => b.roundCorrect - a.roundCorrect) : players;
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, title),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(order, limit).map(({ p }) =>
        h(
          "div",
          { class: `panel-row${p.isMe ? " me" : ""}` },
          playerChip(p),
          h("span", { class: "panel-sub" }, t.rightAnswers(p.roundCorrect)),
          boltMeter(p.roundCorrect),
        ),
      ),
    ),
    hint ? h("p", { class: "panel-hint" }, hint) : null,
  );
}

/** Scoreboard between rounds. */
export function standingsPanel(players: Player[], title: string, hint: string | null = t.tapToContinue, limit = Infinity): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, title),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(ranked(players), limit).map(({ p, i }) =>
        h(
          "div",
          { class: `panel-row${p.isMe ? " me" : ""}` },
          h("span", { class: `place place-${i + 1}` }, String(i + 1)),
          playerChip(p),
          h("span", { class: "panel-sub" }, t.animalsCount(p.animals)),
          h("span", { class: "panel-score" }, String(p.score)),
        ),
      ),
    ),
    hint ? h("p", { class: "panel-hint" }, hint) : null,
  );
}
