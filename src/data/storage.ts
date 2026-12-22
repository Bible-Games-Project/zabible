import type { QuestionSet } from "./types";

const KEY_SETS = "zabible.sets.v1";
const KEY_ALBUM = "zabible.album.v1";
const KEY_BEST = "zabible.best.v1";
const KEY_MUTED = "zabible.muted";

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or unavailable (private mode): the game still works, it just forgets.
  }
}

export function newId(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function loadMySets(): QuestionSet[] {
  return read<QuestionSet[]>(KEY_SETS, []).sort((a, b) => b.updatedAt - a.updatedAt);
}

export function saveSet(set: QuestionSet) {
  const sets = read<QuestionSet[]>(KEY_SETS, []).filter((s) => s.id !== set.id);
  sets.push({ ...set, builtin: false, updatedAt: Date.now() });
  write(KEY_SETS, sets);
}

export function deleteSet(id: string) {
  write(
    KEY_SETS,
    read<QuestionSet[]>(KEY_SETS, []).filter((s) => s.id !== id),
  );
}

/** Collected animals across all games: species id -> how many ever collected. */
export function loadAlbum(): Record<string, number> {
  return read<Record<string, number>>(KEY_ALBUM, {});
}

export function addToAlbum(counts: Record<string, number>): string[] {
  const album = loadAlbum();
  const discovered: string[] = [];
  for (const [id, n] of Object.entries(counts)) {
    if (!album[id]) discovered.push(id);
    album[id] = (album[id] ?? 0) + n;
  }
  write(KEY_ALBUM, album);
  return discovered;
}

/** Saves the score if it beats the previous best. Returns the previous best. */
export function recordBest(gameId: string, setId: string, score: number): number {
  const best = read<Record<string, number>>(KEY_BEST, {});
  const key = `${gameId}:${setId}`;
  const prev = best[key] ?? 0;
  if (score > prev) {
    best[key] = score;
    write(KEY_BEST, best);
  }
  return prev;
}

export function isMuted(): boolean {
  return read<boolean>(KEY_MUTED, false);
}

export function setMuted(muted: boolean) {
  write(KEY_MUTED, muted);
}

const KEY_RIVALS = "zabible.soloRivals";
/** Most computer rivals in a solo game: 100 players in all, like a live room. */
export const MAX_SOLO_RIVALS = 99;

export function soloRivals(): number {
  const n = Math.round(read<number>(KEY_RIVALS, 3));
  return Math.max(1, Math.min(MAX_SOLO_RIVALS, Number.isFinite(n) ? n : 3));
}

const KEY_REDSEA = "zabible.redsea.options";
/** Crossing the Red Sea, chosen in the game picker: how long (metres, or minutes) and when it ends. */
export interface RedSeaOptions {
  unit: "m" | "min";
  metres: number;
  minutes: number;
  /** "first": over when the first one arrives; "all": goes on until everybody has arrived. */
  end: "first" | "all";
}
const REDSEA_DEFAULT: RedSeaOptions = {
  unit: "m",
  metres: 400,
  minutes: 2,
  end: "first",
};

export function redSeaOptions(): RedSeaOptions {
  const o = {
    ...REDSEA_DEFAULT,
    ...read<Partial<RedSeaOptions>>(KEY_REDSEA, {}),
  };
  if (o.unit !== "m" && o.unit !== "min") o.unit = "m";
  if (o.end !== "first" && o.end !== "all") o.end = "first";
  if (!(o.metres > 0 && o.metres <= 5000)) o.metres = REDSEA_DEFAULT.metres;
  if (!(o.minutes > 0 && o.minutes <= 30)) o.minutes = REDSEA_DEFAULT.minutes;
  return o;
}

export function setRedSeaOptions(o: Partial<RedSeaOptions>) {
  write(KEY_REDSEA, { ...redSeaOptions(), ...o });
}

const KEY_SOLOMON = "zabible.solomon.options";

export interface SolomonOptions {
  /** How many questions the game asks; 0 = every question of the set. */
  questions: number;
  /** Seconds to answer each one. */
  seconds: number;
}
const SOLOMON_DEFAULT: SolomonOptions = { questions: 10, seconds: 20 };

export function solomonOptions(): SolomonOptions {
  const o = { ...SOLOMON_DEFAULT, ...read<Partial<SolomonOptions>>(KEY_SOLOMON, {}) };
  if (!(o.questions >= 0 && o.questions <= 200)) o.questions = SOLOMON_DEFAULT.questions;
  if (!(o.seconds >= 5 && o.seconds <= 120)) o.seconds = SOLOMON_DEFAULT.seconds;
  return o;
}

export function setSolomonOptions(o: Partial<SolomonOptions>) {
  write(KEY_SOLOMON, { ...solomonOptions(), ...o });
}

export function setSoloRivals(n: number) {
  write(KEY_RIVALS, Math.max(1, Math.min(MAX_SOLO_RIVALS, Math.round(n))));
}

const KEY_DRAW = "zabible.draw.options";

export interface DrawOptions {
  /** Rounds: everybody draws once and guesses once in each. */
  rounds: number;
  /** Seconds to draw. */
  seconds: number;
}
const DRAW_DEFAULT: DrawOptions = { rounds: 3, seconds: 90 };

export function drawOptions(): DrawOptions {
  const o = { ...DRAW_DEFAULT, ...read<Partial<DrawOptions>>(KEY_DRAW, {}) };
  if (!(o.rounds >= 1 && o.rounds <= 10)) o.rounds = DRAW_DEFAULT.rounds;
  if (!(o.seconds >= 30 && o.seconds <= 300)) o.seconds = DRAW_DEFAULT.seconds;
  return o;
}

export function setDrawOptions(o: Partial<DrawOptions>) {
  write(KEY_DRAW, { ...drawOptions(), ...o });
}

/** A party game's choices on its page (rounds, seconds), saved per game. */
export interface PartyOptions {
  rounds: number;
  seconds: number;
}

export function partyOptions(game: string, fallback: PartyOptions): PartyOptions {
  const o = { ...fallback, ...read<Partial<PartyOptions>>(`zabible.${game}.options`, {}) };
  if (!(o.rounds >= 1 && o.rounds <= 30)) o.rounds = fallback.rounds;
  if (!(o.seconds >= 10 && o.seconds <= 300)) o.seconds = fallback.seconds;
  return o;
}

export function setPartyOptions(game: string, fallback: PartyOptions, o: Partial<PartyOptions>) {
  write(`zabible.${game}.options`, { ...partyOptions(game, fallback), ...o });
}
