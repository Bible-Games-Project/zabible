import { type SolomonOptions, setSolomonOptions, solomonOptions } from "../../data/storage";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { QUESTION_STEPS, SECOND_STEPS } from "./rules";

/** How many questions and how many seconds for each, on the Solomon card in the game picker. */
export function solomonOptionsPanel(): HTMLElement {
  const root = h("div", { class: "game-options" });
  const segmented = (key: keyof SolomonOptions, label: string, choices: [number, string][]) =>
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
              class: solomonOptions()[key] === v ? "on" : "",
              "aria-pressed": String(solomonOptions()[key] === v),
              onclick: () => {
                setSolomonOptions({ [key]: v });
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
        "questions",
        t.solomonQuestions,
        QUESTION_STEPS.map((n) => [n, n ? String(n) : t.solomonAllQuestions]),
      ),
      segmented(
        "seconds",
        t.solomonSeconds,
        SECOND_STEPS.map((n) => [n, `${n} s`]),
      ),
    );
  render();
  return root;
}
