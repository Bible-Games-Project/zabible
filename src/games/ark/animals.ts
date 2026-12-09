export type Rarity = 0 | 1 | 2 | 3;

/** How often each rarity shows up on the water (weights add up to 100). */
export const RARITIES: { name: string; tone: string; weight: number }[] = [
  { name: "Común", tone: "common", weight: 52 },
  { name: "Raro", tone: "rare", weight: 28 },
  { name: "Épico", tone: "epic", weight: 14 },
  { name: "Legendario", tone: "legendary", weight: 6 },
];

export interface Animal {
  id: string;
  name: string;
  rarity: Rarity;
  /** Points this animal is worth when an ark picks it up. */
  points: number;
}

export const ANIMALS: Animal[] = [
  { id: "hen", name: "Gallina", rarity: 0, points: 3 },
  { id: "duck", name: "Pato", rarity: 0, points: 3 },
  { id: "rabbit", name: "Conejo", rarity: 0, points: 4 },
  { id: "sheep", name: "Oveja", rarity: 0, points: 5 },
  { id: "goat", name: "Cabra", rarity: 0, points: 5 },
  { id: "donkey", name: "Burro", rarity: 1, points: 8 },
  { id: "horse", name: "Caballo", rarity: 1, points: 10 },
  { id: "cow", name: "Vaca", rarity: 1, points: 10 },
  { id: "camel", name: "Camello", rarity: 1, points: 12 },
  { id: "bear", name: "Oso", rarity: 2, points: 18 },
  { id: "giraffe", name: "Jirafa", rarity: 2, points: 20 },
  { id: "elephant", name: "Elefante", rarity: 2, points: 25 },
  { id: "lion", name: "León", rarity: 3, points: 40 },
  { id: "dove", name: "Paloma", rarity: 3, points: 50 },
];

const base = import.meta.env.BASE_URL;
export const animalImg = (id: string) => `${base}img/animals/${id}.webp`;
export const ARK_IMG = `${base}img/ark.webp`;
export const ISLAND_IMG = `${base}img/island.webp`;
export const arkTopImg = (color: string) => `${base}img/ark-top-${color}.webp`;

export function randomAnimal(): Animal {
  let r = Math.random() * 100;
  let rarity = 0;
  while (rarity < 3 && r >= RARITIES[rarity].weight) r -= RARITIES[rarity++].weight;
  const pool = ANIMALS.filter((a) => a.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}
