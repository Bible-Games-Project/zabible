export type Rarity = 0 | 1 | 2 | 3;

export const RARITIES: { name: string; points: number; tone: string }[] = [
  { name: "Común", points: 10, tone: "common" },
  { name: "Raro", points: 20, tone: "rare" },
  { name: "Épico", points: 40, tone: "epic" },
  { name: "Legendario", points: 80, tone: "legendary" },
];

export interface Animal {
  id: string;
  name: string;
  plural: string;
  rarity: Rarity;
}

export const ANIMALS: Animal[] = [
  { id: "sheep", name: "Oveja", plural: "ovejas", rarity: 0 },
  { id: "goat", name: "Cabra", plural: "cabras", rarity: 0 },
  { id: "hen", name: "Gallina", plural: "gallinas", rarity: 0 },
  { id: "rabbit", name: "Conejo", plural: "conejos", rarity: 0 },
  { id: "duck", name: "Pato", plural: "patos", rarity: 0 },
  { id: "horse", name: "Caballo", plural: "caballos", rarity: 1 },
  { id: "camel", name: "Camello", plural: "camellos", rarity: 1 },
  { id: "donkey", name: "Burro", plural: "burros", rarity: 1 },
  { id: "cow", name: "Vaca", plural: "vacas", rarity: 1 },
  { id: "elephant", name: "Elefante", plural: "elefantes", rarity: 2 },
  { id: "giraffe", name: "Jirafa", plural: "jirafas", rarity: 2 },
  { id: "bear", name: "Oso", plural: "osos", rarity: 2 },
  { id: "lion", name: "León", plural: "leones", rarity: 3 },
  { id: "dove", name: "Paloma", plural: "palomas", rarity: 3 },
];

export const animalImg = (id: string) => `${import.meta.env.BASE_URL}img/animals/${id}.webp`;
export const ARK_IMG = `${import.meta.env.BASE_URL}img/ark.webp`;

/** Longer streaks make rarer animals more likely. Weights always add up to 100. */
export function rollAnimal(streak: number): Animal {
  const s = Math.min(Math.max(streak - 1, 0), 6);
  const weights = [62 - 7 * s, 28 + 2 * s, 8 + 3.5 * s, 2 + 1.5 * s];
  let r = Math.random() * 100;
  let rarity = 0;
  while (rarity < 3 && r >= weights[rarity]) r -= weights[rarity++];
  const pool = ANIMALS.filter((a) => a.rarity === rarity);
  return pool[Math.floor(Math.random() * pool.length)];
}
