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
