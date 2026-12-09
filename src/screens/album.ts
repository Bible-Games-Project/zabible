import { loadAlbum } from "../data/storage";
import { ANIMALS, RARITIES, animalImg } from "../games/ark/animals";
import { animalName, t } from "../i18n";
import { h } from "../ui/dom";
import { topBar } from "./common";
import { go } from "./nav";

export function albumScreen(): HTMLElement {
  const album = loadAlbum();
  const have = ANIMALS.filter((a) => album[a.id]).length;
  return h(
    "main",
    { class: "screen album" },
    topBar(t.albumTitle, () => go({ name: "home" })),
    h(
      "section",
      { class: "content" },
      h(
        "div",
        { class: "album-progress card" },
        h("b", null, t.albumProgress(have, ANIMALS.length)),
        h("div", { class: "bar" }, h("div", { class: "bar-fill", style: `width:${(have / ANIMALS.length) * 100}%` })),
        h("p", { class: "hint" }, t.albumHint),
      ),
      h(
        "div",
        { class: "album-grid" },
        ANIMALS.map((a) => {
          const n = album[a.id] ?? 0;
          const r = RARITIES[a.rarity];
          return h(
            "figure",
            { class: `album-slot card tone-${r.tone}${n ? "" : " locked"}` },
            h("span", { class: "slot-rarity" }, t.rarities[a.rarity]),
            h("img", { src: animalImg(a.id), alt: n ? animalName(a.id) : "" }),
            h("figcaption", null, n ? animalName(a.id) : t.unknown),
            h("span", { class: "slot-points" }, t.pointsEach(a.points)),
            n ? h("span", { class: "slot-count" }, t.collected(n)) : null,
          );
        }),
      ),
    ),
  );
}
