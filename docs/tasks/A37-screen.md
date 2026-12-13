# Task record: A37 screen, Project-Closeout page

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A37 of the app plan, the Closeout screen: `/projects/:id/closeout` draws the generated Project-Closeout board on the job's real closeout read. Brief: [docs/briefs/a37-closeout-screen.md](../briefs/a37-closeout-screen.md). |
| Approved | Carson DeYoung: working through the plan's tasks in order without stopping (2026-11-06); the coordinator assigned the screen (2026-12-13). |
| Tier | L (roles, close-job rule, lien clock, commission line). |
| Goal | The Closeout tab opens a live page: punch, checks, stages, completion records, close with server reasons, the W52 line for Owner/Admin, certificate and warranty documents, callbacks, lien dates, and follow-up as drafts. |
| Branch | `claude/a37-closeout-page-2`. The lane was rebuilt from `claude/a37-closeout-page` (3 commits whose trailers broke the repo rule on model names) as one clean commit `d8ef45f8` made on top of main `267599ae`, followed by this lane's six commits. Conflicts with A38 in `app/shell/links.ts`, the shell-links test and the two word files were resolved by keeping both sides. The old branch is deleted once this PR merges. |
| PR | 201 |
| Files | `app/routes.ts` and the closeout route module, `app/shell/ProjectFrame.tsx` (line 117: the Closeout tab leads to `/projects/:id/closeout`; the page's local workaround is dropped), the closeout screen components, the server reads (`server/` closeout, review-request and watch routes, the gc-assignment read), `packages/domain` (the General contractor write rule `gcMayWriteJob`), the unit and integration tests named below, the word files, `docs/changes/2026-12-13-a37-closeout-screen.md` |
| Migration | None |
| Server reads | Three, no migration: `documents[].old` (earlier versions, newest first) on `GET /projects/:id/closeout` (closeout.read); `GET /projects/:id/review-request` (delivery.handover; Sales only on a job they sold; 404 on a deleted job for non-Owners); `GET /projects/:id/watch` (lead.create; same deleted-job rule). The gc-assignment read now carries `generalContractors` (count). |
| Effort | Not measured |
| Wall clock | 06:45 to about 07:35 UTC on 2026-12-13 for this lane. The earlier lane's time: not measured. |
| Provider wait, user wait | Not measured |
| Cost | $0 |

## Agents and gates
- Explore (recon), checker (baseline), three builders (T1 frame link, T2 reads, T3 page), two fixers, reviewer in three rounds plus a re-check, scribe.
- Advisor gates: plan gate (go). Done gate: see PR.

## Review
- Round 1: three SHOULD-FIX, all fixed: Sales scope on the review read; client read gates; the sole-GC write rule.
- Round 2: pass (nits only).
- Round 3: two SHOULD-FIX, both fixed: the storm-watch switch guard; the watch read on a deleted job, already blocked by the job-scope middleware, kept as a second layer. Also added an offline unit test and an unexpected-error fix in `save.ts`.

## Checks
Measured, at the last fix:
- Typecheck: clean.
- `npx vitest run tests/unit`: 4,534 tests passed (248 unit files) at the last fix; the last full `npm test` was 5,703 passed at `19549235`.
- `npm run words:check`: 7,119 keys in each language.
- `npm run port:check`: 131 generated files match.
- Secrets, constants and licence checks: pass.
- Integration files, run locally on PostgreSQL 16.16 with PostGIS 3.4.2: `a37-closeout-reads`, `a37-closeout-proof`, `a37-closeout-engine`, `t13-review-server`, `a15-job-scope`, `a41-watched`, `t15-closeout-api`, `t15-closeout-documents-api`. All pass.
- CI on `19549235` (before the review rounds): all green, including Integration on PostgreSQL 18 + PostGIS (3 shards), pixel gate (2 shards), canvas checks (4 shards) and end-to-end.
- Local full database suite (PostgreSQL 16.16 + PostGIS 3.4.2, fresh database), started at `19549235`: 2,656 passed, 3 failed. `a28-job-files` and `t14-work-day` (the superuser's grants show in the privilege list) fail the same way on main in this local setup. The third, `a37-closeout-reads`, ran while the round 1 fixer was writing that test (the Sales case is not in the file at `19549235`), so it is not a run of a fixed commit; it passes alone. CI is the database-suite evidence.
- End-to-end: not run locally (the spec's sign-in setup fails in this container); CI ran it. The General contractor spec now checks that the two-GC line is absent, since its company has one General contractor; the two-GC case is unit-tested only.
- CI on `e004b13d`: all green after one re-run. `a11-purchase-lien-costs` "FIX 4" hit its 30 s timeout on shard 3 and passed on the re-run, and locally (31 of 31, 25 s). This PR does not touch that code.
- Acceptance line "pixel gate at 1440 and 390, role views, loading, unavailable, offline, Español": partial. The existing sample-build Closeout cases pass in the pixel gate, offline is unit-tested and both word files pass `words:check`; screen pictures of the role views, loading, unavailable, offline and Español states are not made (open item).

## Exit lines
None of the rev 17 exit lines is touched.

## Open items
- (a) No result sheet on the board, so logging the review result stays a notice. The POST route exists.
- (b) Old certificate and warranty versions show a line but no PDF link (the board has no link hole there; a re-pin would add one).
- (c) Export warranty pack, "Not required" registration, call log and walkthrough photo remain notices.
- (d) `GET /projects/:id/watch` has no Sales own-job check, and the watch write is unscoped too.
- (e) A General contractor sees write controls while the assignment read loads (the server decides).
- (f) Español and offline states are covered by unit tests and the existing pixel cases, not by a new screen e2e.
- (g) Carson's open questions: the pre-start amount (plan vs A15); whether "ask to move" means the GC's work-day proposal; who receives the readiness notice.
