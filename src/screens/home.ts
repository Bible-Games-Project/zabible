import { animalImg } from "../games/ark/animals";
import { t } from "../i18n/es";
import { h } from "../ui/dom";
import { muteButton } from "./common";
import { go } from "./nav";

export function homeScreen(): HTMLElement {
  const buddies = ["sheep", "lion", "giraffe", "duck", "elephant"];
  return h(
    "main",
    { class: "screen home" },
    h("div", { class: "home-corner" }, muteButton()),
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
      h("button", { class: "btn primary big", onclick: () => go({ name: "library" }) }, t.play),
      h("button", { class: "btn join-btn big", onclick: () => go({ name: "join" }) }, t.joinRoom),
      h("button", { class: "btn secondary big", onclick: () => go({ name: "editor" }) }, t.createSet),
      h("button", { class: "btn light big", onclick: () => go({ name: "album" }) }, t.album),
    ),
  );
}
