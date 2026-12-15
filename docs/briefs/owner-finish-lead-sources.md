# Brief: owner-finish lead sources (tier L: schema)

Carson, 2026-12-14: "for now lets just focus on making the app a private app for just me as the owner with the ability to access and do everything". Choices are made with the recommended option; he may change them later.

## Goal
The Owner renames, adds, retires and restores lead sources in Settings > Lists. Existing values and history stay: every stored project keeps its source, and every change to the list is in the audit history.

## Constraint
Lane A60a (migrations 180-189, PR 247) adds `area_id` to `project` and other tables. This task does not alter `project` (no column type change, no new column). Migration block 190-199; this task uses `191`.

## Design
- **Table `company_lead_source`** (the name `lead_source` is taken by the enum type): `id uuid` (if `audit_row()` needs one, as the other company tables have), `company_id`, `key text`, `label text` (trimmed, 1 to 60 characters), `built_in boolean`, `retired_at timestamptz null`, `retired_by text null`, `created_at`, `created_by`, `revision int`. Primary key `(company_id, key)`; unique `(company_id, lower(label))`. Forced row-level security with the tenant policy, the `audit_row()` trigger (renames, retirements and additions are in `audit_event`), grants as the other company tables, and whatever `tests/integration/table-guard.test.ts` requires.
- **Only changes are stored** (plan gate, 2026-12-14). The 13 built-in keys come from `LEAD_SOURCES` in `packages/domain/src/leads.ts` with their labels; a `company_lead_source` row exists only for a built-in the Owner renamed or retired, and for every source he added. A company with no rows reads exactly as today. No seed migration and no trigger on `company`. The `lead_source` enum and `project.lead_source` stay untouched (A60a tags `project`; converting the column is a follow-up after PR 247 merges), and `tests/integration/a48a-w8-counts.test.ts`'s enum assertion stays as it is.
- **Keys are stable.** A built-in key is the enum value; an added source gets key `custom_<12 hex>`. Rename changes the label only. Retire hides the source from the new-lead pickers only; a retired source still shows on every project that has it, in reports and in the export. `other` cannot be retired (the "name it" fallback); it may be renamed.
- **Projects with an added source.** `project.lead_source` stays the enum. A project created with an added source stores `lead_source = 'other'`, `lead_source_other = <label at create>` (so the existing check holds), plus one row in a new table `project_lead_source (company_id, project_id, source_key)`, primary key `(company_id, project_id)`, foreign keys `(company_id, project_id) -> project` and `(company_id, source_key) -> company_lead_source`, RLS and audit as above. The project's source key everywhere is `coalesce(pls.source_key, p.lead_source::text)` and its label comes from `company_lead_source` (so a rename shows on old projects too).
- **Routes** (`server/lead-sources.ts`, registered in `server/api.ts`): `GET /api/lead-sources` (`company.read`): key, label, builtIn, retired, revision, projects using it. `POST /api/lead-sources` `{ label, key? (idempotency) }` and `PATCH /api/lead-sources/:key` `{ label?, retired?, revision }`: Owner/Admin only (`company.configure`), refused while viewing as (the read-only rule already refuses writes), 409 on a stale revision, 400 on an empty, too long or duplicate label, 409 when retiring `other`.
- **Lead create** (`server/projects.ts` ~207): the source must be an active key of the company's list (a retired one is refused with a plain sentence); a built-in key is stored as today; an added key stores `other` + label + the `project_lead_source` row in the same transaction. Internal creators (`server/inquiries.ts`, `server/closeout.ts`) keep their built-in keys whether retired or not.
- **Reads.** Every place that turns a source key into words reads the company's list: the project read (`leadSourceLabel` beside `leadSource`), `server/index-lists.ts`, `server/count-reports.ts` (group by the effective key; labels from the list; an added source appears as its own row, not under Other). Report and export output is additive: a world with no rows and no added sources produces exactly today's values, `server/export.ts` (the effective key and label).
- **Pages.** Settings > Lists (`app/pages/settings/values.ts` ~582-589, `SettingsPage.tsx`): the drawn controls go live for the Owner (add, rename, retire, restore; the design's sheet `pgLsS`/`pgListSave`); retired items read as retired. The new-lead sheet (`app/shell/lead-sheets/new-lead.ts`) offers the active list from `GET /api/lead-sources`. The Lead page and Reports show labels from the server. `app/components/NewLeadForm.tsx` (old map, being retired by the map lane) is left as is.
- **Words.** Every new sentence has rows in `public/words/en.json` and `es.json`.

## Before building
Check the paths a new child table of `project` must join: the delete-for-good (purge) path, export and restore (`server/export.ts`, `tests/integration/t9-export-restore.test.ts` and the backup/restore spec `docs/spec/backup-restore.md`), and whether PR 247 (`origin/claude/a60a-areas-foundation`) adds tests that enumerate company tables or area tags.

## Out of scope
Changing a project's source after create (G6, held). Retire reasons and the default person for new leads (no source). Other roles' views.

## Checks
- `npm run typecheck`, `npm run port:check`, `npm run words:check`, `npm test`.
- Integration (`TEST_DATABASE_URL`): a new `tests/integration/owner-finish-lead-sources.test.ts` (seeded list; add, rename, retire, restore; duplicate and blank refused; `other` not retirable; stale revision 409; non-Owner roles 403; view-as refused; a lead created with an added source reads its label, and a rename shows on it; a retired source refused at create but still read on old projects; counts and export group by the effective key; audit rows for each change), plus `table-guard`, `a48a-w8-counts` (unchanged and passing), `a19-inquiries`, `owner-reach-lead-contact`.
- Unit: `tests/unit/lead-sources.test.ts`, `packages/domain/test/leads.test.ts` updated.
- Pixel: no pixel reference changes (the Settings pixel cases draw the sample data); report any that would.
