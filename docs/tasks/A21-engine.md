# Task record: A21 engine, Notes and Tasks on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A21 of the app plan (4.1, `docs/plan/rooftec-app-plan.md`, "A21 · Tools: Notes and Tasks"), engine only, tier L (a new schema): the Owner's own notes, tasks and saved lists are stored and served by the API, ready for the screen task. Every screen, the rail, the quick-add parser, the notes search group and mention notices are out |
| Approved | The coordinator, 2026-12-09, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a21-notes-tasks-engine.md`. Carson, 2026-12-09: single-user, no sharing or assigning. Migration number 071 assigned from the lane's block |
| Goal | The brief's acceptance checks: migration 071 applies; the A21 integration tests pass; the access matrix and the General contractor sweep cover the new actions; the domain group function is tested |
| Branch | `claude/a21-notes-tasks-engine`; first commit `6c33017`; the fix round is uncommitted |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. B1.5 (unauthorized access is denied server-side): not run as an exit line (the stage B1 task owns it); the A21 integration tests cover the author-only and Crew refusals for this task's routes. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

- **Migration 071** `db/migrations/071_tool_notes_tasks.sql`: `tool_list`, `tool_task`, `tool_note`, each with `company_id`, the author's `membership_id`, a revision, an idempotency key with its request hash, forced row-level security, the revision and audit triggers; a task's job link is a composite foreign key `(company_id, project_id)`; one default list per member.
- **Routes** `server/tools/common.ts`, `notes.ts`, `tasks.ts`: list, create, edit with a revision (a stale one answers 409), delete; task done and reopen; saved lists; the default "Tasks" list. Plain text only; no HTML and no dollar amount is stored. A job link must be in the company and readable by the member (`project.read`).
- **Domain** `packages/domain/src/task-groups.ts`: `taskGroup`, given today's day in the company's time zone (never SQL `now()`).
- **Access and export:** actions `tools.notes` and `tools.tasks` in `server/authorize.ts` (Crew has neither); `server/export.ts`; the access matrix and sweep tests updated.
- **Fix round (after the first review):** `keyOf` calls the house `idempotency()` (the `receipt:` prefix is refused); an invalid company time zone answers 409; done on a done task and reopen on an open one change nothing. Tests added in `tests/integration/a21-notes-tasks.test.ts` (a `receipt:` key on notes, tasks and lists; a time zone of `Nowhere/Land`; the done and reopen repeats).

## Checks (2026-12-09)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed on the fix round, with the new integration tests in the check |
| `npm test` | 179 files: 3,185 passed, 5 skipped, 1 to do (`193566f`) |
| `npx vitest run tests/unit/a1a-records.test.ts` | Passed on the fix round |
| `npm run secrets:check` | Passed on the fix round |
| `npm run test:integration` | 122 files, 1,604 tests passed (`193566f`, fresh PostGIS database, PostgreSQL 18 dump tools; 18:46 to 19:08 UTC), the new `a21-notes-tasks` file included |
| `port:check`, `constants:check`, `licenses:check`, `secrets:check`, `words:check` (`193566f`) | Passed: 110 generated files match; constants match; 182 production packages, no copyleft; 1,714 files clean; 4,427 keys each language |
| `npm run build`, client-bundle test, `draft:check:prod` (`193566f`) | Passed: 44 bundle tests; 169 files, 11 sentinels |

## Open questions for Carson

None. The notes search group and mention notices are held back (see the change note).

## Not done

Every screen and the rail (A21 screen task, after A20b, A20c and A49); the quick-add parser; the notes search group; mention notices; sharing and assigning.
