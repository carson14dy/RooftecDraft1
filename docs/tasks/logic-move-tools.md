# Task record: Logic move, Tools, Index, Customer-Link

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for Tools, the Index and the Customer link page, all live on real data (in `REPLACED`). Pattern: A36b, PRs 228 and 229 (Customer-Link follows Document's two-module factory), and the Team Hub move. |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | L (the files use the money helpers: `usd` 5, 2 and 8 times; `moneyNow` and `contractNow` twice in the Index; `ledgerRows` twice in the Customer link page, which shows invoices and receipts). |
| Goal | Delete the three `app/ui/legacy/` files with no change in behaviour. |
| Branch | `claude/logic-move-tools`, stacked on `claude/logic-move-dash`. |
| Files | Moved: `Tools.logic.ts` to `app/sample/tools-design.ts` (63,898 B to 64,592 B), `Index.logic.ts` to `index-design.ts` (33,873 B to 34,660 B), `Customer-Link.logic.ts` to `customer-link-design.ts` (18,220 B to 18,981 B). Edited: `app/sample/screen.tsx` (`DOCS_DESIGN`), `tools/port/port.mjs`, comments in `app/pages/tools/values.ts` and `app/pages/customer-link/bag.ts`; tests `rewritten-logic`, `tools-parity`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- This PR removes 115,991 B from `app/ui/legacy/*.logic.ts`: `Tools.logic.ts` 63,898 B, `Index.logic.ts` 33,873 B and `Customer-Link.logic.ts` 18,220 B. The totals before and after depend on what else has merged first; the PR states them for main at its last rebase (`cat app/ui/legacy/*.logic.ts | wc -c`). Across this lane's four PRs, eleven files and 438,432 B leave `app/ui/legacy/`.

## What the live pages read
- Nothing: no import of these files in `app/pages`, `app/routes`, `app/shell` or `server`. The money code in the moved files is byte-identical. Only the owner's name (`'Carson DeYoung'`, 13 Tools lines and 1 Index line) and the company's name (`'DeYoung Contracting'`, 1 Tools line) became `OWNER = person('owner').name` and `COMPANY.name`, which hold the same text. The Tools pattern `/^Carson\b(?! DeYoung)/` became `new RegExp('^Carson\\b(?! ' + <the owner's surname> + ')')`, whose source equals the old literal's (checked with node).

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: the generated files match a fresh port.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass. `sample:build` and `sample:smoke` (on the top of the stack, `claude/logic-move-tools`): 798/798 design links.
- CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): every job passed or was skipped by the changed-files rule (integration, stack, OpenTofu). Pixel gate: 375 cases, every one 0 different pixels. Canvas checks on Tools, Index and Customer-Link (owner): checks 3 to 10 passed on each, check 8 (every popup closes on Esc, Close and an outside click) among them; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.

## Agents
- The lane built it directly (a scripted move and test re-points; no builder). One reviewer round over the Canvass, Dashboard and Tools PRs together: the code moves clean; one BLOCKER, a `node_modules` symlink from the lane's scratch worktree tracked in the Canvass commit, removed from every commit before this CI run (the stack was rebased on main after #231 merged); one NIT (two comments in `app/pages/tools/values.ts` name `Tools.logic.ts` by the design's name).

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed.

## Gates
- Advisor plan gate (2026-12-14, for the lane's four PRs): go, with the leftover-word, test-loader, Customer-Link two-module and e2e conditions, all met.
- Advisor done gate (2026-12-14): go, on CI green on the head, main re-fetched before the ready-mark, and these record lines.

## Decisions (2026-12-14, lane, "just do recommended")
- `REWRITTEN` value `logic-move-tools`. The Customer link board gets its own table (`DOCS_DESIGN`) next to `SHELL_DESIGN`, in both `app/sample/screen.tsx` and `tests/unit/rewritten-logic.ts`.
- `server/index-lists.ts` keeps its comment naming `Index.logic.ts` (its columns came from there); editing a server file would run the database shards for a comment.
- The mission skill's tier L "wait for a go" was not held: no one watches this lane, and Carson approved running the plan's tasks without stopping (2026-11-06).

## Open items
- The sample boards are the design logic moved verbatim (A36b's open item). `draft/main.ts` has no logic for moved boards.
