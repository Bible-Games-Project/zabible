import { t } from "../../i18n";
import type { RoomState } from "../../net/protocol";
import type { LiveStart } from "../../screens/liveRoom";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { resultCard, startParty, type Party, type PartyScreens } from "./kit";
import { EMOJIS, EMOJI_GROUPS, EMOJI_GUESS_SECONDS, MAX_EMOJIS } from "./rules";

type Mine = { story?: number[]; sent?: boolean; group?: number; picks?: Record<number, number> };
const mine = (p: Party) => p.mine<Mine>();

const scene = (p: Party, i: number | undefined) => p.opts.scenes?.[i ?? -1] ?? ["?", ""];

const screens: PartyScreens = {
  game: "emoji",
  title: () => t.games.emoji.title,
  intro: (first) => (first ? t.party.emojiIntro : t.party.emojiNextRound),
  busy: ["compose", "show"],
  endLine: (me) => `${t.drawRightGuesses}: ${me.totalCorrect}`,
  phase(p, s) {
    if (s.phase === "compose") return p.host ? p.progress(s, t.party.emojiTelling, s.pt?.seconds ?? 60) : compose(p, s);
    if (s.phase === "show") return p.host ? hostShow(p, s) : guess(p, s);
    if (s.phase === "reveal") return p.host ? hostShow(p, s) : result(p, s);
  },
};

/** A story in big emojis. */
const storyView = (seq: number[], cls = "") =>
  h(
    "div",
    { class: `pt-story ${cls}` },
    seq.map((i, k) => h("span", { class: "pt-story-emoji", style: `--k:${k}` }, EMOJIS[i] ?? "")),
  );

function compose(p: Party, s: RoomState) {
  const me = p.me(s);
  const sec = p.secret?.n === s.round ? p.secret : null;
  if (!sec || sec.s === undefined) return p.wait(me?.done === undefined && !sec ? t.party.emojiOthers : t.connecting);
  const my = mine(p);
  if (!my.story) my.story = (sec.e ?? []).slice();
  const story = my.story;
  const [text, ref] = scene(p, sec.s);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const send = (done: boolean) => {
    clearTimeout(timer);
    timer = undefined;
    p.conn.send({ t: "emo", n: s.round, e: story, done });
  };
  const strip = h("div", { class: "pt-strip" });
  const foot = h("div", { class: "pt-foot" });
  const del = h(
    "button",
    {
      class: "btn light pt-del",
      onclick: () => {
        story.pop();
        changed();
      },
    },
    t.party.emojiDelete,
  );
  const done = h(
    "button",
    {
      class: "btn primary pt-send",
      onclick: () => {
        if (!story.length || my.sent) return;
        my.sent = true;
        send(true);
        sfx.tap();
        lock();
      },
    },
    t.party.send,
  );
  const changed = () => {
    strip.replaceChildren(
      story.length ? storyView(story) : h("span", { class: "muted" }, t.party.emojiHint),
      h("span", { class: "pt-strip-n" }, `${story.length}/${MAX_EMOJIS}`),
    );
    del.disabled = !story.length;
    done.disabled = !story.length;
    // the room keeps the latest story (if time runs out)
    if (timer === undefined && !my.sent) timer = setTimeout(() => send(false), 1000);
  };
  const tabs = h("div", { class: "pt-tabs" });
  const keys = h("div", { class: "pt-keys" });
  const showGroup = (g: number) => {
    my.group = g;
    tabs.replaceChildren(
      ...EMOJI_GROUPS.map((group, i) =>
        h("button", { class: `pt-tab${i === g ? " on" : ""}`, "aria-label": t.party.emojiGroups[i], onclick: () => showGroup(i) }, group[0]),
      ),
    );
    const start = EMOJI_GROUPS.slice(0, g).reduce((n, x) => n + x.length, 0);
    keys.replaceChildren(
      ...EMOJI_GROUPS[g].map((e, i) =>
        h(
          "button",
          {
            class: "pt-key",
            onclick: () => {
              if (story.length >= MAX_EMOJIS || my.sent) return;
              story.push(start + i);
              sfx.tap();
              changed();
            },
          },
          e,
        ),
      ),
    );
  };
  const pad = h("div", { class: "pt-pad" }, tabs, keys);
  const lock = () => {
    pad.remove();
    foot.replaceChildren(p.sentLine(s));
  };
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase pt-compose" },
      h(
        "div",
        { class: "draw-top" },
        h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)),
        p.timeBar(
          s.pt?.seconds ?? 60,
          p.left(s),
          () => !!my.sent,
          () => !my.sent && send(false),
        ),
      ),
      h(
        "div",
        { class: "draw-scene card pop-in" },
        h("span", { class: "draw-scene-label" }, t.party.emojiYourScene),
        h("b", { class: "draw-scene-text" }, text),
        ref ? h("span", { class: "draw-scene-ref" }, ref) : null,
      ),
      strip,
      foot,
      pad,
    ),
  );
  foot.replaceChildren(h("div", { class: "pt-actions" }, del, done));
  showGroup(my.group ?? 0);
  changed();
  clearTimeout(timer);
  timer = undefined;
  if (my.sent || me?.done) lock();
  p.onStop(() => {
    if (!my.sent && timer !== undefined) send(false);
    clearTimeout(timer);
  });
}

function guess(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const k = pt.k ?? 0;
  const top = h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.party.emojiStoryOf(k + 1, pt.of ?? 1)), p.timeBar(EMOJI_GUESS_SECONDS, p.left(s)));
  if (pt.author === p.meId) {
    p.stage.replaceChildren(h("div", { class: "draw-phase pt-phase" }, top, storyView(pt.seq ?? [], "big"), h("p", { class: "pt-hint" }, t.party.emojiYours)));
    return;
  }
  const me = p.me(s);
  if (me?.done === undefined) return p.wait(t.party.waitRound);
  const my = mine(p);
  const picks = (my.picks ??= {});
  const options = pt.o ?? [];
  const shownAt = p.clock.time;
  const left = p.left(s);
  const status = h("div", { class: "pt-foot" });
  const buttons = p.answers(
    options.map((i) => scene(p, i)[0]),
    (i) => {
      if (picks[k] !== undefined) return;
      picks[k] = i;
      p.conn.send({ t: "pick", n: s.round, a: i, at: Math.round((EMOJI_GUESS_SECONDS - left + (p.clock.time - shownAt)) * 100) / 100 });
      sfx.tap();
      lock();
    },
  );
  const lock = () => {
    p.markAnswers(buttons, picks[k] ?? -1);
    status.replaceChildren(p.sentLine(s, t.solomonLocked));
  };
  top.lastElementChild?.replaceWith(p.timeBar(EMOJI_GUESS_SECONDS, left, () => picks[k] !== undefined));
  p.stage.replaceChildren(
    h(
      "div",
      { class: "draw-phase pt-phase" },
      top,
      storyView(pt.seq ?? [], "big"),
      status,
      h("div", { class: "answers count-4 pt-list" }, buttons),
    ),
  );
  if (picks[k] !== undefined || me.done) lock();
}

/** Host: the story on show, then which scene it was and who got it. */
function hostShow(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const revealed = s.phase === "reveal";
  const author = p.who(s, pt.author ?? "");
  const picks = pt.picks ?? [];
  const options = (pt.o ?? []).map((si, i) => {
    const right = revealed && si === pt.right;
    const by = revealed ? picks.filter(([, x]) => x === si).map(([id]) => p.who(s, id)) : [];
    return h(
      "div",
      { class: `pt-option card${right ? " truth pop-in" : revealed ? " dim" : ""}` },
      h("span", { class: "pt-option-n" }, right ? "✓" : String.fromCharCode(65 + i)),
      h(
        "div",
        { class: "pt-option-body" },
        h("b", { class: "pt-option-text" }, scene(p, si)[0]),
        by.length ? h("div", { class: "pt-option-picks" }, by.map((a) => p.chip(a))) : null,
      ),
    );
  });
  const right = picks.filter(([, x]) => x === pt.right).length;
  if (revealed) sfx.reveal(1);
  p.stage.replaceChildren(
    h(
      "div",
      { class: `host-quiz pt-host${revealed ? " pt-reveal" : ""}` },
      h(
        "div",
        { class: "draw-gallery-head" },
        h("span", { class: "quiz-round" }, t.party.emojiStoryOf((pt.k ?? 0) + 1, pt.of ?? 1)),
        revealed ? p.continueButton() : null,
      ),
      storyView(pt.seq ?? [], "big"),
      h("div", { class: "pt-by" }, p.chip(author, revealed ? undefined : t.party.emojiTold)),
      revealed ? h("p", { class: "draw-count" }, t.party.emojiGotIt(right, picks.length)) : p.timeBar(EMOJI_GUESS_SECONDS, p.left(s)),
      revealed ? null : h("p", { class: "draw-count" }, p.count(s)),
      h("div", { class: "pt-options two" }, options),
    ),
  );
  if (!revealed) {
    const count = p.stage.querySelectorAll(".draw-count")[0];
    p.onRefresh((x) => count?.replaceChildren(p.count(x)));
  }
}

function result(p: Party, s: RoomState) {
  const pt = s.pt ?? {};
  const [text] = scene(p, pt.right);
  if (pt.author === p.meId) {
    const right = (pt.picks ?? []).filter(([, x]) => x === pt.right).length;
    right ? sfx.correct() : sfx.wrong();
    return p.stage.replaceChildren(resultCard(right > 0, t.party.emojiGotIt(right, (pt.picks ?? []).length), storyView(pt.seq ?? []), t.drawItWas(text)));
  }
  const mine = (pt.picks ?? []).find(([id]) => id === p.meId)?.[1];
  const ok = mine === pt.right;
  ok ? sfx.correct() : sfx.wrong();
  p.stage.replaceChildren(
    resultCard(ok, ok ? t.solomonRight : mine === undefined ? t.timeUp : t.solomonWrong, storyView(pt.seq ?? []), t.drawItWas(text)),
  );
}

export const startEmojiLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
