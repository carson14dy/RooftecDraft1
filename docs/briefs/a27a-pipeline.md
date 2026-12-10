# Brief: A27a, Pipeline: stage strip, jobs list, filters, sort and counts

Project: Rooftec
Tier guess: L (role rules on moving jobs; per-job amounts on rows)
Skill stack (DYT Brain, Skill stacks): Feature build, screen port

## Goal
`/pipeline` in the office layout renders the generated `Pipeline` page parts on real data:
- the stage strip, with counts per step and group;
- the jobs list, with the Mine, Waiting on Carson, overdue and held filters and the design's sorts.

The old `app/routes/pipeline.tsx` is retired. Carson's direction (2026-12-09): single user, so build the Owner's view. Other roles get what the shared role checks already give.

## Why
The Pipeline is where jobs move between steps. A27b (board and lead work list) and the engine lane's A28 (project frame) build on it.

## Scope
- In:
  - `server/projects.ts`: list filters (mine, wait, overdue, held), sort (due, last, step) and counts per step and chip, all computed for the person looking. The step comes from `stepsOf` and `deriveStep`; amounts are stripped per job by A15's rules.
  - A server rule that Sales (estimator) cannot move a job past Agreement, beside the General contractor's existing Materials-to-Closeout gate (`server/job-scope.ts:136`).
  - `app/pages/pipeline/`: a pure page bag (`bag.ts`), the page and a client data hook, on the A25a pattern.
    - The bag fills every `v.*` that `Page` and `PageAfter` in `app/ui/generated/_pages/Pipeline.tsx` read.
    - It never imports `app/ui/legacy`, `fixtures/canvas` or `app/sample`.
  - The route under the office layout. `REPLACED` gains `Pipeline`, so links lead to `/pipeline`.
  - The old screen's tests are re-pointed.
  - A parity unit test: the bag, fed the design registry, equals the legacy logic for the strip, the rows and the chip counts.
- Out:
  - The board and the lead work list (A27b).
  - The legacy `Pipeline.logic.ts` file, which A27b deletes.
  - Summed money.

## Context pointers
- Plan: `docs/plan/rooftec-app-plan.md`, under "A27a".
- Pattern: A25a. `app/pages/dashboard/` (bag.ts, Dashboard.tsx, cards.ts), `app/routes/dashboard.tsx`, `app/shell/links.ts` REPLACED, `docs/changes/2026-12-09-a25a-dashboard.md`.
- Generated: `app/ui/generated/_pages/Pipeline.tsx`. Page :9, PageAfter :766, 67 keys. Strip keys at :24-217, list keys from :218.
- Legacy logic: `app/ui/legacy/Pipeline.logic.ts`.
  - Strip: `pgTops` :93-106, counts :84-86.
  - Rows: `row()` :133-153.
  - Mine and filters: `isMine` :155, `match` :156, CHIPS :158-160.
  - Blocker facts: BLK and `facts()` :115-120.
  - Sorts: :161-163.
  - Empty states: :192.
- Server:
  - `GET /api/projects` `server/projects.ts:317-325` (status only).
  - Move: `POST /projects/:id/stages/:key` :399-413.
  - Role and job scope: `server/job-scope.ts:116-158`, `server/authorize.ts:127,248,298`.
- Old screen's dependents:
  - e2e: `tests/e2e/design-cream-8.spec.ts:248`, `design-cream-1.spec.ts:226-235`, `a25a-dashboard.spec.ts:77-135`.
  - Unit: `tests/unit/words-screens.test.ts:273`.
  - Visual: `tests/visual/cases-a7b.ts:67`.
  - Integration: `tests/integration/a14-roles.test.ts:386,618`.
- CSS wrapper rules in `app/styles/pages/Pipeline.css`: :32 `.sv-trg span`, :131 `.pg-ll span:last-child`, :134 `.pg-lo span`, :168 `.pg-cd>*,.pg-cr>*`, :170 `.pg-cm>span:first-child`.

## Constraints
- **No design text on the live page.** The generated page holds two literals that would show live: the date line `"Saturday, November 14 · 10:12 am Central"` (:18) and `"As of 10:12 am"` (:229). Turning them into holes means re-pinning `design/canvas/v1/Pipeline.dc.html`, under the A25a rules, which need the coordinator's yes for this file. A27a's re-pin conditions:
  - every hole is a whole text node;
  - no page-CSS rule reaches the hole's wrapper (the guard test in `tests/unit/repin-text-nodes.test.ts` is extended to this file);
  - the design logic returns the old strings exactly;
  - only that file's pin hash changes;
  - the CI pixel gate and canvas checks are green on the same head.
- **Values and amounts.** Unknown is never zero. No summed money. Per-job amounts follow A15's rules (the General contractor sees none).
- **No dependencies, no migration.** No new dependencies. No migration expected; if one is needed, ask the coordinator for a number.
- **Docs.** Words in both languages. Change note `docs/changes/2026-12-10-a27a-pipeline.md`; record `docs/tasks/A27a.md`.

## Acceptance checks
- [ ] `npm run typecheck`, `npm test`, `words:check`, `port:check`, `port:verify-canvas`, `secrets:check`, `constants:check`, `licenses:check`, and `npm run build && npm run draft:check:prod` exit 0.
- [ ] `tests/integration/a27a-pipeline.test.ts`:
  - filters Mine, Waiting on Carson, overdue and held, and the sorts, on seeded jobs;
  - counts equal `deriveStep` over those jobs;
  - Sales is refused a move past Agreement;
  - the General contractor sees every job without an amount and moves one only between Materials and Closeout;
  - another company never counts;
  - A15's and A16a's sweeps still pass.
- [ ] Signed in as the Owner, `/pipeline` shows the strip and the list on seeded data, the filters change the rows, and no design sample name, date or figure appears (end-to-end).
- [ ] The re-pointed tests pass. The full database and end-to-end suites pass in CI. The pixel gate and canvas checks are green on the same head.

## Open questions
- Does the coordinator approve re-pinning `Pipeline.dc.html` for the two date and time literals under the A25a conditions?
- "Waiting on Carson" in the design is a blocker fact. Its real-data meaning, a job waiting on an Owner approval, is a dated reading in the record.

## Plan state (2026-12-10, handover)
- Plan gate passed (advisor, 2026-12-10). Order: server (filters, counts, Sales rule), then bag and parity, then route and re-pointed tests, then the re-pin, then the end-to-end test. Push once.
- Decided (2026-12-10, coordinator's standing rule: take the recommended option): re-pin `design/canvas/v1/Pipeline.dc.html` for its design date and time literals under the A25a conditions above, with a same-Chromium before and after screenshot diff of every Pipeline case before the first push.
- Before the builder starts, three read-only checks:
  1. Map each chip (mine, wait, overdue, held) to a real column or record. A chip with no backing data is hidden or shown as unavailable, never counted as 0. Overdue uses "today" in the company's time zone.
  2. Take the Sales boundary from `docs/spec/permissions.md`, and check what `tests/integration/a14-roles.test.ts:386,618` and the A15 sweep expect for Sales on `POST /api/projects/:id/stages/:key`. Copy the refusal shape of the General contractor's gate (`server/job-scope.ts:136`).
  3. Audit every literal in `app/ui/generated/_pages/Pipeline.tsx`: whether the live page renders it, and whether a rule in the four sheets reaches a hole's wrapper.
     - Candidate rules in `Pipeline.css`: :32, :131, :134, :168, :170.
     - The guard `tests/unit/repin-text-nodes.test.ts` is parameterised by file.
- Further points from the plan gate:
  - Counts and rows share one job scope, tested per role.
  - Reuse A25a's step counting, and assert that the Dashboard strip and the Pipeline strip agree.
  - Check where the Dashboard's `Pipeline#stage-…` links lead once Pipeline joins `REPLACED`.
  - List everything the old `pipeline.tsx` does (retired-jobs view, members call) as kept or as an open item.
  - A withheld amount is not "unknown".
  - Remember A25a's traps: the port-isolation allowance for `_pages/Pipeline`, the `$link` passthrough, the key-coverage test, and clock values rendered only after mount.
- Done: the A25a exemption paper trail is commit `b357a0e` on this branch.

## Pre-check results (2026-12-10, read-only)
1. **Filters.** For each chip, what backs it:
   - **all:** `project.status='open'` and `deleted_at is null` (`server/projects.ts:318-320`).
   - **mine:** `project.sold_by` (`db/migrations/042_job_scope.sql:12`) or `project.accountable_user_id` (`server/projects.ts:112-113`). There is no PM-assignment column.
   - **wait** ("Waiting on Carson"): a quote version or change order waiting for Owner approval (`docs/spec/permissions.md:61-62`). The table and column names are not verified yet.
   - **overdue:** `project.next_action_due` before today, in the company's time zone. The design's "customer reply overdue" fact has no column.
   - **held:** either stage state `held` (`server/projects.ts:44,399-403`) or the Hold entity (`docs/spec/data-model.md:114`, S32). It is not settled which is authoritative.
2. **Sales move rule.**
   - `POST /projects/:id/stages/:key` needs `project.manage` (`server/projects.ts:399`), and Sales lack it (`server/authorize.ts:127`). So Sales are already refused every stage move, past Agreement or not. The exact 403 body is not checked.
   - `docs/spec/permissions.md:93` names no Sales stage move.
   - No test expects Sales to succeed or be refused. Add a test for the refusal; the reading "Sales move no stage" needs a dated line, or the rule narrows to past Agreement if Carson wants Sales to move early steps.
   - The General contractor's gate is `server/job-scope.ts:135-136`, returning 403 `{error:"forbidden", message}`.
3. **Literals in `_pages/Pipeline.tsx`.**
   - :18 the date line, under `v.shPageOk`, renders live; no CSS rule reaches a wrapper.
   - :229 "As of 10:12 am", under `v.pgAsOf`, renders live only if the bag sets `pgAsOf`; no rule reaches a wrapper.
   - :80 "All 12 steps" renders live. It is real (12 steps), so it can stay a literal.
   - :86 "Front end" and :89 "Back end" are labels, not sample data. `.sv-trg span` (`Pipeline.css:32`) would reach a wrapper, so they must stay literals.
   - Design sample strings also sit in the legacy logic (`Pipeline.logic.ts:110-122`: day names, "Thu 7:05 pm", "Nov 5"). The bag must not copy them.
   - So the re-pin is two holes, :18 and :229, both clear of CSS wrapper rules.
