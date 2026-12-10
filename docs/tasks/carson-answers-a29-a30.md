# Task record: Carson's answers on A29 and A30

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Build Carson DeYoung's four answers of 2026-12-10 on the open questions of A29's screen and A30. Tier L (a role widens, one migration) |
| Approved | Carson DeYoung, 2026-12-10: "1. yes 2.no, he can read it if he wants but cant change some stuff 3. yes 4. yes" |
| Goal | Sales work their own jobs' calls, visits and outcomes; the General contractor keeps reading typed text; "includes waste" on a first typed total; the Project manager and Sales list a job's photos |
| Files | server/projects.ts, authorize.ts, permissions.ts, photos.ts, project-overview.ts; db/migrations/078_sales_arrived.sql; app/pages/project/lead, app/pages/project/measure, app/shell/lead-sheets; public/words; tests; docs (change note, decision register, open items) |
| Branch | `claude/a30-a29-carson-answers`, on `claude/a29-lead-screen` |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0 |
| Exit lines | F.8 ($0 new spend): passed. Every other exit line was not run as an exit line |

## Checks

- `npm run typecheck`: pass.
- `npm test`: 243 files passed, 1 skipped; 4383 tests passed.
- `npm run words:check`: ok (5385 keys, both languages). `npm run port:check`: 131 files match. `npm run secrets:check`: no credentials.
- `npm run build`, then `npx vitest run tests/unit/client-bundle.test.ts`: 46 passed.
- Integration (PostgreSQL 16 with PostGIS, local): a29-*, a30-*, t8-photos, a15-sweeps, a15-job-scope, t7, migrations, a14: 13 files, 223 tests passed; the new `a29-sales-contacts.test.ts` (8 tests) and the changed `a29-lead-read.test.ts` (12) are among them.
- Playwright (throwaway database, port 3100): `a29-lead.spec.ts` and `a30-measure.spec.ts`: 17 passed.
- Not run: the pixel gate and the canvas checks (the generated files and the design are unchanged); the pinned Chromium image.

## Defects

None open.
