import { en, type Strings } from "./en";
import { DEFAULT_LANG, LANGS, type Lang, isLang } from "./langs";

export { LANGS, type Lang } from "./langs";
export type { SetRow, Strings } from "./en";

const KEY_LANG = "zabible.lang";

/** The current language's text. Always use `t.something` at the moment you need it: it changes in place when the language changes. */
export const t: Strings = { ...en };

let current: Lang = DEFAULT_LANG;
export const lang = () => current;

const loaders: Record<Exclude<Lang, "en">, () => Promise<Strings>> = {
  es: () => import("./es").then((m) => m.es),
  ca: () => import("./ca").then((m) => m.ca),
  fr: () => import("./fr").then((m) => m.fr),
  de: () => import("./de").then((m) => m.de),
  it: () => import("./it").then((m) => m.it),
  pt: () => import("./pt").then((m) => m.pt),
  nl: () => import("./nl").then((m) => m.nl),
  pl: () => import("./pl").then((m) => m.pl),
  ru: () => import("./ru").then((m) => m.ru),
  zh: () => import("./zh").then((m) => m.zh),
  ja: () => import("./ja").then((m) => m.ja),
  ko: () => import("./ko").then((m) => m.ko),
};

/** The saved language, else the device language if we have it, else English. */
export function initialLang(): Lang {
  try {
    const saved = localStorage.getItem(KEY_LANG);
    if (isLang(saved)) return saved;
  } catch {
    // Storage blocked: fall through to the device language.
  }
  for (const tag of navigator.languages ?? [navigator.language]) {
    const code = tag?.toLowerCase().split("-")[0];
    if (isLang(code)) return code;
  }
  return DEFAULT_LANG;
}

/** Loads a language and switches all the text to it. */
export async function setLang(code: Lang, remember = true): Promise<void> {
  let dict: Strings = en;
  if (code !== "en") {
    try {
      dict = await loaders[code]();
    } catch {
      code = "en";
    }
  }
  Object.assign(t, dict);
  current = code;
  document.documentElement.lang = code;
  if (remember) {
    try {
      localStorage.setItem(KEY_LANG, code);
    } catch {
      // Not saved: the choice lasts until the page closes.
    }
  }
}

export const langName = (code: string) => LANGS.find((l) => l.code === code)?.name ?? code;

/** An animal's name in the current language (ids from src/games/ark/rules.ts). */
export const animalName = (id: string) => (t.animals as Record<string, string>)[id] ?? id;
