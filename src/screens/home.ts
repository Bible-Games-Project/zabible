import { animalImg } from "../games/ark/animals";
import { LANGS, lang, setLang, t } from "../i18n";
import { h, modal } from "../ui/dom";
import { muteButton } from "./common";
import { DEV_TOOLS, isTestMode, setTestMode } from "../dev";
import { go } from "./nav";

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
  const buddies = ["sheep", "lion", "giraffe", "duck", "elephant"];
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
      h(
        "div",
        { class: "home-buddies" },
        buddies.map((id, i) => h("img", { src: animalImg(id), alt: "", class: `buddy b${i}` })),
      ),
      h("h1", { class: "logo" }, t.appName),
      h("p", { class: "home-tagline" }, t.tagline),
    ),
    h(
      "nav",
      { class: "home-menu" },
      h("button", { class: "btn join-btn huge", onclick: () => go({ name: "join" }) }, t.joinRoom),
      h(
        "div",
        { class: "home-row" },
        h("button", { class: "btn primary big", onclick: () => go({ name: "library", tab: "mine", solo: true }) }, t.playSolo),
        h("button", { class: "btn secondary big", onclick: () => go({ name: "library", tab: "mine", solo: false }) }, t.mySets),
      ),
      h("button", { class: "btn light big", onclick: () => go({ name: "album" }) }, t.album),
    ),
    DEV_TOOLS ? testToggle() : null,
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
