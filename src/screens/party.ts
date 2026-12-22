import type { QuestionSet } from "../data/types";
import type { GameDef } from "../games/types";
import { t } from "../i18n";
import { h } from "../ui/dom";
import { topBar } from "./common";
import { go } from "./nav";

/** Party games have no question set: the room gets an empty one named after the game. */
export const partySet = (game: GameDef): QuestionSet => ({ id: game.id, title: game.title, description: "", questions: [], updatedAt: Date.now() });

/** A party game's page: how it's played, its choices, and the button that creates the room. */
export function partyScreen(game: GameDef): HTMLElement {
  const steps = game.how?.() ?? [];
  return h(
    "main",
    { class: "screen party" },
    topBar(game.title, () => go({ name: "home" })),
    h(
      "section",
      { class: "content narrow" },
      h(
        "div",
        { class: "card party-card pop-in" },
        h("div", { class: "party-cover", style: `background:${game.color}` }, h("img", { src: game.cover, alt: "" })),
        h(
          "div",
          { class: "party-body" },
          h("p", { class: "party-tagline" }, game.tagline),
          h("h3", null, t.howToPlay),
          h(
            "ol",
            { class: "party-steps" },
            steps.map((s, i) => h("li", null, h("span", { class: "party-step-n" }, String(i + 1)), h("span", null, s))),
          ),
          game.options ? game.options() : null,
          h("p", { class: "muted party-needs" }, game.needs?.() ?? t.drawNeeds),
          h("button", { class: "btn primary big party-go", onclick: () => go({ name: "hostCreate", set: partySet(game), game }) }, t.hostRoom),
        ),
      ),
    ),
  );
}
