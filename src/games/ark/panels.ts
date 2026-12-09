import { t } from "../../i18n/es";
import { h, svg } from "../../ui/dom";
import { ICON_BOLT } from "../../ui/icons";
import { ranked, speedLevel, type Player } from "./players";

export function boltMeter(correct: number): HTMLElement {
  const level = speedLevel(correct);
  return h(
    "div",
    { class: "bolts", "aria-label": t.arkSpeed },
    [0, 1, 2, 3, 4].map((i) => svg(ICON_BOLT, i < level ? "bolt on" : "bolt")),
  );
}

function playerChip(p: Player): HTMLElement {
  return h(
    "span",
    { class: "player-chip", style: `--pc:${p.css}` },
    h("img", { src: p.sprite.src, alt: "" }),
    h("b", null, p.isMe ? t.you : p.name),
  );
}

/** After the quiz: everybody's right answers and resulting speed. */
export function speedsPanel(players: Player[], hint: string | null = t.tapToContinue): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, t.arkSpeedsTitle),
    h(
      "div",
      { class: "panel-rows" },
      players.map((p) =>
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
export function standingsPanel(players: Player[], title: string, hint: string | null = t.tapToContinue): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, title),
    h(
      "div",
      { class: "panel-rows" },
      ranked(players).map((p, i) =>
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
