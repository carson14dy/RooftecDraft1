## 2026-12-14: Logic move, Survey2-Quote, Project-Payments and Pricebook

Task record: [docs/tasks/logic-move-quote-payments-pricebook.md](../tasks/logic-move-quote-payments-pricebook.md). Branch `claude/logic-move-quote-payments-pricebook`, stacked on `claude/logic-move-materials-closeout`.

### What changed
- `app/ui/legacy/Survey2-Quote.logic.ts`, `Project-Payments.logic.ts` and `Pricebook.logic.ts` are deleted. Their design logic moved to `app/sample/quote-design.ts`, `payments-design.ts` and `pricebook-design.ts`, behind `sampleQuote(shell)`, `samplePayments(shell)` and `samplePricebook(shell)`, on A36b's pattern. The sample frame mounts them through `SHELL_BOARDS` (`app/sample/screen.tsx`).
- The three boards are added to `REWRITTEN` (`tools/port/port.mjs`). Port report regenerated: 22 to 19 `@ts-nocheck` files, legacy 21 to 18.
- Tests: the A43 parity test reads the sample module; `rewritten-logic`, `sample-addresses` and `signin-logic` list the boards. No test dropped.

### Legacy logic bytes
1,123,973 B before (after the Materials and Closeout move), 946,221 B after (`du -cb app/ui/legacy/*`). After PR 231 (Team Hub) merged into main and main into the stack: 956,458 B (after PR 232) to 778,706 B.

### Unchanged
- The live Quote, Payments and Pricebook pages and every money calculation: they never imported the legacy files. Three comments now name the sample files.
- The design logic, apart from typed owner names now read from the registry (same text). No amount, rate, schedule or clock line changed.

### Checks
`npm run typecheck` clean; `npm test` 319 files, 6,091 passed; `port:check` 120 match. CI on `9449caae`: 12 passed, 4 skipped; pixel gate 376 cases at 0 different pixels (bar the self-test); canvas checks 3 to 10 (check 8 included) passed on all eight boards of the lane; sample smoke 798/798. Reviewer: pass. Advisor done gate: go.

### Open items for Carson
- The sample boards are the design logic moved verbatim, not rewritten on the live builder (A36b's open item).
