export { ANIMALS, RARITIES, animalById, randomAnimal, type Animal, type Rarity } from "./rules";

const base = import.meta.env.BASE_URL;
export const animalImg = (id: string) => `${base}img/animals/${id}.webp`;
export const ARK_IMG = `${base}img/ark.webp`;
export const ISLAND_IMG = `${base}img/island.webp`;
export const arkTopImg = (color: string) => `${base}img/ark-top-${color}.webp`;

const sprites: Record<string, HTMLImageElement> = {};
/** Shared, cached top-down ark image for a roof color. */
export function arkSprite(color: string): HTMLImageElement {
  if (!sprites[color]) {
    sprites[color] = new Image();
    sprites[color].src = arkTopImg(color);
  }
  return sprites[color];
}
