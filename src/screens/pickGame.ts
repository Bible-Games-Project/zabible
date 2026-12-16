import type { QuestionSet } from "../data/types";
import { MAX_SOLO_RIVALS, setSoloRivals, soloRivals } from "../data/storage";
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
      rivalsPicker(),
      h(
        "div",
        { class: "game-grid" },
        GAMES.map((game) =>
          h(
            "div",
            { class: `game-card card${game.ready ? "" : " soon"}` },
            h(
              "button",
              {
                class: "game-cover",
                style: `background:${game.color}`,
                disabled: !game.ready,
                "aria-label": game.title,
                onclick: () => go({ name: "play", set, game }),
              },
              h("img", { src: game.cover, alt: "" }),
            ),
            h(
              "div",
              { class: "game-info" },
              h("h3", null, game.title),
              h("p", null, game.tagline),
              game.ready && game.options ? game.options() : null,
              game.ready
                ? h(
                    "div",
                    { class: "game-actions" },
                    h("button", { class: "btn primary", onclick: () => go({ name: "play", set, game }) }, t.playSolo),
                    game.live && !isSoloMode()
                      ? h("button", { class: "btn secondary", onclick: () => go({ name: "hostCreate", set, game }) }, t.hostRoom)
                      : null,
                  )
                : h("span", { class: "badge" }, t.comingSoon),
            ),
          ),
        ),
      ),
    ),
  );
}

/** How many computer rivals the solo games bring (1 to 99, saved for next time). */
function rivalsPicker(): HTMLElement {
  const value = h("b", { class: "rivals-value" }, String(soloRivals()));
  const range = h("input", {
    type: "range",
    min: "1",
    max: String(MAX_SOLO_RIVALS),
    value: String(soloRivals()),
    "aria-label": t.soloRivals,
  }) as HTMLInputElement;
  const set = (n: number) => {
    setSoloRivals(n);
    range.value = String(soloRivals());
    value.textContent = range.value;
  };
  range.addEventListener("input", () => set(Number(range.value)));
  return h(
    "div",
    { class: "rivals-picker card" },
    h("span", { class: "rivals-label" }, t.soloRivals),
    h("button", { class: "btn icon-btn small light", "aria-label": "−", onclick: () => set(soloRivals() - 1) }, "−"),
    range,
    h("button", { class: "btn icon-btn small light", "aria-label": "+", onclick: () => set(soloRivals() + 1) }, "+"),
    value,
  );
}
