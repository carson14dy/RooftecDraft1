# Task record: Logic move, Artboard-brj7, Pipeline, Reports

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for the Dashboard (`Artboard-brj7`), the Pipeline and Reports, all live on real data (in `REPLACED`). Pattern: A36b, PRs 228 and 229, and the Team Hub move. |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | L (the three files use the money and clock helpers: `usd` 9, 5 and 6 times, `moneyNow` 2, 2 and 4, `contractNow` 5 and 2 in the Dashboard and the Pipeline; the Dashboard draws the paperwork clocks). |
| Goal | Delete the three `app/ui/legacy/` files with no change in behaviour. |
| Branch | `claude/logic-move-dash`, stacked on `claude/logic-move-canvass`. |
| Files | Moved: `Artboard-brj7.logic.ts` to `app/sample/dashboard-design.ts` (45,812 B to 46,620 B), `Pipeline.logic.ts` to `pipeline-design.ts` (26,631 B to 27,328 B), `Reports.logic.ts` to `reports-design.ts` (36,501 B to 37,250 B). Edited: `app/sample/screen.tsx`, `tools/port/port.mjs`, comments in `app/pages/dashboard/bag.ts`, `paperwork.ts`, `app/pages/pipeline/bag.ts`, `app/pages/reports/values.ts`; tests `rewritten-logic`, `dashboard-parity`, `pipeline-parity`, `reports-parity`, `signin-logic`, e2e `a27a-pipeline`, `a27b-pipeline`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- This PR removes 108,944 B from `app/ui/legacy/*.logic.ts`: `Artboard-brj7.logic.ts` 45,812 B, `Pipeline.logic.ts` 26,631 B and `Reports.logic.ts` 36,501 B. The totals before and after depend on what else has merged first; the PR states them for main at its last rebase (`cat app/ui/legacy/*.logic.ts | wc -c`).

## What the live pages read
- Nothing: no import of these files in `app/pages`, `app/routes`, `app/shell` or `server`. The money and clock code in the moved files is byte-identical; only the owner's name literal (`'Carson DeYoung'`) became `OWNER = person('owner').name` (2 Dashboard lines, 7 Reports lines), which holds the same text.

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: the generated files match a fresh port.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass. `sample:build` and `sample:smoke` (on the top of the stack, `claude/logic-move-tools`): 798/798 design links.
- CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): every job passed or was skipped by the changed-files rule (integration, stack, OpenTofu). Pixel gate: 375 cases, every one 0 different pixels. Canvas checks on Artboard-brj7, Pipeline and Reports (owner): checks 3 to 10 passed on each, check 8 (every popup closes on Esc, Close and an outside click) among them; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.

## Agents
- The lane built it directly (a scripted move and test re-points; no builder). One reviewer round over the Canvass, Dashboard and Tools PRs together: the code moves clean; one BLOCKER, a `node_modules` symlink from the lane's scratch worktree tracked in the Canvass commit, removed from every commit before this CI run (the stack was rebased on main after #231 merged); one NIT (two comments in `app/pages/tools/values.ts` name `Tools.logic.ts` by the design's name).

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed.

## Gates
- Advisor plan gate (2026-12-14, for the lane's four PRs): go, with the leftover-word, test-loader and e2e conditions, all met here.
- Advisor done gate (2026-12-14): go, on CI green on the head, main re-fetched before the ready-mark, and these record lines.

## Decisions (2026-12-14, lane, "just do recommended")
- `REWRITTEN` value `logic-move-dash`. File name `dashboard-design.ts` for `Artboard-brj7` (the design's title, "Rooftec dashboard", and the live page's folder `app/pages/dashboard/`).
- `server/dashboard-cards.ts` keeps its comment naming `Artboard-brj7.logic.ts` (where its readings came from on 2026-12-09); editing a server file would run the database shards for a comment.
- The mission skill's tier L "wait for a go" was not held: no one watches this lane, and Carson approved running the plan's tasks without stopping (2026-11-06).

## Open items
- The sample boards are the design logic moved verbatim (A36b's open item). `draft/main.ts` has no logic for moved boards.
