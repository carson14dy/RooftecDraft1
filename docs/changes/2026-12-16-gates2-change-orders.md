## 2026-12-16: Gates 2, change orders warn with Acknowledge for the Owner

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) ("Change orders"). Branch `claude/gates2-change-orders`, built on `claude/gates2-quotes`. Uses the shared block ([acknowledge.md](../spec/acknowledge.md), migration 341).

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

Carson, 2026-12-16, on the exceptions (sign-in security; signed or accepted versions never overwritten; a truly impossible action says what to add): "Keep the exceptions".

These quotes are the dated decision D113.10 ("Apply stays off" until an attorney answers or Carson records a dated decision) waited for, and the dated sign-off for every test below that asserted one of these refusals and now asserts the warning.

### What changed
- **Accept with no signed copy** (`server/change-orders.ts`, `acceptChangeVersion`): warning `change_order.accept_without_signed_copy`. No file, another version's file or a junk id all give it.
  - After Acknowledge the change order is accepted. The acceptance evidence (still `quote_acceptance`, manual, bound to the document hash) has `method: "acknowledged_no_signed_copy"` and `returnFileId: null`, so the record shows none was on file.
  - Money is exactly as before: the contract is old + change and schedule n+1 is written in the same transaction (tested on a job with a schedule).
  - A retry with the same key replays the first answer for either kind of evidence.
- **Accept on a closed job:** warning `change_order.accept_job_closed`. Both warnings are asked together when both apply, and one press of each lets it through.
- **Returned file on a change order that is not approved or issued** (a draft, returned, voided or declined one): warning `change_order.returned_file_on_draft`, acknowledged by header `x-rooftec-acknowledge` because the upload body is the file.
  - A draft has no customer document, so `change_order_return_file.document_sha256` may now be empty. Such a file can never be the signed copy of a later approval (it names no document); the Production page's list of signed forms leaves it out.
- **Database (migration 351):** the three guards open only when the warning is recorded for that version in `warning_ack`, and the accept guard also needs the evidence to say it has no file. Each is patched from the live function text (`pg_get_functiondef`) and fails loudly unless its refusal is found exactly once.
  - The other refusals in those functions stay (hash, evidence kind and subject, the contract moved, the executed agreement).
  - Raw SQL without a recorded warning is still refused, as before.
- **Apply is on** (`app/pages/project/production/co-apply.ts`, `co-apply-save.ts`, `save.ts`, `ui.ts`): the card's and the sheet's Apply call the accept route (the page never did before) with the version's revision and its newest signed form when one is on file.
  - With no signed form the card and the sheet say so, in place of the permanent "Practice copy" reason, and Apply stays on.
  - A 409 `acknowledge_required` keeps the server's warnings on the sheet in the place of the design's reasons list; the button then reads "Acknowledge and apply", and one more press sends the request again with the fingerprints. The generated page is unchanged.
  - Two new words keys in both languages (the Spanish is a first draft to check).
- **Spec:** the dated rule is in [c-asphalt.md](../spec/c-asphalt.md) (Change orders). Open item 5 under "Gates 2" in [open-items.md](../plan/open-items.md) is done.

### Kept as stops
Already accepted; another version of the project already accepted (CG3, next PR); a stale revision; not approved, superseded, validity unknown (CLK-10) or expired; a document hash that is not the version's; a change order with no executed agreement ("execute the agreement first"); unprintable text; a returned file on an accepted change order or on a plain quote; change requests' state checks.

### Tests flipped (each asserted a refusal that is now a warning)
- `tests/integration/t15-change-order-api.test.ts:321-337` (no file, another version's file, junk id: `acknowledge_required`; nothing written) and `:350`, `:363` (a returned file on a draft change order)
- `tests/integration/t15-closeout-api.test.ts:465-484` (a change on a closed job)
- `tests/unit/a36b-hidden-apply-bag.test.ts` (the Apply card and sheet: on, reasons as warnings; the press sends the accept request, then acknowledges)
- `tests/unit/a36b-change-orders-bag.test.ts:201`
- `tests/e2e/a36b-hidden-apply.spec.ts` (~273-345 and the GC test ~381): Apply is on before the upload, its press shows the warning and "Acknowledge and apply"; after the upload one press applies (contract $9,700.00)
- `tests/e2e/sample-walk-back.spec.ts` (~174-176, ~252-259, ~331, ~346): Apply, the warning, Acknowledge, "Contract in force"; the final installment and the closeout money follow the applied change ($4,940.00, $12,940.00)

Unchanged and passing (they have no recorded warning, so they show the database refuses without one): `t15-change-order-sql.test.ts:339-341`, `t15-closeout-sql.test.ts:844-858`.

New: `tests/integration/gates2-change-orders.test.ts`. Without Acknowledge each converted stop answers 409 and writes nothing; with it the action succeeds, the `warning_ack` row and the History line are there, and the contract total is the old total plus the change.

### Open
- The design's "Practice copy. This is not a change order and binds no one." on an approved change order's card (and the homeowner's page) is another row, not touched.
- The upload of a signed form on a draft change order has no screen; the server answers the warning.

### Review
Reviewer: pass. Hardened: a change order with no document hash never counts as having its signed copy (`server/change-orders.ts:363`). The `x-rooftec-acknowledge` header on a returned file has no screen yet (the screen never offers upload on a draft).

### Checks
- `npm run typecheck`: clean.
- `npm test`: 6513 passed, 1 expected fail, 5 skipped, 1 todo.
- Integration (local PostgreSQL 16 with PostGIS): 10 files, 158 passed (`gates2-change-orders`, `gates2-quotes`, `t15-change-order-api` and `-sql`, `t15-closeout-api` and `-sql`, `t15-schema`, `a36b-change-requests`, `a36b-pricing`, `sample-walk`).
- Playwright: `a36b-hidden-apply.spec.ts` and `sample-walk-back.spec.ts`, 7 passed.
- `npm run words:check`, `npm run secrets:check`: clean.

### Migration note
Migration 351 patches the live text of `estimate_version_change_accept_guard`, `estimate_version_change_closed_guard` and `change_order_return_file_guard`. A later migration that redefines any of them must start from the live definition, or it drops these exceptions.
