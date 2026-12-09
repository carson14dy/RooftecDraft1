# Brief: A45 engine, the server side of Customers and the customer panel

Project: Rooftec
Tier: L (a new schema, role scope)
Skill stack: Feature build (server and database only)

## Goal
The API serves customers (a company's contacts, with their jobs) and one customer's panel, scoped by role, with do-not-contact honoured at once and merge with undo, ready for the A45 screen task (`TeamHub-Customers`, `CustomerDrawer`) once A49's office pattern lands.

## Why
Plan 4.1, A45 (`docs/plan/rooftec-app-plan.md`, "A45 · Customers and the customer panel"). The coordinator approved the engine first on 2026-12-09 (migration 072 from the lane's block); the screen follows A49. Hand-over rules (question 57, answered 2026-11-17): a customer's "stop" is honoured the same day, and calls and texts are handed over only between 8 a.m. and 9 p.m.; the app sends nothing by itself. Jaran (General contractor) reads no thread and no sent document unless the Owner or an Admin adds that permission (question 34).

## Scope
- **T1:**
  - **Migration 072:**
    - the customer id, only if the plan or data model defines one; otherwise `contact.id` is the identity;
    - the merge pointer columns.
  - **Domain functions:** the hand-over window and suppression rules, as pure functions.
  - **`server/customers.ts`:** customer list and panel reads, scoped by role; do-not-contact set and clear.
  - **Wiring:** the export, the full seed, the access matrix and the General contractor sweep.
- **T2:**
  - merge and undo by pointer;
  - reads that resolve a merged contact to the survivor;
  - tests across the merge.
- **Out:**
  - every screen;
  - threads and the Sales reply draft that waits for Carson (no thread store exists);
  - the customers search group (A20b is not merged);
  - any message being sent.

## Rules
- **Do-not-contact is not a new store.** It is the CG5 suppression (`docs/spec/c-asphalt.md:110`) over the existing signals: per-channel consent on `contact_point` and the `opt_out` encounter outcome (`server/deliveries.ts:237`).
  - One `isSuppressed(contact, channel)` decides. `deliveries.ts` calls it in place of its own lookup.
  - If that changes an existing hand-over test or `fixtures/golden/fx15-communications.json`, stop and report: a golden change needs Carson's dated line.
- **Merge keeps the raw source IDs** (`docs/spec/data-model.md:92`).
  - The merged contact stays, with `merged_into`, who and when.
  - Reads resolve to the survivor.
  - Undo clears the pointer. No rows are moved.
- **Visibility reuses A15's job scope.** A member sees a customer who is a contact on a job that member may read. This gives Sales their own-job customers without a new rule.
- **The General contractor's limits are enforced by the server.** The panel route leaves out deliveries, sent documents and any amount for that role. Crew gets no customers action.
- **The hand-over window is a pure `packages/domain` function**, given the company's local time: 8:00 allowed, 20:59 allowed, 21:00 refused, 7:59 refused.
  - It is wired into `deliveries.ts` only if the T13 and FX15 tests keep their expectations. Otherwise only the function is built, and the wiring is listed as held back.
- **Writes follow the house patterns.** Edits take a revision and refuse a stale one; creates use the house `idempotency` helper (`server/quotes.ts:172`).
- **The seed holds no dollar amounts.**

## Context pointers
- Contacts: `db/migrations/002_leads_projects.sql:99` (`contact`), `:110` (`contact_point` with `consent_call`, `consent_text`, `consent_email`), `:164` (`project_contact`); `server/projects.ts:46`, `:286-300`, `:352-353`; `server/deliveries.ts:237`.
- Spec: `docs/spec/data-model.md:66-72` (People and consent), `:92` (merge keeps raw IDs); `docs/spec/c-asphalt.md:110` (CG5); `docs/spec/permissions.md:43-48`.
- Patterns: `db/migrations/061_notifications.sql` (table pattern); A17's `project_take_job_number()` (a per-company number, if one is needed); A21's `server/tools/` and `tests/integration/a21-notes-tasks.test.ts` (on branch `claude/a21-notes-tasks-engine`, pull request 89); `tests/integration/a13-people.test.ts` (setup); `tests/integration/a15-sweeps.test.ts` (sweep and seed); `tests/unit/access.test.ts` (matrix).
- Design fields, for names only: `app/ui/legacy/TeamHub-Customers.logic.ts:74`, `:82-86`, `:126-131`, `:172`; `fixtures/canvas/registry.ts:99-184`.

## Acceptance checks
- [ ] Migration 072 applies on a fresh database; `migrations`, `table-guard` and `t9-export-restore` pass.
- [ ] `tests/integration/a45-customers.test.ts`:
  - the Owner sees every customer; Sales sees only customers on jobs they may read;
  - the General contractor reads the list and the panel with no deliveries, documents or amounts; Crew is refused;
  - do-not-contact set or cleared changes `isSuppressed` at once, and a hand-over to a suppressed contact is refused that day;
  - merge and undo, with reads, do-not-contact and deliveries across the merge;
  - a stale revision is refused, and a repeated create makes no second row.
- [ ] Domain tests: the hand-over window at 7:59, 8:00, 20:59 and 21:00, and `isSuppressed` for each signal.
- [ ] `t13-fx15-communications` and the delivery tests keep their expectations, with no golden value changed.
- [ ] The access matrix has the customers rows for every role, and `a15-sweeps` passes.
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run secrets:check`, `npm run constants:check` pass.

## Open questions
- None yet. The builder stops and reports if suppression or the window would change a golden expectation.
