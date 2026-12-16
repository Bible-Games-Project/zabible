import { Clock } from "../../engine/clock";
import { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ICON_BACK, ICON_BOLT } from "../../ui/icons";
import { playerChip, topAndMe } from "../ark/panels";
import { runQuiz } from "../ark/quizPhase";
import { redSeaOptions } from "../../data/storage";
import type { GameContext } from "../types";
import { MAX_ROUNDS, METRES_PER_MINUTE, QUIZ_SECONDS, RUN_SECONDS, UNITS_PER_METRE, buildCourse, finalScores } from "./rules";
import { ICON_JUMP, runRace, type Race } from "./runPhase";
import { createRunners, giveBonuses, gridOrder, lineUp, metres, raceOrder, simulateQuizTime, simulateRunnerCorrect, type Runner } from "./runners";

/** Where everybody is between two runs. */
export function progressPanel(runners: Runner[], title: string, limit: number, track: number, hint = true): HTMLElement {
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
          h("span", { class: "panel-score" }, `${metres(r, track)} m`),
        ),
      ),
    ),
    hint ? h("p", { class: "panel-hint" }, t.tapToContinue) : null,
  );
}

/** After the first quiz: who starts in front (most right answers, then the quickest). */
export function gridPanel(runners: Runner[], limit: number, hint = true): HTMLElement {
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
    hint ? h("p", { class: "panel-hint" }, t.tapToContinue) : null,
  );
}

/** One bonus with how many you have. */
const bonusChip = (icon: string, n: number, kind: string) => h("span", { class: `bonus-chip ${kind}${n ? "" : " none"}` }, svg(icon), `×${n}`);

/** After the later quizzes: the bonuses everybody has for the next run, and how to use them. */
export function bonusPanel(runners: Runner[], limit: number, hint = true): HTMLElement {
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
    hint ? h("p", { class: "panel-hint" }, t.tapToContinue) : null,
  );
}

/**
 * Crossing the Red Sea. A race up the dry path between the walls of water. The first quiz
 * sets the starting order (the only head start); the later ones earn bonuses (turbo, jump).
 * Every run lasts a few seconds dodging crabs, turtles, jets, ink… each with its own
 * penalty; the next run starts where the last one stopped. The length and whether it ends
 * with the first one over or with everybody over are chosen in the game picker; once
 * somebody is over there are no more quizzes, only runs. Score: right answers + race place.
 */
export function startRedSea(root: HTMLElement, ctx: GameContext): () => void {
  const clock = new Clock();
  const deck = new QuestionDeck(ctx.set);
  const runners = createRunners(t.you, ctx.rivals);
  const me = runners[0];
  // Big races list the top few and you between runs.
  const limit = runners.length > 9 ? 7 : Infinity;
  const opts = redSeaOptions();
  const track = (opts.unit === "min" ? opts.minutes * METRES_PER_MINUTE : opts.metres) * UNITS_PER_METRE;
  const endOnFirst = opts.end === "first";
  const course = buildCourse(Math.floor(Math.random() * 1e9), track);
  const race: Race = { time: 0, finishers: 0, track };
  const over = () => (endOnFirst ? race.finishers > 0 : runners.every((r) => r.place !== null));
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
    for (let round = 1; round <= MAX_ROUNDS && alive && !over(); round++) {
      const label = t.redseaRound(round);
      if (race.finishers === 0) {
        await banner(label, round === 1 ? t.redseaQuizGrid(QUIZ_SECONDS) : t.redseaQuizBonus(QUIZ_SECONDS), round === 1 ? 2.4 : 1.6);
        if (!alive) return;
        const quiz = await runQuiz(stage, clock, deck, QUIZ_SECONDS, label);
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
      } else await banner(label, me.place === null ? t.redseaKeepRunning : t.redseaWatching, 2);
      if (!alive) return;
      await runRace(stage, clock, runners, course, race, RUN_SECONDS, {
        hint: round === 1,
        bonuses: round > 1,
        endOnFirst,
      });
      if (!alive) return;
      if (!over()) await showPanel(progressPanel(runners, t.standingsAfter(round), limit, track), 3);
    }
    if (!alive) return;
    // right answers + race place, nobody level
    const scores = finalScores(raceOrder(runners), (r) => r.totalCorrect);
    const mine = scores.find((e) => e.p === me)!;
    const rank = scores.indexOf(mine) + 1;
    ctx.finish({
      score: mine.score,
      answered: answeredTotal,
      correct: me.totalCorrect,
      headline: rank === 1 ? t.youWon : t.yourPlace(rank),
      stats: [
        [t.redseaRacePlace, `${mine.place}/${runners.length}`],
        [t.redseaAnswerPoints, `+${mine.answers}`],
        [t.redseaPlacePoints, `+${mine.race}`],
        [t.redseaDistance, `${metres(me, track)} m`],
      ],
      ranking: scores.map(({ p: r, score }) => ({
        name: r.isMe ? t.you : r.name,
        score,
        color: r.css,
        isMe: r.isMe,
        img: r.sprite.src,
      })),
    });
  })();

  return () => {
    alive = false;
    clock.stop();
  };
}
