---
publish: false
type: how-to
project: Rooftec
date: 2026-12-12
---
# 2026-12-12 Local PostgreSQL and e2e setup for Rooftec

**Who:** the documents lane (scribe), from the A34 missions run 2026-12-12.

**What:** How to run the database and end-to-end tests on a local machine with no Docker. Used for the A34 missions.

**When:** 2026-12-12.

**Where:** repo RooftecDraft1. Commands in the repo's CLAUDE.md table.

**Why:** CI runs PostgreSQL 18; local runs used PostgreSQL 16 with PostGIS 3.4 and needed a setup that could run every local check.

**How:**
- Install PostgreSQL 16 and PostGIS 3.4 with apt. Upgrade the postgresql-16 package to match the postgis build.
- Set the e2e environment:
  - `DATABASE_URL`
  - `BETTER_AUTH_URL=http://127.0.0.1:3100`
  - `BETTER_AUTH_SECRET`
  - `ROOFTEC_DB_LOGIN_SECRET`
- Use one fixed value for `BETTER_AUTH_SECRET` and `ROOFTEC_DB_LOGIN_SECRET` for every local run. The database logins are cluster-wide, so a second value breaks the logins of the first. Keep the values in a git-ignored `.env`; never commit them.
- Do not run integration and e2e at the same time. They share the database.
- A git worktree needs its own `npm install` (workspace links).
- Checks run with these commands: `npm run test:integration`, `npx playwright test`, `npm test`.

**Open:** none recorded.

## Decisions for Carson's yes
None.

## Next
- Vault unreachable: no [[links]] added. Link to the A34 notes when filed.
