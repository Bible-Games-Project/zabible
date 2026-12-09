import { newId, saveSet } from "../data/storage";
import type { Question, QuestionSet } from "../data/types";
import { t } from "../i18n";
import { confirmDialog, h, svg, toast } from "../ui/dom";
import { ANSWER_ICONS, ICON_CHECK, ICON_DOWN, ICON_PLUS, ICON_TRASH, ICON_UP } from "../ui/icons";
import { republish } from "./library";
import { topBar } from "./common";
import { go } from "./nav";

interface Draft {
  text: string;
  options: string[];
  correct: number;
}

const emptyQuestion = (): Draft => ({ text: "", options: ["", "", "", ""], correct: 0 });

export function editorScreen(existing?: QuestionSet, fresh = false): HTMLElement {
  // `fresh`: a set made by the AI that is not saved yet.
  const isNew = !existing || fresh;
  const id = existing?.id ?? newId();
  let title = existing?.title ?? "";
  let description = existing?.description ?? "";
  const drafts: Draft[] = existing
    ? existing.questions.map((q) => ({
        text: q.text,
        options: [0, 1, 2, 3].map((i) => q.options[i] ?? ""),
        correct: q.correct,
      }))
    : [emptyQuestion()];
  let dirty = fresh;
  const touch = () => (dirty = true);

  const list = h("div", { class: "q-list" });

  function renderList(focusIndex?: number) {
    list.replaceChildren(...drafts.map((d, i) => questionBlock(d, i)));
    if (focusIndex !== undefined) {
      const block = list.children[focusIndex] as HTMLElement | undefined;
      block?.scrollIntoView({ behavior: "smooth", block: "center" });
      block?.querySelector("textarea")?.focus({ preventScroll: true });
    }
  }

  function questionBlock(d: Draft, index: number): HTMLElement {
    const optionRows = d.options.map((opt, i) => {
      const mark = h(
        "button",
        {
          class: `correct-mark${d.correct === i ? " on" : ""}`,
          title: t.markCorrect,
          "aria-label": t.markCorrect,
          onclick: () => {
            d.correct = i;
            touch();
            renderList();
          },
        },
        svg(ICON_CHECK),
      );
      return h(
        "div",
        { class: `opt-row answer-${i}${d.correct === i ? " is-right" : ""}` },
        h("span", { class: "opt-swatch" }, svg(ANSWER_ICONS[i])),
        h("input", {
          class: "input opt-input",
          value: opt,
          maxLength: 120,
          placeholder: t.optionPlaceholder(i + 1),
          oninput: (e: Event) => {
            d.options[i] = (e.target as HTMLInputElement).value;
            touch();
          },
        }),
        mark,
      );
    });

    const move = (delta: number) => {
      const j = index + delta;
      if (j < 0 || j >= drafts.length) return;
      [drafts[index], drafts[j]] = [drafts[j], drafts[index]];
      touch();
      renderList();
    };

    return h(
      "section",
      { class: "q-block card" },
      h(
        "div",
        { class: "q-head" },
        h("h3", null, t.question(index + 1)),
        h(
          "div",
          { class: "row tight" },
          h("button", { class: "btn icon-btn tiny ghost", "aria-label": t.moveUp, disabled: index === 0, onclick: () => move(-1) }, svg(ICON_UP)),
          h(
            "button",
            { class: "btn icon-btn tiny ghost", "aria-label": t.moveDown, disabled: index === drafts.length - 1, onclick: () => move(1) },
            svg(ICON_DOWN),
          ),
          h(
            "button",
            {
              class: "btn icon-btn tiny ghost",
              "aria-label": t.removeQuestion,
              disabled: drafts.length === 1,
              onclick: () => {
                drafts.splice(index, 1);
                touch();
                renderList();
              },
            },
            svg(ICON_TRASH),
          ),
        ),
      ),
      h("textarea", {
        class: "input q-text",
        rows: 2,
        maxLength: 200,
        placeholder: t.questionPlaceholder,
        value: d.text,
        oninput: (e: Event) => {
          d.text = (e.target as HTMLTextAreaElement).value;
          touch();
        },
      }),
      h("div", { class: "opt-list" }, optionRows),
    );
  }

  function validate(): Question[] | string {
    if (!title.trim()) return t.errNoTitle;
    if (!drafts.length) return t.errNoQuestions;
    const out: Question[] = [];
    for (const [i, d] of drafts.entries()) {
      const n = i + 1;
      if (!d.text.trim()) return t.errQuestionText(n);
      if (!d.options[d.correct]?.trim()) return t.errCorrectEmpty(n);
      const kept = d.options.map((o, j) => ({ text: o.trim(), j })).filter((o) => o.text);
      if (kept.length < 2) return t.errOptions(n);
      out.push({ text: d.text.trim(), options: kept.map((o) => o.text), correct: kept.findIndex((o) => o.j === d.correct) });
    }
    return out;
  }

  function save() {
    const result = validate();
    if (typeof result === "string") return toast(result);
    const set: QuestionSet = { ...existing, id, title: title.trim(), description: description.trim(), questions: result, builtin: false, updatedAt: Date.now() };
    saveSet(set);
    dirty = false;
    toast(t.saved);
    if (set.published) void republish(set);
    go({ name: "library", tab: "mine" });
  }

  async function leave() {
    if (dirty && !(await confirmDialog(t.discardChanges, t.exitWithoutSaving, t.cancel))) return;
    go({ name: "library", tab: fresh ? "create" : "mine" });
  }

  renderList();

  return h(
    "main",
    { class: "screen editor" },
    topBar(isNew ? t.editorTitleNew : t.editorTitleEdit, leave, h("button", { class: "btn small primary", onclick: save }, t.save)),
    h(
      "section",
      { class: "content narrow" },
      fresh ? h("p", { class: "editor-note card" }, t.aiReview) : null,
      h(
        "div",
        { class: "card meta-card" },
        h("label", { class: "field" }, h("span", null, t.setTitle), h("input", {
          class: "input big-input",
          value: title,
          maxLength: 80,
          placeholder: t.setTitlePlaceholder,
          oninput: (e: Event) => {
            title = (e.target as HTMLInputElement).value;
            touch();
          },
        })),
        h("label", { class: "field" }, h("span", null, t.setDescription), h("input", {
          class: "input",
          value: description,
          maxLength: 200,
          placeholder: t.setDescriptionPlaceholder,
          oninput: (e: Event) => {
            description = (e.target as HTMLInputElement).value;
            touch();
          },
        })),
        h("p", { class: "hint" }, t.correctHint),
      ),
      list,
      h(
        "button",
        {
          class: "btn secondary add-q",
          onclick: () => {
            drafts.push(emptyQuestion());
            touch();
            renderList(drafts.length - 1);
          },
        },
        svg(ICON_PLUS),
        t.addQuestion,
      ),
      h("button", { class: "btn primary big save-bottom", onclick: save }, t.save),
    ),
  );
}
