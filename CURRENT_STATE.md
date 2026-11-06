# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-06 by Claude Code session 2 (T2 + T3). Keep this file short; history lives in git. Session 1's P00 record and the revision 16 wording check are in commit f813097.

## Where things stand

- **Plan and contract:**
  - the active plan is [plan revision 19](docs/plan/rooftec-plan-rev19.md);
  - Carson DeYoung approved CLAUDE.md and [docs/spec/](docs/spec/README.md) on 2026-11-06;
  - Carson's decisions that day are dated in [CHANGELOG.md](CHANGELOG.md).
- **Repository:** carson14dy/SiouxFallsApp, private since 2026-11-06.
- **main:** PR 1 (planning, plan revision 19 and session 1) and PR 2 (Oracle Cloud hosting) were merged on 2026-11-06. Deploys run only when Carson presses "Run workflow", and nothing has deployed.
- **Session 2 (T2 + T3):** draft PR 4, on branch claude/admiring-volta-gtlk1p. Code now exists:
  - **T2** ([docs/tasks/T2.md](docs/tasks/T2.md)): the one-process app scaffold (React Router 8 on Express 5, with pg-boss and `/healthz`); `npm run stack` for the app plus PostgreSQL 18/PostGIS; CI; the pre-commit secret scan; and the licence list.
  - **T3** ([docs/tasks/T3.md](docs/tasks/T3.md)): the pure pricing engine, with the golden fixtures FX03–FX05 and the 25-square case.
- **CI:** green on PR 4 (run 42212516065): checks on Node 26 and 24, Playwright, and the one-command stack with PostgreSQL/PostGIS.
- **Also open: PR 3**, "Add the City GIS rights inquiry draft (G4) for Carson to send". Another session opened it at 11:22 UTC on 2026-11-06, from the planning branch. Session 2 did not touch it.

## Limits and checks still owed

- `npm run stack` has not run in this cloud environment, which has no Docker daemon. CI runs it on every pull request, and it passed on PR 4.
- The PostGIS image (`ops/postgis/`) is built on the multi-arch postgres:18.6 image, because the postgis/postgis image is amd64-only. Its first arm64 build happens on the Oracle server (T10).
- T10 also checks Oracle's free-tier terms, disk encryption and the field HTTPS address.

## Inputs and owners

| Input | Owner | Status |
|---|---|---|
| §2 rows 3, 4 and 6 signatures; row 7 values (overhead, margin, margin floor) | Carson | Provisional or unset on docs/spec/constants.md; due before migration 001 (T4) |
| Constants signatures: money (CPA), pitch and sections (roofing reviewer), clocks (counsel) | Carson arranges | Not yet; due before migration 001 |
| Design draft #1 (layout, palette, logo) | Claude drafts; Carson changes | Next task, right after session 2; due before T6 |
| Approval of session 2's work (PR 4) | Carson | Pending; gates session 3 (T4 + T5) |
| Second restore operator (§2 row 21) | Carson | Unnamed; due before the first real customer record |
| Oracle Cloud account and server (§2 row 22) | Carson | Steps in infra/oracle/README.md |
| Cloudflare R2 and Backblaze B2 accounts (§2 row 28) | Carson | Not created; due before T9's live copies |

## Open questions for Carson

1. Review and approve session 2 (PR 4). That approval gates session 3 (T4 + T5).
2. Sign §2 rows 3, 4 and 6, and set the row 7 values, before migration 001 (T4).
3. PR 3 (the City inquiry draft) is yours to review or close.
4. Each spec file ends with an Open items list naming the owner and the task that needs it.

## Next

1. **Design draft #1**, right after session 2 (Carson's decision, 2026-11-06).
2. **Session 3 (T4 + T5)**, after Carson approves session 2: tenancy, authentication and audit, then the tenant and authorization negative tests ([docs/spec/b1-slice.md](docs/spec/b1-slice.md)).
