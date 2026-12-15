---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: parked
---
# 2026-12-15 A60b, the app reads the area

**Who:** a coordinator lane started by the main coordinator session (mission skill).
- Part 1 was tier M and part 2 tier L.
- Agents: Explore x2, builder x6, fixer x5, checker x2, reviewer x3.
- Advisor gates: plan and done.

**What:** the map, address search and New lead now read the current area, which is the default area or the area picked on the map. A new lead is tagged with that area when its point and state do not decide it. Storms are imported for each area's data region. The storm readers, walk list, drawer and storm-day notice (one per area and day) read only the current area's region.

**When:** 2026-12-14 to 2026-12-15.
- Part 1: PR #256, merged.
- Part 2: PR #257, on `claude/a60b-storm-regions`.

**Where:** repo RooftecDraft1.
- Client: `app/shell/current-area.ts`, `app/components/MapView.tsx`, `app/shell/lead-sheets/`.
- Server: `server/geocode.ts`, `server/projects.ts`, `server/area-region.ts`, `server/storm/import.ts`, `server/storm/routes.ts`, `server/canvass/walk-list.ts`, `server/map/drawer.ts`, `server/map/watched.ts`.
- Migration: `db/migrations/200_storm_notice_per_area.sql`.
- Records: `docs/tasks/A60b.md` and `docs/changes/2026-12-15-a60b-read-the-area.md`.
- Cost: $0.

**Why:** Carson, 2026-12-14: Missoula first (Kalispell to Hamilton), Sioux Falls kept, and build it for the Owner.

**How:** decisions, with reasons:
- A Sioux Falls area, or no area, behaves exactly as before. That is the hard limit: Sioux Falls tests and values stay as they are.
- The chosen area tags a lead only after the point and the state. The default area is never a guess.
- Only a company with no areas reads Sioux Falls data. An area with no data region reads "unavailable".
- The storm-day notice key is `unique nulls not distinct (company_id, area_id, storm_day)`, so a company with no areas is still told once.
- There is no SECURITY DEFINER function for the import's region list. The table guard lists every definer function, and the owner login already reads every company.

**Lessons:**
- A reused pg parameter used as both a `numeric` column and a float8 argument needs a cast ("inconsistent types deduced").
- A merge with main can delete files a branch edits (the old map in #248). Re-check that the area still reaches every caller after such a merge.
- A map e2e test needs mx2's swiftshader launch and its tile stubs, or the map never becomes ready.

**Open:**
- Do not deploy before A60c's unknown gate.
- An area added in Settings has no data region.
- The supersede cutoff is midnight Central for every region.
- The area switcher has no design.

**Verify again:** `npm run typecheck && npm test`, then `npm run test:integration` with `TEST_DATABASE_URL`, then `npx playwright test tests/e2e/a60b-area.spec.ts`.
