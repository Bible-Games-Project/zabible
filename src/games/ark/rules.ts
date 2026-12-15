/**
 * El Arca rules shared by the browser game and the room server (server/). Keep this
 * file free of DOM, Vite or Worker APIs so both sides can import it.
 */

export type Rarity = 0 | 1 | 2 | 3;

/** How often each rarity shows up on the water (weights add up to 100). */
export const RARITIES: { tone: string; weight: number }[] = [
  { tone: "common", weight: 52 },
  { tone: "rare", weight: 28 },
  { tone: "epic", weight: 14 },
  { tone: "legendary", weight: 6 },
];

export interface Animal {
  id: string;
  rarity: Rarity;
  /** Points this animal is worth when an ark picks it up. */
  points: number;
}

export const ANIMALS: Animal[] = [
  { id: "hen", rarity: 0, points: 3 },
  { id: "duck", rarity: 0, points: 3 },
  { id: "rabbit", rarity: 0, points: 4 },
  { id: "sheep", rarity: 0, points: 5 },
  { id: "goat", rarity: 0, points: 5 },
  { id: "donkey", rarity: 1, points: 8 },
  { id: "horse", rarity: 1, points: 10 },
  { id: "cow", rarity: 1, points: 10 },
  { id: "camel", rarity: 1, points: 12 },
  { id: "bear", rarity: 2, points: 18 },
  { id: "giraffe", rarity: 2, points: 20 },
  { id: "elephant", rarity: 2, points: 25 },
  { id: "lion", rarity: 3, points: 40 },
  { id: "dove", rarity: 3, points: 50 },
];

export const animalById = (id: string) => ANIMALS.find((a) => a.id === id);

export function randomAnimal(): Animal {
  let r = Math.random() * 100;
  let rarity = 0;
  while (rarity < 3 && r >= RARITIES[rarity].weight) r -= RARITIES[rarity++].weight;
  const pool = ANIMALS.filter((a) => a.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}

/** Roof colors: [sprite name, CSS color]. Players get them in this order. */
export const COLORS: [string, string][] = [
  ["red", "#ef4d5a"],
  ["blue", "#3d8bff"],
  ["green", "#2fb760"],
  ["purple", "#9b59f6"],
  ["yellow", "#f0b400"],
  ["orange", "#ff8a1f"],
  ["pink", "#f2609f"],
  ["teal", "#14a89a"],
  ["lime", "#7cc410"],
  ["brown", "#9a5b2e"],
  ["navy", "#2b3f9e"],
  ["gray", "#7c8796"],
];

export const BOT_NAMES = ["Ruth", "Samuel", "Esther", "Tobias", "Miriam", "Gideon", "Deborah", "Jonah", "Lydia", "Barnabas", "Hannah", "Elijah", "Sarah", "Caleb", "Naomi", "Joshua"];
/** More names for big solo games (computer rivals only). */
const MORE_NAMES = ["Abigail", "Boaz", "Isaac", "Rebekah", "Rachel", "Jacob", "Joseph", "Benjamin", "Martha", "Peter", "Andrew", "Thomas", "Timothy", "Priscilla", "Silas", "Phoebe", "Dorcas", "Daniel", "David", "Micah", "Anna", "Leah", "Abel", "Seth", "Judith", "Philip", "Stephen", "Eunice", "Aaron", "Zipporah", "Mark", "Luke"];

/** n different rival names in random order; past the list they get a number ("Ruth 2"). */
export function rivalNames(n: number): string[] {
  const pool = [...BOT_NAMES, ...MORE_NAMES].sort(() => Math.random() - 0.5);
  return Array.from({ length: n }, (_, i) => (i < pool.length ? pool[i] : `${pool[i % pool.length]} ${Math.floor(i / pool.length) + 1}`));
}

export const ROUNDS = 3;
export const QUIZ_SECONDS = 15;
export const SAIL_SECONDS = 20;

/** Simulates how many questions a computer player got right in a quiz phase. */
export function simulateBotCorrect(skill: number): number {
  const guess = skill * 9 + (Math.random() * 4 - 2);
  return Math.max(0, Math.min(10, Math.round(guess)));
}

/** Seconds you wait after a wrong answer before the next question. */
export const WRONG_COOLDOWN = 2;

/**
 * Ark speed as a fraction of the arena's short side per second. Every right answer
 * (one lightning bolt each) adds speed, with smaller gains the more you have.
 */
export const speedFactor = (correct: number) => 0.1 + 0.5 * (1 - Math.exp(-Math.max(0, correct) / 7));

/**
 * Two by two, like in Noah's ark: the animal that completes a pair of the same species
 * is worth three times its points, so the pair is worth double.
 */
export function pickPoints(points: number, alreadyHave: number): { points: number; pair: boolean } {
  const pair = alreadyHave % 2 === 1;
  return { points: pair ? points * 3 : points, pair };
}

/** Random, well spread starting places for the arks inside a w×h sea. */
export function scatterStarts(n: number, w: number, h: number, margin: number): [number, number][] {
  const out: [number, number][] = [];
  const minGap = Math.min(margin * 3, Math.sqrt((w * h) / Math.max(1, n)) * 0.6);
  for (let i = 0; i < n; i++) {
    let best: [number, number] = [w / 2, h / 2];
    let bestGap = -1;
    for (let attempt = 0; attempt < 25; attempt++) {
      const x = margin + Math.random() * (w - 2 * margin);
      const y = margin + Math.random() * (h - 2 * margin);
      const gap = out.reduce((g, [ox, oy]) => Math.min(g, Math.hypot(ox - x, oy - y)), Infinity);
      if (gap > bestGap) {
        best = [x, y];
        bestGap = gap;
      }
      if (gap >= minGap) break;
    }
    out.push(best);
  }
  return out;
}

// ---- Live rooms (world units; the camera scales them to the screen)

export const MAX_PLAYERS = 100;
export const ARK_W = 56;
export const ARK_H = ARK_W * (220 / 129);
export const ISLAND_R = 36;
/** World units that play the role of the solo arena's short side when computing speed. */
export const SPEED_UNIT = 640;
/** Pickup distance between an ark's center and an island's center. */
export const PICK_DIST = ISLAND_R + ARK_W * 0.45;

/** The sea grows with the number of players so there is room for everybody. */
export function worldSize(players: number): { w: number; h: number } {
  const k = Math.sqrt(Math.max(1, players / 5));
  return { w: Math.round(1500 * k), h: Math.round(950 * k) };
}

/** How many animals are on the water at once. */
export const wantedSpots = (players: number) => Math.min(200, Math.round(8 + players * 2.2));

/** The sea loops like a donut: sail off one side and you come back in on the other. */
export const wrapCoord = (v: number, size: number) => ((v % size) + size) % size;
/** Shortest way along a looping axis (may go through the edge). */
export const wrapDelta = (d: number, size: number) => d - size * Math.round(d / size);
/** Distance between two points on the looping w×h sea. */
export const seaDist = (ax: number, ay: number, bx: number, by: number, w: number, h: number) => Math.hypot(wrapDelta(bx - ax, w), wrapDelta(by - ay, h));

/** Keeps an ark's center inside the sea. */
export function clampToWorld(x: number, y: number, w: number, h: number): [number, number] {
  return [Math.max(ARK_W / 2, Math.min(w - ARK_W / 2, x)), Math.max(ARK_H * 0.4, Math.min(h - ARK_H * 0.4, y))];
}
