# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-06 with T8, photos captured offline and uploaded exactly once. Keep this file short; history lives in git. Session 1's P00 record and the revision 16 wording check are in commit f813097.

## Where things stand

- **Plan and contract:**
  - the active plan is [plan revision 19](docs/plan/rooftec-plan-rev19.md);
  - Carson DeYoung approved CLAUDE.md and [docs/spec/](docs/spec/README.md) on 2026-11-06;
  - Carson's decisions are dated in [CHANGELOG.md](CHANGELOG.md).
- **Authority (Carson, 2026-11-06):**
  - sessions work through the plan's tasks without stopping for approval;
  - they merge on green CI, run deploys and contact outside parties;
  - anything that costs money needs Carson's permission, and accounts stay with Carson (CLAUDE.md).
- **Repository:** carson14dy/SiouxFallsApp, private since 2026-11-06.
- **main:**
  - PR 1 (planning and session 1), PR 2 (Oracle hosting, deploys on demand) and PR 4 (session 2: T2 + T3) are merged;
  - PR 5 (housekeeping) is merged, and PR 3 (the City letter) with it;
  - PR 6 (design draft #1), PR 7 (session 3: T4 + T5), PR 8 (T7), PR 9 (T9, records part) and PR 10 (T6) are merged.
- **Code:**
  - the one-process app scaffold (React Router 8 on Express 5, pg-boss, `/healthz`), with `npm run stack` for the app plus PostgreSQL 18/PostGIS ([T2](docs/tasks/T2.md));
  - the pure pricing engine with golden fixtures FX03–FX05 and the 25-square case ([T3](docs/tasks/T3.md));
  - tenancy, invite-only sign-in (Better Auth), `authorize()`, the audit trail, row-level security and the JSON API, with migration 001 applied at start ([T4](docs/tasks/T4.md));
  - tenant and authorization negative tests ([T5](docs/tasks/T5.md));
  - one idempotent create-or-open path for leads and Projects, with duplicate warnings, lead sources (LP1), accountability, stage statuses, retirement, calls and appointments ([T7](docs/tasks/T7.md));
  - the company record export, the isolated restore with reconcile, and the backup scripts ([T9, records part](docs/tasks/T9-records.md));
  - the first screens: sign-in, the map with OpenFreeMap, properties with address search (City first, Census fallback) or a pin, structures, sections and roof history ([T6](docs/tasks/T6.md));
  - photos: crew assignments, the crew page at `/crew` that works offline, photos saved on the phone first and uploaded exactly once with resumable chunks, one evidence record per photo, and the Owner's recovery of photos left on a phone ([T8](docs/tasks/T8.md));
  - CI covers checks on Node 26 and 24, Playwright, the database tests on PostgreSQL 18 + PostGIS, and the one-command stack.
- **Design draft #1** ([docs/design/](docs/design/README.md), [record](docs/tasks/design-draft-1.md)):
  - the Sioux quartzite palette, Plus Jakarta Sans and a 7/12-gable logo;
  - five mock screens: Project overview with the paperwork clock, Roof history, Measurements, Leads and the crew job view;
  - Carson changes it as he likes; the eight stage names in it are proposals.
- **Domain:** therooftec.com (Carson's). The app's address is **app.therooftec.com**; it needs a DNS A record once the Oracle server exists.
- **City GIS letter (G4):**
  - [docs/correspondence/city-gis-rights-inquiry-DRAFT.md](docs/correspondence/city-gis-rights-inquiry-DRAFT.md), with DeYoung Roofing as sender and Carson signing;
  - addressed to cityofsfgis@siouxfalls.gov, the City's "Contact Civic Analytics" address;
  - **not sent, and not yet in Carson's Gmail:** the Gmail connector failed to authenticate ("does not support dynamic client registration").

## Limits and checks still owed

- `npm run stack` has not run in this cloud environment, which has no Docker daemon. CI runs it on every pull request.
- Local database tests ran on PostgreSQL 16 with PostGIS 3.4; CI runs them on PostgreSQL 18 from `ops/postgis`.
- The production server now needs `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` in `deploy/.env` (infra/oracle/README.md, step 4). The owner account comes from `node server/cli.js bootstrap` (step 7).
- **Milestone P01 is complete:** T1–T5, T7 and T9's records part. FX01's nonvisual parts, FX02 for Owner and Crew, FX03–FX05, retry and concurrency proof, and an isolated restore of records all pass.
- The backup scripts (`ops/backup/`) are syntax checked but have not run against Docker Compose; their first real run is on the Oracle host (T10). Dumps are unencrypted until P02.
- The PostGIS image (`ops/postgis/`) is built on the multi-arch postgres:18.6 image. Its first arm64 build happens on the Oracle server (T10).
- T8 ran in desktop Chromium only. FX12 and A10 on both real pilot phones (low storage, Safari's seven-day eviction, home-screen install) wait for the host (T10).
- No photo is durable yet: `durable_at` is set by T9's backup part, so phones keep every photo until then. Photo originals join the export with that part too; csv/photo.csv already lists them with their SHA-256.
- T10 waits for the Oracle Cloud account, server, GitHub deploy secrets and DNS, all Carson's.

## Inputs and owners

| Input | Owner | Status |
|---|---|---|
| Gmail connector (claude.ai connector settings), to place the City letter in Carson's drafts | Carson | Failing authentication. Alternatively Carson sends the letter himself |
| Oracle Cloud account and server; GitHub secrets ORACLE_HOST, ORACLE_SSH_PRIVATE_KEY, ORACLE_SSH_KNOWN_HOSTS (§2 row 22) | Carson | Not set up; steps in infra/oracle/README.md |
| DNS A record for app.therooftec.com | Carson | After the server exists |
| §2 rows 3, 4 and 6 signatures; row 7 values (overhead, margin, margin floor) | Carson | Provisional or unset. Carson let T4 go ahead before signing (2026-11-06) |
| Constants signatures: money (CPA), pitch and sections (roofing reviewer), clocks (counsel) | Carson arranges | Not yet |
| Design draft #1 (layout, palette, logo) and the eight stage names | Claude drafted; Carson changes | Drafted 2026-11-06; waiting on Carson's changes |
| Password, MFA, recovery and session-length policy (permissions.md open items 1, 2 and 4) | Carson | Better Auth defaults for now (8-character minimum, 7-day sessions); invite links last 24 hours |
| The eight stage names, the lead-source list, the work types and the retirement reasons (data-model.md open items 1, 2 and 5; S44) | Carson | Proposed values in use, marked PROPOSED in migration 002 and packages/domain ([T7](docs/tasks/T7.md)) |
| Rules for merging and unmerging duplicates (A9/S42) | Carson | Not built; duplicates warn and never block |
| F1, the geocoder rule (City first, Census as the fallback) | Carson | Built as written ([T6](docs/tasks/T6.md)) |
| Second restore operator (§2 row 21) | Carson | Unnamed; due before the first real customer record |
| Cloudflare R2 and Backblaze B2 accounts (§2 row 28) | Carson | Not created; due before T9's offsite copies |
| PHO-3 (largest photo, 50 MB) and PHO-4 (low-storage warning, 600 MB), and PHO-1 read per company | Carson | Provisional, set in T8 ([T8](docs/tasks/T8.md)) |
| What Crew see of customer contacts on the job screen (permissions.md open item 3) | Carson | Built showing none: address, work type, stages and sections |
| The golden fixtures' constants-version stamp, 0.2 to 0.3, with no expected value changed | Carson | To confirm on the CHANGELOG line |

## Next

1. **T9's backup part (P02):** encrypted nightly backups of the database and the photo volume, a backup that sets `durable_at`, photo originals in the export, and the restore drill. The R2 and B2 copies wait on Carson's accounts.
2. **Then the rest in plan order:**
   - P02: T10 when the Oracle host exists;
   - Stage C: T11–T15;
   - T16 and T17.
