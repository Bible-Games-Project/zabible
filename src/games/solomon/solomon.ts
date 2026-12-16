import { Clock } from "../../engine/clock";
import { QuestionDeck, type DealtQuestion } from "../../engine/deck";
import { isTestMode } from "../../dev";
import { solomonOptions } from "../../data/storage";
import { t } from "../../i18n";
import { confirmDialog, h, svg } from "../../ui/dom";
import { ANSWER_ICONS, ICON_BACK } from "../../ui/icons";
import { sfx } from "../../ui/sfx";
import { playerChip, topAndMe, type PanelPlayer } from "../ark/panels";
import { COLORS, rivalNames } from "../ark/rules";
import { redseaSprite } from "../redsea/runners";
import type { GameContext } from "../types";
import { READ_SECONDS, answerPoints, botAnswer } from "./rules";

/** A row of the scoreboard: place before this question (for the arrows) and points it won. */
export interface BoardEntry extends PanelPlayer {
  score: number;
  gained: number;
  before: number;
}

/** Between questions: the top ones and you (already in order), with what each won now and how the places moved. */
export function scoreboardView(order: BoardEntry[], after: number, total: number, limit: number, hint: boolean, subtitle?: string): HTMLElement {
  return h(
    "div",
    { class: "ark-panel card pop-in" },
    h("h2", null, t.solomonScoreboard),
    h("p", { class: "sol-after" }, subtitle ?? t.solomonQuestionOf(after, total)),
    h(
      "div",
      { class: "panel-rows" },
      topAndMe(order, limit).map(({ p, i }) =>
        h(
          "div",
          { class: `panel-row${p.isMe ? " me" : ""}` },
          h("span", { class: `place place-${i + 1}` }, String(i + 1)),
          playerChip(p),
          h(
            "span",
            { class: "panel-sub" },
            p.gained ? h("span", { class: "sol-gain small" }, `+${p.gained}`) : null,
            after > 1 && i < p.before
              ? h("span", { class: "sol-move up" }, "▲")
              : after > 1 && i > p.before
                ? h("span", { class: "sol-move down" }, "▼")
                : null,
          ),
          h("span", { class: "panel-score" }, String(p.score)),
        ),
      ),
    ),
    hint ? h("p", { class: "panel-hint" }, t.tapToContinue) : null,
  );
}

export interface PodiumEntry {
  name: string;
  isMe: boolean;
  score: number;
  css: string;
  /** Picture of them cheering. */
  cheer: string;
}

/** The best three (of `order`, already in order) on the podium. */
export function podiumView(order: PodiumEntry[], hint: boolean): HTMLElement {
  const step = (p: PodiumEntry | undefined, place: number) =>
    p
      ? h(
          "div",
          { class: `sol-step sol-p${place}${p.isMe ? " me" : ""}` },
          h("img", { src: p.cheer, alt: "" }),
          h("b", { class: "sol-step-name" }, p.isMe ? t.you : p.name),
          h("span", { class: "sol-step-score" }, String(p.score)),
          h("div", { class: "sol-block", style: `--pc:${p.css}` }, String(place)),
        )
      : null;
  return h(
    "div",
    { class: "sol-podium" },
    h("h2", null, t.solomonPodium),
    h("div", { class: "sol-steps" }, step(order[1], 2), step(order[0], 1), step(order[2], 3)),
    hint ? h("p", { class: "panel-hint" }, t.tapToContinue) : null,
  );
}

/** The podium's sounds as the steps rise: third, second, first. */
export function playPodium(clock: Clock, count: number, alive: () => boolean) {
  for (const [i, at] of [
    [2, 0.4],
    [1, 1.3],
    [0, 2.3],
  ]) {
    void clock.wait(at).then(() => alive() && i < count && sfx.reveal(2 - i));
  }
}

export const SOLOMON_IMG = `${import.meta.env.BASE_URL}img/solomon.webp`;

interface Contestant {
  name: string;
  css: string;
  isMe: boolean;
  /** Rivals: 0..1, how well they answer. */
  skill: number;
  /** The Red Sea children: standing for chips, cheering on the podium. */
  sprite: HTMLImageElement;
  cheer: HTMLImageElement;
  score: number;
  right: number;
  streak: number;
  bestStreak: number;
  /** Seconds spent on right answers: breaks a tie in points. */
  time: number;
  /** This question: the answer chosen (null = none yet), when, and the points it won. */
  pick: number | null;
  at: number;
  gained: number;
  /** Place before this question, for the arrows on the scoreboard. */
  before: number;
  /** Needed by the shared panel chips. */
  roundCorrect: number;
}

function contestant(name: string, colorIndex: number, isMe: boolean, skill: number): Contestant {
  const [color, css] = COLORS[colorIndex % COLORS.length];
  return {
    name,
    css,
    isMe,
    skill,
    sprite: redseaSprite(`runner-${color}`),
    cheer: redseaSprite(`runner-cheer-${color}`),
    score: 0,
    right: 0,
    streak: 0,
    bestStreak: 0,
    time: 0,
    pick: null,
    at: 0,
    gained: 0,
    before: 0,
    roundCorrect: 0,
  };
}

/** Most points first; equal points: the quicker one. */
const standings = (people: Contestant[]) => people.slice().sort((a, b) => b.score - a.score || a.time - b.time || Number(b.isMe) - Number(a.isMe));

/**
 * Solomon's Wisdom, the classic quiz show (the maintainer asked for "the typical one", so this
 * game is the exception to the quiz/play phases rule). Everybody gets the same question at the
 * same time; a right answer is worth more the sooner it comes, plus a bonus for answers in a row.
 * After each question: who chose what, then the scoreboard. At the end, the podium.
 */
export function startSolomon(root: HTMLElement, ctx: GameContext): () => void {
  const clock = new Clock();
  const deck = new QuestionDeck(ctx.set);
  const opts = solomonOptions();
  const total = Math.max(1, Math.min(opts.questions || ctx.set.questions.length, ctx.set.questions.length));
  const seconds = opts.seconds;
  const names = rivalNames(ctx.rivals);
  const people = [contestant(t.you, 0, true, 1), ...names.map((n, i) => contestant(n, i + 1, false, 0.3 + Math.random() * 0.5))];
  const me = people[0];
  let answered = 0;
  let alive = true;
  /** Cleans up the question on screen (frame callback, keys) if you quit in the middle of it. */
  let stopQuestion = () => {};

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
  root.append(h("div", { class: "game ark-game solomon-game" }, quitBtn, stage, overlay));

  async function showPanel(panel: HTMLElement, secs: number) {
    overlay.replaceChildren(panel);
    overlay.classList.remove("hidden");
    await clock.waitOrTap(secs, overlay);
    overlay.classList.add("hidden");
  }

  /** The top of the question screen: which question, and the time bar. */
  function header(n: number) {
    const fill = h("div", { class: "quiz-time-fill" });
    const text = h("span", { class: "quiz-time-text" });
    const top = h(
      "div",
      { class: "quiz-top" },
      h("span", { class: "quiz-round" }, t.solomonQuestionOf(n, total)),
      h("div", { class: "quiz-time" }, fill, text),
    );
    return { top, fill, text };
  }

  /** One question for everybody: read it, answer it, see who chose what. */
  async function ask(n: number, q: DealtQuestion) {
    // the question alone for a moment, so everybody can read it
    const head = header(n);
    head.text.textContent = t.solomonGetReady;
    const long = q.text.length > 90 ? " long" : "";
    stage.replaceChildren(
      h("div", { class: "quiz-phase" }, head.top, h("div", { class: "sol-read" }, h("div", { class: `question-card card pop-in${long}` }, q.text))),
    );
    await clock.waitOrTap(READ_SECONDS, stage);
    if (!alive) return;

    standings(people).forEach((p, i) => (p.before = i));
    for (const p of people) {
      p.pick = null;
      p.at = 0;
      p.gained = 0;
    }
    // when every rival answers, and what
    const plan = people
      .filter((p) => !p.isMe)
      .map((p) => {
        const a = botAnswer(p.skill, seconds);
        const wrong = q.options.map((_, i) => i).filter((i) => i !== q.correct);
        return { p, at: a.at, pick: a.right || !wrong.length ? q.correct : wrong[Math.floor(Math.random() * wrong.length)] };
      })
      .sort((a, b) => a.at - b.at);

    const buttons = q.options.map((text, i) =>
      h(
        "button",
        { class: `answer answer-${i}`, onclick: () => chooseFn(i) },
        svg(ANSWER_ICONS[i], "answer-icon"),
        h("span", { class: "answer-text" }, text),
        h("kbd", { class: "sol-key" }, String(i + 1)),
      ),
    );
    const countEl = h("span", { class: "sol-count" });
    const status = h("div", { class: "sol-status" }, countEl);
    stage.replaceChildren(
      h(
        "div",
        { class: "quiz-phase" },
        head.top,
        h(
          "div",
          { class: "question-view" },
          h("div", { class: `question-card card${long}` }, q.text),
          status,
          h("div", { class: `answers count-${q.options.length}` }, buttons),
        ),
      ),
    );

    await new Promise<void>((resolve) => {
      let left = seconds;
      let next = 0;
      let count = 0;
      let lastTick = -1;
      let done = false;
      const counted = () => (countEl.textContent = t.solomonAnswered(count, people.length));
      counted();

      function choose(i: number) {
        if (done || me.pick !== null) return;
        me.pick = i;
        me.at = seconds - left;
        count++;
        counted();
        sfx.tap();
        buttons.forEach((b, j) => {
          b.disabled = true;
          b.classList.add(j === i ? "is-picked" : "is-dim");
        });
        status.replaceChildren(h("span", { class: "sol-locked pop-in" }, t.solomonLocked), countEl);
      }
      chooseFn = choose;
      const onKey = (e: KeyboardEvent) => {
        const i = Number(e.key) - 1;
        if (i >= 0 && i < q.options.length) choose(i);
      };
      window.addEventListener("keydown", onKey);
      if (isTestMode()) void clock.wait(1).then(() => choose(q.correct));

      const off = clock.onFrame((dt) => {
        left = Math.max(0, left - dt);
        head.fill.style.width = `${(left / seconds) * 100}%`;
        head.text.textContent = String(Math.ceil(left));
        head.fill.classList.toggle("hurry", left <= 5);
        const sec = Math.ceil(left);
        if (sec <= 5 && sec > 0 && sec !== lastTick && me.pick === null) {
          lastTick = sec;
          sfx.tick();
        }
        let moved = false;
        while (next < plan.length && plan[next].at <= seconds - left) {
          const e = plan[next++];
          e.p.pick = e.pick;
          e.p.at = e.at;
          count++;
          moved = true;
        }
        if (moved) counted();
        if (left <= 0 || count === people.length) end();
      });
      stopQuestion = () => {
        off();
        window.removeEventListener("keydown", onKey);
      };

      function end() {
        if (done) return;
        done = true;
        stopQuestion();
        stopQuestion = () => {};
        // score everybody
        for (const p of people) {
          if (p.pick === q.correct) {
            p.streak++;
            p.bestStreak = Math.max(p.bestStreak, p.streak);
            p.gained = answerPoints(p.at, seconds, p.streak);
            p.score += p.gained;
            p.right++;
            p.roundCorrect = 1;
            p.time += p.at;
          } else {
            p.streak = 0;
            p.roundCorrect = 0;
          }
        }
        if (me.pick !== null) answered++;
        // who chose what, and how you did
        const votes = q.options.map((_, i) => people.filter((p) => p.pick === i).length);
        buttons.forEach((b, j) => {
          b.disabled = true;
          b.classList.remove("is-dim", "is-picked");
          if (j === q.correct) b.classList.add("is-correct");
          else b.classList.add(j === me.pick ? "is-wrong" : "is-dim");
          b.append(h("span", { class: "sol-votes" }, String(votes[j])));
        });
        const ok = me.pick === q.correct;
        ok ? sfx.correct() : sfx.wrong();
        status.replaceChildren(
          h(
            "div",
            { class: `sol-result pop-in ${ok ? "right" : me.pick === null ? "none" : "wrong"}` },
            h("b", null, ok ? t.solomonRight : me.pick === null ? t.timeUp : t.solomonWrong),
            ok ? h("span", { class: "sol-gain" }, `+${me.gained}`) : null,
            ok && me.streak > 1 ? h("span", { class: "sol-streak" }, t.solomonStreak(me.streak)) : null,
          ),
        );
        resolve();
      }
    });
    if (!alive) return;
    await clock.waitOrTap(3.2, stage);
  }
  /** The answer buttons of the question on screen (kept for the keyboard and tests). */
  let chooseFn = (_i: number) => {};

  /** The end: the best three on the podium, third, then second, then first. */
  async function podium() {
    stage.replaceChildren(
      podiumView(
        standings(people).map((p) => ({ ...p, cheer: p.cheer.src })),
        true,
      ),
    );
    playPodium(clock, people.length, () => alive);
    await clock.waitOrTap(9, stage);
  }

  void (async () => {
    stage.replaceChildren(h("div", { class: "phase-banner pop-in" }, h("h2", null, t.games.solomon.title), h("p", null, t.solomonIntro)));
    await clock.waitOrTap(4, stage);
    for (let n = 1; n <= total && alive; n++) {
      await ask(n, deck.next());
      if (!alive) return;
      if (n < total) await showPanel(scoreboardView(standings(people), n, total, 5, true), 4);
    }
    if (!alive) return;
    await podium();
    if (!alive) return;
    const order = standings(people);
    const rank = order.indexOf(me) + 1;
    ctx.finish({
      score: me.score,
      answered,
      correct: me.right,
      headline: rank === 1 ? t.youWon : t.yourPlace(rank),
      stats: [
        [t.solomonPlace, `${rank}/${people.length}`],
        [t.solomonBestStreak, String(me.bestStreak)],
        [t.solomonAvgTime, me.right ? `${(me.time / me.right).toFixed(1)} s` : "–"],
      ],
      ranking: order.map((p) => ({ name: p.isMe ? t.you : p.name, score: p.score, color: p.css, isMe: p.isMe, img: p.sprite.src })),
    });
  })();

  return () => {
    alive = false;
    stopQuestion();
    clock.stop();
  };
}
