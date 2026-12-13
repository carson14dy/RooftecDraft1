---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: M
status: in review (PR 205 open)
---
# 2026-12-13 A48b speed wiring

**Who:** coordinator (tier M). Agents: reviewer and fixer (named in the summary); the other agents are unchecked. No advisor gate (tier M). Scribe: this note.
**What:** The Reports board draws the sections-to-approved-PDF median (Met at 5 minutes or less, or "unknown: no events yet") and draft against measured (a "N of M logged" figure for Owner/Admin, plus a per-roof difference table). Coverage stays off.
**When:** 2026-12-13, branch `claude/a48b-speed-wiring`, PR 205. Commits: `eff58943` (brief), `5815a618` (board), `3e32237e` (review fixes). Recent commits: `git log --oneline -5` at write time.
**Where:** repo RooftecDraft1. Files: `app/pages/reports/values.ts`, `app/pages/reports/client.ts`, `app/pages/reports/ReportsPage.tsx`, `tests/unit/reports-values.test.ts`, `tests/unit/reports-parity.test.ts`, `tests/e2e/a48b-reports.spec.ts`. Records: `docs/tasks/A48b-speed.md`, `docs/changes/2026-12-13-A48b-speed.md`. Uncommitted.
**Why:** A48a part 3 built the speed and draft routes; the board needed to draw them so the W1 exit table's sections-to-PDF median shows on the Reports board (T17, partly).
**How:** Unit `reports-values` 133 then 91 passed; `npm run typecheck` clean; `npm test` 307 files, 5770 tests passed; e2e `a48b-reports` 11 passed (local PostgreSQL 16). CI on PR 205: not reported at write time. Verify again: `npx vitest run tests/unit/reports-values.test.ts tests/unit/reports-parity.test.ts`, then `npm run typecheck`.

## Decisions for Carson's yes
- "Met" at 5 minutes or less for sections to approved PDF. Proposer and source unchecked. (Carson to confirm.)
- Difference cell reads "unknown" when only the draft is missing, and "not measured" only when no measured area exists. Proposer unchecked (the review fix). Reason: invariant 6.
- Draft against measured shows "Owner only." for roles without the full Reports read. Proposer unchecked. Reason: the page asks only at `may.reports` "full".

## Next
- Carson: coverage definition; on-roof minutes stamp; photo durability row; approved-to-sent, approved-to-signed and capture-to-durable board rows (route-only for now); sq ft versus squares.
- Fill in CI results on PR 205.
- Finish steps (vault link, CHANGELOG, check-publish, brain build) skipped: the vault is not reachable at `../dyt-brain`.
