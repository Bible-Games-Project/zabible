/**
 * Rules of the party games shared by the phones and the room server (no DOM here):
 * The Intruder, Truth or Tale, Most Likely To and Bible Emojis.
 */

// ---- Shared

/** A short text a player wrote, as the room keeps it: one line, trimmed, at most `max` characters. */
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return [...raw.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim()].slice(0, max).join("");
}

/** The same answer written differently ("The ark!" = "the ark"): to compare answers. */
export function sameText(a: string, b: string): boolean {
  const norm = (s: string) =>
    s
      .toLocaleLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  return norm(a) === norm(b);
}

// ---- The Intruder

export const INTRUDER_ROUND_STEPS = [2, 3, 4, 5, 6];
export const INTRUDER_DEFAULT_ROUNDS = 3;
export const CLUE_SECOND_STEPS = [30, 45, 60];
export const CLUE_DEFAULT_SECONDS = 45;
/** Longest clue, and how many words it may have. */
export const CLUE_MAX = 20;
export const CLUE_WORDS = 2;

/** A clue as the room keeps it: cleaned, at most CLUE_WORDS words and CLUE_MAX characters. */
export function cleanClue(raw: unknown): string {
  return cleanText(cleanText(raw, 200).split(" ").slice(0, CLUE_WORDS).join(" "), CLUE_MAX);
}
export const VOTE_SECONDS = 30;
/** Seconds the intruders get to guess the character. */
export const WORD_GUESS_SECONDS = 15;
/** Characters the intruders choose from. */
export const WORD_CHOICES = 4;
/** Points: voting for an intruder, an intruder nobody caught, an intruder who guesses the character. */
export const CATCH_POINTS = 100;
export const ESCAPE_POINTS = 200;
export const WORD_POINTS = 150;

/** How many intruders a round has: one, and one more for every 6 players beyond the first 6. */
export const intrudersFor = (players: number) => Math.max(1, Math.min(Math.floor(players / 2), Math.round(players / 6)));

/**
 * Which intruders were caught: the most voted players (as many as there are intruders; a tie at
 * the edge counts as caught), when they got at least one vote. `votes` maps a player to their votes.
 */
export function caughtIntruders(intruders: string[], votes: Map<string, number>): string[] {
  const counts = [...votes.values()].filter((n) => n > 0).sort((a, b) => b - a);
  if (!counts.length) return [];
  const edge = counts[Math.min(intruders.length, counts.length) - 1];
  return intruders.filter((id) => (votes.get(id) ?? 0) >= edge);
}

// ---- Truth or Tale

export const BLUFF_ROUND_STEPS = [3, 5, 7, 10];
export const BLUFF_DEFAULT_ROUNDS = 5;
export const WRITE_SECOND_STEPS = [30, 45, 60];
export const WRITE_DEFAULT_SECONDS = 45;
/** Longest made-up ending. */
export const TALE_MAX = 60;
export const PICK_SECONDS = 25;
/** Points: finding the true ending, and for every player your made-up ending fooled. */
export const TRUTH_POINTS = 100;
export const FOOL_POINTS = 50;

// ---- Most Likely To

export const LIKELY_ROUND_STEPS = [5, 10, 15, 20];
export const LIKELY_DEFAULT_ROUNDS = 10;
export const LIKELY_SECONDS = 20;
/** Points for voting for the person most voted for. */
export const MATCH_POINTS = 100;

// ---- Bible Emojis

export const EMOJI_ROUND_STEPS = [1, 2, 3];
export const EMOJI_DEFAULT_ROUNDS = 2;
export const COMPOSE_SECOND_STEPS = [45, 60, 90];
export const COMPOSE_DEFAULT_SECONDS = 60;
/** At most this many people tell a story in one round (the others only guess). */
export const MAX_TELLERS = 8;
/** Emojis in one story. */
export const MAX_EMOJIS = 10;
export const EMOJI_GUESS_SECONDS = 15;
/** Scenes a story is guessed from. */
export const EMOJI_CHOICES = 4;
/** Points: a right guess (more when quick), and for the teller, a share of this for the people who got it. */
export const EMOJI_GUESS_POINTS = 100;
export const EMOJI_SPEED_POINTS = 50;
export const TELLER_POINTS = 300;

export const emojiGuessPoints = (at: number) => EMOJI_GUESS_POINTS + Math.round(EMOJI_SPEED_POINTS * Math.max(0, 1 - at / EMOJI_GUESS_SECONDS));

/**
 * The emoji keyboard, by group. Stories are sent as indexes into EMOJIS (no free text, so no
 * letters or numbers). Only emojis most phones have had for years.
 */
export const EMOJI_GROUPS: string[][] = [
  // people
  ["👶", "👦", "👧", "👨", "👩", "👴", "👵", "🧔", "🤴", "👸", "👑", "💂", "🧙", "👼", "😇", "😈", "👻", "🙏", "🙌", "👋", "✋", "👏", "👀", "👂", "💪", "🦶", "🏃", "🚶", "🧎", "🛌", "💃", "👪"],
  // faces
  ["😀", "😂", "😍", "😴", "😭", "😱", "😡", "🤔", "😋", "🤢", "😎", "🥳", "😢", "😮", "🤫", "💀"],
  // animals
  ["🐑", "🐐", "🐄", "🐂", "🐫", "🐪", "🐎", "🦁", "🐻", "🐺", "🐍", "🐟", "🐋", "🐳", "🐦", "🕊️", "🐓", "🐸", "🦗", "🐝", "🐜", "🐷", "🐶", "🐱", "🐘", "🦅", "🐊", "🐛"],
  // nature
  ["☀️", "🌙", "⭐", "🌟", "☁️", "⛈️", "🌧️", "🌊", "🔥", "🌈", "🌳", "🌴", "🌿", "🌾", "🌸", "🍃", "⛰️", "🏜️", "🏝️", "💧", "❄️", "⚡", "🌪️", "🌍"],
  // food
  ["🍞", "🍷", "🥛", "🍯", "🍇", "🍎", "🍲", "🥚", "🧂", "🍖"],
  // things
  ["⛵", "🚣", "🏠", "🏰", "⛪", "⛺", "🧱", "⚔️", "🗡️", "🛡️", "🏹", "🎺", "🎶", "🏺", "💰", "💎", "📜", "🔑", "🕯️", "⛓️", "🔨", "🧺", "⚓", "🍼", "🎁", "💍", "✝️", "🚪", "🌉", "🪔", "⏳", "🎉"],
  // symbols
  ["❤️", "💔", "✨", "💥", "💤", "❓", "❗", "➕", "⬆️", "⬇️", "➡️", "⬅️", "🔄", "✅", "❌", "🚫"],
];
export const EMOJIS: string[] = EMOJI_GROUPS.flat();

/** A story as the room accepts it: known emojis, at most MAX_EMOJIS. */
export function cleanStory(raw: unknown): number[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => Math.floor(Number(x)))
    .filter((x) => x >= 0 && x < EMOJIS.length)
    .slice(0, MAX_EMOJIS);
}

// ---- The Broken Scroll

export const SCROLL_ROUND_STEPS = [2, 3, 5];
export const SCROLL_DEFAULT_ROUNDS = 3;
export const SCROLL_SECOND_STEPS = [60, 90, 120];
export const SCROLL_DEFAULT_SECONDS = 90;
/** Events in every story (pieces of a scroll). */
export const SCROLL_PIECES = 6;
/** Tribes the teams are named after (t.party.scrollTribes, Genesis 49), with their emoji and colour. */
export const SCROLL_TRIBES: [emoji: string, color: string][] = [
  ["🦁", "#f4a261"],
  ["⛵", "#4ea8de"],
  ["🦌", "#6cc070"],
  ["🐺", "#9b7fd1"],
  ["🍞", "#e0b04f"],
  ["🌳", "#2a9d8f"],
];
/** Teams for this many players: one team up to 5, then about 4 per team, at most one per tribe. */
export const scrollTeams = (players: number) => (players < 6 ? 1 : Math.min(SCROLL_TRIBES.length, Math.round(players / 4)));
/** After a wrong check the team waits this long before checking again. */
export const CHECK_LOCK_MS = 4000;
/**
 * Points for every member of a team: finishing (more when quick, less for every wrong check), a bonus
 * for the first team to finish (with more than one team), and when time runs out, some for each
 * event in its place.
 */
export const SCROLL_DONE_POINTS = 200;
export const SCROLL_SECOND_POINTS = 3;
export const SCROLL_CHECK_COST = 30;
export const SCROLL_MIN_POINTS = 60;
export const SCROLL_FIRST_POINTS = 100;
export const SCROLL_SLOT_POINTS = 20;
