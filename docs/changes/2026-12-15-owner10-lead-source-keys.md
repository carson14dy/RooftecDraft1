## 2026-12-15: Owner 10, lead sources as keys

Brief: [docs/briefs/owner10-lead-source-keys.md](../briefs/owner10-lead-source-keys.md). Branch `claude/owner10-lead-source-keys`. Task record: [docs/tasks/owner10-lead-source-keys.md](../tasks/owner10-lead-source-keys.md). Follow-up to PR 254 ([note](2026-12-14-owner-finish-lead-sources.md)), open item "Owner finish: lead sources" 2.

### Decisions
- Carson, 2026-12-14: build with the recommended option; he may change it later. `project.lead_source` is the source's key in the company's own list (a foreign key to `company_lead_source`), so a source the Owner added is stored as itself, not as Other plus a side row.
- Carson, 2026-12-14: build with the recommended option; he may change it later. The 13 built-ins are stored rows of every company's list (revision 1, no person named), seeded for every existing company by the migration and for every new company by a trigger; the seed inserts are in the audit history.
- Coordinator (plan gate, 2026-12-15): the existing rows are converted by a table rewrite (`alter column ... type text using`), not an UPDATE, so no project's `updated_at`, `revision`, area tag or audit trail moves. `project_lead_source` rows and `lead_source_other` stay as history; the `lead_source` enum type stays.

### Scope
- `db/migrations/280_project_lead_source_key.sql` (block 280-289): `company_lead_source.created_by` nullable for a seeded built-in only (check `company_lead_source_added_by_person`); `seed_company_lead_sources()` and the `company_seed_lead_sources` trigger on `company`; `project.lead_source` rewritten to text (each project with a `project_lead_source` row takes that row's key), `other_source_named` re-added as a text check, and foreign key `project_lead_source_key_fk (company_id, lead_source) -> company_lead_source (company_id, key)`. `area_id` and `rule_set_key` are untouched.
- `server/projects.ts`: a new lead with an added source stores its key (no Other name, no `project_lead_source` row); `GET /api/projects/:id` reads `leadSourceKey` from the column. A retired source is still refused for a person's new lead; a filed inquiry keeps its built-in key.
- `server/lead-sources.ts`: `SOURCE_KEY_SQL` is `p.lead_source` and the join is empty, so the Index list and the sources and quotes counts read the column. The commission and pilot reads never read the source; their tests pass unchanged. The routes are unchanged; every built-in now answers revision 1 before its first change.
- `server/export.ts`: `csv/project.csv` keeps `lead_source_key` (now the column itself) and `lead_source_label`; the record PDF prints an added source by its name, never its raw key. `csv/project_lead_source.csv` is still exported.
- Pages: the Lead page and the job frames' `Source:` line decide "added" from the key not being a built-in (`app/pages/project/lead/bag.ts`, `app/pages/project/overview/data.ts`); built-ins read as before.
- Docs: `docs/spec/data-model.md` (Lead sources), `docs/plan/open-items.md` ("Owner 10: lead sources as keys").

### Checks
See the task record.
