# Task record: A48b follow-up, the Reports board draws and writes the pilot records

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The Reports board's paperwork fix log, baseline line, review results and the three sheets, from the routes merged in PR 174. Screen change: one review round and one fix round (CURRENT_STATE), with the advisor's done gate |
| Approved | The engine lane's queue (2026-12-12), under Carson DeYoung's standing approval of working through the plan's tasks in order (2026-11-06). Brief `docs/briefs/a48b-pilot-records.md` |
| Branch | `claude/a48b-pilot-records` (from main). Pull request not opened by the builder |
| Effort, wall clock, provider wait, user wait | Not measured |
| Cost | $0: no paid service, purchase or package. Model usage is Carson's own |
| Golden fixtures | Unchanged |
| Exit lines | T17 pilot records on the board: passed (`reports-values`, `reports-parity`, `a48b-reports.spec.ts`). W3 (a Reports Read makes no pilot request): passed. "Screen done": not met (door counts, coverage, draft against measured remain) |

## Checks
| Check | Result |
|---|---|
| `npm run typecheck` | Passed |
| `npm test` | Passed, 5,426 passed, 5 skipped, 1 todo (builder's run) |
| `words:check`, `port:check`, `secrets:check` | Passed (6,640 word keys with twins after the fix round; 131 files match) |
| `reports-values`, `reports-parity`, words unit tests | Passed, 134 (after the fix round) |
| `npx playwright test tests/e2e/a48b-reports.spec.ts` | Passed, 11 (after the fix round, fresh build) |
| `npx playwright test tests/e2e/a50-settings.spec.ts` | Passed, 2 (after its query was made precise) |
| CI on PR 187 | The first run (`a3b46aa4`) failed in `a50-settings.spec.ts:197`; fixed (below). Green on `4ac459cc` (main merged): Node 26 checks and both end-to-end jobs passed; the pixel gate, canvas checks and database shards were skipped by CI's change rules (no screen-design, style or server file changed) |

## Defects
- Review round (2026-12-12): the composite "Nothing was saved. Choose …" lines stayed English in Español (fixed: one word row each); the idempotency key rules and a failed write were untested (fixed: pure `attemptFor`/`attemptAfter` with unit tests, and an e2e with a 500 that keeps the key on a retry and makes a new one after an edit); a save finishing after its sheet was closed could close the next sheet (fixed: a sheet epoch; an e2e fails without it). Nits kept: server messages show in English; the document picker reads the capped list; the default day is fixed at mount; an empty log has no empty line.
- CI (2026-12-12): `a50-settings.spec.ts:197` searched the Words pane for "paper" and expected a paperwork row among the first 25 matches sorted by key; this PR's word rows that mention paperwork sort ahead of the `paper.*` rows and crowded it out (measured on the English words: 22 matching rows sorted before the first `paper.*` key at the merge-base, 30 at `a3b46aa4`). The test now searches by a `paper.*` row's own wording (same assertions, same refusal check).
