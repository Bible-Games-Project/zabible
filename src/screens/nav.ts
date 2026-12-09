import type { QuestionSet } from "../data/types";
import type { GameDef, GameResult } from "../games/types";

/** Every screen of the app. main.ts renders the current one. */
export type Route =
  | { name: "home" }
  | { name: "library" }
  | { name: "editor"; set?: QuestionSet }
  | { name: "pickGame"; set: QuestionSet }
  | { name: "play"; set: QuestionSet; game: GameDef }
  | { name: "results"; set: QuestionSet; game: GameDef; result: GameResult }
  | { name: "album" };

type Navigate = (route: Route) => void;

let navigate: Navigate = () => {};

export function setNavigator(fn: Navigate) {
  navigate = fn;
}

export function go(route: Route) {
  navigate(route);
}
