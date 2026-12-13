## 2026-12-13: A37 engine follow-up, before the Closeout screen

Brief: [docs/briefs/a37-closeout-screen.md](../briefs/a37-closeout-screen.md) ("Proof results", pull request 0). Record: [docs/tasks/A37-engine-follow-up.md](../tasks/A37-engine-follow-up.md). The Closeout re-pin and the screen follow as their own pull requests.

### Scope
- **Proof tests** (`tests/integration/a37-closeout-proof.test.ts`). Every clause of plan :1726-1729 now has a named test:
  - follow-ups stay drafts;
  - the Admin's certificate;
  - the lien "unknown" for every role, and the lien equal to the domain on the overview;
  - the two-General-contractor writes;
  - the read per role (reasons, money, contact data).
- **The assigned General contractor creates a callback** when the company has two or more General contractors. Before, the callback's first status rows were refused (`gc_job_scope_guard`, migration 042), because nobody was assigned to the new job and the General contractor may not assign one.
  - Migration 106 (`106_callback_gc_scope.sql`) redefines `gc_job_scope_guard` with one added exit: a General contractor's write on a callback passes when the callback's row was written by the current transaction and he holds the open assignment on its source job in the same company. Nothing is assigned: Carson's rule (2026-11-16) that only the Owner, an Admin or a Project manager assigns a job to a General contractor stands, and no SECURITY DEFINER function is added.
  - The callback stays unassigned. After the creating transaction, with two or more General contractors, the General contractor's writes on it are refused (`not_assigned`) until the Owner, an Admin or the Project manager assigns him; then they are allowed. Tested in `a37-closeout-proof.test.ts`, through the route and at the database (below).
  - A company with one General contractor is unchanged: the callback is unassigned and his writes are allowed (the count rule). Owner, Admin and Project manager callbacks, and a General contractor without the source job's assignment (refused, 403), are unchanged.
- **The closeout read tells the Owner and Admins whether the job has a seller** (`commission.hasSeller`), so the page shows the W52 line only on a job with a seller. It carries no name or amount, and every other role still gets `commission: null`.

### Decisions (coordinator lane, 2026-12-12 and 2026-12-13)
- The callback is created by the assigned General contractor (plan :1726) without assigning anyone: the guard passes his first writes in the creating transaction only (Carson's assignment rule, 2026-11-16, is untouched).
- **Lien dates on the Closeout page** come from `GET /projects/:id/overview`; the closeout read has none.
- **Not changed:**
  - reads are not scoped per job, as elsewhere;
  - the warranty record is `closeout.manage`, which includes the General contractor;
  - the certificate and warranty documents stay `closeout.paperwork`, for the Owner and Admins.
- **Certificates and warranties** on the Closeout page follow the Index rule: Sales and the Project manager get no open link.

### Open items
- **With two or more General contractors, the one who creates a callback cannot work it until the Owner, an Admin or the Project manager assigns it, and nothing yet tells them to; the Closeout screen says so on the callback (carried into the screen brief).**
- The certificate and warranty PDFs open for every reader of the closeout page (`closeout.read`). The page holds them back from Sales and the Project manager; the route is open item `docs/plan/open-items.md:318`.
- The A36a Production screens (A36a-1, A36a-2) are unbuilt and come before A36b.
- The hand-over step of the follow-up chain (A46).

### Database-level proof and upgrade order (2026-12-13)
- **Which layer refused before.** The route-level "refused after creation" 403 (`not_assigned`) came from the route's own job-scope check (`server/job-scope.ts`, `assertGcScope`, run from `authorize()` on `/projects/:id/...` before the handler), not from the trigger. The trigger's message is the same text, so the route tests alone could not show the exit closes at the database.
- **Two direct-SQL tests** in `a37-closeout-proof.test.ts` (writes as the General contractor through `withTenant`, role `rooftec_app`, two General contractors):
  - after the callback is committed, in a second transaction as its creator, an update of its `project_stage_status` row and an insert of a `punch_item` both raise `42501 not_assigned: This job is not assigned to you.`; after the Owner assigns him both pass;
  - the exit stays shut for a callback of a job not assigned to him: the callback row is written in the General contractor's own transaction (so its `xmin` is the transaction's), and his write on it raises `not_assigned` when the source job is another General contractor's; the same flow passes on a callback of his own job (control) and for the General contractor assigned to that source job.
- **Upgrade order.** On `origin/main`, no migration after 042 redefines `gc_job_scope_guard` (it appears there only in 042, as the function, and as triggers in 076, 105, 121 and 123). On a fresh database, `origin/main`'s migrations (through 170) were applied first, then this branch's: only `106_callback_gc_scope.sql` applied, cleanly after 170, and `pg_proc.prosrc` of `gc_job_scope_guard` holds the new exit (`pg_current_xact_id`). Local PostgreSQL 16; the scratch database and worktree were removed.

### Checks
**Final, after the rework of migration 106:** measured 2026-12-13 on `912756e`, with main merged in and nothing else running in the checkout (the reflog shows no checkout during the run):
- typecheck; `npm test`, 5,530 tests; `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check`; build plus `client-bundle`;
- `npm run test:integration`, 189 files and 2,623 tests;
- `npm run test:e2e` on a fresh database, 239 passed, 1 skipped.
- All pass. CI on `912756e` passed all 16 jobs.

Earlier measure:
Measured 2026-12-13, before the rework of migration 106 (below), on `68b9efc4` (main merged in), local PostgreSQL 16 with PostGIS:
- typecheck; `npm test` (5,530 tests); `words:check`, `port:check`, `secrets:check`, `constants:check` and `licenses:check`; build plus `client-bundle`: pass.
- `npm run test:e2e` on a fresh database: 239 passed, 1 skipped.
- `npm run test:integration`: 188 of 189 files and 2,618 tests passed; the 5 failures were all in `t9-backups` ("the database has migration 106, which this build does not include").
  - Run alone on the same head, `t9-backups` passes 13 of 13.
  - Cause, from `git reflog`: a review agent checked out the re-pin branch in this checkout from 00:22:05 to 00:22:47 UTC, during the full run, so for that window the tree had no migration 106. That local run mixed two trees and is not evidence. CI on `a6549bd` passed every job, the database shards included. Read-only agents are now told never to check out, switch or stash in this checkout.
  - The suite is run again in CI on PostgreSQL 18.
- **The touched files:** `a37-closeout-proof`, `table-guard`, `a37-closeout-engine`, `t15-closeout-api`, `t15-closeout-sql`, `a14-roles` and `a15-sweeps` pass, 166 tests (after review round 1).
- **After the callback-scope rewrite (migration 106, the guard instead of an assignment), local PostgreSQL 16:** the touched files plus `a36a-production` pass, 8 files and 214 tests; typecheck passes. The callback test fails without the guard's added exit (403 `not_assigned`) and passes with it. Not run on PostgreSQL 18 here; the `xmin` and `pg_current_xact_id()::xid` cast are the same since 13, and CI runs 18.
- **Reviews:** three rounds. The last one passed.
