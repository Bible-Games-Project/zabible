import { isMuted, setMuted } from "../data/storage";
import { t } from "../i18n/es";
import { h, svg } from "../ui/dom";
import { ICON_BACK, ICON_SOUND_OFF, ICON_SOUND_ON } from "../ui/icons";
import { sfx } from "../ui/sfx";

export function topBar(title: string, onBack: () => void, ...extra: HTMLElement[]): HTMLElement {
  return h(
    "header",
    { class: "topbar" },
    h("button", { class: "btn icon-btn light", "aria-label": t.back, onclick: onBack }, svg(ICON_BACK)),
    h("h1", { class: "topbar-title" }, title),
    h("div", { class: "topbar-extra" }, extra),
  );
}

export function muteButton(): HTMLElement {
  const btn = h("button", { class: "btn icon-btn light" });
  const render = () => {
    btn.replaceChildren(svg(isMuted() ? ICON_SOUND_OFF : ICON_SOUND_ON));
    btn.setAttribute("aria-label", isMuted() ? t.unmute : t.mute);
  };
  btn.addEventListener("click", () => {
    setMuted(!isMuted());
    render();
    sfx.tap();
  });
  render();
  return btn;
}
