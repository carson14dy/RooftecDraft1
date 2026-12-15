---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: shipped
---
# 2026-12-15 A60c area clocks

**Who:** Explore x4, builder x4 (T1 domain, T2 constants, T3a server, T3b app), checker x1, reviewer x2, fixer x2. Advisor: plan gate passed (3 calls); done gate pending.
**What:** A Missoula job shows Mountain time and keeps its area's rule set. Montana rules are unset (MTR-1 to MTR-5), so its agreement preview and create refuse 409 `rule_set_unknown` with "Montana rules not set yet", and its Agreement tab has no Prepare. A no-area job in a company with areas is held. Sioux Falls is unchanged.
**When:** 2026-12-14 (Carson's direction) and 2026-12-15 (built). Commits on `claude/a60c-area-clocks`, newest first: 6af5a5a, 696933f, 144904c, 6c23d69, 87710e4 (then f84ad8e, 7f8fe1f, cd7e364, 4832204). PR #258.
**Where:** repo `RooftecDraft1`, branch `claude/a60c-area-clocks`. Domain `packages/domain/src/clocks.ts`, `rule-sets.ts`; `docs/spec/constants.md`; `server/agreements.ts`, `server/clocks.ts`, `server/projects.ts`, `server/crew-records.ts`; `app/lib/job-zone.ts`, `app/pages/project/agreement/`. No migration.
**Why:** Carson moves to Missoula, MT (2026-12-14); Sioux Falls information stays. Unknown is not zero: a Montana job must never borrow South Dakota's rules.
**How:** typecheck clean; `npm test` 330 files, 6160 tests passed; integration a60c 7 of 7 on local PostgreSQL 16 + PostGIS; e2e a60c 3 passed. Re-run: `npx vitest run tests/integration/a60c-area-clocks.test.ts`. CI on PR #258: pending at the time of writing.

## Decisions for Carson's yes
- Single-zone company rule: a company with no areas keeps the signed pack; a company with areas holds unknown rules. Proposed by the coordinator at the plan gate, 2026-12-15. Alternative: tag test worlds with a Sioux Falls area.
- Disclosed test change: `tests/integration/a15-sweeps.test.ts` `fresh()` pins its jobs to SD (setup only). Coordinator, 2026-12-15.
- Montana rule values MTR-1 to MTR-5: Carson and counsel to supply. Nothing set.
- Whether CLK-1 (company zone, America/Chicago) should change. Not changed.

## Next
- Carson and counsel: Montana values (MTR-1 to MTR-5).
- Let the rules lane fill a null pin once (A60a pin refuses null to a value).
- MNY-4 excise: scope by rule set before setting.
- SQL triggers still use the company zone (Central, one hour off Mountain for a Missoula job).
- Storm readers' America/Chicago literals: A60b, A60d.
