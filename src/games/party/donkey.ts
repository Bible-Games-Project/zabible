import { t } from "../../i18n";
import type { RoomState } from "../../net/protocol";
import type { LiveStart } from "../../screens/liveRoom";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { ASK_SECONDS, DONKEY_MAX_QUESTIONS, DONKEY_PEOPLE, LAST_GUESS_SECONDS, MAYBE, YES, donkeyCandidates, donkeyPoints } from "./donkeyData";
import { gainedLine, resultCard, startParty, type Party, type PartyScreens } from "./kit";

const DONKEY = `${import.meta.env.BASE_URL}img/party/donkey-talk.webp`;

const name = (p: Party, i: number | undefined) => (i !== undefined && i >= 0 ? (p.opts.people?.[i] ?? t.party.donkeyPeople[i] ?? "?") : "?");
const question = (p: Party, q: number) => p.opts.asks?.[q] ?? t.party.donkeyQuestions[q] ?? "?";
const answerText = (a: number) => (a === YES ? t.party.donkeyYes : a === MAYBE ? t.party.donkeyMaybe : t.party.donkeyNo);
const answerClass = (a: number) => (a === YES ? "yes" : a === MAYBE ? "maybe" : "no");

/** What this phone did this round: its guess, and the view kept while the turns go by. */
type Mine = { guess?: number; view?: PhoneView; lastSeen?: number };
const mine = (p: Party) => p.mine<Mine>();

const screens: PartyScreens = {
  game: "donkey",
  title: () => t.games.donkey.title,
  intro: (first) => (first ? t.party.donkeyIntro : t.party.donkeyNextRound),
  busy: ["turn", "reply", "guess"],
  endLine: (me) => `${t.party.points}: ${me.score}`,
  phase(p, s) {
    if (s.phase === "turn" || s.phase === "reply" || s.phase === "guess") return p.host ? hostPlay(p, s) : phonePlay(p, s);
    if (s.phase === "reveal") return p.host ? hostReveal(p, s) : result(p, s);
  },
};

/** The asked questions and the donkey's answers, newest first. */
function log(p: Party, s: RoomState, max = 99) {
  const dq = s.pt?.dq ?? [];
  if (!dq.length) return h("p", { class: "dk-log-empty" }, t.party.donkeyNoQuestions);
  return h(
    "ol",
    { class: "dk-log-list" },
    dq
      .map(([q, a], i) => h("li", { class: `dk-log-row${i === dq.length - 1 ? " new" : ""}` }, h("span", { class: "dk-log-q" }, question(p, q)), h("b", { class: `dk-ans ${answerClass(a)}` }, answerText(a))))
      .reverse()
      .slice(0, max),
  );
}

/** The donkey and what it says. */
function donkey(bubble: HTMLElement, big = false) {
  return h("div", { class: `dk-donkey${big ? " big" : ""}` }, h("img", { class: "dk-donkey-img", src: DONKEY, alt: "" }), h("div", { class: "dk-bubble pop-in" }, bubble));
}

/** What the donkey says on the big screen in this phase. */
function speech(p: Party, s: RoomState) {
  const dq = s.pt?.dq ?? [];
  const last = dq[dq.length - 1];
  if (s.phase === "reply" && last)
    return h("div", { class: "dk-say" }, h("span", { class: "dk-say-q" }, question(p, last[0])), h("b", { class: `dk-say-a ${answerClass(last[1])}` }, answerText(last[1])));
  if (s.phase === "guess") return h("div", { class: "dk-say" }, h("b", { class: "dk-say-big" }, t.party.donkeyLast));
  const asker = p.who(s, s.pt?.asker ?? "");
  return h(
    "div",
    { class: "dk-say" },
    h("b", { class: "dk-say-big" }, dq.length ? t.party.donkeyAsking(asker?.name ?? "?") : t.party.donkeyThinking),
    dq.length ? null : h("span", { class: "dk-say-q" }, t.party.donkeyAsking(asker?.name ?? "?")),
    h(
      "div",
      { class: "dk-offer" },
      (s.pt?.offer ?? []).map((q) => h("span", { class: "dk-offer-q" }, question(p, q))),
    ),
  );
}

/** Who has guessed already (the big screen and the phones). */
function guessers(p: Party, s: RoomState) {
  const gs = new Set(s.pt?.gs ?? []);
  const people = p.people(s);
  return h(
    "div",
    { class: "dk-people" },
    people.map((x) =>
      h(
        "span",
        { class: `dk-person${gs.has(x.id) ? " knows" : ""}${x.id === s.pt?.asker ? " asking" : ""}`, style: `--pc:${x.css}` },
        h("img", { src: x.img, alt: "" }),
        h("b", null, x.name),
        gs.has(x.id) ? h("span", { class: "dk-knows" }, `🙋 ${t.party.donkeyKnows}`) : null,
      ),
    ),
  );
}

function header(s: RoomState, extra?: HTMLElement | null) {
  const asked = s.pt?.dq?.length ?? 0;
  const k = Math.min(DONKEY_MAX_QUESTIONS, asked + (s.phase === "turn" ? 1 : 0));
  return h(
    "div",
    { class: "dk-head" },
    h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)),
    h("span", { class: "dk-count" }, t.party.donkeyQuestionOf(Math.max(1, k), DONKEY_MAX_QUESTIONS)),
    h("span", { class: "dk-worth" }, t.party.donkeyWorth(donkeyPoints(asked))),
    extra ?? null,
  );
}

// ---- Big screen

function hostPlay(p: Party, s: RoomState) {
  const draw = (x: RoomState) => {
    const bar = x.phase === "turn" ? p.timeBar(ASK_SECONDS, p.left(x), () => true) : x.phase === "guess" ? p.timeBar(LAST_GUESS_SECONDS, p.left(x)) : null;
    p.stage.replaceChildren(
      h(
        "div",
        { class: "dk-host" },
        header(x),
        bar,
        h("div", { class: "dk-main" }, donkey(speech(p, x), true), h("div", { class: "dk-log card" }, log(p, x, 12))),
        guessers(p, x),
      ),
    );
  };
  draw(s);
  if (s.phase === "reply") {
    const a = (s.pt?.dq ?? []).slice(-1)[0]?.[1];
    a === YES ? sfx.correct() : a === MAYBE ? sfx.boing() : sfx.wrong();
  }
  // somebody guessed: only the people strip changes
  p.onRefresh((x) => p.stage.querySelector(".dk-people")?.replaceWith(guessers(p, x)));
}

function hostReveal(p: Party, s: RoomState) {
  const dg = s.pt?.dg ?? [];
  const word = s.pt?.word ?? -1;
  const rows = dg
    .slice()
    .sort((a, b) => Number(b[1] === word) - Number(a[1] === word) || a[2] - b[2])
    .map(([id, w, at]) => {
      const right = w === word;
      const who = p.who(s, id);
      return h(
        "div",
        { class: `dk-guess-row ${right ? "right" : "wrong"}` },
        p.chip(who),
        h("span", { class: "dk-guess-name" }, `${right ? "✓" : "✗"} ${name(p, w)}`),
        h("span", { class: "dk-guess-at" }, t.party.donkeyAfter(at)),
        h("b", { class: "dk-guess-pts" }, who && who.gained ? (who.gained > 0 ? `+${who.gained}` : t.party.donkeyLost(-who.gained)) : ""),
      );
    });
  sfx.reveal(2);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "dk-host" },
      h("div", { class: "draw-gallery-head" }, h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)), p.continueButton()),
      h(
        "div",
        { class: "dk-main" },
        donkey(h("div", { class: "dk-say" }, h("b", { class: "dk-say-big" }, t.party.donkeyWas(name(p, word)))), true),
        h("div", { class: "dk-log card" }, rows.length ? h("div", { class: "dk-guesses" }, rows) : h("p", { class: "dk-log-empty" }, t.party.donkeyNobody)),
      ),
    ),
  );
}

// ---- Phones

interface PhoneView {
  el: HTMLElement;
  update(s: RoomState): void;
}

function phonePlay(p: Party, s: RoomState) {
  const me = p.me(s);
  if (!me || !s.pt?.gs) return p.wait(t.party.waitRound);
  const my = mine(p);
  if (!my.view || !my.view.el.isConnected) {
    my.view = phoneView(p);
    p.stage.replaceChildren(my.view.el);
  }
  my.view.update(s);
  const a = (s.pt?.dq ?? []).slice(-1)[0]?.[1];
  if (s.phase === "reply" && my.lastSeen !== s.pt?.dq?.length) {
    my.lastSeen = s.pt?.dq?.length;
    a === YES ? sfx.correct() : a === MAYBE ? sfx.boing() : sfx.wrong();
  }
  p.onRefresh((x) => my.view?.update(x));
}

function phoneView(p: Party): PhoneView {
  const my = mine(p);
  const head = h("div", { class: "dk-phone-head" });
  const turn = h("div", { class: "dk-turn" });
  const logBox = h("div", { class: "dk-log card" });
  const foot = h("div", { class: "dk-foot" });
  // the characters to guess from: built once, faded as the answers come
  const sheet = h("div", { class: "dk-sheet hidden" });
  let state: RoomState | null = null;
  let turnKey = "";
  let picked = -1;
  const buttons = DONKEY_PEOPLE.map((_, i) => h("button", { class: "dk-name", onclick: () => choose(i) }, name(p, i)) as HTMLButtonElement);
  const confirm = h("div", { class: "dk-confirm hidden" });
  const grid = h("div", { class: "dk-names" }, buttons);
  sheet.append(
    h(
      "div",
      { class: "dk-sheet-card" },
      h("div", { class: "dk-sheet-top" }, h("b", null, t.party.donkeyWho), h("button", { class: "btn small light", onclick: () => close() }, "✕")),
      h("p", { class: "dk-sheet-hint" }, t.party.donkeyWhoHint),
      grid,
      confirm,
    ),
  );
  const open = () => {
    if (my.guess !== undefined) return;
    picked = -1;
    confirm.classList.add("hidden");
    // characters that still fit go first
    const fits = new Set(donkeyCandidates(state?.pt?.dq ?? []));
    grid.replaceChildren(...[...buttons.filter((_, i) => fits.has(i)), ...buttons.filter((_, i) => !fits.has(i))]);
    fade();
    sheet.classList.remove("hidden");
    grid.scrollTop = 0;
    sfx.tap();
  };
  const close = () => sheet.classList.add("hidden");
  const fade = () => {
    const fits = new Set(donkeyCandidates(state?.pt?.dq ?? []));
    buttons.forEach((b, i) => {
      b.classList.toggle("off", !fits.has(i));
      b.classList.toggle("is-picked", i === picked);
    });
  };
  const choose = (i: number) => {
    picked = i;
    fade();
    sfx.tap();
    confirm.replaceChildren(
      h("b", null, t.party.donkeySure(name(p, i))),
      h(
        "button",
        {
          class: "btn primary",
          onclick: () => {
            if (!state) return;
            my.guess = i;
            p.conn.send({ t: "guess", n: state.round, w: i });
            sfx.correct();
            close();
            drawFoot();
          },
        },
        t.party.donkeyConfirm,
      ),
    );
    confirm.classList.remove("hidden");
  };
  const drawFoot = () => {
    if (!state) return;
    const gs = state.pt?.gs ?? [];
    const guess = my.guess ?? (p.meId && gs.includes(p.meId) ? -2 : undefined);
    if (guess !== undefined)
      foot.replaceChildren(h("div", { class: "dk-mine pop-in" }, h("b", null, guess >= 0 ? t.party.donkeyYourGuess(name(p, guess)) : t.party.sent), h("span", null, t.party.donkeyGuessWait)));
    else foot.replaceChildren(h("button", { class: "btn primary big dk-iknow", onclick: open }, `🙋 ${t.party.donkeyIKnow}`));
  };
  const drawTurn = (s: RoomState) => {
    const dq = s.pt?.dq ?? [];
    const key = `${s.phase}:${dq.length}:${s.pt?.asker}`;
    if (key === turnKey) return;
    turnKey = key;
    const last = dq[dq.length - 1];
    if (s.phase === "reply" && last) {
      turn.replaceChildren(h("div", { class: "dk-say pop-in" }, h("span", { class: "dk-say-q" }, question(p, last[0])), h("b", { class: `dk-say-a ${answerClass(last[1])}` }, answerText(last[1]))));
      return;
    }
    if (s.phase === "guess") {
      turn.replaceChildren(h("div", { class: "dk-say pop-in" }, h("b", { class: "dk-say-big" }, t.party.donkeyLast)), p.timeBar(LAST_GUESS_SECONDS, p.left(s), () => my.guess !== undefined));
      if (my.guess === undefined) open();
      return;
    }
    if (s.pt?.asker === p.meId) {
      let sent = false;
      const qs = (s.pt?.offer ?? []).map(
        (q) =>
          h(
            "button",
            {
              class: "dk-q",
              onclick: () => {
                if (sent) return;
                sent = true;
                p.conn.send({ t: "pick", n: s.round, a: q });
                sfx.tap();
                qs.forEach((b) => {
                  b.disabled = true;
                  b.classList.toggle("is-picked", b.dataset.q === String(q));
                  b.classList.toggle("is-dim", b.dataset.q !== String(q));
                });
              },
            },
            question(p, q),
          ) as HTMLButtonElement,
      );
      (s.pt?.offer ?? []).forEach((q, i) => (qs[i].dataset.q = String(q)));
      turn.replaceChildren(h("b", { class: "dk-turn-title pop-in" }, t.party.donkeyYourTurn), p.timeBar(ASK_SECONDS, p.left(s), () => sent), h("div", { class: "dk-qs" }, qs));
      sfx.join();
      return;
    }
    const asker = p.who(s, s.pt?.asker ?? "");
    turn.replaceChildren(h("div", { class: "dk-say" }, h("span", { class: "dk-say-q" }, t.party.donkeyAsking(asker?.name ?? "?"))));
  };
  return {
    el: h("div", { class: "draw-phase pt-phase dk-phone" }, head, turn, logBox, foot, sheet),
    update(s) {
      state = s;
      const asked = s.pt?.dq?.length ?? 0;
      head.replaceChildren(header(s));
      drawTurn(s);
      logBox.replaceChildren(log(p, s, 6));
      if (!sheet.classList.contains("hidden")) fade();
      void asked;
      drawFoot();
    },
  };
}

function result(p: Party, s: RoomState) {
  const me = p.me(s);
  const word = s.pt?.word ?? -1;
  const mineGuess = s.pt?.dg?.find(([id]) => id === p.meId);
  const right = mineGuess ? mineGuess[1] === word : null;
  right ? sfx.correct() : right === false ? sfx.wrong() : sfx.tap();
  const gained = me?.gained ?? 0;
  p.stage.replaceChildren(
    resultCard(
      right,
      t.party.donkeyWas(name(p, word)),
      mineGuess ? (right ? t.party.donkeyRight : t.party.donkeyWrong) : t.party.donkeyNoGuess,
      mineGuess ? t.party.donkeyYourGuess(name(p, mineGuess[1])) : null,
      gained < 0 ? h("span", { class: "sol-gain dk-lost" }, t.party.donkeyLost(-gained)) : gainedLine(me),
    ),
  );
}

export const startDonkeyLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
