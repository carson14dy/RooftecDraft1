## 2026-12-14: the old office map `/map` is retired (owner-map, part 2)

Carson, 2026-12-14: a private app for the Owner, every screen reachable, no dead ends to the old Cream screens. After part 1 ([the property page](2026-12-14-owner-property-page.md)), `/map` was the last old office page. Everything it did has a live home: the map and building drawer on `/maps` (A41b); selection, territories (save and retire), licences and export on `/canvass` (A42b); New lead on any office page; the property list at `/index#tab=properties`; the property page at `/properties/:id`. Brief: [owner-map-retire](../briefs/owner-map-retire.md); record: [owner-map-retire](../tasks/owner-map-retire.md).

### What changed
- **`app/routes.ts`:** the `map` route is gone and `app/routes/map.tsx` is deleted. No redirect: `/map` is the 404 page like any unknown address. The old-screens office layout now holds only `/planned/:item`.
- **`app/shell/links.ts`:** `OLD["Field-Sales"]` leads to `/maps` (Sales already land there, `app/paper/landing.ts`; their phone, A40, is parked). The old shell's Maps item (`app/components/Shell.tsx`) no longer claims `/map`.
- **Deleted, each with no importer left:** `app/components/BuildingPanel.tsx`, `CanvassPanel.tsx`, `CanvassSection.tsx`, `NewLeadForm.tsx`, `PropertyPanel.tsx`, `StormPanel.tsx`, `measurements/MeasureForm.tsx`, `measurements/WarningsSummary.tsx`. `stormDayWords` moved to `app/map/layers.ts`. `MapView.tsx` and `app/map/` stay (`/maps` uses them); the map centre stays in its one place (`app/components/MapView.tsx`), so the areas lane can make it read the company's default area.
- **Comments** that named `/map` as a live page: `app/routes/dashboard.tsx`, `maps.tsx`, `canvass.tsx`, `app/pages/maps/values.ts`.
- **Tests (plan 5: re-pointed, not deleted):**
  - `mx2-map` on `/maps`: a tap on a building opens the drawer with the building-index line; a lead's create-or-open on a building; Sales' building link; storm days; phone full screen.
  - `mx4-canvass` on `/canvass`: the licence gate on a door result; Do not knock with its reason; the note saved to the history; Directions; the 390 px page.
  - `t6-property`: pins and City matches through New lead on `/maps`; a late building answer never replaces the current one; map size and the aerial buttons on `/maps`.
  - New in `a41-maps`: when the map cannot start, `/maps` shows its own panel with Retry and "Use the property list", and Retry brings the map back.
  - `t9-export`, `a29-lead`, `debug-session-switch`, `design-cream-shell`, `design-cream-5`, `design-cream-review-lead`, `design-cream-1` re-pointed to an old screen that remains (`/planned/aerial`) or a live page. The `/map` cases left `design-cream-shell`, `design-cream-review-R3` and `-R4`; `design-cream-2` held only `/map` cases and is deleted.
  - Unit: `nav-guard` (`/map` is now no page), `words-screens`, `map-layers`.

### Dated lines
- Carson, 2026-12-14: build with the recommended option; he may change it later. **Sales' front door falls back to `/maps`** while A40 is parked (it was the old `/map`).
- Carson, 2026-12-14: build with the recommended option; he may change it later. **No territory rename or reassign control was built.** The Canvass board draws none, reassigning serves other people (Owner only, 2026-12-14), and the old tab never had one (`docs/changes/2026-12-13-a42-territory-link.md`). Saving and retiring a territory work on `/canvass`.
- 2026-12-14. **No design file, migration, role, server or product rule changed.** No golden fixture value and no pixel reference changed.

### Open
- **The Census "not endorsed" notice** (for the coordinator): `docs/spec/b1-slice.md:41` says the notice is shown with a Census geocoder answer; the live New lead sheet never draws `geo.notice` (`app/shell/lead-sheets/new-lead.ts`; only `place.ts` types it). The old map's lead form did. Found while re-pointing `t6`; not fixed here (a sheet change).
- Old-look e2e specs re-pointed to `/planned/aerial` must move again when `/planned/*` is retired.
- `app/styles/old/map.css` stays (loaded by the old layout's sheet for every old screen); it goes with A51's last old screen.

### Exit lines
- None touched.
