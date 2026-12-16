import type { QuestionSet } from "../data/types";
import type { GameDef } from "../games/types";
import { t } from "../i18n";
import { createRoom, lastName, rememberName, saveSession } from "../net/rooms";
import { h } from "../ui/dom";
import { sfx } from "../ui/sfx";
import { topBar } from "./common";
import { go } from "./nav";

/** Code + name form to enter somebody else's room. */
export function joinScreen(code = "", error = ""): HTMLElement {
  const codeInput = h("input", {
    class: "input join-code",
    inputmode: "numeric",
    autocomplete: "off",
    maxlength: 7,
    placeholder: t.roomCodePlaceholder,
    value: code ? `${code.slice(0, 3)} ${code.slice(3)}` : "",
  });
  const nameInput = h("input", { class: "input", maxlength: 16, autocomplete: "nickname", placeholder: t.yourNamePlaceholder, value: lastName() });
  const errorEl = h("p", { class: "form-error" }, error);

  // Keep the code as "123 456" while typing.
  codeInput.addEventListener("input", () => {
    const digits = codeInput.value.replace(/\D/g, "").slice(0, 6);
    codeInput.value = digits.length > 3 ? `${digits.slice(0, 3)} ${digits.slice(3)}` : digits;
  });

  const submit = (e: Event) => {
    e.preventDefault();
    const digits = codeInput.value.replace(/\D/g, "");
    const name = nameInput.value.replace(/\s+/g, " ").trim();
    if (digits.length !== 6) {
      errorEl.textContent = t.errCode;
      return codeInput.focus();
    }
    if (!name) {
      errorEl.textContent = t.errName;
      return nameInput.focus();
    }
    sfx.tap();
    rememberName(name);
    const session = { role: "player" as const, code: digits, name };
    saveSession(session);
    go({ name: "live", session });
  };

  const form = h(
    "form",
    { class: "card join-card pop-in", onsubmit: submit },
    h("label", { class: "field" }, h("span", null, t.roomCode), codeInput),
    h("label", { class: "field" }, h("span", null, t.yourName), nameInput),
    errorEl,
    h("button", { class: "btn primary big", type: "submit" }, t.enterRoom),
  );
  queueMicrotask(() => (code ? nameInput : codeInput).focus());

  return h(
    "main",
    { class: "screen join" },
    topBar(t.joinTitle, () => go({ name: "home" })),
    h("section", { class: "content narrow" }, form),
  );
}

/** Creates a room for a set, then opens the host screen. */
export function hostCreateScreen(set: QuestionSet, game: GameDef): HTMLElement {
  const body = h("div", { class: "card join-card pop-in" }, h("p", { class: "muted" }, t.creatingRoom));
  const attempt = async () => {
    body.replaceChildren(h("p", { class: "muted" }, t.creatingRoom));
    try {
      const { code, hostKey } = await createRoom(set, game.live ?? "ark", game.liveOptions?.() ?? {});
      const session = { role: "host" as const, code, hostKey };
      saveSession(session);
      go({ name: "live", session });
    } catch {
      body.replaceChildren(h("p", { class: "form-error" }, t.errCreateRoom), h("button", { class: "btn primary", onclick: attempt }, t.retry));
    }
  };
  void attempt();
  return h(
    "main",
    { class: "screen join" },
    topBar(t.hostRoom, () => go(game.party ? { name: "party", game } : { name: "pickGame", set })),
    h("section", { class: "content narrow" }, body),
  );
}
