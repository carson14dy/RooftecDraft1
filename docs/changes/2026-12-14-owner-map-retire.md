## 2026-12-14: the old office map `/map` is retired (owner-map, part 2)

Carson, 2026-12-14: a private app for the Owner, every screen reachable, no dead ends to the old Cream screens. After part 1 ([the property page](2026-12-14-owner-property-page.md)), `/map` was the last old office page. Everything it did has a live home: the map and building drawer on `/maps` (A41b); selection, territories (save and retire), licences and export on `/canvass` (A42b); New lead on any office page; the property list at `/index#tab=properties`; the property page at `/properties/:id`. Brief: [owner-map-retire](../briefs/owner-map-retire.md); record: [owner-map-retire](../tasks/owner-map-retire.md).

### What changed
- **`app/routes.ts`:** the `map` route is gone and `app/routes/map.tsx` is deleted. No redirect: `/map` is the 404 page like any unknown address. With `/planned/:item` redirect-only (owner-reach links lane, PR 240), the old-screens office layout is gone: no route draws the old Cream office shell any more, and the only old screen left is the crew phone `/crew`.
- **`app/shell/links.ts`:** `OLD["Field-Sales"]` leads to `/maps` (Sales already land there, `app/paper/landing.ts`; their phone, A40, is parked). The old shell's Maps item (`app/components/Shell.tsx`) no longer claims `/map`.
- **Deleted, each with no importer left:** `app/components/BuildingPanel.tsx`, `CanvassPanel.tsx`, `CanvassSection.tsx`, `NewLeadForm.tsx`, `PropertyPanel.tsx`, `StormPanel.tsx`, `measurements/MeasureForm.tsx`, `measurements/WarningsSummary.tsx`. `stormDayWords` moved to `app/map/layers.ts`. `MapView.tsx` and `app/map/` stay (`/maps` uses them); the map centre stays in its one place (`app/components/MapView.tsx`), so the areas lane can make it read the company's default area.
- **The old office shell, deleted with it:** `app/components/Shell.tsx`, `ExportRecords.tsx`, `Planned.tsx`, `PageHead.tsx` (no importer left once `/map` went). `app/styles/old/` stays for `/crew`. `ExportRecords.tsx` was the only place that drew "Download part N of M" for an export over one part, so Reports and Settings now keep the parts plan and draw one button per further part (`app/components/ExportParts.tsx`, `app/lib/export-parts.ts`, one new words row).
- **Comments** that named `/map` as a live page: `app/routes/dashboard.tsx`, `maps.tsx`, `canvass.tsx`, `app/pages/maps/values.ts`.
- **Tests (plan 5: re-pointed, not deleted):**
  - `mx2-map` on `/maps`: a tap on a building opens the drawer with the building-index line; a lead's create-or-open on a building; Sales' building link; storm days; phone full screen.
  - `mx4-canvass` on `/canvass`: the licence gate on a door result; Do not knock with its reason; the note saved to the history; Directions; the 390 px page.
  - `t6-property`: pins and City matches through New lead on `/maps`; a late building answer never replaces the current one; map size and the aerial buttons on `/maps`.
  - New in `a41-maps`: when the map cannot start, `/maps` shows its own panel with Retry and "Use the property list", and Retry brings the map back.
  - `t9-export`: the backup notice on `/settings/st-backup`, the export through Reports' "Export records and photos…". `debug-session-switch` keeps its `/pipeline` case. `design-cream-shell` and `design-cream-5`: Crew on an office page lands on `/crew`; the Pipeline fits at 390 px; the `/planned/*` redirects and 404.
  - Deleted, because they tested only the old office shell (its sidebar, rail, chips, stylesheet or session watch): those cases in `design-cream-shell`, `design-cream-review-lead`, `a29-lead` (the old shell's + Project), `debug-session-switch` and `design-cream-5`; the `/map` cases in `design-cream-review-R3` and `-R4`; `design-cream-2` (only `/map` cases); `tests/unit/old-shell-links.test.ts`.
  - Unit: `nav-guard` (`/map` is no page; `/crew` is the one old screen), `words-screens`, `map-layers`, `shell-links`, `a51-inventory` (old routes: `/crew` only), `design-leftovers`, `pwa-launch`.

### Dated lines
- Carson, 2026-12-14: build with the recommended option; he may change it later. **Sales' front door falls back to `/maps`** while A40 is parked (it was the old `/map`).
- Carson, 2026-12-14: build with the recommended option; he may change it later. **No territory rename or reassign control was built.** The Canvass board draws none, reassigning serves other people (Owner only, 2026-12-14), and the old tab never had one (`docs/changes/2026-12-13-a42-territory-link.md`). Saving and retiring a territory work on `/canvass`.
- 2026-12-14. **No design file, migration, role, server or product rule changed.** No golden fixture value and no pixel reference changed.

- 2026-12-14. **The Census notice** ("This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau.", `docs/spec/b1-slice.md:41`): the old map's lead form was the last screen that showed it, so the New lead sheet now shows it, word for word from the server, whenever an address search answer carries it (a licence term: the more protective option).
- Carson, 2026-12-14: build with the recommended option; he may change it later. **Crew and photos:** the old property page's crew panel is not rebuilt. Crew is assigned and unassigned on the job's Production tab; the job Overview's Photos tab shows each photo's stage and state and opens the original.

### Open for Carson
- The old crew panel's finer photo states (upload percent, "waiting for backup", "original missing on the server") have no live screen.
- The aerial buttons on `/maps` are 32 px tall as the Maps page draws them, under the old 48 px touch floor the old map's test held; `t6` now checks 32.
- `app/styles/old/map.css` stays (loaded by the old layout's sheet for every old screen); it goes with A51's last old screen.

### Exit lines
- None touched.
