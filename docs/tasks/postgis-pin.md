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
