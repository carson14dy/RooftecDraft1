# Brief: gates 3, nothing the Owner does is blocked (everything but legal, documents and money)

Project: Rooftec
Tier guess: L (roles, many areas, database triggers)
Skill stack: Feature build

## Goal
Every place the app stops the Owner, outside the legal gates (lane legal 1) and documents and money (lane gates 2), becomes a warning that says what is off, with an Acknowledge button. Once he acknowledges, the action goes through, and the acknowledgement is written to the job's history (or the audit trail when there is no job).

## Why
Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"
Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"
Carson, 2026-12-16 (relayed by the coordinator): "Keep the exceptions". Sign-in security stays. Signed or accepted versions are never overwritten: an edit makes a new version in one step. A truly impossible action warns with what to add.

## Scope
- In: the 115 stops listed in [docs/tasks/gates3-owner-never-blocked.md](../tasks/gates3-owner-never-blocked.md) (server refusals, their database-trigger twins, UI disabled states and placeholders) in: areas, lead sources, inquiries, canvass, City and public data refresh, storm import, watched addresses, leads and projects, pipeline moves, calendar bookings, customer merge, view-as, measuring and studio import, inspection, materials and orders, work days, production and schedule, readiness, closeout (non-money, non-legal lines), review requests, deleting and delete-for-good, and placeholders.
- Out: legal gates (legal 1); quotes, approvals, change orders, agreement documents, deposits, invoices, payments, commissions, price book, customer sends, exports, and blocks on unknown or measured-only values (gates 2). Kept as they are: sign-in security (lockout, two-factor, owner-only mode), tenancy and row-level security, 401 and 404, a 403 that only reaches a role other than the Owner, concurrency checks (stale revision, idempotency key reused, "moved"), immutability of accepted or signed versions, malformed input that cannot be read (a 400 for a bad value, a hash or size mismatch, a size limit), and the audit trail.

## Approach
1. Use legal 1's shared "warn + Acknowledge" block (UI component, server helper that records the acknowledgement, API shape). Build no second one.
2. Server: each converted refusal calls the shared helper. With no acknowledgement for its code, the Owner gets the warning (the shared 409 shape, listing every warning code and message). With an acknowledgement, the helper records it and the action proceeds. Legal 1's block lets any active member acknowledge. Today only the Owner signs in (owner-only mode), so the rule reaches the Owner alone.
3. Database triggers that repeat a converted rule read a transaction-local list of acknowledged codes, which the server sets only after the helper has recorded the acknowledgement. Only the Owner's acknowledgement passes, so the second layer stays in place for everyone else. The edits go in new migrations in block 360-369.
4. Out-of-order steps (pipeline moves that reset a stage, closeout before physical completion, sign-off with a readiness gap, a work day before execution) go through with the warning, and the record keeps what was skipped.
5. Deleting an open job warns, then retires and deletes it. Delete for good with linked records stays a refusal that says what stays, because it cannot be undone (pull request 317). Nothing is orphaned silently.
6. UI: each screen that disabled a button for a business reason enables it, shows the warning from the server, and resends with Acknowledge.
7. Pull requests by area: settings and data; leads, projects and pipeline; measuring and materials; schedule, production and closeout; deletes; placeholders.

## Acceptance checks
- [ ] For each converted stop: a test shows the warning without an acknowledgement, the action allowed after it, and the acknowledgement in history.
- [ ] `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run test:e2e` pass; existing pixel references stay at 0 different pixels.
- [ ] Carson's three dated lines are in open-items, the spec rule text changed, the change notes and the task record.

## Open questions (recommended answers are taken, per "just do recommended")
- View-as writes (server/view-as.ts:50): see the task record.
- Delete for good with linked records (server/index-delete.ts:169): see the task record.
