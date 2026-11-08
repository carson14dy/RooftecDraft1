# Task record: MX4, canvassing

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | MX4 ([map-storm-expansion.md §8](../plan/map-storm-expansion.md#8-sequencing)): canvassing statuses, notes, activity, assignments, territories, area and storm selection, map and list, navigation link, export of company rows |
| Approved | Carson DeYoung, 2026-11-08: "Build the Rooftec storm and property map" (canvassing: statuses, notes, assignments and history, navigation, territory and export where permitted). Decisions 3 (who may canvass) and 4 (the statuses) are built as proposed in plan §9 |
| Goal | A company's own canvassing on the shared building index, with Do not knock permanent (LP3), a peddler licence on file before anyone knocks (W6), no contact data, and selections that never create leads |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, after MX2 (PR 28) |

## What changed

**Database (migration 024):** three company tables, each with forced row-level security, a guard trigger and the audit trail.
- **`canvass_event`:** append-only statuses, notes and assignments per building. The guard:
  - lets Owner/Admin and Estimators record statuses and notes, and only Owner/Admin assign;
  - assigns only to an active Owner/Admin or Estimator;
  - takes one status at a time per building under a lock;
  - refuses any status after Do not knock (`do_not_knock_permanent`);
  - refuses a door-knock outcome (No answer, Not interested, Interested, Inspection booked) unless the recorder's latest peddler licence has a number and has not ended in the company's time zone (`peddler_licence_required`).
- **`canvasser_licence`:** append-only, recorded by Owner/Admin; the latest row per member counts, and a row with no number withdraws it.
- **`territory`:** a named box from the map's view, optionally assigned. Its area and origin never change; a retired territory stays as it was; an active name is unique per company.

**Permissions:**
- `canvass.read` and `canvass.record` for Owner/Admin and Estimators; `canvass.manage` for Owner/Admin. Crew get none.
- Recorded in [permissions.md](../spec/permissions.md).

**API** (`server/canvass/routes.ts`):
- the company's statuses in a map box (for the dots);
- one building's canvassing, with its history, the caller's licence, the assignable members (Owner/Admin) and directions links;
- recording a status, note or assignment, idempotent by key with the request's SHA-256;
- bulk assignment of up to 500 buildings;
- selections by box, territory, or a storm day's reports within 0.5 to 5 km, with counts by status, residential buildings only;
- territories (list, create from a box, rename, reassign, retire);
- licences;
- the canvass CSV.

**Domain** (`packages/domain/src/canvass.ts`, pure): the six statuses and their words, the knock outcomes, `checkStatusChange`, `licenceCurrent`, `directionsLinks` (Apple Maps and Google Maps with the position only) and `canvassCsv`.

**Screens:**
- **The building drawer** gains a Canvassing section:
  - the status with its date and assignee;
  - six status tiles. Knock outcomes are greyed with the licence words until a licence is on file. Do not knock asks first, then replaces the tiles with "Do not knock is permanent";
  - a note box;
  - the assignment select (Owner/Admin);
  - Apple Maps and Google Maps links;
  - the last ten history lines with who and when.
- **The dots** take the company's status colour as MapLibre feature state, set in the browser from the company's own statuses in view, never in the shared tiles. Every status is also named in words.
- **The Canvass tab**, beside Properties and Storms:
  - **Select:** the map's view, a territory, or a storm day's hail reports within 0.5, 1 or 3 km;
  - **Status tiles** with counts, which filter;
  - **The list** of up to 100 (assignment covers up to 500), each opening the building's drawer;
  - **For Owner/Admin:** assign the selection, save the view as a territory, retire one, peddler licences, and the CSV.
- **The company record export** gains `canvass_event`, `canvasser_licence` and `territory`. Fixing MX2, it also gains `property.building_id`, which PR 28 left out (the coverage test checks tables, not that column).

## Checks

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2, Node 24 and Playwright 1.63.0 against the production build. CI runs the same tests on PostgreSQL 18.

| Check | Result |
|---|---|
| `tests/unit/canvass.test.ts` (7) and `tests/unit/authorize.test.ts` (with MX4's actions) | Pass: the six statuses and words; knocks are the four door outcomes; Do not knock refuses every next status; a knock needs a licence; a licence is current through its last day; directions carry the position only; the CSV has no address or contact column, quotes what needs it and ends with the credit. The Estimator reads and records but does not manage; Crew get none |
| `tests/integration/mx4-canvass.test.ts` (6) | Pass. The Estimator's knock is refused until the Owner/Admin records a licence (the Estimator cannot), and refused again once the licence has ended. Do not knock holds through the route and through a direct insert in the database, and the history refuses an update. A repeated key replays and a reused key is refused. Only Owner/Admin assigns, never to Crew. Selections by box, status, territory and storm day count residential buildings only and make no property. Territory names are unique without regard to case, and a retired one cannot change. Company B sees none of A's canvassing at the same building. Crew are refused, and the CSV is Owner/Admin's only, with the company's rows and the credit |
| `table-guard`, `t9-export-restore` (29) | Pass: the three tables have company_id, forced row-level security and a policy, and the record export covers them |
| `tests/e2e/mx4-canvass.spec.ts` (3), software WebGL | Pass. The Owner/Admin sees the knock tiles disabled with the licence words; after a licence, Interested and a note show in the history. The map asks for the company's statuses in view. The Canvass tab's Interested filter lists the house, and tapping it opens the drawer. An Estimator records Do not knock without a licence, the tiles give way to "permanent", the API refuses a change, and no Assigned-to select shows. On a 390 × 844 phone the tab's tiles are at least 48 px and the page has no sideways scroll |
| `npm run typecheck`; `npm test`; secret scan, licence list and constants checks | Pass: 1,159 tests in 82 files (one skipped file needs a database); no credentials found; 147 production packages, no copyleft; constants match |
| The whole local database suite | 791 pass, 13 skipped, 1 fails: `t14-work-day` test 1, which expects CI's database owner `rooftec` and reads the local owner `postgres` (as before MX4; it passes in CI) |
| Speed on the real import (103,437 buildings) | A storm-day selection, written first as a scan, took 1.4 s; rewritten to start from the day's reports and the spatial index, it takes 68 ms for the same 4,473 buildings. The largest view (0.2° each way, 60,104 buildings) counts by status in 37 ms |
| Screenshots on the real import, 1440 × 900 and 390 × 844 | The drawer's Canvassing section with six synthetic statuses on neighbouring houses, the dots in their colours, the Canvass tab with counts, and the phone's section |

## Limits

- **Territories are boxes** (the map's view). Free drawing of a polygon is not built; the table holds any polygon.
- **No radar-area selection:** it waits for the hail bins (WX-1). Selecting by a storm day uses its reports.
- **A selection lists 500 at most** and assigns those; the count above it is the full number.
- **The licence rule** is W6 as written. Whether anyone knocks for a pilot job is Carson's decision (W6 "Needs Carson decision"); the rule costs nothing until then.
- **No live location, team tracking or leaderboard** (decision 8; the plan's excluded practices).

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 17:53 UTC (reading the plan's MX4 scope) to 18:18 UTC (last local checks and screenshots), alongside MX2's pull request |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
