// The draft's credits page (map toolbar, 2026-11-28; docs/plan/map-toolbar-spec.md §8.1, §11.8; R4, Q19): every
// source's credit line word for word, in the draft form (plain text, no link), reached from the live map's "Full
// credits" link. draft/map-assets.ts writes the same lines into the page at build time, so it reads without scripts;
// this fills the list again from app/map/credits.ts (in the dev server too).
import { creditsPage, DRAFT_CREDITS } from "../app/map/credits";

const list = document.getElementById("rt-credits");
if (list) {
  list.replaceChildren(
    ...creditsPage(DRAFT_CREDITS).map((row) => {
      const li = document.createElement("li");
      li.textContent = row.text;
      return li;
    }),
  );
}
document.documentElement.setAttribute("data-credits", String(list ? list.children.length : 0));
