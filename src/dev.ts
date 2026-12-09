// Developer tools: only on the local dev server and the *.pages.dev preview (and the
// local test browser on 127.0.0.1). Never in the store apps or a production domain.

const host = typeof location === "undefined" ? "" : location.hostname;

export const DEV_TOOLS = import.meta.env.DEV || host.endsWith(".pages.dev") || host === "127.0.0.1";

const KEY_TEST = "zabible.dev.test";

/** Test mode: games skip the questions (as if you answered TEST_CORRECT right). */
export const isTestMode = () => DEV_TOOLS && localStorage.getItem(KEY_TEST) === "1";

export function setTestMode(on: boolean) {
  if (on) localStorage.setItem(KEY_TEST, "1");
  else localStorage.removeItem(KEY_TEST);
}

export const TEST_CORRECT = 10;
