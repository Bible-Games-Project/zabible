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
  write(KEY_SETS, read<QuestionSet[]>(KEY_SETS, []).filter((s) => s.id !== id));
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

export function setSoloRivals(n: number) {
  write(KEY_RIVALS, Math.max(1, Math.min(MAX_SOLO_RIVALS, Math.round(n))));
}
