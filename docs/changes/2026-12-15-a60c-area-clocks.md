## 2026-12-15: A60c, time zones and rule sets by area

Task record: [docs/tasks/A60c.md](../tasks/A60c.md). Branch `claude/a60c-area-clocks`, PR #258. Brief: [docs/briefs/a60c-area-clocks.md](../briefs/a60c-area-clocks.md).

### What changed
- **Domain:** `formatLocalTime` and `LocalTime` accept the US zone abbreviations (EST, EDT, CST, CDT, MST, MDT, PST, PDT, AKST, AKDT, HST). GMT, UTC, Z, CET and numeric offsets are still refused. A pure resolver, `ruleSetFor` (`packages/domain/src/rule-sets.ts`), returns the rule set for a job. The pack decoder and `RulesPack.timeZone` are unchanged.
- **Constants:** a Montana section in `docs/spec/constants.md` with MTR-1 to MTR-5, all Unset, each naming its source to confirm with counsel (MCA 30-14-501 to 508; MCA 1-1-216; MCA Title 71, chapter 3, part 5; sales or excise tax, research says none, to confirm; the holiday table, MCA 1-1-216). The Settings "Montana rules" group shows them as unset. `rules-pack.generated.ts` and the pack's sha256 did not change.
- **Server:** agreement preview and create refuse with 409 `rule_set_unknown` and the reason ("Montana rules not set yet"; "This job has no area yet, so its rules are unknown") before any other check. No agreement or deadline row is written and the order gate stays held. Execute is refused the same way. `GET /projects/:id/agreement` gains a `ruleSet` key. The project read gives `time_zone` (the area's zone, else the company's, read live). `localTimes` accepts the US zones. The 1099 year is read in the company zone.
- **App:** the Agreement tab shows the reason, its legal clocks read unknown, and it offers no Prepare (only when no agreement is on file). Job pages read the job's zone through `app/lib/job-zone.ts` (`useJobZone`). The America/Chicago literal stays only as the sample fallback.
- **Migrations:** none. Block 210 to 219 stays reserved and unused.

### Decisions
- Carson, 2026-12-14: the focus moves to Missoula, MT; the Sioux Falls information stays (brief "Why").
- Coordinator with the advisor plan gate, 2026-12-15: single-zone company rule. A company with no area rows keeps the signed pack, as before A60a. A company with any area holds a job with no area, or with an area whose rule set is null. Nothing falls back to South Dakota. Evidence: refusing every null rule set failed 121 of 207 integration files (647 tests), because every test world has no area rows. The advisor's alternative (tag every test world with a Sioux Falls area) is listed for Carson.
- Coordinator with the advisor, 2026-12-15: `tests/integration/a15-sweeps.test.ts` `fresh()` pins its jobs to SD (4 setup lines; no assertion changed). A deviation from "no existing test changes", disclosed here and in the brief.
- Built by the coordinator: the pin is read first, so a pinned `SD` key gives SD even without an area. Execute is gated too; release-hold, void and cancellation are not gated. No `project.time_zone` column: the pinned area and A60a's zone lock fix the zone. US zones only.

### Checks
- CI on PR #258 at `a0729ea` (after the second merge of main): every job green. Checks (Node 26), End-to-end (Playwright), End-to-end sample build smoke, Integration 1–3 of 3 (PostgreSQL 18 + PostGIS), Pixel gate 1–2 of 2 and Canvas checks 1–4 of 4 (pinned browser image) passed; the stack and OpenTofu jobs skipped (main only / untouched). The final head adds a merge of A60b part 2; its CI is in the PR.
- Local, after merging main: `npm run typecheck` clean; `npm test` 330 files passed, 6160 tests passed (1 expected fail, 5 skipped, 1 todo); `npm run constants:check`, `npm run secrets:check` and `npm run licenses:check` passed; `node scripts/words-check.mjs` 7867 keys in each language.
- Local integration on PostgreSQL 16 + PostGIS: `tests/integration/a60c-area-clocks.test.ts` 7 of 7 passed; `a15-sweeps`, `t13-agreement-api`, `t13-hold`, `a33c2-agreement-read` and `a36a-production` passed.
- Local e2e: `a33c` 6 passed, `a33d` 14 passed, `a60c-area-clocks` 3 passed (`--workers=1`).
- New tests: `packages/domain/test/a60c-area-clocks.test.ts`, `tests/unit/a60c-agreement-rule-set.test.ts`, `tests/unit/a60c-job-zone.test.ts`, `tests/integration/a60c-area-clocks.test.ts`, `tests/e2e/a60c-area-clocks.spec.ts`.
- Re-run: `npx vitest run tests/integration/a60c-area-clocks.test.ts` (needs `TEST_DATABASE_URL`).

### Open items for Carson
- **Single-zone company rule:** a company with no area rows runs every job on the signed (South Dakota) pack, as before A60a. Check that Settings > Areas lists Missoula, MT and Sioux Falls, SD in production; if it lists none, the Montana gate is off.
- The Montana rule values (MTR-1 to MTR-5): Carson and counsel.
- A60a's pin refuses null to a value, so a Missoula job made today stays held even after the Montana rules are set. Recommended: let the rules lane fill a null pin once.
- MNY-4 (the contractor's excise) is company-wide and unset. Scope it by rule set before anyone sets it.
- SQL triggers still compute local days in `company.time_zone` (the quote's valid-until day, deliveries, commission and others). For a Missoula job that is Central, one hour off Mountain.
- Whether CLK-1 (company zone of record, America/Chicago) should change. Changing it today would stop Sioux Falls agreements (`time_zone_mismatch`, migration 110).
- Single-zone company rule versus tagging test worlds with a Sioux Falls area.
- SPC storm-day literals in `server/map`, `server/storm` and `server/canvass/walk-list.ts` are left for the storm readers lane (A60b, A60d).
- A job page opened offline shows the viewer's zone until the job's zone loads.
- A Montana job with an agreement already on file would show it, but execute is refused. None exist.
