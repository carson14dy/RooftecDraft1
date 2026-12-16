## 2026-12-16: Gates 2, customer documents print "not set" when a missing value is acknowledged

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) (PR 2 of the lane). Branch `claude/gates2-unknown-documents`. Pure domain; no server, screen or database change.

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

### What changed
- **Change order** (`packages/domain/src/change-order-document.ts`): `buildChangeOrder(input, { acknowledged })` takes `required_fields` and `total_unknown`.
  - With `required_fields` acknowledged, a missing (null or blank) contractor legal name or address, customer or property prints "not set" instead of stopping the build.
  - With `total_unknown` acknowledged, an unknown old or new contract total is stored as `null` and prints "not set". The change is then unknown too. It is never zero and never made up. The lines still print as typed; with the change unknown there is no sum to check them against, so no lines-mismatch check runs (the builder and the decoder agree).
  - Without an acknowledgement every case stops exactly as before.
- **Invoice, receipt and credit memo** (`packages/domain/src/payment-document.ts`): `opts.acknowledged` takes `required_fields`, with the same "not set" printing. The amount rules (more than zero, balances) are arithmetic, not rules, and are unchanged.
- **Stored change order** (`packages/domain/src/canonical.ts`): the totals may be `null`. The decoder requires the change to be unknown exactly when the old or new total is. The sum check still holds when all three are known.
- **Not acknowledgeable:**
  - internal figures and unprintable or empty text, as before;
  - `lines_mismatch`, for now. The stored document's decoder refuses lines that do not add up to the change, so an acknowledged mismatch would store a document that could not be read back. The change-order PR decides it.

### Wording
"not set" is the app's existing customer wording for an unknown value (`formatDocumentMoney`, the agreement documents), so a known document is unchanged. Choice taken for Carson: keep "not set" rather than switch the printed word to "unknown". Switching would change every stored document's text and hash.

### Byte identity
A fully known input gives the same document, the same canonical JSON and the same printed lines with or without acknowledgements (tested). No golden value changed.

### Checks
- `npx vitest run packages/domain/test/change-order-document.test.ts packages/domain/test/payment-document.test.ts`: 32 passed.
- Reviewer: pass, no blocker. Of its two optional findings, a blank customer or property now prints "not set" too (fixed, tested); lines beside an unknown change are intended (above).
- `npm run typecheck`: clean.
- `npm test`: 372 files passed, 1 skipped; 6493 tests passed, 1 expected fail, 5 skipped, 1 todo.
