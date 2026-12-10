# Task record: A23 screen, Tools: Activity and Website, their rail popups and badges

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A23 of the app plan (4.1), the screen half, tier L (customer amounts by role, the rail badges, retiring the planned pages) |
| Approved | The coordinator, 2026-12-10, from its lane queue once the A22 screen merged (PR 118), under Carson DeYoung's standing approval of 2026-11-06. Brief `docs/briefs/a23-tools-screen.md`; the advisor plan gate was passed in round 2 |
| Goal | The brief's acceptance checks, with the plan items named open in the change note left open |
| Branch | `claude/a23-tools-screen` |
| Effort | Recon 2 rounds, plan gate 2 rounds, 4 builds (T0 engine and T1 values in parallel, then T2 page, then T3 rail), 1 merge of main, 1 local check, 1 review (1 blocker, 2 should-fix, 4 nits), 1 fix round |
| Wall clock | 2026-12-10, from about 05:15 UTC |
| Provider wait, user wait | Not measured; user wait 0 |
| Cost | $0 |
| Exit lines | F.8 ($0 new spend): passed. No other rev 17 exit line is touched |
| Legal audit | None |
| Defects | The coordinator's own merge-test command ran `git stash -u` in the repository while two builders were working, and swept their files into a stash. Both sets were restored from the stash and checked by their builders, and nothing was lost |

## Checks

| Check | Result |
|---|---|
| T0: integration a23-activity, a23-website, a23-badges, a15-sweeps | 53 passed |
| T1: `tools-values`, `tools-parity` | 103 passed |
| T2: typecheck; `npm test`; `words:check`; `port:check`; e2e a23, a22, a21 | Clean; 3,930 passed; ok; ok; passed |
| T3: `npm test`; e2e a23, a22, a21 | 3,939 passed; 4 passed |
| After merging main (`c83e98f`): typecheck; `npm test`; `words:check`; `port:check` | Clean; 3,986 passed; 4,774 keys each; 132 files match |
| Local check: integration (6 files); `secrets:check`, `licenses:check`, `constants:check`; e2e (6 files) | 111 passed; passed (2,068 files clean, 182 packages, no copyleft); 12 passed and 1 failed. `design-cream-shell` waited for the legacy sidebar on `/tools`, an office page. On main the same spec passed 7 of 7, so the failure was this branch's. Fixed in the fix round |
| Plan's named tests | Sales see "Payment recorded" without an amount: passed (e2e). The revenue line appears only with the switch on: passed in the engine's integration tests; on screen it is not drawn yet (first use). The Website tab is read-only for the General contractor: passed in the engine (`can.file` is false for him); on screen no File control is drawn for anyone. All ten canvas checks on `/tools`: not run (depth stays "top"; open item). The full seed carries the design's visit figures: not run (open item). The live app shows the first-use state: passed (e2e) |
| Fix round: typecheck; `npm test`; `words:check`; e2e a23-tools, design-cream-shell, a22-calendar, a21-tools (one worker) | Clean; 3,990 passed; 4,774 keys each; 11 passed. The paging blocker has a unit test and an e2e test (Customers pages without the echoed "cust"); the filter-switch race has an e2e that failed with the guard removed |
| Re-check of the fix round | Passed. One should-fix (the Calendar badge did not clear after a decision without a reload) was fixed in the done-gate round |
| Wide local e2e (every spec outside the canvas gate, one worker); `sample:build` | 170 passed, 1 failed, 1 skipped; passed. The failure (`design-cream-review-lead`: nine nav items expected) was this branch's; it passed on main. Fixed: eight items now |
| Done-gate round: typecheck; `npm test`; e2e a23 (browser in America/Denver, company in America/Chicago) | Clean; 3,992 passed; passed |
| CI on the pull request's head | See the pull request |

## Open questions for Carson

See the change note, `docs/changes/2026-12-10-A23-screen.md`, "Open items for Carson". None blocks this task.
