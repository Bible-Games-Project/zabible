import { builtinSets } from "../data/builtinSets";
import { decodeLinkOrCode, shareLink } from "../data/share";
import { deleteSet, loadMySets, newId, saveSet } from "../data/storage";
import type { QuestionSet } from "../data/types";
import { LANGS, lang, langName, t } from "../i18n";
import {
  ApiFailure,
  type LibraryEntry,
  aiSet,
  countPlay,
  getLibrarySet,
  listLibrary,
  publishSet,
  reportSet,
  unpublishSet,
} from "../net/library";
import { confirmDialog, h, modal, svg, toast } from "../ui/dom";
import { ICON_PLUS } from "../ui/icons";
import { topBar } from "./common";
import { go, type HubTab } from "./nav";

const CARD_TONES = ["tone-a", "tone-b", "tone-c", "tone-d", "tone-e"];

/** "Play solo" opens this same screen; then the game picker only offers solo play. */
let soloMode = false;
export const isSoloMode = () => soloMode;

function errorText(e: unknown): string {
  const reason = e instanceof ApiFailure ? e.reason : "network";
  if (reason === "moderation") return t.errModeration;
  if (reason === "limit") return t.errLimit;
  if (reason === "tomorrow") return t.errTomorrow;
  if (reason === "refused") return t.aiRefused;
  return t.errNetwork;
}

function langSelect(selected: string, withAll = false): HTMLSelectElement {
  const options = [
    ...(withAll ? [h("option", { value: "all" }, t.allLanguages)] : []),
    ...LANGS.map((l) => h("option", { value: l.code }, l.name)),
  ];
  const select = h("select", { class: "input select" }, options) as HTMLSelectElement;
  select.value = selected;
  return select;
}

// ---------- My sets ----------

function mySetCard(set: QuestionSet, index: number, refresh: () => void): HTMLElement {
  const actions: HTMLElement[] = [];
  if (set.builtin) {
    actions.push(h("button", { class: "btn small light", onclick: () => duplicate(set) }, t.duplicate));
  } else {
    actions.push(
      h("button", { class: "btn small light", onclick: () => go({ name: "editor", set }) }, t.edit),
      h("button", { class: "btn small light", onclick: () => openShare(set) }, t.share),
      set.published
        ? h("button", { class: "btn small light", onclick: () => unpublish(set, refresh) }, t.unpublish)
        : h("button", { class: "btn small light", onclick: () => openPublish(set, refresh) }, t.publish),
      h(
        "button",
        {
          class: "btn small light",
          onclick: async () => {
            if (!(await confirmDialog(t.confirmDelete(set.title), t.delete, t.cancel))) return;
            if (set.published) void unpublishSet(set.published.id, set.published.key).catch(() => undefined);
            deleteSet(set.id);
            refresh();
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
      h(
        "div",
        { class: "set-tags" },
        h("span", { class: "set-count" }, t.questions(set.questions.length)),
        set.published ? h("span", { class: "set-count pub" }, t.published) : null,
      ),
    ),
    h("div", { class: "set-actions" }, h("button", { class: "btn small primary", onclick: () => go({ name: "pickGame", set }) }, t.play), actions),
  );
}

function duplicate(set: QuestionSet) {
  const copy: QuestionSet = {
    ...structuredClone(set),
    id: newId(),
    title: t.copyOf(set.title),
    builtin: false,
    lang: lang(),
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

function openPublish(set: QuestionSet, refresh: () => void) {
  const select = langSelect(set.lang ?? lang());
  const button = h("button", { class: "btn primary" }, t.publishButton) as HTMLButtonElement;
  const error = h("p", { class: "form-error" });
  button.onclick = async () => {
    button.disabled = true;
    error.textContent = "";
    try {
      const pub = await publishSet(set, select.value);
      saveSet({ ...set, lang: select.value, published: pub });
      close();
      toast(t.publishedToast);
      refresh();
    } catch (e) {
      error.textContent = errorText(e);
      button.disabled = false;
    }
  };
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("h2", null, t.publishTitle),
      h("p", { class: "modal-text" }, t.publishText),
      h("label", { class: "field" }, h("span", null, t.publishLang), select),
      error,
      h("div", { class: "row end" }, h("button", { class: "btn ghost", onclick: () => close() }, t.cancel), button),
    ),
  );
}

async function unpublish(set: QuestionSet, refresh: () => void) {
  if (!set.published || !(await confirmDialog(t.confirmUnpublish(set.title), t.unpublish, t.cancel))) return;
  try {
    await unpublishSet(set.published.id, set.published.key);
  } catch (e) {
    return toast(errorText(e));
  }
  saveSet({ ...set, published: undefined });
  toast(t.unpublishedToast);
  refresh();
}

/** After editing a published set: send the new version to Discover. */
export async function republish(set: QuestionSet) {
  if (!set.published) return;
  try {
    const pub = await publishSet(set, set.lang ?? lang(), set.published.id, set.published.key);
    if (pub.id !== set.published.id) {
      const latest = loadMySets().find((s) => s.id === set.id);
      if (latest) saveSet({ ...latest, published: pub });
    }
  } catch (e) {
    toast(errorText(e));
  }
}

function mineTab(): HTMLElement {
  const mine = h("div", { class: "set-grid" });
  const refresh = () => {
    const sets = loadMySets();
    mine.replaceChildren(
      ...(sets.length ? sets.map((s, i) => mySetCard(s, i + 2, refresh)) : [h("p", { class: "empty" }, t.noMySets)]),
    );
  };
  refresh();
  return h(
    "div",
    null,
    h(
      "div",
      { class: "section-head" },
      h("h2", null, t.mySets),
      h(
        "div",
        { class: "row" },
        h("button", { class: "btn small light", onclick: () => openImport(refresh) }, t.importSet),
        h("button", { class: "btn small secondary", onclick: () => go({ name: "library", tab: "create", solo: soloMode }) }, svg(ICON_PLUS), t.tabCreate),
      ),
    ),
    mine,
    h("div", { class: "section-head" }, h("h2", null, t.builtinSets)),
    h("div", { class: "set-grid" }, builtinSets().map((s, i) => mySetCard(s, i, refresh))),
  );
}

// ---------- Discover ----------

/** Remembered while the app is open, so coming back keeps the same search. */
const discover = { q: "", sort: "popular" as "popular" | "new", lang: "" };

async function openFromLibrary(entry: LibraryEntry): Promise<QuestionSet | null> {
  try {
    const { set, lang: setLang } = await getLibrarySet(entry.id);
    return { ...set, id: `d-${entry.id}`, lang: setLang, builtin: true };
  } catch (e) {
    toast(errorText(e));
    return null;
  }
}

function discoverCard(entry: LibraryEntry, index: number, showLang: boolean): HTMLElement {
  const busy = (btn: HTMLButtonElement, run: () => Promise<void>) => async () => {
    btn.disabled = true;
    await run();
    btn.disabled = false;
  };
  const play = async () => {
    const set = await openFromLibrary(entry);
    if (!set) return;
    void countPlay(entry.id);
    go({ name: "pickGame", set });
  };
  const playBtn = h("button", { class: "btn small primary" }, t.play) as HTMLButtonElement;
  playBtn.onclick = busy(playBtn, play);
  const saveBtn = h("button", { class: "btn small light" }, t.saveCopy) as HTMLButtonElement;
  saveBtn.onclick = busy(saveBtn, async () => {
    const set = await openFromLibrary(entry);
    if (!set) return;
    saveSet({ ...set, id: newId(), builtin: false });
    toast(t.savedCopy);
  });
  const reportBtn = h("button", { class: "btn small ghost" }, t.report) as HTMLButtonElement;
  reportBtn.onclick = async () => {
    if (!(await confirmDialog(t.confirmReport, t.report, t.cancel))) return;
    try {
      await reportSet(entry.id);
      toast(t.reported);
      reportBtn.disabled = true;
    } catch (e) {
      toast(errorText(e));
    }
  };
  return h(
    "article",
    { class: `set-card card ${CARD_TONES[index % CARD_TONES.length]}` },
    h(
      "button",
      { class: "set-main", onclick: () => playBtn.click() },
      h("h3", null, entry.title),
      entry.description ? h("p", null, entry.description) : null,
      h(
        "div",
        { class: "set-tags" },
        h("span", { class: "set-count" }, t.questions(entry.count)),
        h("span", { class: "set-count" }, t.plays(entry.plays)),
        showLang ? h("span", { class: "set-count" }, langName(entry.lang)) : null,
      ),
    ),
    h("div", { class: "set-actions" }, playBtn, saveBtn, reportBtn),
  );
}

function discoverTab(): HTMLElement {
  if (!discover.lang) discover.lang = lang();
  const grid = h("div", { class: "set-grid" });
  const status = h("p", { class: "empty" });
  const more = h("button", { class: "btn light load-more" }, t.loadMore) as HTMLButtonElement;
  let offset = 0;
  let request = 0;

  async function load(reset: boolean) {
    const mine = ++request;
    if (reset) {
      offset = 0;
      grid.replaceChildren();
    }
    more.hidden = true;
    status.hidden = false;
    status.textContent = t.loading;
    try {
      const list = await listLibrary(discover.lang, discover.q, discover.sort, offset);
      if (mine !== request) return;
      const start = offset;
      grid.append(...list.map((e, i) => discoverCard(e, start + i, discover.lang === "all")));
      offset += list.length;
      status.hidden = offset > 0;
      status.textContent = t.discoverEmpty;
      more.hidden = list.length < 30;
    } catch {
      if (mine !== request) return;
      status.textContent = t.discoverError;
    }
  }

  let timer = 0;
  const search = h("input", {
    class: "input",
    type: "search",
    value: discover.q,
    maxLength: 60,
    placeholder: t.searchPlaceholder,
    oninput: (e: Event) => {
      discover.q = (e.target as HTMLInputElement).value;
      clearTimeout(timer);
      timer = window.setTimeout(() => load(true), 350);
    },
  });
  const sortButtons = (["popular", "new"] as const).map((s) =>
    h(
      "button",
      {
        class: `chip${discover.sort === s ? " on" : ""}`,
        onclick: (e: Event) => {
          discover.sort = s;
          sortButtons.forEach((b) => b.classList.toggle("on", b === e.currentTarget));
          void load(true);
        },
      },
      s === "popular" ? t.sortPopular : t.sortNew,
    ),
  );
  const langs = langSelect(discover.lang, true);
  langs.onchange = () => {
    discover.lang = langs.value;
    void load(true);
  };
  more.onclick = () => load(false);
  void load(true);

  return h(
    "div",
    null,
    h("div", { class: "discover-bar card" }, search, h("div", { class: "row wrap discover-filters" }, h("div", { class: "chips" }, sortButtons), langs)),
    grid,
    status,
    h("div", { class: "row center" }, more),
  );
}

// ---------- Create ----------

/** Kept while the app is open, so going back from the editor keeps what was typed. */
const aiForm = { topic: "", count: 10, lang: "" };

function createTab(): HTMLElement {
  if (!aiForm.lang) aiForm.lang = lang();
  const topic = h("textarea", {
    class: "input",
    rows: 3,
    maxLength: 300,
    placeholder: t.aiTopicPlaceholder,
    oninput: (e: Event) => (aiForm.topic = (e.target as HTMLTextAreaElement).value),
  }) as HTMLTextAreaElement;
  topic.value = aiForm.topic;
  // Any number from 1 to AI_MAX; the chips are shortcuts.
  const AI_MAX = 200;
  const clampCount = (n: number) => Math.max(1, Math.min(AI_MAX, Math.round(n) || 10));
  const countInput = h("input", {
    class: "input count-input",
    type: "number",
    inputMode: "numeric",
    min: 1,
    max: AI_MAX,
    value: aiForm.count,
    oninput: () => {
      const n = Number(countInput.value);
      if (n > AI_MAX) countInput.value = String(AI_MAX);
      if (n) aiForm.count = clampCount(n);
      markChips();
    },
    onchange: () => {
      aiForm.count = clampCount(Number(countInput.value));
      countInput.value = String(aiForm.count);
      markChips();
    },
  }) as HTMLInputElement;
  const quick = [10, 25, 50, 100];
  const counts = quick.map((n) =>
    h(
      "button",
      {
        class: "chip",
        onclick: () => {
          aiForm.count = n;
          countInput.value = String(n);
          markChips();
        },
      },
      String(n),
    ),
  );
  const markChips = () => counts.forEach((b, i) => b.classList.toggle("on", quick[i] === Number(countInput.value)));
  markChips();
  const langs = langSelect(aiForm.lang);
  langs.onchange = () => (aiForm.lang = langs.value);
  const error = h("p", { class: "form-error" });
  const working = h("p", { class: "ai-working", hidden: true }, h("span", { class: "spinner" }), t.aiWorking);
  const generate = h("button", { class: "btn secondary big" }, t.aiGenerate) as HTMLButtonElement;
  generate.onclick = async () => {
    if (!aiForm.topic.trim()) return topic.focus();
    aiForm.count = clampCount(Number(countInput.value));
    countInput.value = String(aiForm.count);
    generate.disabled = true;
    working.hidden = false;
    error.textContent = "";
    try {
      const { set } = await aiSet(aiForm.topic.trim(), aiForm.count, aiForm.lang);
      go({ name: "editor", set: { ...set, id: newId(), lang: aiForm.lang, builtin: false }, fresh: true });
    } catch (e) {
      error.textContent = e instanceof ApiFailure && e.reason === "failed" ? t.aiFailed : errorText(e);
      generate.disabled = false;
      working.hidden = true;
    }
  };

  return h(
    "div",
    { class: "create-grid" },
    h(
      "div",
      { class: "card create-card" },
      h("h2", null, t.createManual),
      h("p", { class: "muted" }, t.createManualText),
      h("button", { class: "btn primary big", onclick: () => go({ name: "editor" }) }, svg(ICON_PLUS), t.createManual),
    ),
    h(
      "div",
      { class: "card create-card ai-card" },
      h("h2", null, "✨ ", t.createAi),
      h("p", { class: "muted" }, t.createAiText),
      h("label", { class: "field" }, h("span", null, t.aiTopic), topic),
      h("div", { class: "field" }, h("span", null, t.aiCount), h("div", { class: "chips count-row" }, countInput, counts), h("small", { class: "muted" }, t.aiCountHint)),
      h("label", { class: "field" }, h("span", null, t.aiLang), langs),
      error,
      working,
      generate,
    ),
  );
}

// ---------- The screen ----------

export function libraryScreen(tab: HubTab = "mine", solo = soloMode): HTMLElement {
  soloMode = solo;
  const tabs: HubTab[] = solo ? ["mine", "discover"] : ["mine", "discover", "create"];
  if (!tabs.includes(tab)) tab = "mine";
  const label = { mine: t.tabMine, discover: t.tabDiscover, create: t.tabCreate };
  const body = tab === "mine" ? mineTab() : tab === "discover" ? discoverTab() : createTab();
  return h(
    "main",
    { class: "screen library" },
    topBar(solo ? t.playSolo : t.mySets, () => go({ name: "home" })),
    h(
      "section",
      { class: "content" },
      solo ? h("p", { class: "hub-hint" }, t.chooseSet) : null,
      h(
        "nav",
        { class: "hub-tabs" },
        tabs.map((id) =>
          h("button", { class: `hub-tab${id === tab ? " on" : ""}`, onclick: () => id !== tab && go({ name: "library", tab: id, solo }) }, label[id]),
        ),
      ),
      body,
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
              go({ name: "library", tab: "mine", solo: false });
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
