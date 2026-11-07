# Task record: database tests no longer read a number out of an id

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Stop `tests/integration/t11-measurements.test.ts`, "adds nothing to the crew job view: section names only, no measurements or prices", from failing when a random id's hex digits spell 1240 |
| Approved | Carson DeYoung, 2026-11-07, in this session's prompt |
| Goal | Ids cannot match the leak check; the test's intent stands (the crew job view carries section names only, no measurements or prices); no golden fixture value changes |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, from main at 1fbb177 (PR 17 merged); pull request 18 |

## The problem

The test stringified the crew job view and asserted `not.toMatch(/pitch|sq ft|squares|price|1240/i)` on the whole text. The body carries the project id and one id per section, random UUIDs whose hex digits can spell a decimal number. On 2026-11-07 a section id beginning `412405e2` matched `1240` once in three full database-suite runs (Carson's report), with nothing wrong in the code. The odds are small and not zero: a four-digit string fits 17 places inside one UUID's groups, each with 1 in 65,536 odds, and this body held about a dozen ids (arithmetic, not a measurement).

## What changed

- **`tests/integration/helpers.ts`:** `jsonWithoutIds(body)` returns the body as JSON text with every UUID replaced by `<id>`. Only ids are taken out, so every name, label and number in the body is still checked.
- **`tests/integration/t11-measurements.test.ts`:** the crew job view check runs on `jsonWithoutIds(jobs.body)`. Two fixed assertions document the defect: a body with the reported id prefix and an id ending in `1240` passes, and a leak in a section name ("House: Main, 1240 sq ft") still fails the check. The key-shape assertions (the job's seven keys, a section's `id` and `name`) are unchanged.
- **The same exposure in three sibling checks, fixed the same way.** This goes beyond the one test Carson named; each is a one-line change on the same helper, and the hunks can be dropped if the pull request should hold the one test only:
  - `t5-negative.test.ts`, Crew's company view: `/370|420|price|rate/i` on a body with one id. A three-digit string fits 22 places in a UUID at 1 in 4,096 each, so about one run in a hundred would have failed (arithmetic, not a measurement);
  - `t11-estimator.test.ts`, the Estimator's draft quote and pricebook: `/47\.39|4739/` on bodies with dozens of ids;
  - `t11-pricebook.test.ts`, the pricebook as an Estimator sees it: `/43\.10|4310|42\.50|4250|…/`.
- **Not changed:** product code, golden fixtures, constants, CI, the licence list.

## Checks

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2 (installed from apt in this session; the cloud environment has no Docker daemon) and Node 24.22.1, the project's fallback version. CI runs the same tests on PostgreSQL 18 from `ops/postgis`.

| Check | Result |
|---|---|
| The mechanism, in Node: the old check on a body whose section id begins `412405e2-…` | Matches `1240`, a false failure. With ids removed: no match. With a real leak in a section name: still matches |
| `t11-measurements.test.ts` before the change, as a baseline | 23 of 23 pass, 4.2 s |
| The four changed files (`t11-measurements`, `t5-negative`, `t11-estimator`, `t11-pricebook`) | 67 of 67 pass, 11.2 s |
| `t11-measurements.test.ts` with the two regression assertions | 23 of 23 pass, 3.6 s |
| Whole database suite, `npm run test:integration` | 24 files pass, 328 tests pass, 93.9 s. One file skipped, `t9-backups.test.ts` (13 tests): it needs age and rclone on PATH, and rclone is not installed here. CI runs it with its pinned binaries |
| `npm run typecheck` | Pass |
| Secret scan (321 tracked files), licence check (147 production packages, no copyleft), constants check (version 0.5) | Pass |
| CI on PR 18, first run (head 0cb7ae6, run 42405087958) | All five jobs green: Checks on Node 26 and 24, End-to-end (Playwright), Integration (PostgreSQL 18 + PostGIS) and the one-command stack. The database job ran 25 files and 341 tests, all passed and none skipped (`t9-backups` included, with the pinned age and rclone), in 123.6 s, 19:13:16 to 19:15:20 UTC. No review threads |

Exit lines: B1.5 (unauthorized access is denied server-side) and F.3 (correct tenant and role access), which these FX02 checks serve: passed locally. No exit line's meaning changed, and no fixture ID's expected value changed.

## Open items

None for Carson's decision. The three sibling hunks are flagged above for him to keep or drop.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 19:04 UTC (first measured marker: the dependency install) to 19:12 UTC for the change, the local checks and the records; CI 19:12 to 19:15 UTC; this CI line written at 19:16 UTC |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
