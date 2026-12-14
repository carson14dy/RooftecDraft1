## 2026-12-14: Logic move, Canvass and the canvass phone

Task record: [docs/tasks/logic-move-canvass.md](../tasks/logic-move-canvass.md). Branch `claude/logic-move-canvass`.

### What changed
- `app/ui/legacy/Canvass.logic.ts` and `Canvass-Phone.logic.ts` are deleted. Their design logic moved to `app/sample/canvass-design.ts` and `canvass-phone-design.ts`, behind `sampleCanvass(shell)` and `sampleCanvassPhone(shell)`, on the pattern of the Team Hub move. The sample frame mounts them from its `SHELL_DESIGN` table.
- Both boards are in `REWRITTEN` (`tools/port/port.mjs`, value `logic-move-canvass`).
- Port report regenerated (`docs/tasks/A1b-port-report.md`): 2 fewer `@ts-nocheck` files, all of them legacy logic.
- Tests: `canvass-parity` reads the sample module through `rewrittenLogic`; `part-g` loads Pipeline and Canvass through `boardLogic`. The tests that load every board's logic already follow `REWRITTEN`. No test dropped.

### Legacy logic bytes
45,982 B removed: `Canvass.logic.ts` 24,141 B and `Canvass-Phone.logic.ts` 21,841 B. The totals before and after, for main at the last rebase, are in the PR.

### Unchanged
- The live Canvass page (`app/pages/canvass/`) never imported the legacy file; one comment in `values.ts` now names the sample file.
- The design logic is moved, not rewritten. Its only edit: the owner's name in the Canvass assignee list reads the registry (`person('owner').name`, the same text), because the design-leftovers test scans `app/sample/`. The canvass phone needed no edit inside its logic.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check`, `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass. CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): pixel gate 375 cases at 0 different pixels; canvas checks 3 to 10 passed on Canvass and Canvass-Phone (check 8 included), 2 design detectors skipped; end-to-end and sample smoke passed.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
- `draft/main.ts` has no logic for moved boards.
