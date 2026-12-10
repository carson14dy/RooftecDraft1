# Task record: A30 screen, the Measure tab

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A30 of the app plan ("A30 · Project: measure and inspect"): the screen half. Tier L (role views, a lock, many tickets) |
| Approved | The coordinator, 2026-12-10, under Carson DeYoung's standing approval (2026-11-06). Brief `docs/briefs/a30-measure-screen.md`. Carson, 2026-12-10, "just do recommended" for the A30 open items |
| Goal | `Project-Measure` live on `/projects/:id/measure`. The plan's tests: FX03 and FX04 unchanged; re-pointed t11 behaviour; draft values never reach a customer line; locked after acceptance; Jaran reads without the Customer price column, adds photos and reports a hidden condition only on a job assigned to him, and changes no measurement |
| Branch | `claude/a30-measure-screen`: main with A28 merged in, plus the A30 engine follow-up (PR 120) |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured. Two container restarts lost no committed work |
| Cost | $0 |
| Exit lines | F.8 ($0 new spend): passed. FX03 and FX04 (`t11-draft-quote`): unchanged, and passing on the engine PR. Every other exit line was not run as an exit line |

## Tickets

- **T1:** the minimal re-pin and port.
- **T2:** the bag, the words, and the bag and parity tests.
- **T3 and T4a:** the page, route, frame href and measurement writes.
- **T4b:** the inspection writes and the photo picker. This ticket also aligned the requests with PR 120's shapes.
- **T5:** the photo gate, the end-to-end tests, and retiring the old screen.

## "Screen done" clauses (plan :1124)

| Clause | Result |
|---|---|
| 0 different pixels as Owner at both sizes | CI's pixel gate (`page-measure-1440x900`, `page-measure-390x844`). The re-pin showed 0 before and after in the pinned Chromium locally |
| First-use state on an empty company | Not run. The picture needs the pinned image |
| Gabe, Eli and Jaran views | The parity test covers them key by key. The pictures were not run: they need goldens in the pinned image |
| Ten canvas checks | CI (the canvas-gate shards; `Project-Measure` is in `tests/e2e/canvas-gate/pages.ts`) |
| No sample data in the production build | Passed locally: `client-bundle.test.ts` and `draft:check:prod` |
| No design logic left in `app/ui/legacy/` | Not met: the legacy logic stays, as in A27a and A49 |
| No open-items line | Not met: open-items lines 138, 140, 142, 145 and 229 stay open |

## Checks (2026-12-10, after merging main with A28 final)

| Check | Result |
|---|---|
| `npm run typecheck` | Clean |
| `npm test` | 3,994 passed, 5 skipped, 1 to do (a1a-records passes) |
| `words:check`, `port:check`, `port:verify-canvas`, `constants:check` | Pass |
| `npm run build`, then `client-bundle.test.ts`; `draft:check:prod` | 44 passed; pass |
| A30 unit tests (bag, parity, writes, inspection writes) | Pass |
| Playwright `a30-measure`, `t11-measurements`, `a28-project` | 13 of 13 passed (local PostgreSQL 16 + PostGIS) |
| Playwright before the merge: R1, R2, 3, 7, shell, t14-payments, t14-review-f31, t12-quote, t13-agreement | 35 and 13 passed |
| Review | See the pull request |
| Full suites, pixel gate, canvas checks | The pull request's CI |
