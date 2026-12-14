# Brief: retire the old office map `/map` (owner-map, part 2)

Project: Rooftec
Tier guess: M (route and old-file deletes, one link fallback, test re-points; no schema, auth rule, money or design change)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
No address in the app opens the old Cream map. `/map` is gone (an unknown address falls to the 404 page like any other), the last live link to it (`OLD["Field-Sales"]`, reached while Sales' phone A40 is parked) leads to `/maps`, and the old map's panels that nothing else uses are deleted.

## Why
Carson, 2026-12-14: a private app for the Owner, every screen reachable, no dead ends to the old Cream screens. Everything `/map` did has a live home: the map and building drawer on `/maps` (A41b), selection, territories (save and retire), licences and export on `/canvass` (A42b), New lead on any office page (`?new=lead`), the property list at `/index#tab=properties`, and the property page at `/properties/:id` (part 1, PR 244). Territory rename and reassign were never on the old tab (`docs/changes/2026-12-13-a42-territory-link.md`). Inventory row: `docs/plan/a51-inventory.md` (`/map`).

## Scope
- In:
  - `app/routes.ts`: drop `route("map", "routes/map.tsx")`; delete `app/routes/map.tsx`. No redirect (inventory: "Delete, no redirect").
  - `app/shell/links.ts:73`: `OLD["Field-Sales"]` becomes `"/maps"` (Sales already land on `/maps`, `app/paper/landing.ts`). Update the comment above `OLD` that names Field-Sales as leading to an old screen.
  - `app/components/Shell.tsx:60`: the old shell's Maps "current" test drops `p === "/map"`.
  - Delete old components that only `map.tsx` used (verify with a grep before each): `CanvassPanel.tsx`, `CanvassSection.tsx`, `BuildingPanel.tsx`, `NewLeadForm.tsx`, `PropertyPanel.tsx`, `StormPanel.tsx`, and any other file left with no importer (e.g. `app/components/measurements/MeasureForm.tsx` / `view.ts` only if nothing imports them). `StormPanel.tsx` exports `stormDayWords`, imported by `tests/unit/map-layers.test.ts:4`: move that pure function to a fitting non-old module (e.g. under `app/map/`) with its test, or keep it where a live importer exists. Keep `MapView.tsx` and `app/map/*` (used by `/maps`). The map centre stays in its one place (`app/components/MapView.tsx:41`); add no literal.
  - Old styles: leave `app/styles/old/` as is unless a deleted component's sheet is imported only by it (then remove that import too). Do not touch pixel references.
  - Comments naming `/map` as a live page: `app/routes/dashboard.tsx:9`, `app/routes/maps.tsx:7`, `app/routes/canvass.tsx:7`, `app/pages/maps/values.ts:212`, `:277`.
  - Tests (plan 5: behaviour tests are re-pointed, not deleted):
    - `tests/e2e/mx2-map.spec.ts`: re-point each behaviour to `/maps` (building dots and the drawer, a lead from a building via New lead, Sales' building link, storm days, phone width) where `/maps` has that behaviour; where `/maps` has a different flow, assert the `/maps` flow; where an equivalent test already exists in `a41-maps.spec.ts`, say so in a comment and drop the duplicate. Never `skip`.
    - `tests/e2e/mx4-canvass.spec.ts`: same, to `/canvass` (`a42-canvass.spec.ts` covers much of it).
    - `tests/e2e/t9-export.spec.ts`, `debug-session-switch.spec.ts`, `a29-lead.spec.ts`, `a42-canvass.spec.ts`, `t6-property.spec.ts`: any `/map` address re-pointed to the live page.
    - `design-cream-*.spec.ts`: remove only the `/map` cases (the files cover other old screens that remain).
    - `tests/unit/nav-guard.test.ts:91` (`/map?tab=canvass` is "old"): now it is the 404 ("none"), or pick another old address that still exists (e.g. `/planned/...` or `/crew`) — keep the test's intent.
    - `tests/unit/words-screens.test.ts:223` lists `/map` among non-public paths: keep or swap for `/maps`.
    - Any test asserting `OLD["Field-Sales"] === "/map"`.
- Out:
  - Territory rename/reassign controls (not built; Carson's design).
  - `/planned/*`, `/projects/:id/studio-import`, `/crew`, the 404 page (other lanes / A51).
  - Any server, schema, role or design change.

## Constraints
- No new dependencies. No hard-coded Sioux Falls values. No golden or pixel reference created or changed.
- Commit messages name no AI model and carry no Co-Authored-By trailer. Do not commit; leave the working tree for the coordinator.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `npm run words:check`, `npm run licenses:check` exit 0.
- [ ] `grep -rnP "/map(?![s\w])" app server public --include=*.ts --include=*.tsx` shows no page address (only module paths like `../map/layers` and comments about `app/map/`).
- [ ] `grep -rnP "[\"'\x60]/map(?![s\w])" tests` shows nothing that loads `/map` as a page.
- [ ] `npx vitest run tests/unit/nav-guard.test.ts tests/unit/shell-links.test.ts tests/unit/words-screens.test.ts tests/unit/map-layers.test.ts` pass.
- [ ] e2e re-pointed specs run in CI (no database locally).

## Update 2026-12-14 (during the build)
- Main made `/planned/:item` redirect-only (PR 240), so with `/map` gone no route drew the old Cream office shell: `Shell.tsx`, `Planned.tsx`, `PageHead.tsx` and `ExportRecords.tsx` were deleted with their old-look test cases. `/crew` is the one old screen left.
- `ExportRecords.tsx` was the only place that offered parts 2..N of a large export, so Reports and Settings now draw them.
- The old map's lead form was the last screen to show the Census "not endorsed" line; the New lead sheet now shows it with a Census answer (the more protective option for a licence term).
