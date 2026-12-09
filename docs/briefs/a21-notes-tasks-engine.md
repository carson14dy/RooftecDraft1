# Brief: A21 engine, the server side of Notes and Tasks

Project: Rooftec
Tier: L (a new schema)
Skill stack: Feature build (server and database only)

## Goal
The Owner's own notes, tasks and saved lists are stored and served by the API, ready for the A21 screen task to draw the Tools page's Notes and Tasks tabs and their rail mini popups.

## Why
Plan 4.1, A21 (`docs/plan/rooftec-app-plan.md` "A21 · Tools: Notes and Tasks"). The screen waits for A20b (search), A20c (Help and New) and A49 (the first live office page pattern), so the coordinator (2026-12-09) split the engine off to build now. Carson, 2026-12-09: Rooftec is single-user for now; the Owner's own work first, no sharing or assigning between members.

## Scope
- In: migration 071 (`tool_list`, `tool_task`, `tool_note`); actions `tools.notes` and `tools.tasks` in `server/authorize.ts`; `server/tools/notes.ts`, `server/tools/tasks.ts` (list, create, edit, delete; task done and reopen; saved lists); the export; the full seed; the access matrix and the General contractor sweep; a pure due-group function in `packages/domain`; a `data-model.md` section if A20a or A15b added one for their tables.
- Out: every screen and the rail; the quick-add parser ("Call Pat tomorrow #P-1039"); the notes search group (A20b's registry is not merged); mention notices (multi-user, left out by Carson's 2026-12-09 decision); sharing or assigning.

## Rules
- Every row is company-scoped and owned by its author's membership; only the author reads or writes it.
- Crew gets neither action (Crew works from the crew phone).
- Note bodies are plain text; a job is referenced as a `#P-1039` token, resolved when the page draws it. No HTML is stored.
- A task's due date is a `date`, null when none (never 0). The overdue, today and later groups come from a pure function in `packages/domain` given today's date in the company's time zone, never from SQL `now()`.
- A project link is a composite foreign key `(company_id, project_id)`, and the member must be allowed to read that project.
- Edits take `revision` and refuse a stale one; creates follow the house idempotency pattern (`server/` uses a shared `idempotency` helper; see `server/agreements.ts:69`).
- No dollar amount in any seeded note or task.

## Context pointers
- Migration pattern: `db/migrations/061_notifications.sql` (company_id, `unique (company_id, id)`, the composite foreign key, the RLS and trigger loop at :65-78, grants at :55-58).
- Routes: `server/api.ts:105` `route(action, handler)`, registration at :143-151; `server/notifications.ts:283` as an example.
- Actions: `server/authorize.ts:36` `ACTIONS`, :117 `AREA_ACTIONS`.
- Export: `server/export.ts:33` `TABLES`; `tests/integration/t9-export-restore.test.ts:195-202` fails on a company table left out.
- Tests: `tests/integration/a20a-notifications.test.ts` (setup); `tests/integration/a15-sweeps.test.ts` (the General contractor sweep and its seed); `tests/unit/access.test.ts` and `tests/integration/a14-roles.test.ts` (the access matrix).
- Design fields (for names only): `fixtures/canvas/registry.ts:706-722`, `app/ui/legacy/Tools.logic.ts:126-141`, `:355-389`.

## Acceptance checks
- [ ] `npm run db:migrate` applies 071 on a fresh database; `tests/integration/migrations.test.ts`, `table-guard.test.ts` and `t9-export-restore.test.ts` pass.
- [ ] `tests/integration/a21-notes-tasks.test.ts`: create, list, edit (a stale revision refused), delete; done and reopen; a second member cannot read or write the first's rows; Crew is refused; a project from another company or one the member may not read is refused; a repeated create does not make two rows.
- [ ] The access matrix test has `tools.notes` and `tools.tasks` rows for every role; `a15-sweeps.test.ts` passes with the new routes.
- [ ] `npx vitest run` on the new domain test: overdue, today and later for given dates, and a task with no due date in its own group.
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run secrets:check`, `npm run constants:check` pass.

## Open questions
- None for Carson. Held back and recorded in the change note: the notes search group (for A20b or the A21 screen task) and mention notices (single-user decision).
