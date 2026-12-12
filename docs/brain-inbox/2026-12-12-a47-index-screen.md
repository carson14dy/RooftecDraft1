---
publish: false
type: session
project: Rooftec
date: 2026-12-12
tier: L
status: shipped
---
# 2026-12-12 A47 Index screen

**Who:** coordinator (plan gate and advisor reviews). Agents: Explore, builder, fixer, reviewer, checker, scribe. Advisor gates: plan, done. Pull-request CI result: (unchecked).
**What:** the Index page at `/index` in the office layout is built on the A47 engine: Jobs, Customers, Properties, Documents, Photos, Warranties, Archive and Deleted (Owner and Admin only). Search filters loaded rows; CSV export, delete, restore, delete for good and Merge are Owner and Admin only. Merge calls A45's customer merge, which now refuses (409 `open_job_conflict`) a merge that would leave two open jobs of one kind on one property (W5). The General contractor's Customers tab and customer panel show only his assigned jobs (D112.2). Words in English and Español. Cost $0.
**When:** 2026-12-12, branch `claude/a47-index-screen` at `ab483e3` with main `aced8bf` merged in. Earlier re-pin commit `d3abe68` (2026-12-10) and server commit `87aa5a2`. Commit history checked with `git log --oneline -5` in the app repo.
**Where:** repo RooftecDraft1, branch above. Files: `app/routes/index-page.tsx`, `app/pages/index/`, `app/routes.ts`, `app/shell/links.ts`, `public/words/*.json`, `server/index-lists.ts`, `server/customers.ts`, `server/authorize.ts` (comments), `design/canvas/v1/Index.dc.html`, `SHA256SUMS`, `app/ui/generated/**`. Tests in `tests/integration/a47-index-screen.test.ts`, `tests/unit/a47-index-*.test.ts`, `tests/e2e/a47-index.spec.ts`. Records: `docs/changes/2026-12-12-a47-index-screen.md`, `docs/tasks/A47-screen.md`, `docs/briefs/a47-index-screen.md`. No migration, no new dependency.
**Why:** the Owner and the office read every job, customer, property, document, photo, warranty, retired and deleted record in one place, each role within its scope; the Owner or an Admin deletes, restores and merges there (plan A47, question 16 answered yes 2026-11-17).
**How:** approach followed A49 Settings and A45 as the office-page pattern; the page is re-pinned with five text holes and the 11 Index pixel cases hold at 0 different pixels. Checks on 2026-12-12 (local PostgreSQL 16 with PostGIS, Chromium outside the pinned image):
- typecheck pass; unit 4,967 tests pass (5 skipped, 1 todo);
- database 2,414 tests in 176 files pass;
- end-to-end 210 pass, 1 skipped;
- words, port, secrets, constants and licences checks pass; build and client-bundle pass;
- pixel gate: 27 of 377 cases differ locally, the same cases on main, so it is this browser, not the change; CI's pinned image is the source of truth;
- canvas checks 248 pass, 58 skipped.

Verify again: `npm run typecheck && npm test`; then `npm run test:integration` and `npm run test:e2e` with `TEST_DATABASE_URL`, `DATABASE_URL` and `BETTER_AUTH_SECRET` set; then `npm run sample:build && npm run visual`.

**Decisions (dated; coordinator lane unless noted):**
- 2026-12-12: certificates and warranties on the Documents tab follow A32's `heldBack` rule (`server/document-rows.ts:64`). This reverses the 2026-12-10 choice (Owner and Admins only). The General contractor sees them; Sales, the Project manager and Crew do not. Proposed by the coordinator as the recommended option.
- 2026-12-12: the notice of cancellation follows the same held-back rule, so the Index does not list it to Sales or the Project manager. Proposed by the coordinator.
- 2026-12-12: the General contractor's Customers tab and customer panel list only customers and jobs assigned to him (D112.2). Proposed by the coordinator; the customer panel change also applies to A45's Team Hub panel.
- 2026-12-10: the address `/index`, no row cap, deleted jobs read as the engine holds them (plan gate).

**Decisions for Carson's yes:**
- Certificates and warranties follow A32's held-back rule (reversal of 2026-12-10).
- Notice of cancellation held back from Sales and the Project manager.
- General contractor's customers and customer panel limited to his assigned jobs (D112.2).

**Next (open items):**
- Should A45's `GET /customers` follow D112.2 too? It still returns every customer name to the General contractor, and he can open an unassigned customer's panel (name and contact points, no jobs).
- The Warranties tab (`closeout.read`) opens for Sales and the Project manager, while the Documents tab holds warranty documents back from them (A32's open item).
- Whether Sales and the Project manager should read the notice of cancellation at all (permissions.md has no rule).
- A central refusal of every write to a deleted job is not built.
- Not built for lack of a source: leads not filed, clock and unpaid chips, a customer's phone and consent, warranty callbacks, Repeat job, delete for good on the Archive. The Archive's "Retired by" reads "not on file" and "Kept here until" reads "unknown".
- Duplicates rail pairs exact name matches only; "Not a duplicate" lasts only the visit.
- Pull-request CI on the branch head: (unchecked).

**How-tos learned:**
1. Agent worktrees under `.claude/worktrees/` make `tests/unit/no-trigger-bypass.test.ts` fail. Remove them before `npm test`.
2. A fresh cloud container for the integration suite: `apt-get install postgresql-16 postgresql-16-postgis-3`; `pg_ctlcluster 16 main restart`; create superuser roles `rooftec` and `rooftec-dev` and database `rooftec`. Local pixel-gate runs outside the pinned image show 27 known differing cases (same on main), so judge pixels on CI.

**Record:** docs/tasks/A47-screen.md; change note docs/changes/2026-12-12-a47-index-screen.md. Vault unreachable at write time (`../dyt-brain` not present), so this note is parked in the repo inbox. Not committed.
