# Task record: job pins coloured by pipeline step, storm opportunity leads and lead sources in Draft 1

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Pins on the real map coloured like the pipeline, automatic storm opportunity leads, and the lead sources, in the "Rooftec Draft 1" artifact's Maps board |
| Approved | Carson DeYoung, 2026-11-29: "I want the pins to be colored like they are labeled in the pipeline and what stage we are on with that current address…", the two rule changes (real data in the private draft; "it isn't a full lead yet"), and his four answers (each the recommended option). All are in the decision register, part G |
| Goal | Each job in the app's Pipeline shown on a real Sioux Falls house in its step's colour and badge; every building near a qualifying storm report or under radar hail of 1 in or more listed as an opportunity lead for that day; calls, website, ads, canvassing, referrals and word of mouth as full Leads |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 34) |

## What was built

- **Job pins.**
  - **Look:** each job is a pin in the pinned pin look, with its step's `rts-<step>` badge and colour (the 12 pinned steps) and the P-number digits.
  - **Step:** the pin follows the step the board holds now, so a moved step recolours it, and a retired job shows Lost & Dead.
  - **Approximate places:** a pin not placed on its address has a dashed ring and a ≈ tag, and its card says "Approximate place: address not found on the map" and where it was put.
  - **The card:** the step, the address, the accountable person and next action, "Open the job" and "Open its panel". It never shows an amount.
  - **Layout:** pins follow K11 (never under a control) and the phone layout.
- **Placing the jobs.**
  - **Geocoding:** a new draft:pack step sends each address line, and nothing else, to the U.S. Census Bureau geocoder, then to Nominatim only when Census finds nothing (one request a second, a generic User-Agent).
  - **Matching:** a match counts only when its street line is the one asked. A point goes on an index building only when that building is clearly the job's (15 m or less, the next at least 1.5 times as far), and never on the company's own building.
  - **Fallback:** when nothing is found, the job's own place words or its quadrant of the city choose a real residential building, flagged approximate.
  - **Result:** 18 pins, 1 exact (P-1001, on the street at its address) and 17 approximate, because the sample street lines are invented. P-1037 is a callback with no step and is not pinned.
  - **Storage:** the result is `.draft-pack/map/jobs.json`, git-ignored.
- **Storm opportunity leads** (`app/map/opportunities.ts`, pure).
  - **The rule:** a building of the index becomes an opportunity lead for a day if it is within 1 km of a hail report of 1 in or more (STM-1), within 1 km of a wind report of 58 mph or more (STM-3), or under radar hail of 1 in or more.
  - **Unknowns:** hail of unknown size and wind of unknown speed never qualify, and each such report is named in the list.
  - **Left out:** Do-not-knock buildings make no row. A house with an open job gets a storm-day note on its job card instead of a row. Past customers are marked.
  - **One row each:** one row per building per day, and a merge is idempotent.
  - **On the map:** a clustered blue layer, with a binoculars badge with an S from zoom 16, and a "Storm opportunity leads" Layers row.
  - **The list:** in the Storms tab, grouped per qualifying report and radar band, with "Show on the map", "Show its buildings" and "File as a lead".
  - **Wording:** the list always says it is an opportunity for a lead, not a lead, that nobody is contacted, and "A reason to look, not proof that any roof was damaged."
  - **Counts:** Jul 9, 2025 gives 8,817 opportunity leads.
- **File as a lead** opens the pinned new-lead sheet set to the source "Storm opportunity", the storm day and the building. The house then gets a Leads pin and leaves the list.
- **Lead sources:**
  - The domain list adds Ad, Word of mouth, Canvass and Storm opportunity (12 in all), and every source starts in Leads.
  - The server refuses the four new sources until the migration that adds them to the database enum.
  - In the draft, the door toast no longer says "Added to Opportunity Leads.", and the Pipeline's Opportunity Leads no longer count Interested doors (`draft/part-g.ts`, draft layer only).
- **Roles:**
  - The General contractor sees only his 9 jobs' pins and no opportunity leads.
  - Sales sees every pin and the list, but not the Do-not-knock count.
  - No amount shows anywhere on the Maps page.

## Files

- **New:** `app/map/opportunities.ts`, `draft/part-g.ts`, and the tests `opportunities`, `lead-sources` and `part-g`.
- **Changed:**
  - in `app/map/`: `layers.ts`, `live-map.ts` and `pack.ts`;
  - in `draft/`: `live-maps.ts`, `live-maps-view.ts`, `live-maps.css`, `main.ts`, `pack-load.ts`, `pack-check.mjs` and `smoke.mjs`;
  - `packages/domain/src/leads.ts`, `scripts/draft-pack.mjs` and `server/projects.ts`;
  - the tests `draft-pack-check`, `live-map`, `live-maps-logic`, `map-layers` and `map-pack`.
- **Not changed:** generated, legacy and canvas files; constants.md and golden fixtures; migrations; no dependency added. No real address, coordinate or building id is in a tracked file; the one geocoder answer quoted in a comment is a synthetic example.

## Reviews and fixes

| Round | Found | Result |
|---|---|---|
| Code review | 17 | Fixed. Among them: rows not removed when a building stops qualifying, Enter on a pin doing nothing, the server accepting sources the database cannot store |
| UX review | 19 | Fixed except one, which is left to Carson: centring the start view on the jobs. Among the fixes: approximate pins looking exact, 8,816 rows of coordinates (now grouped by report), the General contractor seeing every pin, a sideways phone's card actions under the credits |
| Adversarial check | 9 (2 medium) | 8 fixed with tests that fail on the old code. The 2 medium: a retired job's pin not showing the board's step, and Interested doors still counted as Opportunity Leads on other boards. 1 left open (L6, below) |

The adversarial check recounted the rule by brute force on all eight packed days and matched exactly: 1,579, 239, 4,760, 5,758, 8,816, 100, 3,190 and 0 rows (Jul 9 is 8,817 after the fix that freed P-1001's building).

## Checks (on the final tree, run by me before the commit)

| Check | Result |
|---|---|
| `npx tsc --noEmit -p .` | no output, exit 0 |
| `npx vitest run tests/unit` | 89 files; 1,489 passed, 5 skipped |
| `npm run port:check` | 110 generated files match a fresh port |
| `npm run licenses:check` | current, 156 production packages, no copyleft |
| `npm run secrets:check` | 1,029 files, no credentials |
| `npm run constants:check` | matches constants.md |
| `npm run draft:build` | 29 pages; draft:check passed, 207 files, 28.74 MB |
| `node draft/smoke.mjs --no-links Maps` | passed in 407 s, 0 page errors, 0 outside requests. Pins line: 18 pins (17 approximate; P-1001 moved to Install and its pin recoloured), 8,817 opportunity leads drawn in 6 groups at 1440 and at 390; Sales 18 pins with the list; General contractor 9 pins, no list |
| MT5 phone verify (the refix round, same files) | 0 failures, 0 outside requests, 0 errors |
| Desktop 1440 × 900 | changes now, as the pins are drawn; new baselines were taken, and a rerun gives 0 px difference |

## Exit lines

- O4 (saved-property pin shows its step): built on the real map in the draft.
- Invariant 6 (unknown is not zero): unknown hail sizes and wind speeds never make an opportunity lead, and are named.
- Part G's rules: opportunity leads are never contact and never claim damage; nothing is sent.

## Effort

| Field | Value |
|---|---|
| Wall clock | The workflow took 4 h 42 min (16,946,325 ms), with 6 agents and 670 tool calls. The design scout before it took 13 min (794,089 ms), with 5 agents |
| Provider wait | not measured |
| User wait | not measured |
| Cost | not measured; Carson covers his own model usage. Nothing was bought. Hosts contacted: geocoding.geo.census.gov and nominatim.openstreetmap.org, with address lines only |

## Open

- **Needs Carson decision (D11):** how a filed storm opportunity counts for commission. The sheet says "Lead from: not set. Carson decides how a filed storm opportunity counts (D11)."
  - *Decided 2026-11-30 (Carson): "It's the same as a canvassing lead. Company leads will be less." Built 2026-12-07 ([record](map-open-view-d11.md)): filed by Sales, COM-4; by anyone else, COM-3.*
- **Needs Carson decision:** whether the map should open centred on the jobs rather than the city.
  - *Decided 2026-11-30 (Carson): around the device's location, or the company's (MAP-1). Built 2026-12-07 ([record](map-open-view-d11.md)).*
- 17 of 18 pins are approximate, because the sample addresses are invented streets. Real customers' addresses will place exactly.
- The Pipeline's website form, booking and referral rows still sit in Opportunity Leads as pinned. Part G makes them full Leads, which needs P-numbers from the server. The Index's "Opportunity Leads, not filed yet" list and the Dashboard tile still count the sample's door leads.
- L6: a lead filed through the ordinary New lead sheet has no pin until the server places it by its address.
- The snap thresholds (15 m, 1.5 times) are a session choice.
- The server needs a migration for the four new sources, and storage for opportunity leads (the server step).
- Crew has no "View as" entry in the draft, so Crew's view was not tested.
