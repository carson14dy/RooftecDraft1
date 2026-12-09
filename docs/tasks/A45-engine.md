# Task record: A45 engine, customers and the customer panel on the server

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A45 of the app plan (4.1, `docs/plan/rooftec-app-plan.md`, "A45 · Customers and the customer panel"), engine only, tier L (a new schema, role scope): the API serves customers and one customer's panel by role, with do-not-contact honoured at once and merge with undo, ready for the A45 screen task (`TeamHub-Customers`, `CustomerDrawer`). Every screen, threads, the Sales reply draft, the customers search group and any message being sent are out |
| Approved | The coordinator, 2026-12-09, under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a45-customers-engine.md`. Migration number 072 assigned from the lane's block |
| Goal | The brief's acceptance checks: migration 072 applies; the A45 integration tests pass; the hand-over window and `isSuppressed` are tested as pure functions; the T13 and FX15 tests keep their expectations; the access matrix and the General contractor sweep cover the new actions |
| Branch | `claude/a45-customers-engine`; commits `17e9d75` (T1) and `a8cfb2d` (T2); the fix round is uncommitted |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Exit lines | F.8 ($0 new spend): passed. B1.5 (unauthorized access is denied server-side): not run as an exit line (the stage B1 task owns it); the A45 integration tests cover the Crew and General contractor refusals and the Sales job scope for this task's routes. No other rev 17 exit line is touched |
| Legal audit | None: no legal or licensing point arose |

## What was built

- **Migration 072** `db/migrations/072_customers.sql`: on `contact`, the merge pointer (`merged_into`, `merged_by`, `merged_at`, all three set together or null, same company, never itself) and a per-channel stop (`stop_call_at`, `stop_text_at`, `stop_email_at`, each with `stop_*_by`, whole or null). The contact's revision and audit triggers cover every merge, stop and clear. No customer number: `contact.id` is the identity.
- **Domain** `packages/domain/src/customers.ts`: `suppressionReason` and `isSuppressed` over three signals (opt-out, the customer's stop, per-channel consent), in that order; `handoverWindow` (8:00 allowed, 20:59 allowed, 21:00 and 7:59 refused).
- **Routes** `server/customers.ts`: the customer list and panel; record a stop (`POST /customers/:id/do-not-contact`) and clear it (`DELETE`); merge and undo by pointer. The panel returns per channel `consented` apart from `stopped` (when and who). Sales see only the merged members on their own jobs.
- **Hand-over** `server/deliveries.ts`: the pre-send check and the executed-copy check call the one domain rule, and honour a stop and a merged contact's opt-out.
- **Access:** actions `customer.read`, `customer.manage` (Owner/Admin: clear a stop, merge, undo) and `customer.stop` (Owner/Admin, the Project manager, Sales on their own-job customers; never the General contractor or Crew) in `server/authorize.ts`; `server/export.ts` carries the new columns; the access matrix and the General contractor sweep cover the actions.
- **Fix round (after the first review):** a stop is its own record and never edits consent (before, stop cleared consent and clear fabricated it); who may stop widened as above; Sales no longer see a survivor's points, name or other members through a merge; the merge locks both rows before it reads whether a chain would form; the executed-copy check honours a stop and a merged opt-out. Done-gate review: Sales now get only the flag (suppressed and reason) for a merged member outside their jobs, never when or who stopped it or that member's consent; tested. Tests added: stop then clear leaves a never-consented point unconsented, the role matrix for stop and clear, Sales across a merge, a stop on a merged member, the executed copy.

## Checks (2026-12-09)

| Check | Result |
|---|---|
| `npm run typecheck` | Passed on the fix-round commit, and again after merging main (A21) |
| `npm test` | 3,228 tests passed, 5 skipped, 1 to do (fix-round commit) |
| Integration: `a45-customers`, `t13*`, `a15-sweeps`, `table-guard`, `t9-export-restore`, `migrations` | 19 files, 222 tests passed on two reruns; one earlier run had 1 failure whose log was lost, and it did not recur in any later run |
| `npm run test:integration` (whole) | 124 files, 1,623 tests passed (fix-round commit, fresh PostGIS 18 database, 1,338 s) |
| Done-gate review fix (Sales see a merged member's stop only as a flag) | `npm run typecheck` clean; integration `a45-customers`, `t14-delivery-sql`, `t15-delivery-sql`: 3 files, 43 tests passed; `a45-customers` alone 18 of 18 on five consecutive runs before the fix |
| `npm run constants:check`, `licenses:check`, `port:check` | Passed (port: 109 generated files match) |
| `npm run build` | Passed |
| `npm run secrets:check` | No credentials found (1,726 files) |
| After merging main (A21, migration 071) | Conflicts were additions on both sides, all kept. `npm test` 3,253 passed, 5 skipped, 1 to do; build passed; secret scan clean; integration `a45-customers`, `a21-notes-tasks`, `a15-sweeps`, `table-guard`, `t9-export-restore`, `migrations`, `a20b-search`: 7 files, 120 tests passed |

## Open questions for Carson

- Anyone who may read a customer except the General contractor and Crew may record a stop; only the Owner or an Admin clears one. A stop only restricts contact, so this is proposed, for Carson to overrule.
- Clearing a stop is refused (409) while a customer has a recorded opt-out; the opt-out stays a record.
- Sales looking at a merged customer see the whole group's suppression flags, but no details of a member outside their own jobs: a flag is a safety signal, not customer data.

## Not done

Every screen; threads and the Sales reply draft (no thread store); the customers search group (for the screen task); the 8 a.m. to 9 p.m. window wired into hand-over (built and tested; the hand-over tests would depend on the clock).
