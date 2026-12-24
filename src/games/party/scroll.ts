import { t } from "../../i18n";
import type { RoomState, ScrollTeam } from "../../net/protocol";
import type { LiveStart } from "../../screens/liveRoom";
import { h } from "../../ui/dom";
import { sfx } from "../../ui/sfx";
import { gainedLine, resultCard, startParty, type Party, type PartyScreens } from "./kit";
import { SCROLL_DEFAULT_SECONDS, SCROLL_PIECES, SCROLL_TRIBES } from "./rules";

const screens: PartyScreens = {
  game: "scroll",
  title: () => t.games.scroll.title,
  intro: (first) => (first ? t.party.scrollIntro : t.party.scrollNextRound),
  busy: ["build"],
  endLine: (me) => `${t.party.points}: ${me.score}`,
  phase(p, s) {
    if (s.phase === "build") return p.host ? hostBuild(p, s) : phoneBuild(p, s);
    if (s.phase === "reveal") return p.host ? hostReveal(p, s) : result(p, s);
  },
  // the pieces arrived after the phase did
  secret(p, s) {
    if (s.phase === "build" && !p.host) phoneBuild(p, s);
  },
};

const tribe = (team: ScrollTeam) => SCROLL_TRIBES[team.t] ?? SCROLL_TRIBES[0];
const tribeName = (team: ScrollTeam) => t.party.scrollTribe(t.party.scrollTribes[team.t] ?? "");

function teamHead(team: ScrollTeam) {
  const [emoji, color] = tribe(team);
  return h(
    "div",
    { class: "sc-team-head", style: `--tc:${color}` },
    h("span", { class: "sc-emoji" }, emoji),
    h("span", { class: "sc-team-names" }, h("b", null, tribeName(team)), h("span", { class: "sc-story" }, `${team.title} · ${team.ref}`)),
  );
}

/** How the team is doing, in one line. */
function status(team: ScrollTeam, many: boolean) {
  if (team.d) return h("div", { class: "sc-status done" }, `✓ ${t.party.scrollDoneIn(team.d)}${many && team.pl ? ` · ${t.party.scrollPlace(team.pl)}` : ""}`);
  if (team.ok >= 0) return h("div", { class: "sc-status wrong" }, t.party.scrollInPlace(team.ok, SCROLL_PIECES));
  if (!team.sl.includes(null)) return h("div", { class: "sc-status full" }, t.party.scrollFull);
  return h("div", { class: "sc-status" }, `${team.sl.filter(Boolean).length} / ${SCROLL_PIECES}`);
}

// ---- Big screen

function hostBuild(p: Party, s: RoomState) {
  const seconds = s.pt?.seconds ?? SCROLL_DEFAULT_SECONDS;
  const grid = h("div", { class: "sc-grid" });
  const draw = (x: RoomState) => {
    const teams = x.pt?.sc ?? [];
    grid.className = `sc-grid n${teams.length}`;
    grid.replaceChildren(
      ...teams.map((team) =>
        h(
          "div",
          { class: `sc-card card${team.d ? " done" : ""}`, style: `--tc:${tribe(team)[1]}` },
          teamHead(team),
          h(
            "div",
            { class: "sc-members" },
            team.m.map((id) => {
              const who = p.who(x, id);
              return who ? h("img", { class: "sc-face", src: who.img, alt: who.name, title: who.name }) : null;
            }),
          ),
          h(
            "ol",
            { class: "sc-slots" },
            team.sl.map((slot, i) => h("li", { class: `sc-slot${slot ? " full" : ""}` }, h("span", { class: "sc-n" }, String(i + 1)), h("span", { class: "sc-text" }, slot ? slot[1] : ""))),
          ),
          status(team, teams.length > 1),
        ),
      ),
    );
  };
  // a sound when a team checks: wrong, or done
  const seen = new Map<number, string>();
  const hear = (x: RoomState) => {
    for (const [i, team] of (x.pt?.sc ?? []).entries()) {
      const key = `${team.c}:${team.d}`;
      const before = seen.get(i);
      if (before !== undefined && before !== key) team.d ? sfx.correct() : sfx.wrong();
      seen.set(i, key);
    }
  };
  hear(s);
  draw(s);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "sc-host" },
      h("div", { class: "draw-top" }, h("span", { class: "quiz-round" }, t.roundOf(s.round, s.rounds)), p.timeBar(seconds, p.left(s))),
      grid,
    ),
  );
  p.onRefresh((x) => {
    hear(x);
    draw(x);
  });
}

function hostReveal(p: Party, s: RoomState) {
  const teams = (s.pt?.sc ?? []).slice().sort((a, b) => (b.pts ?? 0) - (a.pts ?? 0));
  sfx.reveal(2);
  p.stage.replaceChildren(
    h(
      "div",
      { class: "sc-host" },
      h("div", { class: "draw-gallery-head" }, h("h2", { class: "host-title" }, t.party.scrollRightOrder), p.continueButton()),
      h(
        "div",
        { class: `sc-grid n${teams.length}` },
        teams.map((team) =>
          h(
            "div",
            { class: `sc-card card pop-in${team.d ? " done" : ""}`, style: `--tc:${tribe(team)[1]}` },
            teamHead(team),
            h(
              "ol",
              { class: "sc-slots" },
              (team.ans ?? []).map((text, i) => {
                const right = !!team.d || team.sl[i]?.[1] === text;
                return h("li", { class: `sc-slot full ${right ? "right" : "wrong"}` }, h("span", { class: "sc-n" }, right ? "✓" : "✗"), h("span", { class: "sc-text" }, text));
              }),
            ),
            h(
              "div",
              { class: "sc-score" },
              h("span", null, team.d ? t.party.scrollDoneIn(team.d) : t.party.scrollNotDone),
              team.c ? h("span", { class: "muted" }, t.party.scrollChecks(team.c)) : null,
              h("b", { class: "sol-gain" }, `+${team.pts ?? 0}`),
            ),
          ),
        ),
      ),
    ),
  );
}

// ---- Phones

type Mine = { sel: number; view?: { el: HTMLElement; draw(s: RoomState): void } };

function phoneBuild(p: Party, s: RoomState) {
  const my = p.mine<Mine>();
  if (my.sel === undefined) my.sel = -1;
  const team = (s.pt?.sc ?? []).find((x) => p.meId && x.m.includes(p.meId));
  if (!team || !p.secret || p.secret.n !== s.round) return p.wait(t.party.waitRound);
  if (!my.view || !my.view.el.isConnected) {
    my.view = phoneView(p, s);
    p.stage.replaceChildren(my.view.el);
  }
  my.view.draw(s);
  p.onRefresh((x) => my.view?.draw(x));
}

function phoneView(p: Party, s: RoomState) {
  const my = p.mine<Mine>();
  const head = h("div", { class: "sc-phone-head" });
  const body = h("div", { class: "sc-phone-body" });
  let last: RoomState = s;
  let heard = "";
  let unlock: ReturnType<typeof setTimeout> | undefined;
  p.onStop(() => clearTimeout(unlock));
  const send = (k: number, slot: number) => {
    p.conn.send({ t: "place", n: last.round, k, s: slot });
    my.sel = -1;
    sfx.pop();
  };
  const draw = (x: RoomState) => {
    last = x;
    const team = (x.pt?.sc ?? []).find((y) => p.meId && y.m.includes(p.meId));
    if (!team) return;
    const own = p.secret?.own ?? [];
    const tx = p.secret?.tx ?? [];
    const placed = new Map<number, number>();
    team.sl.forEach((slot, i) => slot && placed.set(slot[0], i));
    const hand = own.map((k, i) => [k, tx[i] ?? "?"] as const).filter(([k]) => !placed.has(k));
    if (my.sel >= 0 && !placed.has(my.sel) && !hand.some(([k]) => k === my.sel)) my.sel = -1;
    // sounds for this team's checks
    const key = `${team.c}:${team.d}`;
    if (heard && heard !== key) team.d ? sfx.correct() : sfx.wrong();
    heard = key;
    head.replaceChildren(teamHead(team));
    if (team.d) {
      body.replaceChildren(h("div", { class: "sc-done pop-in" }, h("b", null, `📜 ${t.party.scrollDoneIn(team.d)}`), h("span", null, t.party.scrollWaiting)));
      return;
    }
    const slots = team.sl.map((slot, i) =>
      h(
        "button",
        {
          class: `sc-slot${slot ? " full" : ""}${slot && slot[0] === my.sel ? " is-picked" : ""}${my.sel >= 0 && !(slot && slot[0] === my.sel) ? " target" : ""}`,
          onclick: () => {
            if (my.sel >= 0 && !(slot && slot[0] === my.sel)) return send(my.sel, i);
            my.sel = slot && slot[0] !== my.sel ? slot[0] : -1;
            sfx.tap();
            draw(last);
          },
        },
        h("span", { class: "sc-n" }, String(i + 1)),
        h("span", { class: "sc-text" }, slot ? slot[1] : ""),
      ),
    );
    const moving = my.sel >= 0 && placed.has(my.sel);
    const locked = team.lk > 0;
    clearTimeout(unlock);
    if (locked) unlock = setTimeout(() => draw({ ...last, pt: { ...last.pt, sc: (last.pt?.sc ?? []).map((y) => (y === team ? { ...y, lk: 0 } : y)) } }), team.lk);
    const full = !team.sl.includes(null);
    body.replaceChildren(...[
      h("ol", { class: "sc-slots sc-tap" }, slots),
      moving
        ? h("div", { class: "sc-move" }, h("span", null, t.party.scrollMoveHint), h("button", { class: "btn small light", onclick: () => send(my.sel, -1) }, t.party.scrollTakeOut))
        : null,
      team.ok >= 0 ? h("div", { class: "sc-status wrong pop-in" }, t.party.scrollInPlace(team.ok, SCROLL_PIECES)) : null,
      full
        ? h(
            "button",
            {
              class: "btn primary big sc-check",
              disabled: locked,
              onclick: (e: Event) => {
                (e.currentTarget as HTMLButtonElement).disabled = true;
                p.conn.send({ t: "check", n: last.round });
                sfx.tap();
              },
            },
            `📜 ${t.party.scrollCheck}`,
          )
        : null,
      h(
        "div",
        { class: "sc-hand" },
        h("b", { class: "sc-hand-title" }, t.party.scrollYours),
        hand.length
          ? h("p", { class: "muted sc-hint" }, t.party.scrollHint)
          : h("p", { class: "muted sc-hint" }, t.party.scrollAllIn),
        hand.map(([k, text]) =>
          h(
            "button",
            {
              class: `sc-piece${k === my.sel ? " is-picked" : ""}`,
              onclick: () => {
                my.sel = my.sel === k ? -1 : k;
                sfx.tap();
                draw(last);
              },
            },
            text,
          ),
        ),
      ),
    ].filter((e) => !!e) as HTMLElement[]);
  };
  return {
    el: h("div", { class: "draw-phase pt-phase sc-phone" }, head, p.timeBar(s.pt?.seconds ?? SCROLL_DEFAULT_SECONDS, p.left(s)), body),
    draw,
  };
}

function result(p: Party, s: RoomState) {
  const me = p.me(s);
  const team = (s.pt?.sc ?? []).find((x) => p.meId && x.m.includes(p.meId));
  if (!team) return p.wait(t.party.waitRound);
  team.d ? sfx.correct() : sfx.wrong();
  p.stage.replaceChildren(
    resultCard(
      !!team.d,
      team.d ? t.party.scrollDoneIn(team.d) : t.party.scrollNotDone,
      `${tribe(team)[0]} ${tribeName(team)}${team.pl && (s.pt?.sc?.length ?? 0) > 1 ? ` · ${t.party.scrollPlace(team.pl)}` : ""}`,
      team.c ? t.party.scrollChecks(team.c) : null,
      gainedLine(me),
    ),
  );
}

export const startScrollLive: LiveStart = (root, session, conn, leave) => startParty(root, session, conn, leave, screens);
