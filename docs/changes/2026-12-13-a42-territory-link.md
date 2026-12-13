## 2026-12-13: A42 follow-up, the dead-end territory link on `/canvass` is gone

Removes the `/map?tab=canvass` blocker that the [A51 inventory](../plan/a51-inventory.md) lists for `/map`. Asked for by the coordinator (the maps 2 lane: "A42b, then A42a-2 if not done").

### What was found
- **A42b and A42a-2 were already merged:** A42b in pull requests 148 (re-pin) and 154 (the page), A42a-2 in pull request 147 (migration 153). A42c is merged too (160, 163, 166). Nothing of them was rebuilt.
- **The old tab never renamed or reassigned a territory.** `app/components/CanvassPanel.tsx` makes two territory writes: `POST /api/territories` (save the view) and `PATCH /api/territories/:id` with `retired: true`. No screen, old or new, has ever sent `name` or `assignedTo` in that PATCH. The board's "Rename or reassign a territory" link therefore led to a page that did neither, and `/canvass` already does everything the old tab did with territories.

### What changed
- **`app/pages/canvass/CanvassPage.tsx`:** the portalled "Rename or reassign a territory" link (and its spot) is removed. No control replaces it.
- **`tests/unit/nav-guard.test.ts`:** the hard-coded old-link allowlist is now empty (its one entry was this link).
- **`tests/e2e/a42-canvass.spec.ts`:** asserts there is no "Rename or reassign a territory" link and no `a[href^="/map?tab=canvass"]` on `/canvass`.
- **Words:** the row `app.canvass-rename-or-reassign-a-territory` is removed from `public/words/en.json` and `es.json`.
- **Comments:** `app/routes/canvass.tsx` and `app/pages/canvass/values.ts` no longer say the control lives on `/map?tab=canvass`.
- **Records:** `docs/plan/a51-inventory.md` (the `/map` row and the "no new home" table), `docs/briefs/maps-retire-old-map.md` (dated update), `CURRENT_STATE.md`, [the task record](../tasks/A42-territory-link.md).

### Dated lines (the maps 2 lane, 2026-12-13)
- 2026-12-13. **No rename or reassign control was built.** The board's design has none, the session's open decisions list "territory controls" as Carson's, and three records say the control needs his design (`docs/briefs/maps-retire-old-map.md:23`, `docs/changes/2026-12-12-maps-retire-step1.md:26`, `docs/changes/2026-12-13-a51-step1.md:23`). The server route and the page's `renameTerritory` action stay as they are, unused by any screen.
- 2026-12-13. **No design file, migration, role or product rule changed.** No golden fixture value changed.

### Open for Carson
- A rename and reassign control for a territory on `/canvass`: where it sits on the board, and whether reassigning a territory should also move its buildings' assignments (today a territory's "assigned to" is its own field; building assignments are separate).
- Still open from A42: walk-list weights CNV-1 to CNV-10; the Project manager's canvass rights; the 3 km storm alert and smallest hail size; the drawer's mailing-address slot; where the property page lives.

### Exit lines
- None touched (no rev 17 exit line covers this link).
