import { Clock } from "../../engine/clock";
import { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ICON_BACK } from "../../ui/icons";
import { playerChip, speedsPanel, topAndMe } from "../ark/panels";
import { runQuiz } from "../ark/quizPhase";
import type { GameContext } from "../types";
import { FINISH_BONUS, MAX_ROUNDS, QUIZ_SECONDS, RUN_SECONDS, buildCourse } from "./rules";
import { runRace, type Race } from "./runPhase";
import { createRunners, metres, raceOrder, simulateRunnerCorrect, type Runner } from "./runners";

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

/**
 * Crossing the Red Sea. A race up the dry path between the walls of water: questions
 * first (every right answer makes you run faster), then a run of a few seconds dodging
 * crabs, rolling rocks and leaping fish. The next run starts where the last one stopped.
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
      await banner(t.roundOf(round, MAX_ROUNDS), t.redseaQuizIntro(QUIZ_SECONDS), round === 1 ? 2.4 : 1.6);
      if (!alive) return;
      const quiz = await runQuiz(stage, clock, deck, QUIZ_SECONDS, t.roundOf(round, MAX_ROUNDS));
      if (!alive) return;
      answeredTotal += quiz.answered;
      me.roundCorrect = quiz.correct;
      for (const r of runners) {
        if (!r.isMe) r.roundCorrect = simulateRunnerCorrect(r);
        r.totalCorrect += r.roundCorrect;
      }
      await showPanel(speedsPanel(runners, t.tapToContinue, limit, t.redseaSpeedsTitle), 3);
      if (!alive) return;
      await runRace(stage, clock, runners, course, race, RUN_SECONDS, round === 1);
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
