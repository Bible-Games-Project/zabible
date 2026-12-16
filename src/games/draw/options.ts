import { type DrawOptions, drawOptions, setDrawOptions } from "../../data/storage";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { DRAW_SECOND_STEPS, ROUND_STEPS } from "./rules";

/** Rounds and time to draw, on Draw the Word's setup screen. */
export function drawOptionsPanel(): HTMLElement {
  const root = h("div", { class: "game-options" });
  const segmented = (key: keyof DrawOptions, label: string, choices: [number, string][]) =>
    h(
      "div",
      { class: "gopt-row" },
      h("span", { class: "gopt-label" }, label),
      h(
        "div",
        { class: "segmented", role: "group", "aria-label": label },
        choices.map(([v, text]) =>
          h(
            "button",
            {
              class: drawOptions()[key] === v ? "on" : "",
              "aria-pressed": String(drawOptions()[key] === v),
              onclick: () => {
                setDrawOptions({ [key]: v });
                render();
              },
            },
            text,
          ),
        ),
      ),
    );
  const render = () =>
    root.replaceChildren(
      segmented(
        "rounds",
        t.drawRounds,
        ROUND_STEPS.map((n) => [n, String(n)]),
      ),
      segmented(
        "seconds",
        t.drawSeconds,
        DRAW_SECOND_STEPS.map((n) => [n, n % 60 ? `${n} s` : `${n / 60} min`]),
      ),
    );
  render();
  return root;
}
