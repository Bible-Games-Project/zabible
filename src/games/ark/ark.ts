import { addToAlbum } from "../../data/storage";
import { QuestionDeck } from "../../engine/deck";
import { t } from "../../i18n/es";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ICON_BACK } from "../../ui/icons";
import { questionView } from "../../ui/questionView";
import { sfx } from "../../ui/sfx";
import type { GameContext } from "../types";
import { ANIMALS, ARK_IMG, RARITIES, animalImg, rollAnimal, type Animal } from "./animals";

/** Seconds before the flood arrives. */
const ROUND_SECONDS = 120;
/** Seconds the water gains on a wrong answer. */
const WRONG_PENALTY = 6;
/** Water height (percent of the scene) at the start and at the end of the round. */
const WATER_START = 12;
const WATER_END = 58;

/**
 * El Arca: every right answer brings an animal aboard before the flood. Streaks bring
 * rarer animals, the second animal of a species completes a pair and doubles its points.
 */
export function startArk(root: HTMLElement, ctx: GameContext): () => void {
  const deck = new QuestionDeck(ctx.set);
  let timeLeft = ROUND_SECONDS;
  let running = false;
  let ended = false;
  let lastFrame = 0;
  let lastTickSecond = -1;
  let raf = 0;
  let pendingTimer = 0;
  let score = 0;
  let streak = 0;
  let answered = 0;
  let correct = 0;
  let pairs = 0;
  const aboard: Animal[] = [];
  const counts: Record<string, number> = {};

  // ---- Layout
  const scoreEl = h("span", { class: "hud-value" }, "0");
  const streakEl = h("div", { class: "hud-streak" });
  const timeEl = h("span", { class: "hud-time" });
  const water = h("div", { class: "ark-water" }, h("div", { class: "wave wave-back" }), h("div", { class: "wave wave-front" }));
  const deckEl = h("div", { class: "ark-deck" });
  const ship = h("div", { class: "ark-ship" }, h("img", { class: "ark-img", src: ARK_IMG, alt: "" }), deckEl);
  const scene = h(
    "div",
    { class: "ark-scene" },
    h("div", { class: "rain" }),
    h("div", { class: "cloud c1" }),
    h("div", { class: "cloud c2" }),
    h("div", { class: "cloud c3" }),
    ship,
    water,
  );
  const stage = h("div", { class: "ark-stage" });
  const overlay = h("div", { class: "ark-overlay hidden" });

  const quitBtn = h(
    "button",
    {
      class: "btn icon-btn small light",
      "aria-label": t.quit,
      onclick: async () => {
        const wasRunning = running;
        running = false;
        if (await confirmDialog(t.confirmQuit, t.quit, t.keepPlaying)) {
          ended = true;
          ctx.quit();
        } else if (wasRunning) resume();
      },
    },
    svg(ICON_BACK),
  );

  root.append(
    h(
      "div",
      { class: "game ark" },
      h(
        "div",
        { class: "hud" },
        quitBtn,
        h("div", { class: "hud-pill" }, h("span", { class: "hud-label" }, t.points), scoreEl),
        streakEl,
        h("div", { class: "hud-pill time" }, timeEl),
      ),
      scene,
      stage,
      overlay,
    ),
  );

  // ---- Rendering
  function renderHud() {
    scoreEl.textContent = String(score);
    const secs = Math.ceil(timeLeft);
    timeEl.textContent = `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, "0")}`;
    timeEl.parentElement!.classList.toggle("hurry", secs <= 15);
    streakEl.textContent = streak >= 2 ? t.streak(streak) : "";
    streakEl.classList.toggle("on", streak >= 2);
    const progress = 1 - timeLeft / ROUND_SECONDS;
    const level = WATER_START + (WATER_END - WATER_START) * progress;
    water.style.height = `${level}%`;
    ship.style.bottom = `calc(${level}% - 7%)`;
  }

  function renderDeck() {
    deckEl.replaceChildren(
      ...aboard.slice(-9).map((a, i, list) =>
        h("img", {
          class: `deck-animal${i === list.length - 1 ? " just-boarded" : ""}`,
          src: animalImg(a.id),
          alt: a.name,
          style: `left:${4 + i * 9.2}%; z-index:${i}`,
        }),
      ),
    );
  }

  // ---- Flow
  function nextQuestion() {
    if (ended) return;
    stage.replaceChildren(questionView(deck.next(), onAnswer));
    resume();
  }

  function onAnswer(ok: boolean) {
    running = false;
    answered++;
    if (!ok) {
      streak = 0;
      timeLeft = Math.max(0, timeLeft - WRONG_PENALTY);
      renderHud();
      scene.classList.remove("splash");
      void scene.offsetWidth;
      scene.classList.add("splash");
      if (timeLeft <= 0) return endRound();
      return nextQuestion();
    }
    correct++;
    streak++;
    const animal = rollAnimal(streak);
    const rarity = RARITIES[animal.rarity];
    counts[animal.id] = (counts[animal.id] ?? 0) + 1;
    const isPair = counts[animal.id] % 2 === 0;
    const gained = isPair ? rarity.points * 2 : rarity.points;
    if (isPair) pairs++;
    score += gained;
    aboard.push(animal);
    renderHud();
    renderDeck();
    showReveal(animal, gained, isPair);
  }

  function showReveal(animal: Animal, gained: number, isPair: boolean) {
    const rarity = RARITIES[animal.rarity];
    sfx.reveal(animal.rarity);
    overlay.replaceChildren(
      h(
        "div",
        { class: `reveal card pop-in tone-${rarity.tone}` },
        h("div", { class: "reveal-rarity" }, rarity.name),
        h("div", { class: "reveal-glow" }, h("img", { src: animalImg(animal.id), alt: animal.name })),
        h("div", { class: "reveal-name" }, animal.name),
        h("div", { class: "reveal-points" }, `+${gained}`),
        isPair ? h("div", { class: "reveal-pair" }, t.arkPair(animal.plural)) : null,
        h("div", { class: "reveal-hint" }, t.tapToContinue),
      ),
    );
    overlay.classList.remove("hidden");
    const close = () => {
      clearTimeout(pendingTimer);
      overlay.removeEventListener("click", close);
      overlay.classList.add("hidden");
      nextQuestion();
    };
    overlay.addEventListener("click", close);
    pendingTimer = window.setTimeout(close, isPair || animal.rarity >= 2 ? 2200 : 1500);
  }

  function resume() {
    if (ended) return;
    running = true;
    lastFrame = performance.now();
  }

  function loop(now: number) {
    raf = requestAnimationFrame(loop);
    if (!running || ended) return;
    const dt = Math.min(0.1, (now - lastFrame) / 1000);
    lastFrame = now;
    timeLeft -= dt;
    const sec = Math.ceil(timeLeft);
    if (sec <= 10 && sec !== lastTickSecond && sec > 0) {
      lastTickSecond = sec;
      sfx.tick();
    }
    if (timeLeft <= 0) {
      timeLeft = 0;
      renderHud();
      endRound();
      return;
    }
    renderHud();
  }

  function endRound() {
    if (ended) return;
    ended = true;
    running = false;
    sfx.end();
    const discovered = addToAlbum(counts);
    stage.replaceChildren(h("div", { class: "ark-sail card pop-in" }, t.arkFlood));
    scene.classList.add("sailing");
    pendingTimer = window.setTimeout(() => {
      ctx.finish({
        score,
        answered,
        correct,
        stats: [
          [t.arkAboard, String(aboard.length)],
          [t.arkPairs, String(pairs)],
        ],
        gallery: Object.keys(counts)
          .map((id) => ANIMALS.find((a) => a.id === id)!)
          .sort((a, b) => b.rarity - a.rarity)
          .map((a) => ({
            src: animalImg(a.id),
            label: `${a.name} ×${counts[a.id]}`,
            tone: RARITIES[a.rarity].tone,
            isNew: discovered.includes(a.id),
          })),
      });
    }, 2200);
  }

  // ---- Start with a short countdown
  renderHud();
  stage.replaceChildren(h("div", { class: "countdown pop-in" }, t.ready));
  pendingTimer = window.setTimeout(() => {
    stage.replaceChildren(h("div", { class: "countdown pop-in" }, t.go));
    pendingTimer = window.setTimeout(nextQuestion, 700);
  }, 900);
  raf = requestAnimationFrame(loop);

  return () => {
    ended = true;
    cancelAnimationFrame(raf);
    clearTimeout(pendingTimer);
  };
}
