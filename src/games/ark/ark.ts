import { addToAlbum } from "../../data/storage";
import { Clock } from "../../engine/clock";
import { QuestionDeck } from "../../engine/deck";
import { animalName, t } from "../../i18n";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ICON_BACK } from "../../ui/icons";
import type { GameContext } from "../types";
import { ANIMALS, RARITIES, animalImg } from "./animals";
import { speedsPanel, standingsPanel } from "./panels";
import { createPlayers, ranked, simulateRivalCorrect } from "./players";
import { runQuiz } from "./quizPhase";
import { QUIZ_SECONDS, ROUNDS, SAIL_SECONDS } from "./rules";
import { runSail } from "./sailPhase";

/**
 * El Arca. Each round has two phases: 15 seconds of questions, then sailing. The more
 * right answers, the faster your ark sails while it races the other arks to pick up
 * animals. Every animal is worth a fixed number of points.
 */
export function startArk(root: HTMLElement, ctx: GameContext): () => void {
  const clock = new Clock();
  const deck = new QuestionDeck(ctx.set);
  const players = createPlayers(t.you, ctx.rivals);
  const me = players[0];
  // Big games list the top few and you between rounds.
  const limit = players.length > 9 ? 7 : Infinity;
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
  root.append(h("div", { class: "game ark-game" }, quitBtn, stage, overlay));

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
    for (let round = 1; round <= ROUNDS && alive; round++) {
      await banner(t.roundOf(round, ROUNDS), t.arkQuizIntro(QUIZ_SECONDS), round === 1 ? 2.4 : 1.6);
      if (!alive) return;
      const quiz = await runQuiz(stage, clock, deck, QUIZ_SECONDS, t.roundOf(round, ROUNDS));
      if (!alive) return;
      answeredTotal += quiz.answered;
      me.roundCorrect = quiz.correct;
      for (const p of players) {
        if (!p.isMe) p.roundCorrect = simulateRivalCorrect(p);
        p.totalCorrect += p.roundCorrect;
      }
      await showPanel(speedsPanel(players, t.tapToContinue, limit), 3);
      if (!alive) return;
      await runSail(stage, clock, players, SAIL_SECONDS, round === 1);
      if (!alive) return;
      if (round < ROUNDS) await showPanel(standingsPanel(players, t.standingsAfter(round), t.tapToContinue, limit), 3);
    }
    if (!alive) return;
    const discovered = addToAlbum(me.counts);
    const order = ranked(players);
    const place = order.indexOf(me) + 1;
    ctx.finish({
      score: me.score,
      answered: answeredTotal,
      correct: me.totalCorrect,
      headline: place === 1 ? t.youWon : t.yourPlace(place),
      stats: [[t.arkAboard, String(me.animals)]],
      ranking: order.map((p) => ({ name: p.isMe ? t.you : p.name, score: p.score, color: p.css, isMe: p.isMe, img: p.sprite.src })),
      gallery: Object.keys(me.counts)
        .map((id) => ANIMALS.find((a) => a.id === id)!)
        .sort((a, b) => b.points - a.points)
        .map((a) => ({
          src: animalImg(a.id),
          label: `${animalName(a.id)} ×${me.counts[a.id]}`,
          tone: RARITIES[a.rarity].tone,
          isNew: discovered.includes(a.id),
        })),
    });
  })();

  return () => {
    alive = false;
    clock.stop();
  };
}
