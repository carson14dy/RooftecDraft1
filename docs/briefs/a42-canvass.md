# Brief: A42, Canvass and the canvass phone (the MX4 work)

Project: Rooftec (porting from Storm Atlas)
Tier guess: L (public data on the canvass map, roles, offline storage on a phone)
Skill stack (DYT Brain, Skill stacks): Feature build, then Screen build
Status: filled in 2026-12-10 after A41 (pull requests 126 and 138) merged, from a recon of `main`; it needs the plan gate.

## Carson's decisions (2026-12-10, word for word)
- 2026-12-10, Carson: "for the mapping I eventually plan on pulling information we have already from storm atlas my local app."
- 2026-12-10, Carson: "its still a work in progress but the property maps section is the most advanced we have got so far. so implement what you want from that into our plan instead of starting from scratch. It can be for mapping and canvassing."

Source of the port: `carson14dy/storm-atlas` `e969d5e` (Storm Atlas `6a338b0`). It is read only, with no submodule, dependency or runtime link. Each ported piece carries a header naming its source file and commit.

## Goal
The `Canvass` board and the canvass phone (`Canvass-Phone`) run on real data: campaigns, walk lists, door results and do-not-knock. The building drawer follows A41's role rule. `CanvassPanel.tsx` and `CanvassSection.tsx` retire.

## Depends on
- A41: the layer seam, the drawer and the live map page.
- A8b: the phone layout.

## Candidates from Storm Atlas (to be confirmed by reading the files at the plan gate)
- **The storm-lead score as named parts** (`storm_leads.py:102-124`): hail at the address, the roof-permit age before or after the storm, and "no roof permit on file since …". The tiers are A at 55 and over and B at 40 and over.
  - The weights are Storm Atlas's numbers. They enter `docs/spec/constants.md` as lines marked "from Storm Atlas, for Carson to confirm" before any code reads them.
  - A permit-based part reads only Roof-tagged rows, as roof age does, and is labelled "inferred".
- **Walk-list order** (`storm_leads.py:451`): score, then hail, then address.
- **The stage and campaign words** (`data/canvass-map.js:6`, `data/map-campaign.js:46`): mapped onto Rooftec's signed door results (W19) rather than replacing them.
- **Storm lead to canvass row** (`data/storm-leads.js:188-208`): the source "Storm opportunity" and the storm day kept on the row (W10).
- **Campaign outline validity and the service-area check** (`data/canvass-map.js:27`).

## Hard rules (plan A42 and the CLAUDE.md public-data rules)
- The canvass tables hold no owner, phone, email or occupancy column.
- What the phone keeps for use with no signal holds no owner name.
- No list is built from owner names. No door result calls or texts anyone.
- Do-not-knock is permanent.
- A door result needs a current peddler licence.
- The assignment cap is 500.
- Canvass is read only for the General contractor, and the canvass phone is not offered to him.

## Acceptance checks (draft)
- [ ] Re-pointed `tests/integration/mx4-canvass.test.ts` and `tests/e2e/mx4-canvass.spec.ts` pass.
- [ ] The score's unit tests use worked figures. An unknown hail size or an unsearched permit source stays unknown, never zero.
- [ ] Both artboards meet "screen done" under the PR 95 pixel rules.

## What exists (recon, 2026-12-10, main after A41b)
- **Server** (`server/canvass/routes.ts`):
  - box statuses, a building's events, recording an event, assign (500 cap in the route only, `:37,:293`, with no test), selection, territories, licences, the CSV export;
  - migration 024 holds `canvasser_licence`, `canvass_event` and `territory`, with no owner, phone, email or occupancy column;
  - do-not-knock permanence and the licence check run in the database (024:105-117) and in the route (`checkStatusChange`).
- **Domain** (`packages/domain/src/canvass.ts`): six statuses, the knock outcomes, `checkStatusChange`, `directionsLinks` (coordinates only), `canvassCsv`.
- **Screens:**
  - the old `/map` Canvass tab with `CanvassPanel.tsx` and `CanvassSection.tsx`;
  - the generated `Canvass` board (73 keys) and `Canvass-Phone` board, both drawn only from sample fixtures;
  - no `/canvass` or `/canvass/phone` route;
  - no offline store.
- **Roles:**
  - `canvass.read` and `canvass.record` go to the Owner, Admins and Sales; `canvass.manage` to the Owner and Admins.
  - The General contractor gets no canvass right on the server, but the permission store (`access.ts` STORE_RULES `canvass`) and the plan ("Canvass is read-only for Jaran") give him read. That is a conflict.

## Split under the size rule (2026-12-10, the lane)
- **A42a, the canvass server and the Storm Atlas port** (`claude/a42-canvass-server`; migrations 152 to 159). Specified below.
- **A42b, the Canvass board live** (the office page, the A41b pattern). It retires `CanvassPanel.tsx` and the `/map` Canvass tab, and then `map.tsx`.
- **A42c, the canvass phone live** (`/canvass/phone` in the A8b phone layout) with its offline store: door results saved with no signal, holding no owner name.

## A42a scope
1. **W19, door results as a list with behaviours** (migration 152).
   - A `canvass_result` reference list holds each result's key, its words, and its behaviours: counts as a knock, needs a peddler licence, locks the building, offers a lead.
   - The six current statuses are seeded, plus "Come back". Do not knock stays locked, and the database trigger keeps its permanence.
   - `checkStatusChange` reads the behaviours.
   - The door-result lists in `docs/spec/data-model.md` and `docs/spec/permissions.md` are edited, with a dated line.
2. **W20, the reason for Do not knock.**
   - Do not knock needs a reason, "Sign posted" or "Asked not to return", in the route and the database.
   - Earlier Do-not-knock events read "reason not recorded".
3. **Superseded 2026-12-10 (see "A42a split and A42a-1 decisions": the cap is per request and a route rule, with no database check). ~~The 500 cap in the database:~~**
   - ~~a check that refuses an assignment past 500 open buildings for one canvasser;~~
   - ~~a test in the route and the database.~~
4. **The General contractor reads Canvass** (plan A42 row; the store already says read). Partly superseded 2026-12-10: the guards (migrations 037 and 038) already hold it, so "the database guards repeat it" is not new work (see "A42a split and A42a-1 decisions").
   - `canvass.read` joins his defaults. He gets no `canvass.record` and no `canvass.manage`.
   - ~~The database guards repeat it.~~ (Superseded 2026-12-10: they already do, as built.)
   - The A14 and A15 sweeps and `authorize.test.ts` are updated.
5. **The storm walk list, ported from Storm Atlas** (`storm_leads.py:102-124`, `:451`; `data/storm-leads.js:188-208`). Header: "ported from storm-atlas e969d5e / Storm Atlas 6a338b0".
   - **The score, pure** (`packages/domain/src/storm-lead-score.ts`): a hail part and a roof part.
     - **Hail:** the largest reported hail at the building on the day, `min(60, 30 × inches)`. An unknown size gives an unknown part.
     - **Roof, from the inferred roof age** (`roofAgeOf`, City permits; always labelled "inferred"):
       - a re-roof after the storm day: −40;
       - 5 years or less before it: −15;
       - 15 years or more: +15;
       - otherwise: 0;
       - no Roof permit at a searched address: +10 ("no City roof record since 2015");
       - outside the City's extent: unknown.
     - **Tiers:** A at 55 and over, B at 40 and over, C below.
   - **The weights are new lines in `docs/spec/constants.md`** (CNV-1 to CNV-n). They are marked "Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm". No code holds a number of its own.
   - **The order:** score, then hail size, then address key. A building with an unknown score sorts after the known ones and is never read as zero.
   - **The route:** `GET /api/canvass/storm-walk-list?day=&limit=` (`canvass.manage`) answers, for the day's opportunity buildings (`app/map/opportunities.ts` rule, run on the server):
     - the building id and point;
     - the score parts with their labels;
     - the tier;
     - nothing else: no owner, no address beyond the City's site address for an Owner or Admin, no phone, no email;
     - Do-not-knock buildings and buildings with an open job left out, and counted only.
   - **Using the list:** the Owner or an Admin turns the list into a territory and an assignment through the existing routes, under the 500 cap. The skip rule "already added for this day" is ported from `storm-leads.js:191`.
6. **Superseded 2026-12-10 (W10 waits for the first task that files a lead from a door; A42a-1 does not build it).** **W10, a lead started from a door keeps the storm day.** It uses the source Storm opportunity and a storm-day field if the lead record has one. If not, that is the migration's second column.

## A42a acceptance checks
- [ ] **Unit:** `storm-lead-score` on worked figures from Storm Atlas's rule:
  - hail 1.25 in plus a roof 16 years old gives 38 + 15 = 53, tier B;
  - unknown hail gives an unknown score, never 0;
  - a re-roof after the storm gives −40.
- [ ] **Unit:** walk-list order and ties.
- [ ] **Unit:** `checkStatusChange` from the behaviours list, with "Come back" included.
- [ ] **Integration** (`tests/integration/a42-canvass.test.ts`, invented data only):
  - "Come back" is recorded and counts as a knock;
  - Do not knock needs a reason;
  - Do not knock stays permanent in the route and the database;
  - ~~the 501st assignment is refused in the route and the database~~ (superseded 2026-12-10: the 501st assignment is refused in the route; the cap is per request and a route rule, with no database check);
  - the General contractor reads and is refused record and manage, and Crew is refused all;
  - the walk list answers each role per the public-data rules: no owner field ever, the site address only for the Owner or an Admin, Do-not-knock and open-job buildings left out;
  - the list is the same when run twice;
  - another company's events never count.
- [ ] **Re-pointed:** `mx4-canvass` (integration and end-to-end), `canvass.test.ts`, `authorize.test.ts`, `a14-roles`, `a15-sweeps`.
- [ ] **Commands:** `npm run typecheck`, `npm test`, `constants:check`, `words:check`, `secrets:check` and `licenses:check` pass.
- [ ] **Data model and permissions:** the door-result lists in `docs/spec/data-model.md` and `docs/spec/permissions.md`, with dated lines.

## Hard rules (unchanged)
- No owner, phone, email or occupancy column in any canvass table.
- No list is built from owner names.
- No call or text from a door.
- A person starts everything: no timer.
- Invented data only.

## A42a split and A42a-1 decisions (2026-12-10, the lane, under "recommended"; plan gate)
- **A42a-1, the rules half, is built first.** A42a-2, the walk list, waits for its own gate. The gate's open points for it:
  - the hail input: a report near the building, or radar;
  - Roof permits only, never new-home rows;
  - zero or several parcels read as unknown;
  - whether the server may run the opportunity rule from `app/map/opportunities.ts`;
  - how "already added for this day" is stored;
  - the constants lines.
- **The 500 cap is per request,** as MX4 built it (`SELECTION_LIMIT`, `server/canvass/routes.ts:37,293`): one assign call carries 500 buildings at most. No rule defines a per-canvasser total, and none is invented. A42a-1 adds the missing route test. The database has no request to check, so the cap stays a route rule, said so here.
- **Roles, as built** (`access.ts` STORE_RULES `canvass`, migrations 037 and 038):
  - the Owner and Admins: read, record and manage;
  - Sales and the Project manager: read and record;
  - the General contractor: read only;
  - Crew: none.
  - A42a-1 proves this with tests and brings `docs/spec/permissions.md` in line (it names neither the Project manager nor the General contractor today), with a dated line.
- **W20, the reason for Do not knock** (migration 152):
  - `canvass_event.dnk_reason` (the request body field is `dnkReason`) holds `sign_posted` or `asked_not_to_return`;
  - the trigger requires it on a new Do-not-knock status event;
  - earlier rows stay null and read "reason not recorded";
  - the route requires it;
  - `CanvassSection.tsx` on `/map` offers the two reasons, so the live screen keeps working;
  - `mx4-canvass.spec.ts` is updated.
- **W19, door results as a list with behaviours** (migration 152):
  - `canvass_result` is a shared reference table, readable by every company, written only by migrations. Each row holds a key, the words key, and the behaviours `counts_as_knock`, `needs_licence`, `locks_building` and `offers_lead`.
  - `canvass_event.status` gets a foreign key to it in place of the check list.
  - The trigger reads `locks_building` and `needs_licence` from it.
  - Rows: the six current results, plus `come_back` (a knock that needs a licence and does not lock).
  - `packages/domain/src/canvass.ts` holds the same list, and a test keeps the two equal.
  - The words, the CSV, `app/map/layers.ts` (dot colour) and `app/styles/old/map.css` get "Come back".
- **W10 (two optional columns on a lead: the job or customer that sent it, and the storm day)** is shared by A19, A29, A41, A42 and A48a. No route turns a door into a lead today. A42a-1 does not build it; the first task that files a lead from a door does (A42b's New lead), and it stays an open item.

### A42a-1 ticket (one builder; the main checkout, branch `claude/a42-canvass-server`)
- **Owns:**
  - `db/migrations/152_canvass_results.sql`;
  - `packages/domain/src/canvass.ts`;
  - `server/canvass/routes.ts`;
  - `app/components/CanvassSection.tsx` and `CanvassPanel.tsx` (only where they list statuses);
  - `app/map/layers.ts` and `app/styles/old/map.css` (Come back only);
  - the words files;
  - `docs/spec/permissions.md` and `docs/spec/data-model.md` (the door-result list and the roles);
  - `tests/unit/canvass.test.ts`, `tests/integration/mx4-canvass.test.ts`, a new `tests/integration/a42-canvass.test.ts`, and `tests/e2e/mx4-canvass.spec.ts`;
  - the export and restore count, if `canvass_result` needs one (a shared reference table, as the City stores do).
- **Checks:** typecheck; `npm test`; `words:check`; `secrets:check`; the integration files above plus `a14-roles`, `a15-sweeps`, `table-guard` and the t9 export test; the end-to-end `mx4-canvass` spec.

## A42a-2, the storm walk list: plan (2026-12-10, the lane, under "recommended"; settles the plan gate's open points)
Branch `claude/a42-canvass-walklist`, stacked on pull request 145 until it merges. Migration 153.

### Inputs, as Rooftec holds them (recon, 2026-12-10)
- **Hail.** Storm Atlas scores `hail_low`, a radar footprint estimate at the address (`storm_leads.py:102-104`). Rooftec stores SPC report points with sizes (`021_storm_data.sql:12-20`) and the MRMS MESH grid apart from them (W11; `server/storm/routes.ts:164-175`).
  - **The hail part** is the larger of the largest reported hail within 1 km and the radar estimate at the building. Each source is named in the part's label: "hail 1.25 in reported within 1 km", "radar estimate 1.00 in (not a hail report)".
  - **An unknown hail part:** a report of unknown size, a radar cell with no echo (-1) or no coverage (-3), or a wind-only building. Never 0 (W11: no echo is "no estimate, not no hail").
- **Roof.** Only completed Roof-tagged permits count (`tagPermit`, with the tag changes from `tagsFor`, and `isCompletedWork`). New-home rows are not used, because Storm Atlas reads roof permits only. The building's parcel comes from `city_parcel_at` (migration 151), and the permits come by the parcel's site address, as the A41 drawer does (`server/map/drawer.ts:195-220`). It is set-based: one parcel query for all buildings and one permit query.
  - No parcel, or more than one: the roof part is unknown.
  - A known address with no Roof permit: +10, "no City roof record since 2015". The City's store is the searched source, as Storm Atlas's `since` is.
  - Outside the City's extent: unknown.
- **The opportunity rule** (`app/map/opportunities.ts`: hail within 1 km at or above STM-1, wind at or above STM-3, a radar cell at or above STM-1) moves as pure code into `packages/domain/src/opportunities.ts`. `app/map/opportunities.ts` re-exports it, so the map and the draft are unchanged, and the server runs the same rule.

### The score, ported from Storm Atlas (`storm_leads.py:102-125`)
- **Hail points:** `min(CNV-2, round(CNV-1 × inches))`.
- **Roof points:**
  - a Roof permit after the storm day: CNV-3 (−40);
  - a Roof permit CNV-4 (5) years or less before it: CNV-5 (−15);
  - one CNV-6 (15) years or more before it: CNV-7 (+15);
  - one in between: 0;
  - none on record at a known address: CNV-8 (+10).
- **Tiers:** A at CNV-9 (55) and over, B at CNV-10 (40) and over, C below.
- **Unknown parts:** a building with any unknown part has an unknown score and no tier. It still lists its known parts. It sorts after every scored building and is never read as 0.
- **Order** (`storm_leads.py:449-452`): score, then hail inches, then the address key, then the building id.
- **The weights** are the new lines CNV-1 to CNV-10 in `docs/spec/constants.md`, in a new section "Canvass storm walk list (from Storm Atlas)". Each is marked "Provisional: Storm Atlas's numbers (Carson's own app), for Carson to confirm". The code reads them from `CONSTANTS` and holds no number of its own. They sit outside the "## Rules pack" block, so the pack and its golden tests do not change.

### The route and the store
- **`GET /api/canvass/storm-walk-list?day=&limit=`** (`canvass.manage`: the Owner and Admins only).
  - The limit is at most 500, the assign cap.
  - The answer has one row per opportunity building: the building id, its point, the parts with their labels, the score or unknown, the tier, the hail inches, and the City's site address (the Owner and Admins only, as `city_parcel_site`).
  - It holds no owner, mailing address, contractor, phone or email.
  - Do-not-knock buildings, buildings with an open job, and buildings already inside a territory made for that storm day are left out and counted.
  - The same answer when run twice.
- **Migration 153:** `territory.storm_day date null`. `POST /territories` takes an optional `stormDay`. "Already added for this day" means inside a territory with that storm day: a spatial test on its outline. This is ported in idea from `data/storm-leads.js:191` (shape, not code).

### Headers
- `packages/domain/src/storm-lead-score.ts`: "ported from storm-atlas e969d5e / Storm Atlas 6a338b0 storm_leads.py:102-125 (score), :28 (tiers), :449-452 (order)".
- The route: "skip rule's idea from storm-atlas e969d5e data/storm-leads.js:191".

### Ticket (one builder, the main checkout, branch `claude/a42-canvass-walklist`)
- **Owns:**
  - `packages/domain/src/opportunities.ts` (moved), with `app/map/opportunities.ts` re-exporting it;
  - `packages/domain/src/storm-lead-score.ts`;
  - `docs/spec/constants.md` (CNV-1 to CNV-10) and the generated files;
  - `db/migrations/153_territory_storm_day.sql`;
  - `server/canvass/walk-list.ts`, registered from `server/canvass/routes.ts`, plus the `stormDay` on territories;
  - `tests/unit/storm-lead-score.test.ts`, `tests/integration/a42-walk-list.test.ts`, and the existing opportunity tests (unchanged results).
- **Checks:** typecheck; `npm test` (the opportunity tests and the draft-map tests unchanged); `constants:check`; the rules-pack test; the integration file; `mx4-canvass`; `a15-sweeps`.

### Acceptance (A42a-2)
- [ ] **Unit:** worked figures.
  - Hail 1.25 in with a roof 16 years old: 38 + 15 = 53, tier B.
  - Hail 2 in with no Roof permit at a known address: 60 + 10 = 70, tier A.
  - A Roof permit after the storm: −40.
  - A wind-only building: unknown score, no tier, sorted last.
  - Two parcels under a building: the roof part is unknown.
- [ ] **Unit:** the moved opportunity rule gives the same rows as before (the existing tests are unchanged).
- [ ] **Integration** (invented data):
  - the Owner or an Admin gets the list; Sales, the Project manager, the General contractor and Crew are refused;
  - no owner field appears in any answer;
  - Do-not-knock, open-job and already-in-a-territory-for-the-day buildings are left out and counted;
  - the same list when run twice;
  - the limit is at most 500;
  - another company's events and jobs never count.
- [ ] Constants check and rules-pack test unchanged.

## A42b, the live Canvass board: plan (2026-12-10, the lane, under "recommended")
Branch `claude/a42-canvass-board`. Contract: `app/pages/canvass/types.ts`. Key table: `docs/tasks/A42-canvass-keys.md`.

### Recon (2026-12-10)
- The board reads 73 keys: 60 of its 64 page keys are live, 4 are off (`pgAsOf`, and `pgDc`/`pgDcOn`/`pgDcNote`, door counts by person, which have no source), and 9 are frame keys. Kit keys come on top of those.
- The door controls are not on the board. They are the shell's building drawer P-101 and the Do-not-knock sheet P-100 (`app/ui/generated/_shell/Sheets.tsx:123-394, :2349-2398`): result tiles, note, assign one building, directions, history and Lead.
  - No live page mounts them.
  - The pattern to copy is the Pipeline's sheet P-23 (`app/pages/pipeline/Pipeline.tsx:156, :228-285`, `app/pages/pipeline/sheets.ts`): a page-built bag overlay (`kitOn`, `kitBd`, …), `m.open("P-101", trigger)`, and `Sheets(v)` in a portal.
  - Generated files are not edited.
- `Canvass.css` holds no sample id, so the client-bundle guard needs no exemption.
- Design literals the live page changes, which become holes before T1:
  - `pgDateLine` (Canvass.tsx:19);
  - `pgAsOfText` (:160);
  - `pgIndexLine` (:339, the building-index line);
  - `pgCsvCredit` (:577);
  - `pgLicHint` (:321, the sample licence date).

### Re-scope: nothing is lost, so nothing retires in A42b
- `/canvass` is added in the office layout, and the nav's Canvass link moves there.
- The old `/map` Canvass tab and `CanvassPanel.tsx` stay, because the board has no control for renaming or reassigning a territory.
- `CanvassSection.tsx` stays, because `BuildingPanel` on `/map` uses it.
- `map.tsx` stays, for the same reasons A41 gave: New lead, Sales' front door, and the building panel.
- The plan row's "retires `CanvassPanel.tsx`, `CanvassSection.tsx`" is not met in A42b. It stays an open item, with a dated line.
- The storm walk list has no board control in the design. It stays a route the Owner calls; a control for it is A42b-2 or a design question for Carson.

### Tickets
- **T0, holes and re-pin.**
  - Holes: `pgDateLine`, `pgAsOfText`, `pgIndexLine`, `pgCsvCredit` and `pgLicHint`. Re-pin `design/canvas/v1/Canvass.dc.html` pixel-identically, as A41b T0 did.
  - Run the hole audit (`tests/unit/repin-text-nodes.test.ts`), then the `canvass-*` pixel cases and the Canvass canvas checks locally in the pinned image.
  - Update the key table.
  - Goes first.
- **T1, values.**
  - Owns `app/pages/canvass/values.ts` with its unit and parity tests.
  - Key coverage. Unknown is shown as unknown. No sample rows.
  - Roles: the Owner and Admins see the manage tools; Sales and the Project manager can record; the General contractor reads only (no tiles, no note); Crew is refused at the route.
- **T2, client and sheets.**
  - Owns `app/pages/canvass/client.ts` and a new `app/pages/canvass/sheets.ts`, with their tests.
  - The P-101 and P-100 bag builders come from `GET /api/canvass/buildings/:id`, plus the owner line by role from the A41 drawer.
  - Writes go through `POST /api/canvass/buildings/:id/events`, with `dnkReason` on Do not knock.
  - Directions open the domain's `directionsLinks` ("your maps app").
  - Lead hands off as `/maps` does (`/map?building=`) until the A29 sheet lands.
- **T3, the map.**
  - Owns an optional `canvass` and `onView` pass-through in `app/pages/maps/MapHost.tsx`, so `/maps` is unchanged when they are absent; MapView already takes both.
  - The canvass status dots, and the selection by "This map view".
  - Test on both pages.
- **T4, the page, the route, the link and the tests.**
  - Owns `app/pages/canvass/CanvassPage.tsx`, `app/routes/canvass.tsx`, `app/routes.ts`, the Canvass line in `app/shell/links.ts`, the words, `tests/e2e/a42-canvass.spec.ts`, and the port-isolation entry.
  - Depends on T0 to T3.
- T1, T2 and T3 run in parallel after T0. Their files are disjoint.

### Acceptance (A42b)
- [ ] The Owner opens `/canvass`, selects buildings, assigns them (500 or fewer per request), saves a territory, adds a licence and downloads the export, all on real data (end-to-end).
- [ ] From the drawer:
  - Sales records "Come back" and Do not knock with a reason;
  - the General contractor sees the drawer read-only;
  - Crew cannot open `/canvass`.
- [ ] The drawer shows the owner line only as the A41 drawer answers each role. No call, text or mail action.
- [ ] No owner name in anything the page stores. The page stores nothing offline; that is A42c.
- [ ] The guards pass: `port-isolation`, `client-bundle`, `design-leftovers` and `repin-text-nodes`. The `canvass-*` pixel cases and the Canvass canvas checks pass in the pinned image. `mx4-canvass` passes on the old tab.
- [ ] Typecheck, `npm test`, the database suite and words pass.

### Plan gate, A42b (2026-12-10): conditions settled
- **The drawer path is proven** by a reverted spike.
  - The page opens `m.open("P-101", trigger)` and `m.open("P-100", …)` with a page-built overlay (`kitOn`, `kitBd`, `kitDk`, and `kitSheetS`/`kitSheetId`/`kitSheetTitle`/`kitSheetW`/`kitCloseAria` while P-100 is open).
  - The overlay is gated on `office.shp`. `Kit(v)` and `Sheets(v)` are portalled to the body.
  - Neither `live.ts` nor `manager.ts` needs an entry. `port-isolation` needs one allowlist entry, like the Pipeline's.
  - P-100 replaces the drawer, so after Save the page reopens P-101 itself (the design's `kitDnkFrom`).
- **Sample text in P-101** (`Sheets.tsx`): l.158 "Not in the index", l.166 the class, l.182 "May 3, 2025", l.229 "Radar history starts Oct 14, 2020", l.374 ". Carson assigns buildings.", l.391 "No address yet… The index is incomplete."
  - Holes there re-pin `design/canvas/v1/_Shell.dc.html`, which is pixel-identical but touches every board's generated shell.
  - The lane decides (2026-12-10, "recommended"): those holes are a separate first ticket, **T0s**, with the full pixel gate and the canvas checks run locally in the pinned image before the push. A dated line names it as a shell re-pin.
- **P-101 is also the Maps design's building drawer.** Its `owner`, `occ` and `ownerOn` slots are filled from the A41 drawer answer, with "City data as of" and the credit. A41b's dated line "the board has no slot for the owner line" was true of the board only; it is corrected here.
  - The bag builder lives where `/maps` can reuse it: `app/pages/shared/building-drawer.ts`.
  - Moving `/maps` to P-101 is a follow-up.
- **The nav's Canvass link stays on `/map?tab=canvass`.** The board's territory area links there for renaming and reassigning, because only the old tab has them. `/canvass` is reached from the board's own links and the page address, and the nav moves when those controls exist.
- **Board text that would be untrue:**
  - "The download is recorded in Activity": the export gains an audit row (T2, `server/canvass/routes.ts`).
  - The file list: its lines become holes in T0 (the page's own board, `Canvass.dc.html`) and are filled from the real columns.
  - The scope is the whole company's file: the popup says so.
  - "No names, phones or emails" is true for owners. The file holds the canvasser's name, so the line becomes a hole saying "No owner names, phones or emails".
- **Controls:**
  - Saving a territory: "This map view" only, as a box.
  - Retiring a territory: live.
  - Renaming and reassigning: on the old tab.
  - A selection mode the server lacks is hidden.
- **Roles.**
  - A42a-1's database test proves the General contractor reads Canvass, through the store's defaults. T1's unit test pins each role's page and drawer, and what a 403 shows.
  - Sales' own licence reads "unknown" until a building opens, never "no licence".
- **`GET /territories` returns `stormDay`** (T2).
- **T3:** `MapView` already takes `canvass` (`MapView.tsx:93`) and `onView` (`:95`). `MapHost` passes them through when given. `a41-maps` is rerun, and `/maps` is screenshotted.
- **Acceptance additions:**
  - a Spanish render test;
  - screenshots the lane reads itself (Owner, Sales and the General contractor with the drawer open, at 1440 and 390);
  - on screen: Do not knock locked with its reason, the licence refusal, and the 501 message;
  - no visible control that does nothing.
