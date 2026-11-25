# Task record: MT0, the map toolbar plan and its first modules

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Carson's map toolbar request (2026-11-25), the setup ahead of Saturday's build: inspect the map code, check the sources live, record Carson's choices, write the plan, and build the layout-independent modules the tools need |
| Approved | Carson DeYoung, 2026-11-25, in this session ("you can do all the setup leading up to it now") |
| Goal | One addendum and two pure, tested modules, so MT1 starts on Saturday on the new layout with the design settled and the maths done |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Effort | Not measured |
| Branch | claude/festive-volta-tbryc3, from main at 4fd481d (PR 32 merged) |

## How it was done

- **Read:** CLAUDE.md, CURRENT_STATE.md, the MX addendum, `app/components/MapView.tsx`, `app/map/layers.ts`, `app/routes/map.tsx`, migration 024 and `server/canvass/`, `server/storm/`.
- **Asked Carson** three questions (layout, first tools, where the tools sit); his answers are in the plan's §1.
- **Checked live (2026-11-25):** the NWS active-alerts and alerts-history queries for South Dakota, SPC's day-1 categorical and hail outlook GeoJSON (HTTP 200 each); that tornado end points are already stored and served; that the territory table already holds any valid polygon.
- **Design:** a clickable mock-up of the tool rail added beside the Maps board on Carson's design canvas "Rooftec" (2026-11-24 look: white cards, IBM Plex Sans), sample data only. The canvas is a claude.ai page, not a repository file.

## What changed

- **`docs/plan/map-toolbar.md`** (new): Carson's choices, what works today, the tool rail and its one-tool state, the measure rule for Carson to confirm, the four tool groups with sources and rules, the code layout, MT0–MT5, Saturday's list and the open decisions.
- **`app/map/geometry.ts`** (new): haversine distance, path length, spherical ring area, point in ring, points in ring, self-crossing check, Douglas–Peucker thinning, a walking order (nearest neighbour then 2-opt), and distances and areas in a contractor's words (never "squares").
- **`app/map/tools.ts`** (new): the rail's reducer (choose, tap, drag, undo, finish, escape, consumed), tool names and hints, measure readings with their caveat, and the drawing layer's GeoJSON.
- **`tests/unit/map-geometry.test.ts`, `tests/unit/map-tools.test.ts`** (new): 38 tests; expected values worked by hand on the sphere.
- **CHANGELOG.md, CURRENT_STATE.md:** the request, Carson's choices and the MT track.
- **Not changed:** screens, server code, migrations, fixtures, constants, dependencies and the plan file itself. Nothing imports the new modules yet.

## Checks

Run in the session on Node 26.13.1 with PostgreSQL 18 + PostGIS from `ops/postgis` (Docker).

| Check | Result |
|---|---|
| Typecheck | Pass |
| Unit and golden tests | 1,197 passed, 1 todo (85 files; 38 new) on main at 4fd481d; after merging main at c06a7ac (PR 33): 1,347 passed, 5 skipped, 1 todo (87 files) |
| Database tests | 787 passed, 18 skipped (805 in 77 files): 786 in the full run, and T9, T13 and T14's dump tests (29 passed) on a re-run with the container's PostgreSQL 18 tools (`PG_DUMP`, `PG_RESTORE`, `PSQL` as CI sets them) |
| Secret scan, licence check (147 production packages, no copyleft), constants check | Pass |
| Exit lines | None changes. No test outside the two new files is affected |
| Browser tests | Not run (no screen changed) |

## Defects

- `npm install` on npm 11.20 rewrote `package-lock.json` (optional build binaries), which made the licence list look stale. Restored from git and reinstalled with `npm ci`; nothing of it is committed.
- The first full database run failed T9, T13 and T14's restore tests with "pg_dump: error: aborting because of server version mismatch": the session's own `pg_dump` is 16.15 against the PostgreSQL 18 server. Not a code defect; CI runs the server's own tools inside the container, and so did the re-run.

## Open items for Carson

1. Name the base for MT1 (plan §2.1 and §8): the app plan's pinned Maps screen, or the three-toolbar branch pushed as a draft. PR 33 (the canvas pin) merged after Carson's answer, so the choice is asked again.
2. Confirm or change the measure wording (plan §4).
3. The rest of plan §9.

## Measures

| Measure | Value |
|---|---|
| Wall clock | About 31 minutes, from the session's start at 21:01 UTC to the commit (clock times in the session) |
| Provider wait, user wait | Not measured |
| Cost | Not measured |
