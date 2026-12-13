---
publish: false
type: session
project: Rooftec
date: 2026-12-13
tier: L
status: in review (PR 195 open)
---
# 2026-12-13 A37 engine follow-up, before the Closeout screen

**Who:** coordinator (tier L: plan gate, done gate, decisions and acceptance). Agents: builder, fixer, reviewer, checker, scribe. Advisor gates: plan and done. Pull request 195 (`claude/a37-closeout-screen`) is the first of the A37 pull requests; its merge state is (unchecked) at write time.
**What:** Three things changed on the server side, with no screen yet:
- the proof of every closeout clause in plan :1726-1729 now has a named test (`tests/integration/a37-closeout-proof.test.ts`): follow-ups stay drafts; the Admin's certificate; the lien "unknown" for every role, and the lien equal to the domain on the overview; the two-General-contractor writes; the closeout read per role (reasons, money, contact data);
- the assigned General contractor can create a callback when the company has two or more General contractors. Migration 106 (`db/migrations/106_callback_gc_scope.sql`) redefines `gc_job_scope_guard` with one added exit: his write on a callback passes when the callback's row was written by the current transaction and he holds the open assignment on its source job in the same company. Nothing is assigned by the guard, and no SECURITY DEFINER function is added. The callback stays unassigned after the creating transaction; his later writes on it are refused (`not_assigned`) until the Owner, an Admin or the Project manager assigns him. With one General contractor, nothing changes;
- the closeout read tells the Owner and Admins whether the job has a seller (`commission.hasSeller`), so the page can show the W52 line only on a job with a seller. It carries no name or amount; every other role still gets `commission: null`.
**When:** 2026-12-12 to 2026-12-13, branch `claude/a37-closeout-screen`. Final measure on `912756e` (main merged in). Recent commits: `git log --oneline -5` in the app repo (unchecked at write time; this note ran no git command).
**Where:** repo RooftecDraft1, branch above. Files: `server/closeout.ts`, `db/migrations/106_callback_gc_scope.sql` (migration block 100 to 109; 104 and 105 belong to A36a), `tests/integration/a37-closeout-proof.test.ts`, `tests/integration/t15-closeout-api.test.ts`, `docs/briefs/a37-closeout-screen.md`. Records: `docs/changes/2026-12-13-a37-engine-follow-up.md`, `docs/tasks/A37-engine-follow-up.md`.
**Why:** the Closeout page (plan A37, `docs/plan/rooftec-app-plan.md:1723-1729`) may show only rules that a test proves, and the server must answer the two things the page needs: the General contractor's callback and the seller fact for W52.
**How:** tier L loop: plan gate, a proof ticket that named an existing test or wrote one per clause and recorded the read per role, two gaps fixed, three review rounds (the last passed). Checks measured on `912756e`, local PostgreSQL with PostGIS:
- `npm run typecheck`: pass;
- `npm test`: 5,530 tests pass;
- `words:check`, `port:check`, `secrets:check`, `constants:check`, `licenses:check`, build plus `client-bundle`: pass;
- `npm run test:integration`: 189 files and 2,623 tests pass;
- `npm run test:e2e` on a fresh database: 239 passed, 1 skipped;
- CI on `912756e`: all 16 jobs passed (as recorded in the change note).

Earlier run on `68b9efc4` is not evidence: five `t9-backups` failures came from a checkout made by another agent during the run (see how-to 1).

Verify again: `npm run typecheck && npm test`; then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set, on a fresh database.

**Decisions (dated; coordinator lane, 2026-12-12 and 2026-12-13, made by agents, not yet Carson's):**
- The callback is created by the assigned General contractor without assigning anyone. An earlier design that assigned him at creation was dropped at the done gate: Carson's rule (`docs/plan/permissions.md:76`, 2026-11-16) says only the Owner, an Admin or a Project manager assigns a job to a General contractor, and the auto-assign version changed that rule. Proposed by the coordinator.
- Lien dates on the Closeout page come from `GET /projects/:id/overview`; the closeout read has none. Proposed by the coordinator.
- Not changed: reads are not scoped per job, as elsewhere; the warranty record stays `closeout.manage` (includes the General contractor); the certificate and warranty documents stay `closeout.paperwork` (Owner and Admins). Proposed by the coordinator.
- Certificates and warranties on the Closeout page follow the Index rule: Sales and the Project manager get no open link. Proposed by the coordinator (recorded in the brief, 2026-12-12).

**Decisions for Carson's yes:**
- None recorded as Carson's own choice in the sources. The three decisions above are the coordinator's and wait for his yes.
- Open item (not a decision): the certificate and warranty PDFs open for every reader of `closeout.read`; the page holds them back from Sales and the Project manager, but the route is open at `docs/plan/open-items.md:318`.

**Next (open items):**
- The A37 re-pin (its own pull request, from main, after the A36a re-pin PR 190 merged): `design/canvas/v1/Project-Closeout.dc.html` and the literals listed in the brief.
- The A37 screen (`app/pages/project/closeout/`, `app/routes/project-closeout.tsx`, words in both languages), after the re-pin.
- The A36a Production screens (A36a-1, A36a-2) are unbuilt and come before A36b.
- The hand-over step of the follow-up chain (A46).
- The certificate and warranty PDF route (`docs/plan/open-items.md:318`).

**How-tos learned:**
1. A reviewer or any other agent must never run `git checkout`, `git switch` or `git stash` in the shared primary checkout during a test run. In this session a review agent checked out the re-pin branch there from 00:22:05 to 00:22:47 UTC, during the full integration run; for that window the tree had no migration 106, so five `t9-backups` tests failed ("the database has migration 106, which this build does not include"). Those failures were a mixed-tree artifact, not a defect. When a local run fails strangely, check `git reflog --date=iso` for a checkout in the run's window before anyone diagnoses the code. Read-only agents are now told never to check out, switch or stash in this checkout.
2. Prove a database guard with direct-SQL tenant tests, not only through the route. The route may refuse first (here, the callback route refused with `not_assigned` before the guard's new exit could be shown), so a passing route test can hide a guard that is wrong. A test that writes the row with SQL inside a transaction, as the company's tenant role, fails without the guard's added exit and passes with it. Check that the test fails without the change before trusting it.
3. A migration that redefines a guard function must be checked against every later migration that redefines the same function, and applied after main's latest migrations on a fresh database. Migration 106 redefines `gc_job_scope_guard` from 042; before merge, grep the migrations for every redefinition and confirm the last one in order is the one intended. Test on a fresh database so the apply order matches production.

**Record:** `docs/tasks/A37-engine-follow-up.md`; change note `docs/changes/2026-12-13-a37-engine-follow-up.md`. Vault unreachable at write time (`../dyt-brain` not present), so this note is parked in the repo inbox. Not committed.
