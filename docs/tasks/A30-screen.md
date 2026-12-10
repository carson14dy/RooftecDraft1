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
| 0 different pixels as Owner at both sizes | Local run of the gate's own spec on the sample build after the last merge: 0 different pixels at both sizes, in this machine's Chromium (not the pinned image). CI's pixel gate is the record. The sample build runs the design logic, so the live bag is proven by the parity test, not by these pictures |
| First-use state on an empty company | Not run. The picture needs the pinned image |
| Gabe, Eli and Jaran views | The parity test covers them key by key. The pictures were not run: they need goldens in the pinned image |
| Ten canvas checks | Local `npm run canvas-gate -- --grep Project-Measure`: 8 passed, 2 skipped (the design-detector checks 1 and 2). CI's canvas checks are the record |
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
| Review | Round 1 was fix-needed: one blocker (area corrections dropped `includesWaste`), four should-fix and nits. All were fixed, and the re-check passed with no new issue |
| Hydration | `a30-measure-hydration.test.ts`: the first render is the same a minute, a day and a month apart, and shows no as-of time before mount |
| Locked prices | `a30-engine-contract.test.ts`, "a rate change after acceptance": after PRC-1 changes and a re-measure, the lock card's prices, squares, pitch and total are unchanged |
| After the last merge of main (Roof Layer Studio) | typecheck clean; `npm test` 4,084 passed; integration (a30, studio, a15-sweeps, t11, migrations, t9) 240 passed; Playwright (studio-intake, a30-measure, t11-measurements, a28-project) 18 of 18 |
| Full suites, pixel gate, canvas checks | The pull request's CI |
