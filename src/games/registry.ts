import { drawOptions, partyOptions, redSeaOptions, solomonOptions, type PartyOptions } from "../data/storage";
import { partyOptionsPanel } from "./party/options";
import * as R from "./party/rules";
import * as D from "./party/donkeyData";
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
import type { LiveOptions } from "../net/protocol";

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
    how: () => t.drawHow,
    needs: () => t.drawNeeds,
  }),
  partyGame("intruder", "#f28482", { rounds: R.INTRUDER_DEFAULT_ROUNDS, seconds: R.CLUE_DEFAULT_SECONDS }, R.INTRUDER_ROUND_STEPS, R.CLUE_SECOND_STEPS, () => ({
    words: t.party.intruderWords.slice(),
    hints: t.party.intruderHints.slice(),
    vague: t.party.intruderVague.slice(),
  })),
  partyGame("bluff", "#84dcc6", { rounds: R.BLUFF_DEFAULT_ROUNDS, seconds: R.WRITE_DEFAULT_SECONDS }, R.BLUFF_ROUND_STEPS, R.WRITE_SECOND_STEPS, () => ({
    facts: t.party.bluffFacts.map(([a, b, c]) => [a, b, c] as [string, string, string]),
  })),
  partyGame("likely", "#ffb4a2", { rounds: R.LIKELY_DEFAULT_ROUNDS, seconds: R.LIKELY_SECONDS }, R.LIKELY_ROUND_STEPS, null, () => ({
    prompts: t.party.likelyPrompts.slice(),
  })),
  partyGame("emoji", "#a0c4ff", { rounds: R.EMOJI_DEFAULT_ROUNDS, seconds: R.COMPOSE_DEFAULT_SECONDS }, R.EMOJI_ROUND_STEPS, R.COMPOSE_SECOND_STEPS, () => ({
    scenes: t.drawScenes.map(([text, ref]) => [text, ref] as [string, string]),
  })),
  partyGame("donkey", "#8fcbe6", { rounds: D.DONKEY_DEFAULT_ROUNDS, seconds: D.ASK_SECONDS }, D.DONKEY_ROUND_STEPS, null, () => ({
    people: t.party.donkeyPeople.slice(),
    asks: t.party.donkeyQuestions.slice(),
  })),
  partyGame("scroll", "#d98b5f", { rounds: R.SCROLL_DEFAULT_ROUNDS, seconds: R.SCROLL_DEFAULT_SECONDS }, R.SCROLL_ROUND_STEPS, R.SCROLL_SECOND_STEPS, () => ({
    stories: t.party.scrollStories.map((s) => s.slice()),
  })),
  game("whoami", { cover: img("party/whoami.webp"), color: "#c7a6f2", ready: false, party: true }),
];

/** One of the party games in src/games/party: its page, its choices and its content in the host's language. */
function partyGame(
  id: "intruder" | "bluff" | "likely" | "emoji" | "donkey" | "scroll",
  color: string,
  fallback: PartyOptions,
  rounds: number[],
  seconds: number[] | null,
  content: () => LiveOptions,
): GameDef {
  return game(id, {
    cover: img(`party/${id}.webp`),
    color,
    ready: true,
    party: true,
    live: id,
    liveOptions: () => ({ ...partyOptions(id, fallback), test: isTestMode() || undefined, ...content() }),
    options: partyOptionsPanel(id, fallback, [
      { key: "rounds", label: () => (id === "likely" ? t.party.questions : t.drawRounds), steps: rounds },
      ...(seconds ? [{ key: "seconds" as const, label: () => (id === "emoji" ? t.party.timeToTell : id === "scroll" ? t.party.scrollTime : t.party.timeToWrite), steps: seconds, seconds: true }] : []),
    ]),
    how: () => t.party[`${id}How`],
    needs: () => t.party.needs3,
  });
}

/** The quiz games' covers, for Home. */
export const QUIZ_COVERS = GAMES.filter((g) => g.ready).map((g) => ({ src: g.cover, color: g.color }));
