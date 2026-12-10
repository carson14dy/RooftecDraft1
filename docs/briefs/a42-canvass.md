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
3. **The 500 cap in the database:**
   - a check that refuses an assignment past 500 open buildings for one canvasser;
   - a test in the route and the database.
4. **The General contractor reads Canvass** (plan A42 row; the store already says read).
   - `canvass.read` joins his defaults. He gets no `canvass.record` and no `canvass.manage`.
   - The database guards repeat it.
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
6. **W10, a lead started from a door keeps the storm day.** It uses the source Storm opportunity and a storm-day field if the lead record has one. If not, that is the migration's second column.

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
  - the 501st assignment is refused in the route and the database;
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
