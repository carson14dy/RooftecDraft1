# Brief: Time zones and rule sets by area (A60c)

Project: Rooftec
Tier guess: L (clocks, the agreement gate, a migration)
Skill stack: Feature build

## Goal
A job keeps the time zone and the rule set of its area. A Missoula job shows its times in Mountain time. Its legal clocks read "unknown" and its agreement stays held, and the Owner sees why: "Montana rules not set yet". A Sioux Falls job works exactly as it does today.

## Why
Carson, 2026-12-14: the focus moves to Missoula, MT, with Kalispell to Hamilton around it, and the Sioux Falls information stays. A60a (PR #247) added areas and pins each project's area and `rule_set_key`, but nothing reads them yet. The clock code still refuses every zone but Central. Montana's cancellation, lien, tax and holiday rules are unknown until Carson and counsel set them. Unknown is not zero (invariant 6): a Montana job must never borrow South Dakota's rules.

## Scope
- In:
  - **Domain** (`packages/domain`, pure functions, no I/O):
    - `formatLocalTime` and `LocalTime` take the US zone abbreviations: Eastern, Central, Mountain, Pacific, Alaska and Hawaii, standard and daylight (EST, EDT, CST, CDT, MST, MDT, PST, PDT, AKST, AKDT, HST).
      - Every other abbreviation is still refused with "never" in the message: GMT, UTC, Z, CET and numeric offsets (CLK-2; `clocks.test.ts:389` stays as is).
      - US zones only: a coordinator choice.
    - A pure rule-set resolver, `ruleSetFor`. Its inputs are the project's pinned `rule_set_key`, whether the project has an area, the area's state, and whether the company has any area. It returns Maybe of the rule set.
      - `SD` gives the signed pack.
      - An area whose rule set is null gives unknown with "<State name> rules not set yet" (for Missoula: "Montana rules not set yet").
      - A key this build does not hold gives unknown.
      - A job with no area in a company that has areas gives unknown with "This job has no area yet, so its rules are unknown".
      - A company with no area rows at all (bootstrapped without `--area`, as every test world is) keeps the signed pack exactly as before A60a. This is the "single-zone company" rule; see Decisions.
      - It never gives SD for a non-SD key.
    - The pack decoder and `RulesPack.timeZone` stay as they are: the literal America/Chicago, so `rules-pack.test.ts:194` holds.
  - **No migration.** A job's zone is its area's `time_zone` (the area is pinned by A60a, and its zone is locked once the area is used), else the company's `time_zone`, read live. Block 210–219 stays reserved and unused.
  - **Server:**
    - The agreement routes resolve the rule set from the project's pin, never from the current or default area.
    - With an unknown rule set, preview and create refuse with 409 `rule_set_unknown` and the reason, before every other check. No agreement or deadline row is written, and the order gate stays held.
    - `GET /projects/:id/agreement` adds the rule-set status as a new key; check first that no test pins the exact shape.
    - The company-vs-pack check (`time_zone_mismatch`) stays as it is, after the new refusal.
    - `localTimes` (`server/clocks.ts`) accepts the US allowlist and does not throw a 500 for another zone on a page read.
    - The project read gives the job's zone.
    - `server/crew-records.ts` reads the company zone instead of the literal.
  - **App:**
    - The Agreement tab shows the reason plainly ("Montana rules not set yet"), with legal clocks reading unknown and no Prepare, while the rule set is unknown.
    - The job pages read the job's zone, else the company's. The America/Chicago literal stays only where no zone is given (the sample build), so the pixel gate stays at 0 different pixels.
    - Words in en and es.
  - **Constants:** a Montana section in `docs/spec/constants.md`, placed before "## Machine-readable values".
    - It uses three-letter IDs `MTR-1` to `MTR-5`, all **Unset** in CLK-6's exact shape, each naming its source to confirm with counsel:
      - the home-solicitation cancellation window (MCA 30-14-501 to 508);
      - its business-day rule (MCA 1-1-216);
      - the lien notice (MCA Title 71, chapter 3, part 5);
      - sales or excise tax (research says Montana has no general sales tax; confirm);
      - the holiday table (MCA 1-1-216).
    - Then `npm run constants`. `rules-pack.generated.ts` must not change, and neither may the pack's sha256.
  - **Records:** new tests, the task record, the change note, CURRENT_STATE and the plan row.
- Out:
  - Montana values of any kind.
  - The map, geocoder, lead sheet, storm box and readers (A60b).
  - Montana public data (A60d).
  - The SPC storm-day literals in `server/map/*`, `server/storm/*` and `server/canvass/walk-list.ts`. They belong to the storm readers and are listed.
  - Rewriting the SQL trigger functions that read `company.time_zone` (the quote's valid-until day, deliveries, commission and others). They are listed.
  - Changing CLK-1 or the company's zone of record.
  - Renaming any Sioux Falls test, fixture or golden value, or editing any existing assertion.

## Decisions
- **Single-zone company rule** (coordinator, 2026-12-15, at the plan gate).
  - **Evidence:** a probe that refused every job with a null rule set failed 121 of 207 integration files (647 tests). Every test world, and the e2e companies made by `bootstrap` without `--area`, have no area rows.
  - **Rule:** a company with no area rows keeps the signed pack, exactly as before A60a.
  - **What stays strict:** once a company has any area (Carson's company has two), a job with no area, or with an area whose rule set is null, is held. Nothing falls back to South Dakota there.
  - **Advisor's alternative:** tag every test world with a Sioux Falls area. It is listed as an open item for Carson.
- **One existing test file gets setup lines** (coordinator with the advisor, 2026-12-15).
  - **Why:** `tests/integration/a15-sweeps.test.ts` gave its world a rules-unknown area for the areas sweep (A60a). Its unlocated jobs are then correctly held (409 `rule_set_unknown`), and two cases fail.
  - **Fix:** setup lines in `fresh()` pin those jobs to SD, as an SD area would at create. No assertion or expected value changes.
  - **Disclosure:** this is a deviation from "no existing test changes", recorded here and in the change note.
- **The pin is read first.** A pinned `SD` key gives SD even without an area, because the pin only ever comes from an SD area at create.
- **Execute is gated too.** A draft prepared before this change cannot start South Dakota clocks on a Montana job. Release-hold, void and cancellation are not gated.
- **No `project.time_zone` column.** The pinned area plus A60a's zone lock already fix a job's zone, and copying the company zone at create would go stale (`t13-agreement-api.test.ts:59-71` changes it).

## Context pointers
- `packages/domain/src/clocks.ts:332-357`, `packages/domain/src/rules-pack.ts:20,140`, `server/rules-pack.ts:16`, `server/clocks.ts:30`
- `server/agreements.ts:929` (GET), `:1036` (preview), `:1052` (create), `:968-970` and `:1081` (zone checks), `:1107` (agreement.time_zone)
- `db/migrations/181_area_tags.sql:103-128` (project area fill and pin), `db/migrations/180_area.sql`
- `db/migrations/110_agreement_rules.sql:82` (the SQL company-zone check, left as is)
- `app/pages/project/*/bag.ts` and `app/pages/project/agreement/bag.ts:175,357`
- Brief and record of A60a: `docs/briefs/a60a-areas-foundation.md`, `docs/tasks/A60a.md`

## Constraints
- No Montana legal, tax, notice or clock values, and no fallback to South Dakota for a Montana job.
- Every existing test and golden value stays unchanged. New behaviour gets new test files.
- The pixel gate and canvas checks show no new differences.
- Stay out of MapView, geocode.ts, the lead sheets and server/city-data.ts (lanes A60b and A60d).
- No new dependencies and nothing that costs money.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test` and `npm run test:integration` pass.
- [ ] New unit tests (`packages/domain/test/a60c-area-clocks.test.ts`): Mountain-time text, with the DST edges in March and November 2027. Sioux Falls text is unchanged. GMT, UTC, CET and offsets are refused. Every resolver branch is covered.
- [ ] New integration tests:
  - a job's zone is its area's (Missoula: America/Denver) and does not change when the default area changes;
  - `local_midnight_after` in America/Denver across the 2027 DST changes;
  - for a Missoula job, agreement preview and create give 409 `rule_set_unknown`, no deadline row is written and the order gate is held;
  - a no-area job in a company with areas is held;
  - a Sioux Falls job's agreement path is unchanged.
- [ ] `npm run constants:check`, `npm run secrets:check` and `npm run licenses:check` pass. The Montana lines show as unset in Settings.
- [ ] On a Missoula job, the Owner's Agreement tab reads "Montana rules not set yet" and has no Prepare. On a Sioux Falls job the tab is unchanged.
- [ ] Pixel gate and canvas checks: no new differences.

## Open questions
- The Montana rule values (all lines unset): Carson and counsel.
- The SQL triggers that still compute local days in `company.time_zone` for a Missoula job, such as the quote's valid-until day. Today that is Central, one hour off Mountain.
- A60a's pin refuses null to a value, so a Missoula job made today stays held even after the Montana rules are set. Recommended: let the rules lane fill a null pin once.
- MNY-4 (the contractor's excise, unset) is company-wide. Scope it by rule set before anyone sets it, or South Dakota's excise would reach a Montana quote.
- The single-zone company rule versus tagging test worlds with a Sioux Falls area.
- Whether the company's zone of record (CLK-1, America/Chicago) should change now that Carson is in Missoula. Changing it today would stop Sioux Falls agreements (`time_zone_mismatch`, migration 110). Needs Carson's sign-off.
