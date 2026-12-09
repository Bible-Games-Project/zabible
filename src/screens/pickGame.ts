import type { QuestionSet } from "../data/types";
import { GAMES } from "../games/registry";
import { t } from "../i18n/es";
import { h } from "../ui/dom";
import { topBar } from "./common";
import { go } from "./nav";

export function pickGameScreen(set: QuestionSet): HTMLElement {
  return h(
    "main",
    { class: "screen pick-game" },
    topBar(t.chooseGame, () => go({ name: "library" })),
    h(
      "section",
      { class: "content" },
      h("p", { class: "picked-set" }, set.title, " · ", t.questions(set.questions.length)),
      h(
        "div",
        { class: "game-grid" },
        GAMES.map((game) =>
          h(
            "button",
            {
              class: `game-card card${game.ready ? "" : " soon"}`,
              disabled: !game.ready,
              onclick: () => go({ name: "play", set, game }),
            },
            h("div", { class: "game-cover", style: `background:${game.color}` }, h("img", { src: game.cover, alt: "" })),
            h(
              "div",
              { class: "game-info" },
              h("h3", null, game.title),
              h("p", null, game.tagline),
              game.ready ? null : h("span", { class: "badge" }, t.comingSoon),
            ),
          ),
        ),
      ),
    ),
  );
}
