# CURRENT_STATE

Rooftec, plan revision 19. Updated 2026-11-06 with design draft #1. Keep this file short; history lives in git. Session 1's P00 record and the revision 16 wording check are in commit f813097.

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
  - PR 5 (housekeeping) is merged, and PR 3 (the City letter) with it.
- **Code:**
  - the one-process app scaffold (React Router 8 on Express 5, pg-boss, `/healthz`), with `npm run stack` for the app plus PostgreSQL 18/PostGIS ([T2](docs/tasks/T2.md));
  - the pure pricing engine with golden fixtures FX03–FX05 and the 25-square case ([T3](docs/tasks/T3.md));
  - CI covers checks on Node 26 and 24, Playwright, and the one-command stack.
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
- The PostGIS image (`ops/postgis/`) is built on the multi-arch postgres:18.6 image. Its first arm64 build happens on the Oracle server (T10).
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
| Second restore operator (§2 row 21) | Carson | Unnamed; due before the first real customer record |
| Cloudflare R2 and Backblaze B2 accounts (§2 row 28) | Carson | Not created; due before T9's offsite copies |

## Next

1. **Session 3 (T4 + T5):** tenancy, authentication and audit; tenant and authorization negative tests.
2. **Then the rest in plan order:**
   - T7, and T9's record export and restore, which close P01;
   - P02: T6, T8, T9 and T10, with T10 when the Oracle host exists;
   - Stage C: T11–T15;
   - T16 and T17.
