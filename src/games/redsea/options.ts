import { type RedSeaOptions, redSeaOptions, setRedSeaOptions } from "../../data/storage";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { METRES_PER_MINUTE, METRE_STEPS, MINUTE_STEPS } from "./rules";

/** Race length (metres or minutes) and when it ends, on the Red Sea card in the game picker. */
export function redSeaOptionsPanel(): HTMLElement {
  const root = h("div", { class: "game-options" });
  const segmented = <K extends keyof RedSeaOptions>(key: K, label: string, choices: [RedSeaOptions[K], string][]) =>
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
              class: redSeaOptions()[key] === v ? "on" : "",
              "aria-pressed": String(redSeaOptions()[key] === v),
              onclick: () => change({ [key]: v } as Partial<RedSeaOptions>),
            },
            text,
          ),
        ),
      ),
    );
  const step = (dir: number) => {
    const o = redSeaOptions();
    const steps = o.unit === "m" ? METRE_STEPS : MINUTE_STEPS;
    const cur = o.unit === "m" ? o.metres : o.minutes;
    let i = steps.indexOf(cur);
    if (i < 0) i = steps.findIndex((s) => s >= cur);
    const next = steps[Math.max(0, Math.min(steps.length - 1, i + dir))];
    change(o.unit === "m" ? { metres: next } : { minutes: next });
  };
  const render = () => {
    const o = redSeaOptions();
    const steps = o.unit === "m" ? METRE_STEPS : MINUTE_STEPS;
    const cur = o.unit === "m" ? o.metres : o.minutes;
    root.replaceChildren(
      segmented("unit", t.redseaLength, [
        ["m", t.redseaMetres],
        ["min", t.redseaMinutes],
      ]),
      h(
        "div",
        { class: "gopt-row stepper" },
        h(
          "button",
          {
            class: "btn icon-btn small light",
            "aria-label": "−",
            disabled: cur <= steps[0],
            onclick: () => step(-1),
          },
          "−",
        ),
        h(
          "b",
          { class: "gopt-value" },
          o.unit === "m" ? `${o.metres} m` : `${o.minutes} min`,
          o.unit === "min" ? h("small", null, ` (${t.redseaAbout(o.minutes * METRES_PER_MINUTE)})`) : null,
        ),
        h(
          "button",
          {
            class: "btn icon-btn small light",
            "aria-label": "+",
            disabled: cur >= steps[steps.length - 1],
            onclick: () => step(1),
          },
          "+",
        ),
      ),
      segmented("end", t.redseaEnd, [
        ["first", t.redseaEndFirst],
        ["all", t.redseaEndAll],
      ]),
    );
  };
  const change = (o: Partial<RedSeaOptions>) => {
    setRedSeaOptions(o);
    render();
  };
  render();
  return root;
}
