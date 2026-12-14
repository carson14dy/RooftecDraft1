# Task record: Logic move, TeamHub, TeamHub-Customers, CustomerDrawer

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for three office boards already live on real data (in `REPLACED`): Team Hub, Team Hub Customers and the Customer panel. Pattern: A36b and the Agreement and Document rewrites (PRs 228, 229). |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | M (the three files use no money, clock or quote helper: no `usd`, `moneyNow`, `ledgerRows`, `contractNow`, `PRICE_HOLD` or `HOLIDAYS`). The lane runs its PRs with the advisor's plan gate. |
| Goal | Delete the three `app/ui/legacy/` files with no change in behaviour: the live pages keep their own values, and the sample boards keep the design's logic under `app/sample/`. |
| Branch | `claude/logic-move-team`, from main `c9f528b0`. |
| Files | Moved: `TeamHub.logic.ts` to `app/sample/teamhub-design.ts` (63,564 B to 64,338 B), `TeamHub-Customers.logic.ts` to `teamhub-customers-design.ts` (63,594 B to 64,397 B), `CustomerDrawer.logic.ts` to `customer-drawer-design.ts` (40,357 B to 41,170 B): the header, the factory and the owner and company names read from the registry. Edited: `app/sample/screen.tsx`, `tools/port/port.mjs` (`REWRITTEN`), `app/pages/team/customers/values.ts` and `panel.ts` (comments only), tests `rewritten-logic`, `kit-design`, `shell-bag`, `popups`, `repin-text-nodes`, `customers-parity`, `sample-office-hooks`, `shell-links`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md` (`npm run port`). |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*.logic.ts` total: 1,377,983 B before, 1,210,468 B after (`cat … | wc -c`).

## What the live pages read
- Nothing. A grep of `app/pages`, `app/routes`, `app/shell` and `server` finds no import of these files; two comments in `app/pages/team/customers/` named them and now name the sample files.
- The design logic was moved, not rewritten. Inside the class only the owner's name (`'Carson DeYoung'`, 5, 5 and 2 times) and the company's name (`'DeYoung Contracting'`, 2 times in each Team Hub file) changed, to `OWNER = person('owner').name` and `COMPANY.name`, which hold the same text.

## Checks (local, final code)
- `npm run typecheck`: clean.
- `npm test`: 319 files passed, 1 skipped; 6,091 tests passed.
- `npm run port:check`: 125 generated files match. The port report goes from 27 to 24 `@ts-nocheck` files, and legacy from 26 to 23.
- `secrets:check`, `licenses:check`, `constants:check`, `words:check`: pass.
- `npm run sample:build` and `npm run sample:smoke`: 798/798 design links.
- CI on `70f0ac5f`: 12 passed, 4 skipped (integration, stack and OpenTofu, by the changed-files rule). Pixel gate: 375 cases, every one 0 different pixels, among them `teamhub-1440x900`, `teamhub-390x844`, `teamhub-customers-1440x900` and the Team popups. Canvas checks on TeamHub, TeamHub-Customers and CustomerDrawer (owner): checks 3 to 10 passed on each, check 8 (every popup closes on Esc, Close and an outside click) among them; checks 1 and 2 (design detectors) skipped, as on main. End-to-end and the sample build smoke passed.

## Agents
- The lane built it directly (a scripted move of three files and test re-points; no builder). One reviewer round: pass, no blocker or should-fix; two NITs (the draft host, already an open item; `SAMPLE_LOGIC` in `sample-addresses` lists project tabs only, and none of these boards is one).

## Exit lines
- None touched: no route, rule, money, clock or document changed. F.8 $0 new spend: passed (nothing paid added).

## Decisions (2026-12-14, lane, "just do recommended")
- `REWRITTEN` value `logic-move-team` (the task's name, as the earlier moves used theirs).
- The tests that load every board's logic follow `REWRITTEN` through `boardLogic()` instead of a hand list that each move extends: eleven boards in this lane would have made each condition eleven names longer.
- File names: the board's name in lower case (`teamhub-customers-design.ts`, `customer-drawer-design.ts`).

## Open items
- The sample boards are the design logic moved verbatim into `app/sample/`, not rewritten on the live builder (A36b's open item, same pattern). Needs Carson's yes, or a rebuild on the live builder.
- `draft/main.ts` loads every board's logic from `app/ui/legacy/` and has none for the moved boards. CI does not load draft boards (only `draft:check:prod`).
