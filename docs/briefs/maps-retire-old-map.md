# Brief: retire the old map, step 1 (move every way in off /map)

Project: Rooftec
Tier guess: M (links, hand-offs and the nav across a few files; no schema, auth rule, money or design change)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
Nothing in the live app sends a person to the old `/map` any more, except the two things only it still does: renaming or reassigning a territory, and the property page. "Start a lead here" opens New lead (P-15) on the page the person is on, filled with the building and its point. The Maps nav, the Sales landing and the lead page's map links go to `/maps`.

## Why
The plan's A41 row retires `map.tsx`, `property.tsx` and the old map panels; A42's retires `CanvassPanel.tsx` and `CanvassSection.tsx`. A41b and A42b left them because the new pages still hand off to `/map` (`docs/changes/2026-12-10-A41b-maps-page.md:18-21`, `docs/changes/2026-12-10-A42b-canvass-page.md:31-35`). A29's New lead sheet now takes a prefill (`app/shell/lead-sheets/new-lead.ts:50-61`, read on any office page by `app/routes/_office.tsx:124-126`), so the lead hand-off no longer needs the old map. Step 2, deleting the old files, follows once the two items below are settled.

## Scope
- In:
  - `app/pages/maps/values.ts:71` `newLeadTarget` and `app/pages/shared/building-drawer.ts:21` `leadTarget`: open New lead on the current page (`?new=lead&building=<id>&lat=<lat>&lng=<lng>`, plus `address` when the drawer shows one), keeping the page's own hash. `/maps` "New lead" with no building opens New lead with no prefill. The drawer passes the building's point.
  - `app/components/Shell.tsx:58` (old shell): the Maps entry goes to `/maps` (current on `/maps`, `/map` and `/properties/`).
  - `app/paper/landing.ts:6`: an Estimator (Sales) lands on `/maps`.
  - `app/shell/links.ts` `OLD`: `Field-Sales` keeps `/map` (the Sales phone is not built; A40 is parked). No change to `Canvass` or `Canvass-Phone`, which are in `REPLACED`.
  - `app/pages/project/lead/bag.ts:453,457`: "open the map for the point" and the storm card's map link go to `/maps`, with `#building=<id>` when the lead has a building, else `/maps`.
  - Comments that say "until A29" or "until the A29 sheet" are corrected.
  - Tests: unit tests for the two targets; the e2e specs that assert the old hand-off (`tests/e2e/a41-maps.spec.ts`, `a42-canvass.spec.ts`, `mx4-canvass.spec.ts`, `a29-lead.spec.ts`) assert the new one. The old-map specs (`mx2-map.spec.ts`, `t6-property.spec.ts`) keep passing, since `/map` and `/properties/:id` stay.
- Out (step 2, open items):
  - Territory rename and reassign on `/canvass`. The board draws no such control, so it needs a design change (Carson). Until then "Rename or reassign a territory" keeps going to `/map?tab=canvass`. **Update 2026-12-13 (A42 follow-up):** the old tab never had the control either (it saves and retires only), so the link was removed; the control itself still waits for Carson's design.
  - The property page (`app/routes/property.tsx`): its history, sources and structures are only partly covered by the lead page (`app/pages/project/lead/writes.ts:215-232`). Where the rest lives is a design question.
  - Deleting `map.tsx`, `property.tsx`, `CanvassPanel.tsx`, `CanvassSection.tsx`, `BuildingPanel.tsx` and `NewLeadForm.tsx` and their tests. MapLibre code (`app/map/*`) stays.

## Constraints
- No design file changes; no re-pin.
- Role rule unchanged: New lead is offered only where `lead.create` holds (Owner or Admin, Project manager, Sales).
- The prefill carries only the building id, its point and the City site address the drawer already shows; never an owner field.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test` exit 0.
- [ ] `grep -rn '"/map\b\|/map?' app --include=*.ts --include=*.tsx` lists only `app/routes/map.tsx`, the "Rename or reassign a territory" link, `links.ts` `OLD` (`Field-Sales`), and old-screen files that step 2 deletes.
- [ ] e2e: on `/maps` and on `/canvass`, "Start a lead here" opens New lead on the same page with the building's point placed; Sales lands on `/maps` after sign-in.
- [ ] `tests/e2e/mx2-map.spec.ts` and `t6-property.spec.ts` still pass.

## Open questions (answered by the lane with the recommended option, dated lines in the change note)
- 2026-12-12. Sales lands on `/maps`, not `/canvass`: Maps is the general office map; the canvass phone is one link away.
- 2026-12-12. New lead opens on the current page, not `/pipeline`: the person keeps the map in view, and the office layout already reads the prefill everywhere.
