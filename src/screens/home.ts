import { LANGS, lang, setLang, t } from "../i18n";
import { h, modal } from "../ui/dom";
import { muteButton } from "./common";
import { DEV_TOOLS, isTestMode, setTestMode } from "../dev";
import { go } from "./nav";
import { PARTY_GAMES, QUIZ_COVERS } from "../games/registry";
import type { GameDef } from "../games/types";

const ICON_GLOBE = `<svg viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2.2"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.6 2.6 3.8 5.6 3.8 9s-1.2 6.4-3.8 9c-2.6-2.6-3.8-5.6-3.8-9S9.4 5.6 12 3z"/></g></svg>`;

function openLanguages() {
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("h2", null, t.chooseLanguage),
      h(
        "div",
        { class: "lang-grid" },
        LANGS.map((l) =>
          h(
            "button",
            {
              class: `btn light lang-option${l.code === lang() ? " on" : ""}`,
              lang: l.code,
              onclick: async () => {
                close();
                if (l.code === lang()) return;
                await setLang(l.code);
                go({ name: "home" });
              },
            },
            l.name,
          ),
        ),
      ),
    ),
  );
}

export function homeScreen(): HTMLElement {
  const current = LANGS.find((l) => l.code === lang());
  return h(
    "main",
    { class: "screen home" },
    h(
      "div",
      { class: "home-corner" },
      h(
        "button",
        { class: "btn light lang-btn", "aria-label": t.language, onclick: openLanguages },
        h("span", { class: "icon", innerHTML: ICON_GLOBE }),
        current?.code.toUpperCase(),
      ),
      muteButton(),
    ),
    h(
      "div",
      { class: "home-hero" },
      // The ZaBible mascot (a living Bible) belongs to the whole app; each game has its own art.
      h("img", { src: `${import.meta.env.BASE_URL}img/zabible.svg`, alt: "", class: "home-mascot" }),
      h("h1", { class: "logo" }, t.appName),
      h("p", { class: "home-kicker" }, t.tagline),
      h(
        "p",
        { class: "home-slogan" },
        t.slogan.map((word, i) => h("span", { class: `slogan-${i}` }, word)),
      ),
      h("p", { class: "home-intro" }, t.homeIntro),
    ),
    h("nav", { class: "home-menu" }, h("button", { class: "btn join-btn huge", onclick: () => go({ name: "join" }) }, t.joinRoom)),
    h(
      "section",
      { class: "home-games" },
      h("h2", { class: "home-games-title" }, t.homeGames),
      h("div", { class: "home-game-grid" }, quizCard(), PARTY_GAMES.map(partyCard)),
      h(
        "div",
        { class: "home-links" },
        h("button", { class: "btn light", onclick: () => go({ name: "library", tab: "mine", solo: false }) }, t.tabMine),
        h("button", { class: "btn light", onclick: () => go({ name: "album" }) }, t.album),
      ),
    ),
    DEV_TOOLS ? testToggle() : null,
  );
}

/** The quiz games (The Ark, the Red Sea, Solomon): they play a question set, alone or in a room. */
function quizCard(): HTMLElement {
  const open = (solo: boolean) => go({ name: "library", tab: "mine", solo });
  return h(
    "div",
    { class: "game-card card home-game" },
    h(
      "button",
      { class: "game-cover quiz-covers", style: "background:#7cc8f8", "aria-label": t.quizGames, onclick: () => open(false) },
      QUIZ_COVERS.map((c) => h("img", { src: c.src, alt: "" })),
    ),
    h(
      "div",
      { class: "game-info" },
      h("h3", null, t.quizGames),
      h("p", null, t.quizGamesText),
      h(
        "div",
        { class: "game-actions" },
        h("button", { class: "btn secondary", onclick: () => open(false) }, t.hostRoom),
        h("button", { class: "btn primary", onclick: () => open(true) }, t.playSolo),
      ),
    ),
  );
}

/** A party game: its page has the rules and creates the room. */
function partyCard(game: GameDef): HTMLElement {
  const open = () => go({ name: "party", game });
  return h(
    "div",
    { class: `game-card card home-game${game.ready ? "" : " soon"}` },
    h(
      "button",
      { class: "game-cover", style: `background:${game.color}`, disabled: !game.ready, "aria-label": game.title, onclick: open },
      h("img", { src: game.cover, alt: "" }),
    ),
    h(
      "div",
      { class: "game-info" },
      h("h3", null, game.title),
      h("p", null, game.tagline),
      game.ready
        ? h("div", { class: "game-actions" }, h("button", { class: "btn secondary", onclick: open }, t.hostRoom))
        : h("span", { class: "badge" }, t.comingSoon),
    ),
  );
}

/** Dev-only switch (see src/dev.ts). Not translated: players never see it. */
function testToggle(): HTMLElement {
  const input = h("input", { type: "checkbox", checked: isTestMode() }) as HTMLInputElement;
  input.onchange = () => {
    setTestMode(input.checked);
    label.classList.toggle("on", input.checked);
  };
  const label = h(
    "label",
    { class: `dev-toggle${isTestMode() ? " on" : ""}`, title: "Only on the preview, never in production" },
    input,
    h("span", { class: "dev-switch" }),
    h("span", null, "Test mode: skip questions"),
  );
  return label;
}
