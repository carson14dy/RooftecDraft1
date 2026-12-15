# Task record: Owner 10, lead sources as keys

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | `project.lead_source` becomes a key of the company's own lead-source list; existing rows migrate with no data loss; reports, Index list and CSV, export and history keep working. |
| Tier | L (schema). Plan gate passed 2026-12-15: seed the built-ins as list entries and add a real foreign key (advisor), and convert the column by a table rewrite. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction, "build with the recommended option; he may change it later"), through the coordinator. |
| Branch | `claude/owner10-lead-source-keys`, from main at `291d59c`. |
| Goal and files | See the [brief](../briefs/owner10-lead-source-keys.md) and the [change note](../changes/2026-12-15-owner10-lead-source-keys.md). |
| Agents | builder (server and pages), reviewer (no blocker or should-fix; four nits, one taken as a migration comment), advisor (plan gate, done gate). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| `npm run typecheck` | exit 0 |
| `npm test` | 347 files passed, 1 skipped; 6313 tests passed |
| `npm run words:check` | 7947 keys in each language |
| `npm run secrets:check` | 2861 files, no credentials found |
| Database tests (local PostgreSQL 16 with PostGIS) | `owner10-lead-source-keys` (new: migration 280 over a filled database below 280, the seed, the foreign key both ways, a new company seeded), `owner-finish-lead-sources` (updated for the seeded list at revision 1 and the key column), `a48a-w8-counts`, `a15b-commission`, `a47-index-screen`, `t9-export-restore`, `table-guard`, `migrations`, `a60a-areas`, `a19-inquiries`, `t7-projects`, `a47-purge`, `a12b-roundtrip`: 13 files, 236 tests passed. A local full-suite run was stopped unfinished once CI had run it. |
| CI (PostgreSQL 18 + PostGIS) | On `9266715`: the three database shards and the shard-completeness job passed, with checks on Node 26, end-to-end, sample build smoke, pixel gate and canvas checks; 16 passed, 2 skipped by plan (OpenTofu, stack). |
| CI after the done-gate fixes and the merge of main (A60e parts 2 and 4) | On `0e0efd7`: 16 passed, 2 skipped by plan. Main then took owner 8's S3 job files (no lead-source file); merged again, typecheck exit 0. |
| End-to-end (local, `BETTER_AUTH_URL=http://127.0.0.1:3100`) | `a50-settings`, `a29-lead`, `a48b-reports`: 23 passed. Without that variable the local server refused sign-in with "Invalid origin" (an environment setting, not this change). |
| Defects found | The first migration test seeded a retired row without `retired_by` (a test setup error, fixed). |
| Pixel gate | Not run locally: no screen, design or generated file changed. |

## Exit lines
None of the rev 17 exit lines is touched.
