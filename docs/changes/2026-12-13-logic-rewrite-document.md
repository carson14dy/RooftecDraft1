## 2026-12-13: Logic rewrite, Document

Task record: [docs/tasks/logic-rewrite-document.md](../tasks/logic-rewrite-document.md). Branch `claude/logic-rewrite-document`, stacked on PR 228 ([note](2026-12-13-logic-rewrite-agreement.md)).

### What changed
- `app/ui/legacy/Document.logic.ts` is deleted. Its design logic moved to `app/sample/document-design.ts` behind `sampleDocument(shell, docs)`; the sample frame (`app/sample/screen.tsx`) passes in the design's shell and document logic.
- `Document: "logic-rewrite-document"` added to `REWRITTEN` (`tools/port/port.mjs`).
- Port report regenerated: 28 to 27 `@ts-nocheck` files, legacy 27 to 26.
- Tests re-pointed, none dropped: `a32-document-parity` (still compares the live bag with the design's logic), `rewritten-logic`, `kit-design`, `shell-bag`, `sample-addresses`, `signin-logic`.

### Legacy logic bytes
1,386,070 B before, 1,377,983 B after (`wc -c app/ui/legacy/*.logic.ts`).

### Unchanged
- The live viewer (`app/pages/document/`): it never imported the legacy file; one comment in `bag.ts` now names the sample file. `PAGE:LOGIC` is byte-identical in the moved file.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 128 match; `secrets:check` pass; `sample:build` and `sample:smoke` 798/798.

### Open items for Carson
- The sample board is the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
