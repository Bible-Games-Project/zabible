import { Clock } from "../../engine/clock";
import { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ICON_BACK, ICON_BOLT } from "../../ui/icons";
import { playerChip, topAndMe } from "../ark/panels";
import { runQuiz } from "../ark/quizPhase";
import type { GameContext } from "../types";
import { FINISH_BONUS, MAX_ROUNDS, QUIZ_SECONDS, RUN_SECONDS, buildCourse } from "./rules";
import { ICON_JUMP, runRace, type Race } from "./runPhase";
import { createRunners, giveBonuses, gridOrder, lineUp, metres, raceOrder, simulateQuizTime, simulateRunnerCorrect, type Runner } from "./runners";

const scoreOf = (r: Runner) => metres(r) + (r.place ? FINISH_BONUS[r.place - 1] ?? 0 : 0);

/** Where everybody is between two runs. */
function progressPanel(runners: Runner[], title: string, limit: number): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, title),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(raceOrder(runners), limit).map(({ p: r, i }) =>
        h(
          "div",
          { class: `panel-row${r.isMe ? " me" : ""}` },
          h("span", { class: `place place-${i + 1}` }, String(i + 1)),
          playerChip(r),
          h("span", { class: "panel-sub" }, r.place ? t.redseaCrossed : ""),
          h("span", { class: "panel-score" }, `${metres(r)} m`),
        ),
      ),
    ),
    h("p", { class: "panel-hint" }, t.tapToContinue),
  );
}

/** After the first quiz: who starts in front (most right answers, then the quickest). */
function gridPanel(runners: Runner[], limit: number): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, t.redseaGridTitle),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(gridOrder(runners), limit).map(({ p: r, i }) =>
        h(
          "div",
          { class: `panel-row${r.isMe ? " me" : ""}` },
          h("span", { class: `place place-${i + 1}` }, String(i + 1)),
          playerChip(r),
          h("span", { class: "panel-sub" }, t.rightAnswers(r.roundCorrect)),
          h("span", { class: "panel-score" }, r.roundCorrect ? `${r.quizTime.toFixed(1)} s` : "–"),
        ),
      ),
    ),
    h("p", { class: "panel-hint" }, t.tapToContinue),
  );
}

/** One bonus with how many you have. */
const bonusChip = (icon: string, n: number, kind: string) => h("span", { class: `bonus-chip ${kind}${n ? "" : " none"}` }, svg(icon), `×${n}`);

/** After the later quizzes: the bonuses everybody has for the next run, and how to use them. */
function bonusPanel(runners: Runner[], limit: number): HTMLElement {
  const order = runners.slice().sort((a, b) => Number(b.isMe) - Number(a.isMe) || b.roundCorrect - a.roundCorrect);
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, t.redseaBonusTitle),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(order, limit).map(({ p: r }) =>
        h(
          "div",
          { class: `panel-row${r.isMe ? " me" : ""}` },
          playerChip(r),
          h("span", { class: "panel-sub" }, r.place ? t.redseaCrossed : t.rightAnswers(r.roundCorrect)),
          h("span", { class: "bonus-chips" }, bonusChip(ICON_JUMP, r.jumps, "jump"), bonusChip(ICON_BOLT, r.turbos, "turbo")),
        ),
      ),
    ),
    h("p", { class: "bonus-how" }, t.redseaBonusHow),
    h("p", { class: "panel-hint" }, t.tapToContinue),
  );
}

/**
 * Crossing the Red Sea. A race up the dry path between the walls of water. The first quiz
 * sets the starting order (the only head start); the later ones earn bonuses (turbo, jump).
 * Every run lasts a few seconds dodging crabs, turtles, jets, ink… each with its own
 * penalty; the next run starts where the last one stopped.
 */
export function startRedSea(root: HTMLElement, ctx: GameContext): () => void {
  const clock = new Clock();
  const deck = new QuestionDeck(ctx.set);
  const runners = createRunners(t.you, ctx.rivals);
  const me = runners[0];
  // Big races list the top few and you between runs.
  const limit = runners.length > 9 ? 7 : Infinity;
  const course = buildCourse(Math.floor(Math.random() * 1e9));
  const race: Race = { time: 0, finishers: 0 };
  let answeredTotal = 0;
  let alive = true;

  const stage = h("div", { class: "ark-game-stage" });
  const overlay = h("div", { class: "ark-overlay hidden" });
  const quitBtn = h(
    "button",
    {
      class: "btn icon-btn small light ark-quit",
      "aria-label": t.quit,
      onclick: async () => {
        clock.paused = true;
        if (await confirmDialog(t.confirmQuit, t.quit, t.keepPlaying)) {
          alive = false;
          ctx.quit();
        } else clock.paused = false;
      },
    },
    svg(ICON_BACK),
  );
  root.append(h("div", { class: "game ark-game redsea-game" }, quitBtn, stage, overlay));

  async function showPanel(panel: HTMLElement, seconds: number) {
    overlay.replaceChildren(panel);
    overlay.classList.remove("hidden");
    await clock.waitOrTap(seconds, overlay);
    overlay.classList.add("hidden");
  }

  async function banner(title: string, sub: string, seconds: number) {
    stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("h2", null, title), h("p", null, sub)));
    await clock.waitOrTap(seconds, stage);
  }

  void (async () => {
    for (let round = 1; round <= MAX_ROUNDS && alive && me.place === null; round++) {
      await banner(t.roundOf(round, MAX_ROUNDS), round === 1 ? t.redseaQuizGrid(QUIZ_SECONDS) : t.redseaQuizBonus(QUIZ_SECONDS), round === 1 ? 2.4 : 1.6);
      if (!alive) return;
      const quiz = await runQuiz(stage, clock, deck, QUIZ_SECONDS, t.roundOf(round, MAX_ROUNDS));
      if (!alive) return;
      answeredTotal += quiz.answered;
      me.roundCorrect = quiz.correct;
      me.quizTime = quiz.time;
      for (const r of runners) {
        if (!r.isMe) {
          r.roundCorrect = simulateRunnerCorrect(r);
          r.quizTime = simulateQuizTime(r);
        }
        r.totalCorrect += r.roundCorrect;
      }
      if (round === 1) {
        lineUp(runners);
        await showPanel(gridPanel(runners, limit), 4);
      } else {
        for (const r of runners) if (r.place === null) giveBonuses(r);
        await showPanel(bonusPanel(runners, limit), 6);
      }
      if (!alive) return;
      await runRace(stage, clock, runners, course, race, RUN_SECONDS, round === 1, round > 1);
      if (!alive) return;
      if (round < MAX_ROUNDS && me.place === null) await showPanel(progressPanel(runners, t.standingsAfter(round), limit), 3);
    }
    if (!alive) return;
    const order = raceOrder(runners);
    const place = order.indexOf(me) + 1;
    ctx.finish({
      score: scoreOf(me),
      answered: answeredTotal,
      correct: me.totalCorrect,
      headline: place === 1 ? t.youWon : t.yourPlace(place),
      stats: [[t.redseaDistance, `${metres(me)} m`]],
      ranking: order.map((r) => ({ name: r.isMe ? t.you : r.name, score: scoreOf(r), color: r.css, isMe: r.isMe, img: r.sprite.src })),
    });
  })();

  return () => {
    alive = false;
    clock.stop();
  };
}
