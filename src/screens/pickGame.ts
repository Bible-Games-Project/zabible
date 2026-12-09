import type { QuestionSet } from "../data/types";
import { GAMES } from "../games/registry";
import { t } from "../i18n";
import { h } from "../ui/dom";
import { topBar } from "./common";
import { isSoloMode } from "./library";
import { go } from "./nav";

export function pickGameScreen(set: QuestionSet): HTMLElement {
  return h(
    "main",
    { class: "screen pick-game" },
    topBar(t.chooseGame, () => go({ name: "library", solo: isSoloMode() })),
    h(
      "section",
      { class: "content" },
      h("p", { class: "picked-set" }, set.title, " · ", t.questions(set.questions.length)),
      h(
        "div",
        { class: "game-grid" },
        GAMES.map((game) =>
          h(
            "div",
            { class: `game-card card${game.ready ? "" : " soon"}` },
            h(
              "button",
              { class: "game-cover", style: `background:${game.color}`, disabled: !game.ready, "aria-label": game.title, onclick: () => go({ name: "play", set, game }) },
              h("img", { src: game.cover, alt: "" }),
            ),
            h(
              "div",
              { class: "game-info" },
              h("h3", null, game.title),
              h("p", null, game.tagline),
              game.ready
                ? h(
                    "div",
                    { class: "game-actions" },
                    h("button", { class: "btn primary", onclick: () => go({ name: "play", set, game }) }, t.playSolo),
                    game.live && !isSoloMode() ? h("button", { class: "btn secondary", onclick: () => go({ name: "hostCreate", set }) }, t.hostRoom) : null,
                  )
                : h("span", { class: "badge" }, t.comingSoon),
            ),
          ),
        ),
      ),
    ),
  );
}
