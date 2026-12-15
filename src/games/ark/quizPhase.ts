import type { Clock } from "../../engine/clock";
import { TEST_CORRECT, isTestMode } from "../../dev";
import type { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n";
import { h } from "../../ui/dom";
import { questionView } from "../../ui/questionView";
import { sfx } from "../../ui/sfx";
import { boltMeter } from "./panels";
import { WRONG_COOLDOWN } from "./rules";

/**
 * Timed quiz: answer as many questions as possible before the time runs out.
 * Resolves with the number of right and total answers, and the seconds it took to get the
 * last right answer (ties are broken by it).
 */
export function runQuiz(
  root: HTMLElement,
  clock: Clock,
  deck: QuestionDeck,
  seconds: number,
  roundLabel: string,
  onProgress?: (correct: number, answered: number) => void,
): Promise<{ correct: number; answered: number; time: number }> {
  return new Promise((resolve) => {
    if (isTestMode()) {
      onProgress?.(TEST_CORRECT, TEST_CORRECT);
      return resolve({ correct: TEST_CORRECT, answered: TEST_CORRECT, time: 6 });
    }
    let left = seconds;
    let correct = 0;
    let answered = 0;
    let time = seconds;
    let done = false;
    let lastTick = -1;
    /** Seconds left of the pause after a wrong answer. */
    let cooldown = 0;
    let cooldownNum: HTMLElement | null = null;

    const timeFill = h("div", { class: "quiz-time-fill" });
    const timeText = h("span", { class: "quiz-time-text" });
    const countEl = h("b", null, "0");
    const meterSlot = h("div", { class: "quiz-meter-bolts" }, boltMeter(0));
    const stage = h("div", { class: "quiz-stage" });

    root.replaceChildren(
      h(
        "div",
        { class: "quiz-phase" },
        h(
          "div",
          { class: "quiz-top" },
          h("span", { class: "quiz-round" }, roundLabel),
          h("div", { class: "quiz-time" }, timeFill, timeText),
        ),
        h("div", { class: "quiz-meter" }, h("span", null, t.arkCorrectSoFar, " ", countEl), meterSlot),
        stage,
      ),
    );

    const next = () => {
      if (done) return;
      stage.replaceChildren(questionView(deck.next(), onAnswer, { fast: true }));
    };

    function onAnswer(ok: boolean) {
      if (done) return;
      answered++;
      if (ok) {
        correct++;
        time = seconds - left;
        countEl.textContent = String(correct);
        meterSlot.replaceChildren(boltMeter(correct));
        meterSlot.classList.remove("bump");
        void meterSlot.offsetWidth;
        meterSlot.classList.add("bump");
      }
      onProgress?.(correct, answered);
      if (ok) return next();
      cooldown = WRONG_COOLDOWN;
      cooldownNum = h("b", { class: "cooldown-num" }, String(Math.ceil(cooldown)));
      stage.replaceChildren(h("div", { class: "quiz-cooldown pop-in" }, h("p", null, t.wrongCooldown), cooldownNum));
    }

    const off = clock.onFrame((dt) => {
      left = Math.max(0, left - dt);
      timeFill.style.width = `${(left / seconds) * 100}%`;
      timeText.textContent = String(Math.ceil(left));
      const sec = Math.ceil(left);
      if (sec <= 5 && sec > 0 && sec !== lastTick) {
        lastTick = sec;
        sfx.tick();
      }
      timeFill.classList.toggle("hurry", left <= 5);
      if (cooldown > 0 && !done) {
        cooldown -= dt;
        if (cooldownNum) cooldownNum.textContent = String(Math.max(1, Math.ceil(cooldown)));
        if (cooldown <= 0) next();
      }
      if (left <= 0 && !done) {
        done = true;
        off();
        stage.querySelectorAll("button").forEach((b) => (b.disabled = true));
        resolve({ correct, answered, time });
      }
    });

    next();
  });
}
