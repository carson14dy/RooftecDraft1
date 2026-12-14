## 2026-12-14: the property page moves onto the new frame (owner-map, part 1)

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything". He chose: only his sign-in works; every screen reachable for the Owner, with no dead ends to the old Cream screens; no waiting on approvals; blocked features finished with the recommended option. This part takes `/properties/:id`, the last office page the Owner reaches from live links that still drew the old shell, onto the office frame. Brief: [owner-property-page](../briefs/owner-property-page.md); record: [owner-property-page](../tasks/owner-property-page.md).

### What changed
- **`app/routes.ts`:** `properties/:id` moved from the old-screens layout into the office layout (`routes/_office.tsx`). Same address, so the live links stay as they are: Maps cards and drawer "Open property" (`app/pages/maps/values.ts`, `app/pages/shared/building-drawer.ts`) and the header search (`server/search.ts`).
- **`app/pages/property/PropertyPage.tsx`, `values.ts` (new); `app/routes/property.tsx` (now a thin route):** a plain kit-class page (the `/maps/credits` pattern; no artboard draws a property page). It shows the property's address and location, roof age (always "unknown", with its reason), the roof history with every source, structures and their sections, and the related jobs with links to their Overview, Measure and Quote. The Owner can add a history entry, add another source, select a source (an inline form with a required reason, sent with the entry's revision), add a structure and add a section. "Back to Maps" leads to `/maps#property=<id>`, which opens that property's panel.
- **`app/shell/links.ts` `navFor`:** `/properties/…` marks the Maps tab current.
- **`app/components/Shell.tsx`:** the old shell's Maps item no longer treats `/properties/` as its own.
- **`app/components/ProjectCrew.tsx`:** deleted; the old property page was its only user (crew assignment for other roles is not on the Owner's page).
- **Words:** 17 `app.property-*` rows in `public/words/en.json` and `es.json`.
- **Tests:** `tests/unit/property-page.test.ts` (new); `tests/unit/shell-links.test.ts` (`navFor`); `tests/unit/words-screens.test.ts` points at the new page; `tests/e2e/t6-property.spec.ts` re-pointed to the new page (plan 5); the `/properties` cases came out of `design-cream-shell`, `design-cream-2` and `design-cream-5` (those files still cover other old screens); `design-cream-5`'s crew-panel case (added on main the same day) now checks the new page: no "Open crew view" for the Owner and no sideways scroll at 1440 and 390 px. Crew is assigned on the job's Production tab.

### Dated lines
- Carson, 2026-12-14: build with the recommended option; he may change it later. **Where the property page lives:** at `/properties/:id`, as a plain page in the office frame, reached from Maps ("Open property"), the building drawer and the header search. Plan 1.2 removes old addresses that have no artboard, but the property's writes (history, sources, structures, sections) need a screen and the Maps board's "Saved property" panel draws no write controls; adding them there would be a design change. Moving it into that panel later is his call.
- Carson, 2026-12-14: build with the recommended option; he may change it later. **Owner view only:** the page draws its controls for the Owner. The Estimator's "may confirm roof history" grant no longer has a button on this page (the server still accepts it); no other role was built for.
- 2026-12-14. **No location edit:** neither the old page nor its map panels ever sent `PATCH /api/properties/:id/location`, so none was added.
- 2026-12-14. **No design file, migration, role, server or product rule changed.** No golden fixture value and no pixel reference changed.

### Open for Carson
- Whether the property belongs in the Maps "Saved property" panel instead (a design change to the Maps board).

### Exit lines
- None touched.
