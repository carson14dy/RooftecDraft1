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
    - `formatLocalTime` and `LocalTime` take the abbreviation of any IANA zone that SQL gives (MST, MDT, CST, CDT and so on). They still refuse GMT, UTC, UT, Z and numeric offsets (CLK-2: never a zone the customer does not live in).
    - A rule-set resolver: key `SD` gives today's pack. Null, or a key this build does not hold, gives unknown with a plain reason naming the state ("Montana rules not set yet").
    - `RulesPack.timeZone` widens from the literal to an IANA name. The SD pack still decodes to America/Chicago.
    - Sioux Falls output stays byte for byte as today.
  - **Migration block 210–219:** `project.time_zone` is pinned at create from the project's area zone, else the company zone. Existing rows are backfilled by a column rewrite (Sioux Falls jobs get America/Chicago). The column joins the A60a pin, so it never changes after create.
  - **Server:**
    - The agreement routes resolve the pack from the project's pinned `rule_set_key`, never from the current or default area.
    - With an unknown rule set, preview and create refuse with 409 `rule_set_unknown` and the reason. No deadline row is written, and the order gate stays held.
    - `GET /projects/:id/agreement` returns the rule-set status, and its local times use the project's zone.
    - `localTimes` (`server/clocks.ts`) accepts any zone abbreviation and refuses GMT, UTC and numeric offsets.
    - The server's own zone check compares the project's zone with the pack's zone.
    - `server/crew-records.ts` reads the company zone instead of a literal.
  - **App:**
    - The Agreement tab shows the reason plainly and offers no Prepare while the rule set is unknown.
    - The job pages read the project's pinned zone, else the company's. The America/Chicago fallback stays only where no zone is given, as in the sample build, so the pixel gate stays at 0 different pixels.
    - Words in en and es.
  - **Constants:** Montana lines in `docs/spec/constants.md`, all **Unset**, each naming its source to confirm with counsel:
    - home-solicitation cancellation window (MCA 30-14-501 to 508);
    - its business-day rule (MCA 1-1-216);
    - the lien notice (MCA Title 71, chapter 3, part 5);
    - sales or excise tax (research says Montana has no general sales tax; confirm);
    - the holiday table (MCA 1-1-216).

    Then `npm run constants`.
  - **Records:** tests, the task record, the change note, CURRENT_STATE and the plan row.
- Out:
  - Montana values of any kind.
  - The map, geocoder, lead sheet, storm box and readers (A60b).
  - Montana public data (A60d).
  - The SPC storm-day literals in `server/map/*`, `server/storm/*` and `server/canvass/walk-list.ts`. They belong to the storm readers and are listed.
  - Rewriting the SQL trigger functions that read `company.time_zone` (quote validity day, deliveries, commission and others). They are listed as an open item with a reason.
  - Changing CLK-1 or the company's zone of record.
  - Renaming any Sioux Falls test, fixture or golden value.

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
- [ ] New unit tests: Mountain-time text, with the DST edges in March and November 2027. Sioux Falls text is unchanged. GMT, UTC and offsets are refused. The resolver gives SD → pack, null → unknown "Montana rules not set yet", and never SD for a non-SD key.
- [ ] New integration tests:
  - `project.time_zone` pin and backfill;
  - `local_midnight_after` in America/Denver across the 2027 DST changes;
  - for a Missoula job, agreement preview and create give 409 `rule_set_unknown`, no deadline row is written and the order gate is held;
  - a Sioux Falls job's agreement path is unchanged.
- [ ] `npm run constants:check`, `npm run secrets:check` and `npm run licenses:check` pass. The Montana lines show as unset in Settings.
- [ ] On a Missoula job, the Owner's Agreement tab reads "Montana rules not set yet" and has no Prepare. On a Sioux Falls job the tab is unchanged.
- [ ] Pixel gate and canvas checks: no new differences.

## Open questions
- The Montana rule values (all lines unset): Carson and counsel.
- The SQL triggers that still compute local days in `company.time_zone` for a Missoula job, such as the quote's valid-until day. Today that is Central, one hour off Mountain.
- Whether the company's zone of record (CLK-1, America/Chicago) should change now that Carson is in Missoula. Changing it today would stop Sioux Falls agreements (`time_zone_mismatch`, migration 110). Needs Carson's sign-off.
