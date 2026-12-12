## 2026-12-12: retire the old map, step 1 (every way in moves off `/map`)

Brief: [docs/briefs/maps-retire-old-map.md](../briefs/maps-retire-old-map.md).

### What changed
- **Start a lead here (`/canvass`) and New lead (`/maps`)** open New lead (P-15) on the page the person is on: `<path>?new=lead&building=<id>&lat=&lng=&address=` plus the page's own hash. The office layout already reads `?new=lead` on any office page and drops only the hand-off parameters, so the hash (`#building=<id>`) stays. `leadTarget` (`app/pages/shared/building-drawer.ts`) and `newLeadTarget` (`app/pages/maps/values.ts`) build it.
  - It carries the building id, its point, and the City parcel's site address only when the drawer answer holds one (the key is absent for roles that may not read it). Never an owner field.
  - `/maps` "New lead" with no building opens New lead with no prefill.
  - The Sales phone (`/canvass/phone`) has no New lead sheet, so its "Start a lead" opens `/maps` with the same prefill (the door's point and City site address).
- **Maps nav entry** (`app/components/Shell.tsx`), the old shell's brand link for non-owners, the planned-page home, the office layout's Sales redirect from `/`, and the Sales landing (`app/paper/landing.ts`) go to `/maps`. The Maps entry is current on `/maps`, `/map` and `/properties/`.
- **Lead page** (`app/pages/project/lead/bag.ts`): "open the map for the point" and the storm card's map link go to `/maps`.
- `app/shell/links.ts` is unchanged: `Field-Sales` keeps `/map`; `Canvass` and `Canvass-Phone` stay in `REPLACED`.
- Comments saying "until A29" are corrected (`maps/types.ts`, `maps/client.ts`, `maps/values.ts`, `building-drawer.ts`, `CURRENT_STATE.md`).

### Dated lines (the brief's open questions, answered with the recommended option)
- 2026-12-12. Sales lands on `/maps`, not `/canvass`: Maps is the general office map; the canvass phone is one link away.
- 2026-12-12. New lead opens on the current page, not `/pipeline`: the person keeps the map in view, and the office layout already reads the prefill everywhere.

### Checks
- `npm run typecheck` exit 0. `npm test`: 282 files passed, 1 skipped; 5286 tests passed, 5 skipped, 1 todo. `npm run words:check` ok (6155 keys, English and Español).
- e2e on a fresh database: `a41-maps`, `a42-canvass`, `mx4-canvass`, `a29-lead`, `mx2-map`, `t6-property`, `a42c-canvass-phone`, `design-cream-shell` (its phone-menu test now clicks the Dashboard entry on its own planned page, same old-shell page and path, so only the link's click can close the sheet, then expects the Maps entry to land on `/maps`), `design-cream-1`: all passed (50 + 7 + 16). `design-cream-review-R3` (F1 now expects Sales on `/maps` with h1 "Maps"; the planned page's back link `/maps`) and `design-cream-shell`: 14 passed on a fresh database.
- The e2e database collects the 501-building batch of `a42-canvass` on every run, so that one test counts more than 501 on a reused database; run it on a fresh one.

### Open items (step 2)
- **The lead does not carry its building.** The lead response (`JobHead`) has no building id, so the lead page's map links go to plain `/maps`, not `/maps#building=<id>`. A building id on the lead read would add it.
- **Territory rename and reassign** stay on `/map?tab=canvass`: the Canvass board draws no such control, so it needs a design change from Carson.
- **The property page** (`app/routes/property.tsx`): its history, sources and structures are only partly covered by the lead page; where the rest lives is a design question.
- **Step 2** deletes `map.tsx`, `property.tsx`, `CanvassPanel.tsx`, `CanvassSection.tsx`, `BuildingPanel.tsx`, `NewLeadForm.tsx` and their tests once the two items above are settled.
