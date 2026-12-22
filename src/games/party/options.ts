import { partyOptions, setPartyOptions, type PartyOptions } from "../../data/storage";
import { h } from "../../ui/dom";

/** A party game's choices: the rounds (or questions) and the time, as segmented buttons. */
export function partyOptionsPanel(
  game: string,
  fallback: PartyOptions,
  rows: { key: keyof PartyOptions; label: () => string; steps: number[]; seconds?: boolean }[],
): () => HTMLElement {
  return () => {
    const root = h("div", { class: "game-options" });
    const render = () =>
      root.replaceChildren(
        ...rows.map((row) =>
          h(
            "div",
            { class: "gopt-row" },
            h("span", { class: "gopt-label" }, row.label()),
            h(
              "div",
              { class: "segmented", role: "group", "aria-label": row.label() },
              row.steps.map((v) => {
                const on = partyOptions(game, fallback)[row.key] === v;
                return h(
                  "button",
                  {
                    class: on ? "on" : "",
                    "aria-pressed": String(on),
                    onclick: () => {
                      setPartyOptions(game, fallback, { [row.key]: v });
                      render();
                    },
                  },
                  row.seconds ? (v % 60 ? `${v} s` : `${v / 60} min`) : String(v),
                );
              }),
            ),
          ),
        ),
      );
    render();
    return root;
  };
}
