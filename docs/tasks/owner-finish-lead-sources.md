# Task record: Owner finish, lead sources

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The Owner renames, adds, retires and restores lead sources in Settings > Lists; every stored project keeps its source, and every change is in the audit history. |
| Tier | L (schema). Plan gate passed 2026-12-14. |
| Approved | Carson DeYoung, 2026-12-14 (owner-only direction, "build with the recommended option; he may change it later"), through the coordinator. |
| Branch | `claude/owner-finish-lead-sources`, from main at `58dfee88`. |
| Goal and files | See the [brief](../briefs/owner-finish-lead-sources.md) and the [change note](../changes/2026-12-14-owner-finish-lead-sources.md). |
| Effort, provider wait, user wait | Not measured |
| Wall clock | Not measured |
| Cost | $0: no paid service, no package added. |

## Checks and defects

| Check | Result |
|---|---|
| Before building | A new child table of `project` must be classified in `server/index-delete.ts` (`PURGE_EMPTIED`, read by `a47-purge`) and its purge function (migration 074/090) must delete it; every company table must be in the export (`t9-export-restore` "covers every company table"), carry a tenant policy reading `app_company_id()` once and the `refuse_link_writes` trigger (`table-guard`). PR 247 (`a60a`) tags `project` and 13 other tables with `area_id` in migration 181 and redefines no purge function; the tests it adds or changes that enumerate tables (`table-guard`, `t9-export-restore`, `a12b-roundtrip`, `t13-public-link`) read the schema, so a new company table needs no list edit beyond the ones above. |
| `npm run typecheck` | exit 0 |
| `npm run port:check` | 109 generated files match |
| `npm run words:check` | 7860 keys in each language |
| `npm test` | 6134 passed, 0 failed |
| Integration (local PostgreSQL 16 with PostGIS) | `owner-finish-lead-sources`, `table-guard`, `a48a-w8-counts`, `a19-inquiries`, `owner-reach-lead-contact`, `a47-purge`, `t9-export-restore`, `a47-lists`, `a47-index-screen`: 179 passed; then `owner-finish-lead-sources`, `table-guard`, `a48a-w8-counts`, `a19-inquiries`, `owner-reach-lead-contact`, `a47-purge`, `t9-export-restore`, `a12b-roundtrip`, `t13-public-link`: 173 passed. CI runs PostgreSQL 18. |
| Pixel gate | Not run locally: no generated or design file changed, so no pixel reference should change; CI runs it. |

## Exit lines
None of the rev 17 exit lines is touched.
