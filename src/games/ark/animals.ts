export { ANIMALS, RARITIES, animalById, randomAnimal, type Animal, type Rarity } from "./rules";

const base = import.meta.env.BASE_URL;
export const animalImg = (id: string) => `${base}img/animals/${id}.webp`;
export const ARK_IMG = `${base}img/ark.webp`;
export const arkSideImg = (color: string) => `${base}img/ark-side-${color}.webp`;

const sprites: Record<string, HTMLImageElement> = {};
/** Shared, cached ark image (side view, bow to the right) for a roof color. */
export function arkSprite(color: string): HTMLImageElement {
  if (!sprites[color]) {
    sprites[color] = new Image();
    sprites[color].src = arkSideImg(color);
  }
  return sprites[color];
}
