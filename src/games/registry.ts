import { redSeaOptions, solomonOptions } from "../data/storage";
import { t } from "../i18n";
import { METRES_PER_MINUTE, UNITS_PER_METRE } from "./redsea/rules";
import { ARK_IMG } from "./ark/animals";
import { startArk } from "./ark/ark";
import { startRedSea } from "./redsea/redsea";
import { redSeaOptionsPanel } from "./redsea/options";
import { MOSES_IMG } from "./redsea/runners";
import { solomonOptionsPanel } from "./solomon/options";
import { SOLOMON_IMG, startSolomon } from "./solomon/solomon";
import type { GameDef } from "./types";

const img = (name: string) => `${import.meta.env.BASE_URL}img/${name}`;

type GameId = keyof typeof t.games;

/** A game whose title and tagline always come from the current language. */
function game(id: GameId, rest: Omit<GameDef, "id" | "title" | "tagline">): GameDef {
  return {
    id,
    get title() {
      return t.games[id].title;
    },
    get tagline() {
      return t.games[id].tagline;
    },
    ...rest,
  };
}

export const GAMES: GameDef[] = [
  game("ark", { cover: ARK_IMG, color: "#5bc0f8", ready: true, live: "ark", start: startArk }),
  game("redsea", {
    cover: MOSES_IMG,
    color: "#f6c177",
    ready: true,
    live: "redsea",
    liveOptions: () => {
      const o = redSeaOptions();
      return { track: (o.unit === "min" ? o.minutes * METRES_PER_MINUTE : o.metres) * UNITS_PER_METRE, endOnFirst: o.end === "first" };
    },
    start: startRedSea,
    options: redSeaOptionsPanel,
  }),
  game("solomon", {
    cover: SOLOMON_IMG,
    color: "#c7a6f2",
    ready: true,
    live: "solomon",
    liveOptions: () => ({ ...solomonOptions() }),
    start: startSolomon,
    options: solomonOptionsPanel,
  }),
  game("jericho", { cover: img("animals/horse.webp"), color: "#f7b955", ready: false }),
  game("david", { cover: img("animals/sheep.webp"), color: "#7ed491", ready: false }),
];
