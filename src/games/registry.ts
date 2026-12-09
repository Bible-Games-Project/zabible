import { ARK_IMG } from "./ark/animals";
import { startArk } from "./ark/ark";
import type { GameDef } from "./types";

const img = (name: string) => `${import.meta.env.BASE_URL}img/${name}`;

export const GAMES: GameDef[] = [
  {
    id: "ark",
    title: "El Arca",
    tagline: "Responde rápido para que tu arca navegue más deprisa y recoge más animales que las demás arcas.",
    cover: ARK_IMG,
    color: "#5bc0f8",
    ready: true,
    live: true,
    start: startArk,
  },
  {
    id: "jericho",
    title: "Las murallas de Jericó",
    tagline: "Cada acierto es una vuelta a la ciudad.",
    cover: img("animals/horse.webp"),
    color: "#f7b955",
    ready: false,
  },
  {
    id: "david",
    title: "David y la honda",
    tagline: "Apunta, responde y ¡lanza!",
    cover: img("animals/sheep.webp"),
    color: "#7ed491",
    ready: false,
  },
];
