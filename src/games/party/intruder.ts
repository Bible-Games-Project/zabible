import { t } from "../../i18n";
import type { RoomState } from "../../net/protocol";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { gainedLine, resultCard, startParty, type Party, type PartyScreens } from "./kit";
import { CLUE_MAX, CLUE_WORDS, VOTE_SECONDS, WORD_GUESS_SECONDS } from "./rules";
import type { LiveStart } from "../../screens/liveRoom";

/** What this phone sent this round (so a new state keeps it locked). */
type Mine = { clue?: string; vote?: string; guess?: number };
const mine = (p: Party) => p.mine<Mine>();

const word = (p: Party, i: number | undefined) => (i !== undefined && i >= 0 ? (p.opts.words?.[i] ?? "?") : "?");

const screens: PartyScreens = {
  game: "intruder",
  title: () => t.games.intruder.title,
  intro: (first) => (first ? t.party.intruderIntro : t.party.intruderNextRound),
  busy: ["clue", "vote", "guess"],
  endLine: (me) => `${t.party.points}: ${me.score}`,
  phase(p, s) {
    if (s.phase === "clue") return p.host ? p.progress(s, t.party.intruderWriting, s.pt?.seconds ?? 45) : clue(p, s);
    if (s.phase === "vote") return p.host ? hostClues(p, s) : vote(p, s);
    if (s.phase === "guess") return p.host || p.secret?.w !== -1 ? guessWait(p, s) : guess(p, s);
    if (s.phase === "reveal") return p.host ? hostReveal(p, s) : result(p, s);
  },
};

/** Your role: the character, or that you are the intruder. */
function roleCard(p: Party, small = false) {
  const w = p.secret?.w;
  const intruder = w === -1;
  return h(
    "div",
    { class: `draw-scene card pop-in pt-role${intruder ? " intruder" : ""}${small ? " small" : ""}` },
    intruder ? h("span", { class: "pt-role-emoji" }, "🕵️") : null,
    h("span", { class: "draw-scene-label" }, intruder ? t.party.intruderYouAre : t.party.intruderCharacter),
    intruder ? null : h("b", { class: "draw-scene-text" }, word(p, w)),
    small ? null : h("span", { class: "draw-rule small" }, intruder ? t.party.intruderYouAreHint : t.party.intruderClueHint),
  );
}

function clue(p: Party, s: RoomState) {
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  if (!p.secret) return p.wait(t.connecting);
  const my = mine(p);
  const foot = h("div", { class: "pt-foot" });
  const lock = () => foot.replaceChildren(h("p", { class: "pt-mine" }, `“${my.clue ?? ""}”`), p.sentLine(s));
  const role = roleCard(p);
  const form = p.textForm(
    t.party.intruderCluePlaceholder,
    CLUE_MAX,
    (text) => {
      my.clue = text;
      p.conn.send({ t: "txt", n: s.round, text });
      sfx.tap();
      lock();
    },
    {
      words: CLUE_WORDS,
      // a third word: the rule lights up
      tooMany: () => {
        const rule = role.querySelector(".draw-rule");
        rule?.classList.remove("warn");
        void (rule as HTMLElement | null)?.offsetWidth;
        rule?.classList.add("warn");
      },
    },
  );
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)), p.timeBar(s.pt?.seconds ?? 45, p.left(s), () => !!my.clue)),
      role,
      foot,
    ),
  );
  if (my.clue || me.done) lock();
  else {
    foot.replaceChildren(form.el);
    form.input.focus();
  }
}

/** A clue in quotes (not "—" or "(no clue)"). */
const quoted = (clue: string) => (clue === "—" || clue === t.party.intruderNoClue ? clue : `“${clue}”`);

/** The clues, by player (hidden ones as "—"). */
function clueOf(s: RoomState, id: string) {
  const hidden = new Set(s.pt?.hidden ?? []);
  const text = s.pt?.clues?.find(([pid]) => pid === id)?.[1] ?? "";
  return hidden.has(id) ? "—" : text || t.party.intruderNoClue;
}

function vote(p: Party, s: RoomState) {
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  const my = mine(p);
  const others = (s.pt?.clues ?? []).map(([id]) => id).filter((id) => id !== p.meId);
  const status = h("div", { class: "pt-foot" });
  const buttons = others.map((id) => {
    const who = p.who(s, id);
    return h(
      "button",
      {
        class: "pt-vote",
        style: `--pc:${who?.css ?? "#888"}`,
        onclick: () => choose(id),
      },
      h("span", { class: "pt-vote-who" }, who ? h("img", { src: who.img, alt: "" }) : null, h("span", { class: "pt-vote-name" }, who?.name ?? "?")),
      h("span", { class: "pt-vote-clue" }, quoted(clueOf(s, id))),
    ) as HTMLButtonElement;
  });
  const mark = () => {
    buttons.forEach((b, j) => {
      b.disabled = true;
      b.classList.add(others[j] === my.vote ? "is-picked" : "is-dim");
    });
    status.replaceChildren(p.sentLine(s, t.solomonLocked));
  };
  const choose = (id: string) => {
    if (my.vote) return;
    my.vote = id;
    p.conn.send({ t: "vote", n: s.round, id });
    sfx.tap();
    mark();
  };
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.party.intruderVoteTitle), p.timeBar(VOTE_SECONDS, p.left(s), () => !!my.vote)),
      roleCard(p, true),
      h("p", { class: "pt-hint" }, t.party.intruderVoteHint),
      h("div", { class: "pt-votes clues" }, buttons),
      status,
    ),
  );
  if (my.vote || me.done) mark();
  // the host hid a clue: show it hidden
  p.onRefresh((x) => {
    buttons.forEach((b, j) => (b.querySelector(".pt-vote-clue")!.textContent = quoted(clueOf(x, others[j]))));
    if (my.vote || x.players.find((q) => q.id === p.meId)?.done) status.lastElementChild?.lastElementChild?.replaceWith(p.count(x));
  });
}

/** Host: every clue, to read aloud and talk about (and hide a bad one). */
function hostClues(p: Party, s: RoomState) {
  const render = (x: RoomState) => {
    const hidden = p.hidden(x);
    const cards = (x.pt?.clues ?? []).map(([id, text]) => {
      const who = p.who(x, id);
      const off = hidden.has(id);
      return h(
        "div",
        { class: `pt-clue card${off ? " off" : ""}${who?.done ? " done" : ""}`, style: `--pc:${who?.css ?? "#888"}` },
        p.chip(who),
        h("b", { class: "pt-clue-text" }, off ? t.party.hidden : text ? `“${text}”` : t.party.intruderNoClue),
        text ? p.hideButton(id, off) : null,
      );
    });
    return h("div", { class: "pt-clues" }, cards);
  };
  let grid = render(s);
  const count = h("p", { class: "draw-count" }, p.count(s));
  p.stage.replaceChildren(
    h(
      "div",
      { class: "host-quiz pt-host" },
      h("h2", { class: "host-title" }, t.party.intruderVoteTitle),
      h("p", { class: "draw-void-hint" }, t.party.hideHint),
      p.timeBar(VOTE_SECONDS, p.left(s)),
      count,
      grid,
    ),
  );
  p.onRefresh((x) => {
    const next = render(x);
    grid.replaceWith(next);
    grid = next;
    count.replaceChildren(p.count(x));
  });
}

function guessWait(p: Party, s: RoomState) {
  const text = h("p", null, t.party.intruderGuessing);
  p.stage.replaceChildren(
    h("div", { class: "phase-banner pop-in" }, h("span", { class: "pt-role-emoji" }, "🕵️"), text, p.timeBar(WORD_GUESS_SECONDS, p.left(s))),
  );
}

function guess(p: Party, s: RoomState) {
  const options = p.secret?.o ?? [];
  if (!options.length) return guessWait(p, s);
  const my = mine(p);
  const status = h("div", { class: "pt-foot" });
  const buttons = p.answers(
    options.map((w) => word(p, w)),
    (i) => {
      if (my.guess !== undefined) return;
      my.guess = i;
      p.conn.send({ t: "pick", n: s.round, a: i });
      sfx.tap();
      lock();
    },
  );
  const lock = () => {
    p.markAnswers(buttons, my.guess ?? -1);
    status.replaceChildren(h("span", { class: "sol-locked pop-in" }, t.solomonLocked));
  };
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.party.intruderGuessTitle), p.timeBar(WORD_GUESS_SECONDS, p.left(s), () => my.guess !== undefined)),
      h("p", { class: "pt-hint" }, t.party.intruderGuessHint),
      status,
      h("div", { class: "answers count-4" }, buttons),
    ),
  );
  if (my.guess !== undefined) lock();
}

/** How many votes each player got. */
function tally(s: RoomState) {
  const votes = new Map<string, number>();
  for (const [, id] of s.pt?.votes ?? []) votes.set(id, (votes.get(id) ?? 0) + 1);
  return votes;
}

function hostReveal(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const intr = pt.intr ?? [];
  const caught = new Set(pt.caught ?? []);
  const guesses = new Map(pt.wg ?? []);
  const votes = tally(s);
  const rows = (pt.clues ?? [])
    .map(([id]) => id)
    .sort((a, b) => (votes.get(b) ?? 0) - (votes.get(a) ?? 0))
    .map((id) => {
      const who = p.who(s, id);
      const n = votes.get(id) ?? 0;
      return h(
        "div",
        { class: `pt-tally${intr.includes(id) ? " intruder" : ""}` },
        p.chip(who),
        h("span", { class: "pt-tally-clue" }, `“${clueOf(s, id)}”`),
        h("span", { class: "pt-tally-n" }, t.party.votes(n)),
      );
    });
  const cards = intr.map((id) => {
    const g = guesses.get(id);
    const got = g === pt.word;
    return h(
      "div",
      { class: `pt-intruder card pop-in${caught.has(id) ? " caught" : " escaped"}` },
      h("span", { class: "pt-role-emoji" }, "🕵️"),
      p.chip(p.who(s, id)),
      h("b", null, caught.has(id) ? t.party.intruderCaught : t.party.intruderEscaped),
      g === undefined ? null : h("span", { class: got ? "pt-good" : "muted" }, got ? t.party.intruderGuessedWord : t.party.intruderMissedWord(word(p, g))),
    );
  });
  sfx.reveal(2);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-gallery pt-reveal" },
      h("div", { class: "draw-gallery-head" }, h("h2", { class: "host-title" }, t.party.intruderCharacterWas(word(p, pt.word))), p.continueButton()),
      h("div", { class: "pt-intruders" }, cards),
      h("div", { class: "pt-tallies card" }, rows),
    ),
  );
}

function result(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const me = p.me(s);
  if (!(pt.clues ?? []).some(([id]) => id === p.meId)) return p.wait(t.drawLookUp);
  const intr = pt.intr ?? [];
  const caught = new Set(pt.caught ?? []);
  const names = intr.map((id) => p.who(s, id)?.name ?? "?").join(", ");
  const iAm = intr.includes(p.meId ?? "");
  const myVote = (pt.votes ?? []).find(([v]) => v === p.meId)?.[1];
  const good = iAm ? !caught.has(p.meId ?? "") : !!myVote && intr.includes(myVote);
  good ? sfx.correct() : sfx.wrong();
  p.stage.replaceChildren(
    resultCard(
      good,
      iAm ? (good ? t.party.intruderYouEscaped : t.party.intruderYouWereCaught) : good ? t.party.intruderYouCaught : t.party.intruderYouMissed,
      iAm ? null : t.party.intruderWas(names),
      t.party.intruderCharacterWas(word(p, pt.word)),
      gainedLine(me),
    ),
  );
}

export const startIntruderLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
