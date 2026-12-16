import type { QuestionSet } from "../data/types";
import type { GameDef, GameResult } from "../games/types";
import type { LiveSession } from "../net/rooms";

export type HubTab = "mine" | "discover" | "create";

/** Every screen of the app. main.ts renders the current one. */
export type Route =
  | { name: "home" }
  | { name: "library"; tab?: HubTab; solo?: boolean }
  | { name: "editor"; set?: QuestionSet; fresh?: boolean }
  | { name: "pickGame"; set: QuestionSet }
  | { name: "play"; set: QuestionSet; game: GameDef }
  | { name: "results"; set: QuestionSet; game: GameDef; result: GameResult }
  | { name: "album" }
  | { name: "join"; code?: string; error?: string }
  | { name: "hostCreate"; set: QuestionSet; game: GameDef }
  /** A party game's page: how to play, its choices, create a room. */
  | { name: "party"; game: GameDef }
  | { name: "live"; session: LiveSession };

type Navigate = (route: Route) => void;

let navigate: Navigate = () => {};

export function setNavigator(fn: Navigate) {
  navigate = fn;
}

export function go(route: Route) {
  navigate(route);
}
