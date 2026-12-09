# Brief: A20b, Search

Project: Rooftec
Tier guess: L (role rules: search returns only what the viewer may open, with no amounts and no restricted names; a migration)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
The shell's search box (P-01) and its filter (P-02) find real jobs (by job number and address), properties (by address) and customers (by name), each result limited to what the person's role may open, and a search group with no source yet shows nothing.

## Why
The shell's search is drawn from the design's sample logic today. Later tasks (notes A21, documents A32, messages A44a, customers' records A45) add their own groups; they need one registry and one route, with the role rule (W2: "search finds only what the viewer may read") enforced in one place.

## Scope
- In:
  - One migration, `062_search_indexes.sql`: `create extension if not exists pg_trgm` (a trusted extension shipped with PostgreSQL) and `gin_trgm_ops` indexes on the lowered address and the lowered contact name, so a middle-of-the-text query ("lind") is fast; no new table.
  - `server/search.ts`: one registry of search groups (key, who may see the group, the query, the row shape `{ group, id, title, subtitle, href }`), `GET /api/search?q=` returning the six "Search in" groups of `app/shell/popups/live.ts:42` in a fixed order (jobs, customers, addresses, messages, notes, documents) and honouring `in=`; messages, notes and documents have no source yet and return empty; a query is normalized with `normalizeAddress` (packages/domain/src/leads.ts) for addresses, and "P-1045", "p1045" and "1045" match `job_number` exactly; a minimum query length and a cap per group; customers follow the same job check (there is no separate contact-read action); rows hold only id, title, subtitle and href (no phone, email or amount); each filtered by the viewer's access: the same check that lets a person open a job (`project.read` on `GET /projects/:id`): today the Owner/Admin, the Project manager, Sales and the General contractor open every job (Sales and the General contractor without amounts), and Crew opens none in the office app, so Crew's search is empty. No amount of any kind in any row. Owner names from public sources (the City stores, A15c) never appear for the General contractor or Crew (permissions.md).
  - The shell search hook in `app/shell/` (P-01, P-02) reads `GET /api/search` in the office layout; the sample build keeps feeding the same code from the design's sample data, so the pixel gate compares real code with the pinned design.
- Out: groups for notes, documents, messages and customer records (A21, A32, A44a, A45); full-text search of document contents; any paid search service.

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md` A20b (~line 1461), W2 (~line 1911), the shell row of the access table (~line 301-304).
- Roles: `docs/spec/permissions.md`; `server/authorize.ts`; `server/job-scope.ts` (A15's own-job and assigned-job scope, `stripAmounts`).
- Data: `db/migrations/002_leads_projects.sql` (project, property, contact, normalized address), `040_job_numbers_steps.sql` (job_number).
- Pattern to follow: A20a's registry in `server/notifications.ts` and its shell code in `app/shell/notices.ts`, `app/shell/popups/notices.ts`.
- A15's route sweep: `tests/integration/a15-sweeps.test.ts` calls every route as every role; the search route must be reachable and leak nothing.

## Constraints
- No new dependencies; no paid service. Migrations take 062 to 069 only.
- No amount, owner name from a public source, mailing address or contractor name in any result to a role that may not see it; key names avoid A15's sweep money patterns.
- Unknown is never zero; an empty group shows nothing, never sample rows.
- Words on screen come from the word files in both languages (A39a).
- Change note in `docs/changes/`; record in `docs/tasks/A20b.md`.

## Acceptance checks
- [ ] `npm run typecheck` and `npm test` exit 0
- [ ] `tests/integration/a20b-search.test.ts`: every hit's href opens with 200 for that viewer and no job the viewer may open is missing; Crew finds nothing; another company's records never show; a leak scan with A15's sweep patterns (customer amounts, owner names, mailing address, contractor name) over Sales', the General contractor's and Crew's answers to a query that hits another rep's job; search never reads the City stores (A15c); a job number, an address and a customer name each find their row; an unknown query returns empty groups, not sample rows; A15's sweep passes with the new route
- [ ] The full local database suite and the end-to-end suite pass before the push
- [ ] `npm run words:check`, `secrets:check`, `constants:check`, `licenses:check`, `port:check` exit 0
- [ ] In the office layout, typing a job number in the search box lists that job and opens it (pixel gate for P-01 and P-02 in CI)

## Open questions
- None blocking; readings go in the task record, dated.
