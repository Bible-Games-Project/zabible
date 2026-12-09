import type { DealtQuestion } from "../engine/deck";
import { h, svg } from "./dom";
import { ANSWER_ICONS } from "./icons";
import { sfx } from "./sfx";

/**
 * Shared question UI used by every game: question card plus up to four answer buttons.
 * Calls onAnswer once, after briefly showing which answer was right.
 */
export function questionView(
  q: DealtQuestion,
  onAnswer: (correct: boolean) => void,
  opts: { fast?: boolean } = {},
): HTMLElement {
  let answered = false;
  const buttons = q.options.map((text, i) =>
    h(
      "button",
      {
        class: `answer answer-${i}`,
        onclick: () => choose(i),
      },
      svg(ANSWER_ICONS[i], "answer-icon"),
      h("span", { class: "answer-text" }, text),
    ),
  );

  function choose(i: number) {
    if (answered) return;
    answered = true;
    const ok = i === q.correct;
    buttons.forEach((b, j) => {
      b.disabled = true;
      if (j === q.correct) b.classList.add("is-correct");
      else if (j === i) b.classList.add("is-wrong");
      else b.classList.add("is-dim");
    });
    ok ? sfx.correct() : sfx.wrong();
    const delay = opts.fast ? (ok ? 250 : 900) : ok ? 450 : 1300;
    setTimeout(() => onAnswer(ok), delay);
  }

  const long = q.text.length > 90 ? " long" : "";
  return h(
    "div",
    { class: "question-view" },
    h("div", { class: `question-card card pop-in${long}` }, q.text),
    h("div", { class: `answers count-${q.options.length}` }, buttons),
  );
}
