## 2026-12-13: A37 screen, the Closeout page on the job's real closeout read

Brief: [docs/briefs/a37-closeout-screen.md](../briefs/a37-closeout-screen.md). Task record: [docs/tasks/A37-screen.md](../tasks/A37-screen.md). PR 201. Branch `claude/a37-closeout-page-2`.

### What changed
- `/projects/:id/closeout` draws the generated Project-Closeout board on the job's closeout read: punch, checks, stages, completion records, close with server reasons (permit final, labor warranty years, money by role), the W52 line for Owner/Admin on a job with a seller, the certificate (signature Owner/Admin only), warranty documents (links for Owner/Admin and General contractor; Project manager and Sales see none, per the Index rule), callbacks, lien dates from the overview ("unknown" when none), and follow-up as drafts.
- The project frame's Closeout tab leads to that page (`app/shell/ProjectFrame.tsx:117`). The page's local workaround is removed.
- Versions rows read "Superseded · stored {day}", with no link (the board's old-version row has no link hole).
- The review hand-over line and its logged result are shown. Sales sees it only on a job they sold.
- The storm-watch switch is live (start and stop), guarded for busy and offline states.
- Client reads are gated on the viewer's own keys from `/api/me/access`.
- The General contractor's write rule comes from the domain's `gcMayWriteJob`: a sole General contractor can write any job.

### Server reads (no migration)
- `documents[].old` on `GET /projects/:id/closeout` (closeout.read).
- `GET /projects/:id/review-request` (delivery.handover; 404 on a deleted job for non-Owners).
- `GET /projects/:id/watch` (lead.create; same deleted-job rule).
- The gc-assignment read now carries `generalContractors` (count).

### Review
- Round 1: three SHOULD-FIX, fixed (Sales scope on the review read; client read gates; sole-GC write rule).
- Round 2: pass with nits.
- Round 3: two SHOULD-FIX, fixed (storm switch guard; watch read on a deleted job kept as a second layer). Also an offline unit test and an unexpected-error fix in `save.ts`.

### Checks (measured)
- Typecheck clean.
- `npx vitest run tests/unit`: 4,534 tests passed (248 unit files) at the last fix; the last full `npm test` was 5,703 passed at `19549235`.
- `npm run words:check`: 7,119 keys in each language.
- `npm run port:check`: 131 generated files match.
- Secrets, constants and licence checks pass.
- Integration files on local PostgreSQL 16.16 + PostGIS 3.4.2 pass: a37-closeout-reads, a37-closeout-proof, a37-closeout-engine, t13-review-server, a15-job-scope, a41-watched, t15-closeout-api, t15-closeout-documents-api.
- CI on `19549235`: all green (Integration on PostgreSQL 18 + PostGIS, 3 shards; pixel gate, 2 shards; canvas checks, 4 shards; end-to-end).
- Local full database suite (PostgreSQL 16.16 + PostGIS 3.4.2, fresh database), started at `19549235`: 2,656 passed, 3 failed. `a28-job-files` and `t14-work-day` (the superuser's grants show in the privilege list) fail the same way on main in this local setup. The third, `a37-closeout-reads`, ran while the round 1 fixer was writing that test (the Sales case is not in the file at `19549235`), so it is not a run of a fixed commit; it passes alone. CI is the database-suite evidence.
- End-to-end: not run locally (the spec's sign-in setup fails in this container); CI ran it. The General contractor spec now checks that the two-GC line is absent, since its company has one General contractor; the two-GC case is unit-tested only.
- CI on `e004b13d`: all green after one re-run. `a11-purchase-lien-costs` "FIX 4" hit its 30 s timeout on shard 3 and passed on the re-run, and locally (31 of 31, 25 s). This PR does not touch that code.
- Acceptance line "pixel gate at 1440 and 390, role views, loading, unavailable, offline, Español": partial. The existing sample-build Closeout cases pass in the pixel gate, offline is unit-tested and both word files pass `words:check`; screen pictures of the role views, loading, unavailable, offline and Español states are not made (open item).

### Not touched
No migration. No rev 17 exit line. No pinned design file changed.

### Open items
See the task record, (a) to (g): the review result log has no result sheet yet; old certificate and warranty versions have no PDF link; several notices remain; the watch read has no Sales own-job check; Carson's questions on the pre-start amount, "ask to move" and the readiness notice recipient.

### Verify again
`npm run typecheck`, `npm test`, then `npx vitest run` on the integration files listed above with `TEST_DATABASE_URL` set.
