import { t } from "../../i18n";
import type { RoomState } from "../../net/protocol";
import type { LiveStart } from "../../screens/liveRoom";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { gainedLine, resultCard, startParty, type Party, type PartyScreens } from "./kit";
import { LIKELY_SECONDS } from "./rules";

type Mine = { vote?: string };
const mine = (p: Party) => p.mine<Mine>();

const prompt = (p: Party, s: RoomState) => p.opts.prompts?.[s.pt?.p ?? -1] ?? "";

const screens: PartyScreens = {
  game: "likely",
  title: () => t.games.likely.title,
  intro: () => t.party.likelyIntro,
  busy: ["vote"],
  endLine: (me) => `${t.party.points}: ${me.score}`,
  phase(p, s) {
    if (s.phase === "vote") return p.host ? p.progress(s, t.party.likelyTitle, LIKELY_SECONDS, promptCard(p, s, true)) : vote(p, s);
    if (s.phase === "reveal") return p.host ? hostReveal(p, s) : result(p, s);
  },
};

function promptCard(p: Party, s: RoomState, big = false) {
  return h(
    "div",
    { class: `draw-scene card pop-in pt-q${big ? " big" : ""}` },
    h("span", { class: "draw-scene-label" }, t.party.likelyTitle),
    h("b", { class: "draw-scene-text" }, prompt(p, s)),
  );
}

function vote(p: Party, s: RoomState) {
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  const my = mine(p);
  // everybody playing this question but you
  const others = p.people(s).filter((x) => x.done !== undefined && !x.isMe);
  const status = h("div", { class: "pt-foot" });
  const buttons = others.map(
    (who) =>
      h(
        "button",
        { class: "pt-vote", style: `--pc:${who.css}`, onclick: () => choose(who.id) },
        h("img", { src: who.img, alt: "" }),
        h("span", { class: "pt-vote-name" }, who.name),
      ) as HTMLButtonElement,
  );
  const mark = () => {
    buttons.forEach((b, j) => {
      b.disabled = true;
      b.classList.add(others[j].id === my.vote ? "is-picked" : "is-dim");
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
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.solomonQuestionOf(s.round, s.rounds)), p.timeBar(LIKELY_SECONDS, p.left(s), () => !!my.vote)),
      promptCard(p, s),
      h("div", { class: "pt-votes" }, buttons),
      status,
    ),
  );
  if (my.vote || me.done) mark();
}

function counts(s: RoomState) {
  const votes = new Map<string, number>();
  for (const [, id] of s.pt?.votes ?? []) votes.set(id, (votes.get(id) ?? 0) + 1);
  return [...votes.entries()].sort((a, b) => b[1] - a[1]);
}

function hostReveal(p: Party, s: RoomState) {
  const list = counts(s);
  const max = list[0]?.[1] ?? 0;
  const rows = list.slice(0, 5).map(([id, n], i) =>
    h(
      "div",
      { class: `pt-bar-row${n === max ? " top" : ""}`, style: `--i:${i}` },
      p.chip(p.who(s, id)),
      h("div", { class: "pt-bar" }, h("div", { class: "pt-bar-fill", style: `width:${(n / Math.max(1, max)) * 100}%;--pc:${p.who(s, id)?.css ?? "#888"}` })),
      h("b", { class: "pt-bar-n" }, String(n)),
    ),
  );
  sfx.reveal(1);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "host-quiz pt-host pt-reveal" },
      h("div", { class: "draw-gallery-head" }, h("span", { class: "quiz-round" }, t.solomonQuestionOf(s.round, s.rounds)), p.continueButton()),
      promptCard(p, s, true),
      h("div", { class: "pt-bars card" }, rows.length ? rows : h("p", { class: "muted" }, t.party.likelyNobody)),
    ),
  );
}

function result(p: Party, s: RoomState) {
  const me = p.me(s);
  const votes = s.pt?.votes ?? [];
  const my = votes.find(([v]) => v === p.meId)?.[1];
  const list = counts(s);
  const max = list[0]?.[1] ?? 0;
  const top = list.filter(([, n]) => n === max).map(([id]) => p.who(s, id)?.name ?? "?");
  const onMe = votes.filter(([, id]) => id === p.meId).length;
  const matched = !!my && list.some(([id, n]) => id === my && n === max);
  matched ? sfx.correct() : sfx.tap();
  p.stage.replaceChildren(
    resultCard(
      my ? matched : null,
      top.length ? t.party.likelyMost(top.join(", ")) : t.party.likelyNobody,
      my ? (matched ? t.party.likelyYouMatched : t.party.likelyYouDidnt) : null,
      t.party.likelyOnYou(onMe),
      gainedLine(me),
    ),
  );
}

export const startLikelyLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
