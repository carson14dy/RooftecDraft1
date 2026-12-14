## 2026-12-14: Owner finish, lead sources

Brief: [docs/briefs/owner-finish-lead-sources.md](../briefs/owner-finish-lead-sources.md). Branch `claude/owner-finish-lead-sources`. Task record: [docs/tasks/owner-finish-lead-sources.md](../tasks/owner-finish-lead-sources.md).

### Decision
- Carson, 2026-12-14: build with the recommended option; he may change it later. The Owner renames, adds, retires and restores lead sources in Settings > Lists; built-ins keep their keys, a retired source stays on its old leads, and every change is in the history.

### Scope
- `db/migrations/191_company_lead_source.sql` (block 190-199): `company_lead_source` (only changes are stored: a built-in the Owner renamed or retired, and every source he added; forced row-level security, the audit trigger, an Owner/Admin-only write guard, no DELETE grant) and `project_lead_source` (the key of an added source on a project). It does not alter `project`, the `lead_source` enum or `project.lead_source`. `index_purge_project` is replaced with 090's body plus one statement that removes a job's `project_lead_source` row.
- `server/lead-sources.ts`: `GET /api/lead-sources` (every member), `POST /api/lead-sources` and `PATCH /api/lead-sources/:key` (Owner/Admin; 409 on a stale revision, 400 on an empty, too long or duplicate name, 409 when retiring Other; refused while viewing as by the read-only rule).
- Lead create (`server/projects.ts`): the source is an active key of the company's list; a retired one is refused in a plain sentence; an added source is stored as Other plus its name plus the `project_lead_source` row, in the same transaction. A filed inquiry keeps its built-in key whether retired or not. `GET /api/projects/:id` adds `leadSourceKey` and `leadSourceLabel`.
- Reads: Index jobs list, the sources and quotes count reports (grouped by the effective key `coalesce(pls.source_key, p.lead_source::text)`; an added source is its own row), the record export (`csv/company_lead_source.csv`, `csv/project_lead_source.csv`, and `lead_source_key` and `lead_source_label` on `csv/project.csv`). With no stored rows every output is what it was.
- Pages: Settings > Lists is live for the Owner (add, rename on the design's `PG-LIST` sheet, retire, restore); the new-lead sheet offers the active list; the Lead page reads the label from the server. `app/components/NewLeadForm.tsx` (the old map) is left as it is. No file under `app/ui/generated` or `design/` changed.
- Domain: `mergeLeadSources`, `checkLeadSourceLabel`, `activeLeadSources`, `isAddedLeadSourceKey` (pure).
- Words: rows in English and Spanish for each new sentence.

### Checks
`npm run typecheck`: exit 0. `npm run port:check`: 109 generated files match. `npm run words:check`: 7860 keys in each language. `npm test`: 6134 passed. Database tests (local PostgreSQL 16 with PostGIS): the new `owner-finish-lead-sources` file and the neighbours named in the task record passed; CI runs PostgreSQL 18.

### Review follow-up
- `PATCH /api/lead-sources/:key`: only a violation of the label's unique index (`company_lead_source_label`) answers 400 "That name is already in the list"; a primary-key violation on the first change of an unchanged built-in (two tabs at revision 0) answers 409 `stale_revision`.
- `POST /api/lead-sources`: two presses at once with the same key and name: the loser rolls back to its savepoint, re-reads and answers the same 200 replay as a sequential repeat; the same key with another name stays 409 `key_reused`. Both races are in the integration test.
- Overview and Quote frames read `Source:` from the project head's `leadSourceLabel` when the source is added or renamed (`headSourceWord` in `app/pages/project/overview/data.ts`), else the old word, so an added source no longer reads "Other". Materials, Payments, Closeout, Agreement, Production and Measure frames read it the same way now (one helper, six bag files; built-in sources read as before; unit case in `tests/unit/a35a-materials-bag.test.ts`).
- `tests/e2e/a50-settings.spec.ts`: a new test, in which the Owner adds, renames and retires lead sources in Settings > Lists (retired reads as retired, and it holds after a reload), then opens New lead and finds the added and renamed ones in the source picker and not the retired one. Run here against the local PostgreSQL 16 (a50-settings and a29-lead specs: 13 passed).
