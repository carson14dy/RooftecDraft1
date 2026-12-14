## 2026-12-14: Logic move, Tools, the Index and the Customer link page

Task record: [docs/tasks/logic-move-tools.md](../tasks/logic-move-tools.md). Branch `claude/logic-move-tools` (stacked on `claude/logic-move-dash`).

### What changed
- `app/ui/legacy/Tools.logic.ts`, `Index.logic.ts` and `Customer-Link.logic.ts` are deleted. Their design logic moved to `app/sample/tools-design.ts`, `index-design.ts` and `customer-link-design.ts`. Tools and the Index sit behind `sampleTools(shell)` and `sampleIndex(shell)` in the sample frame's `SHELL_DESIGN` table. The Customer link page extends the design's document logic, so it sits behind `sampleCustomerLink(shell, docs)` in a second table, `DOCS_DESIGN`, which loads `_docs.logic` too, as the Document board does.
- The three boards are in `REWRITTEN` (`tools/port/port.mjs`, value `logic-move-tools`). This is the last of the eleven office boards of this lane.
- Port report regenerated (`docs/tasks/A1b-port-report.md`): 3 fewer `@ts-nocheck` files, all of them legacy logic.
- Tests: `tools-parity` reads the sample module through `rewrittenLogic`, which now also builds the Customer link board on the shell and document logic. The tests that load every board's logic already follow `REWRITTEN`. No test dropped.

### Legacy logic bytes
115,991 B removed: `Tools.logic.ts` 63,898 B, `Index.logic.ts` 33,873 B and `Customer-Link.logic.ts` 18,220 B. The totals before and after, for main at the last rebase, are in the PR. Across this lane's four PRs, eleven files and 438,432 B leave `app/ui/legacy/`.

### Unchanged
- The live Tools, Index and Customer link pages never imported the legacy files; two comments now name the sample files.
- The design logic is moved, not rewritten. Its only edits: the owner's name reads the registry (`person('owner').name`) in 13 Tools lines and one Index line, and the company's name (`COMPANY.name`) in the Tools web reply. In Tools, the regular expression that completes a bare "Carson" to the owner's full name is built from the registry's name, and matches exactly what the old literal matched. The Customer link page needed no edit inside its logic.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check`, `secrets:check`, `licenses:check`, `constants:check`, `words:check` pass. CI on this move's code before its rebase onto the other lane's merged move (the head's own run is on the PR): pixel gate 375 cases at 0 different pixels; canvas checks 3 to 10 passed on Tools, Index and Customer-Link (check 8 included), 2 design detectors skipped; end-to-end and sample smoke passed.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
- `draft/main.ts` has no logic for moved boards.
