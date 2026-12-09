import { t } from "../i18n";
import type { Question, QuestionSet } from "./types";

// The built-in sets' text lives in the language files (t.builtin), in this order.
const IDS = ["builtin-genesis", "builtin-jesus", "builtin-heroes"];

/** The built-in sets in the current language. */
export const builtinSets = (): QuestionSet[] =>
  t.builtin.map((s, i) => ({
    id: IDS[i],
    title: s.title,
    description: s.description,
    builtin: true,
    updatedAt: 0,
    questions: s.rows.map(([text, options, correct]): Question => ({ text, options: [...options], correct })),
  }));
