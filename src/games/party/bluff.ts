import { t } from "../../i18n";
import type { RoomState, ServerMsg } from "../../net/protocol";
import type { LiveStart } from "../../screens/liveRoom";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { gainedLine, resultCard, startParty, type Party, type PartyScreens } from "./kit";
import { PICK_SECONDS, TALE_MAX } from "./rules";

type Mine = { tale?: string; pick?: number; nope?: boolean };
const mine = (p: Party) => p.mine<Mine>();

const screens: PartyScreens = {
  game: "bluff",
  title: () => t.games.bluff.title,
  intro: (first) => (first ? t.party.bluffIntro : t.party.bluffNextRound),
  busy: ["write", "vote"],
  endLine: (me) => `${t.party.points}: ${me.score}`,
  phase(p, s) {
    if (s.phase === "write") return p.host ? p.progress(s, t.party.bluffWriting, s.pt?.seconds ?? 45, question(s, true)) : write(p, s);
    if (s.phase === "vote") return p.host ? hostOptions(p, s) : pick(p, s);
    if (s.phase === "reveal") return p.host ? hostReveal(p, s) : result(p, s);
  },
  secret(p, s) {
    if (s.phase === "vote" && !p.host) pick(p, s);
  },
  message(p, msg: ServerMsg, s) {
    if (msg.t !== "nope" || !s || s.round !== msg.n || s.phase !== "write") return;
    const my = mine(p);
    my.tale = undefined;
    my.nope = true;
    sfx.wrong();
    write(p, s);
  },
};

/** The beginning of the fact, with "…" where the ending goes. */
function question(s: RoomState, big = false) {
  const [start, ref] = s.pt?.q ?? ["", ""];
  return h(
    "div",
    { class: `draw-scene card pop-in pt-q${big ? " big" : ""}` },
    h("b", { class: "draw-scene-text" }, `${start.replace(/[\s.…]+$/, "")}…`),
    ref ? h("span", { class: "draw-scene-ref" }, ref) : null,
  );
}

function write(p: Party, s: RoomState) {
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  const my = mine(p);
  const foot = h("div", { class: "pt-foot" });
  const lock = () => foot.replaceChildren(h("p", { class: "pt-mine" }, `“${my.tale ?? ""}”`), p.sentLine(s));
  const form = p.textForm(t.party.bluffPlaceholder, TALE_MAX, (text) => {
    my.tale = text;
    my.nope = false;
    p.conn.send({ t: "txt", n: s.round, text });
    sfx.tap();
    lock();
  });
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)), p.timeBar(s.pt?.seconds ?? 45, p.left(s), () => !!my.tale)),
      question(s),
      h("p", { class: "pt-hint" }, t.party.bluffWriteHint),
      my.nope ? h("p", { class: "pt-nope pop-in" }, t.party.bluffNope) : null,
      foot,
    ),
  );
  if (my.tale || me.done) lock();
  else {
    foot.replaceChildren(form.el);
    form.input.focus();
  }
}

function pick(p: Party, s: RoomState) {
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  const my = mine(p);
  const own = new Set(p.secret?.n === s.round ? (p.secret.own ?? []) : []);
  const opts = s.pt?.opts ?? [];
  // your own answers and the ones the host hid are not there
  const shown = opts.map((text, i) => ({ text, i })).filter(({ text, i }) => text && !own.has(i));
  const status = h("div", { class: "pt-foot" });
  const buttons = p.answers(
    shown.map((o) => o.text),
    (j) => {
      if (my.pick !== undefined) return;
      my.pick = shown[j].i;
      p.conn.send({ t: "pick", n: s.round, a: shown[j].i });
      sfx.tap();
      lock();
    },
  );
  const lock = () => {
    p.markAnswers(
      buttons,
      shown.findIndex((o) => o.i === my.pick),
    );
    status.replaceChildren(p.sentLine(s, t.solomonLocked));
  };
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.party.bluffPickTitle), p.timeBar(PICK_SECONDS, p.left(s), () => my.pick !== undefined)),
      question(s),
      status,
      h("div", { class: "pt-list" }, buttons),
    ),
  );
  if (my.pick !== undefined || me.done) lock();
  // the host hid the one you chose: choose again
  p.onRefresh((x) => {
    const hidden = new Set(x.pt?.hidden ?? []);
    const again = my.pick !== undefined && hidden.has(String(my.pick));
    const changed = shown.some((o) => hidden.has(String(o.i)));
    if (again) my.pick = undefined;
    if (again || changed) pick(p, x);
    else status.lastElementChild?.lastElementChild?.replaceWith(p.count(x));
  });
}

function hostOptions(p: Party, s: RoomState) {
  const render = (x: RoomState) => {
    const hidden = p.hidden(x);
    return h(
      "div",
      { class: "pt-options" },
      (x.pt?.opts ?? []).map((text, i) => {
        const off = hidden.has(String(i));
        return h(
          "div",
          { class: `pt-option card${off ? " off" : ""}` },
          h("span", { class: "pt-option-n" }, String.fromCharCode(65 + i)),
          h("b", { class: "pt-option-text" }, off ? t.party.hidden : text),
          p.hideButton(String(i), off),
        );
      }),
    );
  };
  let list = render(s);
  const count = h("p", { class: "draw-count" }, p.count(s));
  p.stage.replaceChildren(
    h(
      "div",
      { class: "host-quiz pt-host" },
      h("h2", { class: "host-title" }, t.party.bluffPickTitle),
      question(s, true),
      p.timeBar(PICK_SECONDS, p.left(s)),
      count,
      list,
      h("p", { class: "draw-void-hint" }, t.party.hideHint),
    ),
  );
  p.onRefresh((x) => {
    const next = render(x);
    list.replaceWith(next);
    list = next;
    count.replaceChildren(p.count(x));
  });
}

function hostReveal(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const picks = pt.picks ?? [];
  const rows = (pt.opts ?? []).map((text, i) => {
    const truth = i === pt.truth;
    const by = picks.filter(([, a]) => a === i).map(([id]) => p.who(s, id));
    const authors = (pt.authors?.[i] ?? []).map((id) => p.who(s, id));
    return h(
      "div",
      { class: `pt-option card${truth ? " truth pop-in" : ""}${text ? "" : " off"}` },
      h("span", { class: "pt-option-n" }, truth ? "✓" : String.fromCharCode(65 + i)),
      h(
        "div",
        { class: "pt-option-body" },
        h("b", { class: "pt-option-text" }, text || t.party.hidden),
        h(
          "div",
          { class: "pt-option-who" },
          truth ? h("span", { class: "pt-true" }, t.party.bluffTruth) : authors.map((a) => p.chip(a, t.party.bluffWrote)),
        ),
        by.length ? h("div", { class: "pt-option-picks" }, h("span", { class: "muted" }, t.party.bluffChosenBy), by.map((a) => p.chip(a))) : null,
      ),
    );
  });
  // the truth last, the most chosen made-up ones first
  const order = rows
    .map((el, i) => ({ el, i, n: picks.filter(([, a]) => a === i).length }))
    .sort((a, b) => (a.i === pt.truth ? 1 : b.i === pt.truth ? -1 : b.n - a.n))
    .map((r) => r.el);
  sfx.reveal(2);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-gallery pt-reveal" },
      h("div", { class: "draw-gallery-head" }, h("h2", { class: "host-title" }, t.party.bluffTruthIs), p.continueButton()),
      question(s, true),
      h("div", { class: "pt-options" }, order),
    ),
  );
}

function result(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const me = p.me(s);
  const my = (pt.picks ?? []).find(([id]) => id === p.meId)?.[1];
  const fooled = (pt.picks ?? []).filter(([, a]) => (pt.authors?.[a] ?? []).includes(p.meId ?? "")).length;
  const wrote = (pt.authors ?? []).some((ids) => ids.includes(p.meId ?? ""));
  if (my === undefined && !wrote && !me?.gained) return p.wait(t.drawLookUp);
  const right = my === pt.truth;
  right ? sfx.correct() : sfx.wrong();
  p.stage.replaceChildren(
    resultCard(
      right,
      right ? t.party.bluffYouFound : my === undefined ? t.timeUp : t.party.bluffYouMissed,
      t.party.bluffTrueWas(pt.opts?.[pt.truth ?? -1] ?? ""),
      wrote ? (fooled ? t.party.bluffYouFooled(fooled) : t.party.bluffNobodyFooled) : null,
      gainedLine(me),
    ),
  );
}

export const startBluffLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
