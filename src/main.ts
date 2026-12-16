import "@fontsource/fredoka/400.css";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "./style.css";
import { decodeSet } from "./data/share";
import { soloRivals } from "./data/storage";
import { albumScreen } from "./screens/album";
import { editorScreen } from "./screens/editor";
import { homeScreen } from "./screens/home";
import { libraryScreen, showReceivedSet } from "./screens/library";
import { type Route, go, setNavigator } from "./screens/nav";
import { pickGameScreen } from "./screens/pickGame";
import { resultsScreen } from "./screens/results";
import { hostCreateScreen, joinScreen } from "./screens/live";
import { partyScreen } from "./screens/party";
import { startLive } from "./screens/liveRoom";
import { clearSession, loadSession } from "./net/rooms";
import { modal, h } from "./ui/dom";
import { initialLang, setLang, t } from "./i18n";

const app = document.getElementById("app")!;
let cleanup: (() => void) | null = null;

function render(route: Route) {
  cleanup?.();
  cleanup = null;
  // Anywhere but the live screen means we are not in a room any more.
  if (route.name !== "live") clearSession();
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.remove());
  app.replaceChildren();
  window.scrollTo(0, 0);
  switch (route.name) {
    case "home":
      return app.append(homeScreen());
    case "library":
      return app.append(libraryScreen(route.tab, route.solo));
    case "editor":
      return app.append(editorScreen(route.set, route.fresh));
    case "pickGame":
      return app.append(pickGameScreen(route.set));
    case "album":
      return app.append(albumScreen());
    case "results":
      return app.append(resultsScreen(route.set, route.game, route.result));
    case "join":
      return app.append(joinScreen(route.code, route.error));
    case "party":
      return app.append(partyScreen(route.game));
    case "hostCreate":
      return app.append(hostCreateScreen(route.set, route.game));
    case "live": {
      const { session } = route;
      cleanup = startLive(app, session, (message) => {
        if (session.role === "host") {
          go({ name: "home" });
          if (message) notice(message);
        } else if (message) go({ name: "join", code: session.code, error: message });
        else go({ name: "home" });
      });
      return;
    }
    case "play": {
      const { set, game } = route;
      cleanup = game.start!(app, {
        set,
        rivals: soloRivals(),
        finish: (result) => go({ name: "results", set, game, result }),
        quit: () => go({ name: "pickGame", set }),
      });
      return;
    }
  }
}

function notice(message: string) {
  const close = modal(
    h(
      "div",
      { class: "stack" },
      h("p", { class: "modal-text" }, message),
      h("div", { class: "row end" }, h("button", { class: "btn primary", onclick: () => close() }, t.close)),
    ),
  );
}

setNavigator(render);
// Text first (English is built in; other languages load in a moment), then the first screen.
await setLang(initialLang(), false);
// A reload in the middle of a live room brings you back into it.
const session = loadSession();
render(session ? { name: "live", session } : { name: "home" });

// Opened from a share link: offer to play or save the set.
function checkSharedLink() {
  const shared = location.hash.match(/#set=([A-Za-z0-9_-]+)/);
  if (!shared) return;
  history.replaceState(null, "", location.pathname + location.search);
  const set = decodeSet(shared[1]);
  if (!set) return;
  document.querySelectorAll(".modal-backdrop").forEach((el) => el.remove());
  showReceivedSet(set);
}
checkSharedLink();
window.addEventListener("hashchange", checkSharedLink);

// Opened from a room link or QR code: go to the join form with the code filled in.
function checkJoinLink() {
  const join = location.hash.match(/#join=(\d{6})/);
  if (!join) return;
  history.replaceState(null, "", location.pathname + location.search);
  go({ name: "join", code: join[1] });
}
checkJoinLink();
window.addEventListener("hashchange", checkJoinLink);
