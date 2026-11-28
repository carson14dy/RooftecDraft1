# Task record: PostGIS pinned to the build for PostgreSQL 18.6

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Fix the database image so it starts again: CI's one-command stack job failed on draft PR 31 at the PostGIS extension |
| Approved | Carson DeYoung, 2026-11-15, in this session ("go ahead and fix it") |
| Goal | `ops/postgis/Dockerfile` builds an image whose PostGIS loads on its PostgreSQL, the same on amd64 and arm64; nothing else changes |
| Files | `ops/postgis/Dockerfile`, this record, CHANGELOG.md, CURRENT_STATE.md |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/fix-postgis-pin, from main at 7bf00af |

## The problem

On 2026-11-15 the stack job's database stopped at `CREATE EXTENSION postgis`:

```
could not load library "/usr/lib/postgresql/18/lib/postgis-3.so": undefined symbol: heap_datum_check
extension script file "postgis--3.7.0.sql"
```

The base image is pinned to `postgres:18.6` by digest, but the two PostGIS packages were installed from the PostgreSQL apt repository without a version. The repository now serves PostGIS `3.7.0+dfsg-1.pgdg13+2`, built for PostgreSQL 18.7. It was released after main's last green run (2026-11-08), so every fresh build of the image fails, on main and on every branch. The change in PR 31 did not touch `ops/` or `.github/`.

## What changed

- `ops/postgis/Dockerfile` installs `postgresql-18-postgis-3` and `postgresql-18-postgis-3-scripts` at `3.6.4+dfsg-2.pgdg13+1`, set by the build argument `POSTGIS_VERSION`, with a comment that the base image and the pin move together.
- The PostgreSQL apt repository (`trixie-pgdg`, read 2026-11-15) still lists 3.6.4 for both amd64 and arm64. Its dependencies (`libgdal36` and the rest) come from Debian trixie.

## Checks

| Check | Result |
|---|---|
| CI on this pull request: one-command stack, the database suite, Playwright (all three build `ops/postgis`) | See the pull request; this environment has no Docker daemon, so the image was not built here |
| `npm run secrets:check` | Pass |

Defects: none found beyond the one fixed.

## Open items

- When the base image moves to PostgreSQL 18.7 or later, move this pin to the matching PostGIS build in the same commit.
- If the repository drops 3.6.4 from its index, the same build is kept at apt-archive.postgresql.org.

## Time and cost

- Wall clock: about 15 minutes. Provider wait and user wait: not measured.
- Cost: $0. No new dependency or service.

## 2026-11-28: moved to PostgreSQL 18.7 with PostGIS 3.7.0

- **Cause.** CI on draft PR 38 (A3) failed at the image build: `Version '3.6.4+dfsg-2.pgdg13+1' for 'postgresql-18-postgis-3' was not found`. The PostgreSQL apt repository (`trixie-pgdg`, read 2026-11-28) now lists only 3.7.0 builds (`3.7.0+dfsg-1.pgdg13+1`, `-1.pgdg13+2`, `-2.pgdg13+1`) for amd64 and arm64. Every fresh build of the image failed, on main and on every branch. PR 38 did not touch `ops/`.
- **Change.** `ops/postgis/Dockerfile` moves the base and the pin together, as its comment asks: `postgres:18.7-trixie@sha256:64c8b0d31e4ab6ea665e8426ea406a94bf52de3c05b3a4a8bf713704eefa9328` (the multi-arch index digest, read from mirror.gcr.io because Docker Hub's pull limit for this machine was spent, and equal to the digest Docker Hub lists for the tag) and `POSTGIS_VERSION=3.7.0+dfsg-2.pgdg13+1`.
- **Checks (2026-11-28, this session, amd64).** The image built from a copy of `ops/postgis` that pulls the same digest from mirror.gcr.io. It reports `PostgreSQL 18.7 (Debian 18.7-1.pgdg13+5)`; `create extension postgis` works and `postgis_full_version()` gives `POSTGIS="3.7.0 1fdbb1c"`. The database suite result is in CHANGELOG.md's entry for this change. arm64: the 3.7.0 package is in the arm64 list; the arm64 build itself runs on main's stack job.
- **Database suite on 18.7 + 3.7.0 (2026-11-28, measured locally, recorded by the A4 session).** The full integration suite against the new image: 786 passed, 18 skipped, 1 failed. The one failure was the restore test's own tool: the host's `pg_dump` is 16.15 and refuses an 18.7 server. With `pg_dump`, `pg_restore` and `psql` run inside the container, as CI does (`PG_DUMP=docker exec pg pg_dump` and the rest), `t13-public-link`, `t14-review-f13` and `t9-export-restore` gave 29 of 29 passed. CI's database and end-to-end jobs on `3b68546` passed.
- **Moving to a new minor version.** 18.6 to 18.7 is a minor release: the data directory is compatible, so no dump and restore. No production database exists yet.
- **Not chosen.** Keeping 18.6 and fetching 3.6.4 from apt-archive.postgresql.org would keep an outdated build and add a second package source, and the next base-image move would need this change anyway.
- Wall clock: about 30 minutes. Cost: $0.
