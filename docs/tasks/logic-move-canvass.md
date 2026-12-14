# Task record: Logic move, Canvass, Canvass-Phone

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for the Canvass board and the canvass phone, both live on real data (in `REPLACED`). Pattern: A36b, PRs 228 and 229, and the Team Hub move. |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | M (neither file uses a money, clock or quote helper: no `usd`, `moneyNow`, `ledgerRows`, `contractNow`, `PRICE_HOLD` or `HOLIDAYS`). |
| Goal | Delete the two `app/ui/legacy/` files with no change in behaviour. |
| Branch | `claude/logic-move-canvass`, from main after #231 and the Overview, Lead and Measure move (both lanes edit `REWRITTEN`, `rewritten-logic.ts`, `screen.tsx`, the port report and `CURRENT_STATE.md`; the rebase kept both lanes' entries). |
| Files | Moved: `Canvass.logic.ts` to `app/sample/canvass-design.ts` (24,141 B to 24,934 B), `Canvass-Phone.logic.ts` to `canvass-phone-design.ts` (21,841 B to 22,552 B). Edited: `app/sample/screen.tsx`, `tools/port/port.mjs`, `app/pages/canvass/values.ts` (a comment), tests `rewritten-logic`, `canvass-parity`, `part-g`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- This PR removes 45,982 B from `app/ui/legacy/*.logic.ts`: `Canvass.logic.ts` 24,141 B and `Canvass-Phone.logic.ts` 21,841 B. The totals before and after depend on what else has merged first; the PR states them for main at its last rebase (`cat app/ui/legacy/*.logic.ts | wc -c`).

## What the live page read
- Nothing: no import of these files in `app/pages`, `app/routes`, `app/shell` or `server`. Inside the moved Canvass class only the owner's name in the assignee list changed (`'Carson DeYoung'` to `OWNER = person('owner').name`, the same text).

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: the generated files match a fresh port.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass. `sample:build` and `sample:smoke` (on the top of the stack, `claude/logic-move-tools`): 798/798 design links.
- CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): every job passed or was skipped by the changed-files rule (integration, stack, OpenTofu). Pixel gate: 375 cases, every one 0 different pixels. Canvas checks on Canvass and Canvass-Phone (owner): checks 3 to 10 passed on each, check 8 (every popup closes on Esc, Close and an outside click) among them; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.

## Agents
- The lane built it directly (a scripted move and test re-points; no builder). One reviewer round over the Canvass, Dashboard and Tools PRs together: the code moves clean; one BLOCKER, a `node_modules` symlink from the lane's scratch worktree tracked in the Canvass commit, removed from every commit before this CI run (the stack was rebased on main after #231 merged); one NIT (two comments in `app/pages/tools/values.ts` name `Tools.logic.ts` by the design's name).

## Exit lines
- None touched. F.8 $0 new spend: passed.

## Decisions (2026-12-14, lane, "just do recommended")
- `REWRITTEN` value `logic-move-canvass`. `draft/storm-tools.ts` keeps its comment naming `Canvass.logic.ts` (a comment in test-only draft code; editing it would run the draft jobs for nothing).

## Open items
- The sample boards are the design logic moved verbatim (A36b's open item). `draft/main.ts` has no logic for moved boards.
