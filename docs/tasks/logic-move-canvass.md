# Task record: Logic move, Canvass, Canvass-Phone

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The plan's "Logic rewrite" rule (`docs/plan/rooftec-app-plan.md:1091`) for the Canvass board and the canvass phone, both live on real data (in `REPLACED`). Pattern: A36b, PRs 228 and 229, and the Team Hub move. |
| Approved | Carson DeYoung approved the plan (2026-11-06); the coordinator started this lane (2026-12-14). |
| Tier | M (neither file uses a money, clock or quote helper: no `usd`, `moneyNow`, `ledgerRows`, `contractNow`, `PRICE_HOLD` or `HOLIDAYS`). |
| Goal | Delete the two `app/ui/legacy/` files with no change in behaviour. |
| Branch | `claude/logic-move-canvass`, stacked on `claude/logic-move-team` (both edit `REWRITTEN`, `rewritten-logic.ts`, `screen.tsx`, the port report and `CURRENT_STATE.md`). |
| Files | Moved: `Canvass.logic.ts` to `app/sample/canvass-design.ts` (24,141 B to 24,934 B), `Canvass-Phone.logic.ts` to `canvass-phone-design.ts` (21,841 B to 22,552 B). Edited: `app/sample/screen.tsx`, `tools/port/port.mjs`, `app/pages/canvass/values.ts` (a comment), tests `rewritten-logic`, `canvass-parity`, `part-g`, `signin-logic`. Regenerated: `docs/tasks/A1b-port-report.md`. |
| Migration | None. |
| Effort | Not measured |
| Wall clock | Not measured |
| Provider wait, user wait | Not measured |
| Cost | Not measured. CI billed minutes: not measured. |

## Legacy logic bytes
- `app/ui/legacy/*.logic.ts` total: 1,210,468 B before, 1,164,486 B after.

## What the live page read
- Nothing: no import of these files in `app/pages`, `app/routes`, `app/shell` or `server`. Inside the moved Canvass class only the owner's name in the assignee list changed (`'Carson DeYoung'` to `OWNER = person('owner').name`, the same text).

## Checks
- Local and CI numbers: see the PR.

## Exit lines
- None touched. F.8 $0 new spend: passed.

## Decisions (2026-12-14, lane, "just do recommended")
- `REWRITTEN` value `logic-move-canvass`. `draft/storm-tools.ts` keeps its comment naming `Canvass.logic.ts` (a comment in test-only draft code; editing it would run the draft jobs for nothing).

## Open items
- The sample boards are the design logic moved verbatim (A36b's open item). `draft/main.ts` has no logic for moved boards.
