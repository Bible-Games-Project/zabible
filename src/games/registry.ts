import { drawOptions, redSeaOptions, solomonOptions } from "../data/storage";
import { drawOptionsPanel } from "./draw/options";
import { t } from "../i18n";
import { isTestMode } from "../dev";
import { METRES_PER_MINUTE, UNITS_PER_METRE } from "./redsea/rules";
import { ARK_IMG } from "./ark/animals";
import { startArk } from "./ark/ark";
import { startRedSea } from "./redsea/redsea";
import { redSeaOptionsPanel } from "./redsea/options";
import { solomonOptionsPanel } from "./solomon/options";
import { startSolomon } from "./solomon/solomon";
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
    cover: img("tablets.webp"),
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
    cover: img("crown.webp"),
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

/** Games for a group that don't use question sets: they start from Home. */
export const PARTY_GAMES: GameDef[] = [
  game("draw", {
    cover: img("party/draw.webp"),
    color: "#ffd166",
    ready: true,
    party: true,
    live: "draw",
    liveOptions: () => ({ ...drawOptions(), test: isTestMode() || undefined, scenes: t.drawScenes.map(([text, ref]) => [text, ref] as [string, string]) }),
    options: drawOptionsPanel,
  }),
  game("whoami", { cover: img("party/whoami.webp"), color: "#c7a6f2", ready: false, party: true }),
];

/** The quiz games' covers, for Home. */
export const QUIZ_COVERS = GAMES.filter((g) => g.ready).map((g) => ({ src: g.cover, color: g.color }));
