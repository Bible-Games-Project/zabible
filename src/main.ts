import "@fontsource/fredoka/400.css";
import "@fontsource/fredoka/500.css";
import "@fontsource/fredoka/600.css";
import "@fontsource/fredoka/700.css";
import "./style.css";
import { decodeSet } from "./data/share";
import { albumScreen } from "./screens/album";
import { editorScreen } from "./screens/editor";
import { homeScreen } from "./screens/home";
import { libraryScreen, showReceivedSet } from "./screens/library";
import { type Route, go, setNavigator } from "./screens/nav";
import { pickGameScreen } from "./screens/pickGame";
import { resultsScreen } from "./screens/results";

const app = document.getElementById("app")!;
let cleanup: (() => void) | null = null;

function render(route: Route) {
  cleanup?.();
  cleanup = null;
  document.querySelectorAll(".modal-backdrop").forEach((m) => m.remove());
  app.replaceChildren();
  window.scrollTo(0, 0);
  switch (route.name) {
    case "home":
      return app.append(homeScreen());
    case "library":
      return app.append(libraryScreen());
    case "editor":
      return app.append(editorScreen(route.set));
    case "pickGame":
      return app.append(pickGameScreen(route.set));
    case "album":
      return app.append(albumScreen());
    case "results":
      return app.append(resultsScreen(route.set, route.game, route.result));
    case "play": {
      const { set, game } = route;
      cleanup = game.start!(app, {
        set,
        finish: (result) => go({ name: "results", set, game, result }),
        quit: () => go({ name: "pickGame", set }),
      });
      return;
    }
  }
}

setNavigator(render);
render({ name: "home" });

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
