import { recordBest } from "../data/storage";
import type { QuestionSet } from "../data/types";
import type { GameDef, GameResult } from "../games/types";
import { t } from "../i18n";
import { h } from "../ui/dom";
import { go } from "./nav";

export function resultsScreen(set: QuestionSet, game: GameDef, r: GameResult): HTMLElement {
  const prevBest = recordBest(game.id, set.id, r.score);
  const isRecord = r.score > prevBest && r.score > 0;
  const accuracy = r.answered ? Math.round((r.correct / r.answered) * 100) : 0;

  return h(
    "main",
    { class: "screen results" },
    h(
      "section",
      { class: "content narrow" },
      h(
        "div",
        { class: "card results-card pop-in" },
        h("h1", null, r.headline ?? t.resultsTitle),
        h("div", { class: "big-score" }, String(r.score), h("small", null, t.points)),
        isRecord ? h("div", { class: "record-badge" }, t.newRecord) : h("div", { class: "muted" }, t.bestScore(prevBest)),
        h(
          "div",
          { class: "stat-row" },
          h("div", { class: "stat" }, h("b", null, `${r.correct}/${r.answered}`), h("span", null, `${t.accuracy} (${accuracy}%)`)),
          r.stats.map(([label, value]) => h("div", { class: "stat" }, h("b", null, value), h("span", null, label))),
        ),
        r.ranking?.length
          ? h(
              "div",
              { class: "ranking" },
              h("h2", null, t.ranking),
              // Big games: the top ten and you.
              r.ranking
                .map((p, i) => ({ p, i }))
                .filter(({ p, i }) => i < 10 || p.isMe)
                .map(({ p, i }) =>
                h(
                  "div",
                  { class: `rank-row${p.isMe ? " me" : ""}`, style: `--pc:${p.color}` },
                  h("span", { class: `place place-${i + 1}` }, String(i + 1)),
                  p.img ? h("img", { src: p.img, alt: "" }) : null,
                  h("span", { class: "rank-name" }, p.name),
                  h("b", null, String(p.score)),
                ),
              ),
            )
          : null,
        r.gallery?.length
          ? h(
              "div",
              { class: "gallery" },
              r.gallery.map((g) =>
                h(
                  "figure",
                  { class: `${g.tone ? `tone-${g.tone}` : ""}${g.isNew ? " new" : ""}` },
                  g.isNew ? h("span", { class: "new-badge" }, t.newBadge) : null,
                  h("img", { src: g.src, alt: "" }),
                  h("figcaption", null, g.label),
                ),
              ),
            )
          : null,
        h(
          "div",
          { class: "results-actions" },
          h("button", { class: "btn primary big", onclick: () => go({ name: "play", set, game }) }, t.playAgain),
          h(
            "div",
            { class: "row" },
            h("button", { class: "btn light", onclick: () => go({ name: "pickGame", set }) }, t.otherGame),
            h("button", { class: "btn light", onclick: () => go({ name: "home" }) }, t.home),
          ),
        ),
      ),
    ),
  );
}
