# Task record: A23 engine, Activity and Website on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A23 of the app plan (4.1, `docs/plan/rooftec-app-plan.md`, "A23 · Tools: Activity and Website"), engine only, tier L (amounts by role, the revenue switch, a new table) |
| Approved | The coordinator, 2026-12-10, from its lane queue after A22 merged, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a23-activity-website-engine.md`; the advisor plan gate was passed in round 2 |
| Goal | The brief's acceptance checks: the Activity feed by role with amounts only for `payment.read`; the Money and Audit filters for the Owner or an Admin; needs attention; the Website inquiry counts and list, the first-use visit figures, and the revenue line only with the switch on |
| Branch | `claude/a23-activity-website-engine`, pull request 109 |
| Effort | Recon 2 rounds, plan gate 2 rounds, 2 builds in sequence (Website, then Activity), 1 merge of main, 1 check, 1 review (0 blockers, 5 should-fix, 4 nits), 1 fix round |
| Wall clock | 2026-12-10, from about 02:00 UTC (branch made) |
| Provider wait, user wait | Not measured; user wait 0 (no question was put to Carson) |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. B1.5 (unauthorized access is denied server-side): not run as an exit line. The A23 tests cover the Crew refusal, the Money and Audit refusals, and the amount sweep for this task's routes. No other rev 17 exit line is touched |
| Legal audit | None |

## What was built

- **Migration 091** `db/migrations/091_website_visit_day.sql`: `website_visit_day` (forced row-level security, audit, select only for the app role).
- **Routes:**
  - `server/tools/activity.ts`: `GET /api/tools/activity`, with a registry over `audit_event` and the needs-attention filter;
  - `server/tools/website.ts`: `GET /api/tools/website`.
- **Access and words:** `activity.read` and `website.read` in `server/authorize.ts`; the row codes in `public/words/en.json` and `es.json`; the export list.
- **Tests:** `tests/integration/a23-website.test.ts` and `tests/integration/a23-activity.test.ts`, plus the matrix and export updates.

## Checks

| Check | Result |
|---|---|
| `npm run typecheck` | Passed, exit 0 (`9d82e4b`, after merging main) |
| `npm test` | 206 files: 3,599 passed, 5 skipped, 1 to do (`9d82e4b`) |
| `npx vitest run --config vitest.integration.config.ts` on 10 files (a23-activity, a23-website, t9-export-restore, a15-sweeps, migrations, table-guard, t15-schema, a14-roles, a22-calendar, a47-purge) | 205 passed (`9d82e4b`; local PostgreSQL 16 + PostGIS 3.4; CI runs PostgreSQL 18) |
| `secrets:check`, `licenses:check`, `constants:check`, `words:check` | Passed: 1,935 files clean; 182 production packages, no copyleft; constants match v0.6; 4,502 keys in each language |
| CI on `9d82e4b` (before the fix round) | Success |
| Fix round: `npm run typecheck`, `words:check`, `tests/unit/authorize.test.ts`, integration a23-activity, a23-website, table-guard, migrations, t9-export-restore | Clean; 4,503 keys each; 21 passed; 78 passed |
| Done-gate checks: `npm run typecheck`; integration a23-activity and a23-website | Clean; 29 passed. Includes a real payment recorded through the API (the audit trigger's keys), no repeat row on a second update into the same state, and Website job numbers blank without `project.read` or on a soft-deleted job (this one needed a fix) |
| CI on `51542a2` | Failed: `a53-backups` (Integration 3 of 3) found the app role could read `backup_run.second_copy`, against A53's column rule. The grant was removed, and needs attention reads the run's `status`, which a failed second copy already sets (034) |
| CI on the final head | See pull request 109 |

## Open questions for Carson

See the change note, `docs/changes/2026-12-10-A23-engine.md`, "Open items for Carson". None blocks this task.
