import { BUILTIN_SETS } from "../data/builtinSets";
import { decodeLinkOrCode, shareLink } from "../data/share";
import { deleteSet, loadMySets, newId, saveSet } from "../data/storage";
import type { QuestionSet } from "../data/types";
import { t } from "../i18n/es";
import { confirmDialog, h, modal, svg, toast } from "../ui/dom";
import { ICON_PLUS } from "../ui/icons";
import { topBar } from "./common";
import { go } from "./nav";

const CARD_TONES = ["tone-a", "tone-b", "tone-c", "tone-d", "tone-e"];

function setCard(set: QuestionSet, index: number, refresh: () => void): HTMLElement {
  const actions: HTMLElement[] = [];
  if (set.builtin) {
    actions.push(h("button", { class: "btn small light", onclick: () => duplicate(set) }, t.duplicate));
  } else {
    actions.push(
      h("button", { class: "btn small light", onclick: () => go({ name: "editor", set }) }, t.edit),
      h("button", { class: "btn small light", onclick: () => openShare(set) }, t.share),
      h(
        "button",
        {
          class: "btn small light",
          onclick: async () => {
            if (await confirmDialog(t.confirmDelete(set.title), t.delete, t.cancel)) {
              deleteSet(set.id);
              refresh();
            }
          },
        },
        t.delete,
      ),
    );
  }
  return h(
    "article",
    { class: `set-card card ${CARD_TONES[index % CARD_TONES.length]}` },
    h(
      "button",
      { class: "set-main", onclick: () => go({ name: "pickGame", set }) },
      h("h3", null, set.title),
      set.description ? h("p", null, set.description) : null,
      h("span", { class: "set-count" }, t.questions(set.questions.length)),
    ),
    h(
      "div",
      { class: "set-actions" },
      h("button", { class: "btn small primary", onclick: () => go({ name: "pickGame", set }) }, t.play),
      actions,
    ),
  );
}

function duplicate(set: QuestionSet) {
  const copy: QuestionSet = {
    ...structuredClone(set),
    id: newId(),
    title: t.copyOf(set.title),
    builtin: false,
    updatedAt: Date.now(),
  };
  saveSet(copy);
  go({ name: "editor", set: copy });
}

export function openShare(set: QuestionSet) {
  const link = shareLink(set);
  const field = h("textarea", { class: "input share-field", readonly: true, rows: 3 }, link);
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("h2", null, t.shareTitle),
      h("p", { class: "modal-text" }, t.shareText),
      field,
      h(
        "div",
        { class: "row end" },
        h("button", { class: "btn ghost", onclick: () => close() }, t.close),
        h(
          "button",
          {
            class: "btn primary",
            onclick: async () => {
              try {
                await navigator.clipboard.writeText(link);
              } catch {
                field.select();
                document.execCommand("copy");
              }
              toast(t.copied);
            },
          },
          t.copyLink,
        ),
      ),
    ),
  );
}

function openImport(refresh: () => void) {
  const field = h("textarea", { class: "input", rows: 3, placeholder: t.importPlaceholder });
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("h2", null, t.importTitle),
      h("p", { class: "modal-text" }, t.importText),
      field,
      h(
        "div",
        { class: "row end" },
        h("button", { class: "btn ghost", onclick: () => close() }, t.close),
        h(
          "button",
          {
            class: "btn primary",
            onclick: () => {
              const set = decodeLinkOrCode(field.value);
              if (!set) return toast(t.importError);
              saveSet(set);
              close();
              refresh();
              toast(t.saved);
            },
          },
          t.importButton,
        ),
      ),
    ),
  );
}

export function libraryScreen(): HTMLElement {
  const mine = h("div", { class: "set-grid" });
  const refresh = () => {
    const sets = loadMySets();
    mine.replaceChildren(
      ...(sets.length ? sets.map((s, i) => setCard(s, i + 2, refresh)) : [h("p", { class: "empty" }, t.noMySets)]),
    );
  };
  refresh();
  return h(
    "main",
    { class: "screen library" },
    topBar(t.chooseSet, () => go({ name: "home" })),
    h(
      "section",
      { class: "content" },
      h(
        "div",
        { class: "section-head" },
        h("h2", null, t.mySets),
        h(
          "div",
          { class: "row" },
          h("button", { class: "btn small light", onclick: () => openImport(refresh) }, t.importSet),
          h("button", { class: "btn small secondary", onclick: () => go({ name: "editor" }) }, svg(ICON_PLUS), t.newSet),
        ),
      ),
      mine,
      h("div", { class: "section-head" }, h("h2", null, t.builtinSets)),
      h("div", { class: "set-grid" }, BUILTIN_SETS.map((s, i) => setCard(s, i, refresh))),
    ),
  );
}

/** Shown when the app opens from a share link. */
export function showReceivedSet(set: QuestionSet) {
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("h2", null, t.receivedTitle),
      h("div", { class: "received card tone-c" }, h("h3", null, set.title), h("span", { class: "set-count" }, t.questions(set.questions.length))),
      h(
        "div",
        { class: "row end wrap" },
        h(
          "button",
          {
            class: "btn light",
            onclick: () => {
              saveSet(set);
              close();
              toast(t.saved);
              go({ name: "library" });
            },
          },
          t.saveToMySets,
        ),
        h(
          "button",
          {
            class: "btn primary",
            onclick: () => {
              close();
              go({ name: "pickGame", set });
            },
          },
          t.play,
        ),
      ),
    ),
  );
}
