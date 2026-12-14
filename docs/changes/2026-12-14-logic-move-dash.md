## 2026-12-14: Logic move, the Dashboard, the Pipeline and Reports

Task record: [docs/tasks/logic-move-dash.md](../tasks/logic-move-dash.md). Branch `claude/logic-move-dash` (stacked on `claude/logic-move-canvass`).

### What changed
- `app/ui/legacy/Artboard-brj7.logic.ts`, `Pipeline.logic.ts` and `Reports.logic.ts` are deleted. Their design logic moved to `app/sample/dashboard-design.ts`, `pipeline-design.ts` and `reports-design.ts`, behind `sampleDashboard(shell)`, `samplePipeline(shell)` and `sampleReports(shell)`, on the pattern of the Team Hub move. The sample frame mounts them from its `SHELL_DESIGN` table.
- The three boards are in `REWRITTEN` (`tools/port/port.mjs`, value `logic-move-dash`).
- Port report regenerated (`docs/tasks/A1b-port-report.md`): 3 fewer `@ts-nocheck` files, all of them legacy logic.
- Tests: `dashboard-parity`, `pipeline-parity` and `reports-parity` read the sample modules through `rewrittenLogic`; the two Pipeline end-to-end specs (`a27a`, `a27b`) read the design's dollar figures from `app/sample/pipeline-design.ts`. The tests that load every board's logic already follow `REWRITTEN`. No test dropped.

### Legacy logic bytes
108,944 B removed: `Artboard-brj7.logic.ts` 45,812 B, `Pipeline.logic.ts` 26,631 B and `Reports.logic.ts` 36,501 B. The totals before and after, for main at the last rebase, are in the PR.

### Unchanged
- The live Dashboard, Pipeline and Reports pages never imported the legacy files; four comments now name the sample files. The paperwork clocks and every money figure on the live pages come from the server, as before.
- The design logic is moved, not rewritten. Its only edits: the owner's name reads the registry (`person('owner').name`, the same text) in two Dashboard lines and seven Reports lines, because the design-leftovers test scans `app/sample/`. The Pipeline needed no edit inside its logic.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check`, `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass. CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): pixel gate 375 cases at 0 different pixels; canvas checks 3 to 10 passed on Artboard-brj7, Pipeline and Reports (check 8 included), 2 design detectors skipped; end-to-end and sample smoke passed.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
- `draft/main.ts` has no logic for moved boards.
