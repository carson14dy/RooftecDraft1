## 2026-12-16: Gates 2, quote approval warns with Acknowledge for the Owner

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) ("PR 3a, quotes"). Branch `claude/gates2-quotes`. Built on legal 1's shared block ([acknowledge.md](../spec/acknowledge.md), migration 341).

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

Carson, 2026-12-16, on the exceptions (sign-in security; signed or accepted versions never overwritten; a truly impossible action says what to add): "Keep the exceptions".

These quotes are the dated sign-off for every test below that asserted one of these refusals and now asserts the warning.

### What changed
- **Approve with an unknown total** (`server/quotes.ts`, approve route): warning `quote.approve_total_unknown`, naming the reasons.
  - After Acknowledge the version is approved with its total still unknown (null, never 0).
  - The customer PDF prints "Total: not set".
  - Database (migration 350): the `approval_fields` check no longer requires a total, and `estimate_version_guard` allows it only when the warning is recorded for that version in `warning_ack`.
- **Approve a superseded version:** warning `quote.approve_superseded`, with the same database exception.
- **Option and version limits:** 20 options and 100 versions become warnings `quote.option_limit` and `quote.version_limit`. The database ceiling rises to 200 options and 1000 versions (agreement version number too), so a runaway loop cannot fill the tables. Choice for Carson: the ceiling's numbers.
- **Signed copy on a voided, returned or declined version:** warning `quote.signed_copy_closed_version`, sent in header `x-rooftec-acknowledge` because the upload body is the file.
  - An accepted version, a withdrawn one and one with no customer document still stop and say why (exception 3).
- **Downstream, an unknown contract total now answers a sentence, never a 500** (exception 3; nothing is made up):
  - the installment schedule and the ledger read (`server/payment-ledger.ts`) and the change order's contract (`server/change-orders.ts`) answer 409 `contract_total_unknown`: "set the total first";
  - job profit (`server/materials.ts`) stays unknown.
- **Screen** (`app/pages/project/quote/Quote.tsx`, `data.ts`, `bag.ts`, `app/components/quote/view.ts`): Approve is offered on an unknown total. A 409 `acknowledge_required` shows the warnings with Acknowledge (the shared block), then sends the request again. The approve sheet's silent no-op now says what to enter. Two new words keys, in alphabetical place.
- **Spec:** invariant 6 in [invariants.md](../spec/invariants.md) and FX06 in [acceptance-pack.md](../spec/acceptance-pack.md) say "warns with Acknowledge for the Owner".
  - The signed FX06 fixture is byte-identical. Its `approveError` (`total_unknown`) is now the rule the warning names, and the test reads it that way.

### Review fixes
- Reads of a job whose contract total is unknown now show it as unknown instead of refusing: `loadLedgerIfKnown` (`server/payment-ledger.ts`), used by the projects list, the overview, job scope, closeout, readiness, paperwork dates, the agreement read, reports and the payments read. The same goes for the change-orders list (`readChangeContract`). Only writes that need the arithmetic (a schedule, a payment, a change order) answer `contract_total_unknown`.
- An approval refused for unprintable text now throws, so the acknowledgement recorded in the same transaction rolls back with it (tested).

### Tests flipped (each asserted a refusal that is now a warning)
- `tests/integration/t12-quote-api.test.ts:81`, `:324`
- `tests/integration/t12-review-api.test.ts:86` (F21; it also checks the `warning_ack` row and the History line) and `:157` (F32)
- `tests/integration/t12-schema.test.ts` (F36)
- `tests/integration/t12-fx06-finalized.test.ts:84`
- `tests/integration/sample-job.test.ts:128`, `:273`: the seeding command presses no Acknowledge, so the sample quote stays a draft, held as `acknowledge_required`.
- `tests/integration/a31b-quote-engine.test.ts`: voided signed copy.
- `tests/unit/a31a-quote-bag.test.ts`
- `tests/e2e/t12-quote.spec.ts` (FX06) and `tests/e2e/t12-review.spec.ts` (F10)

New: `tests/integration/gates2-quotes.test.ts`. For each converted stop it checks:
- without Acknowledge, 409 naming the rule and nothing written;
- with Acknowledge, the action succeeds;
- the `warning_ack` row and the History line;
- the total stays unknown;
- a known-total approval is unchanged;
- an acknowledged unknown-total version carried through agreement, execute, schedule and change order answers sentences, never a 500.

### Not yet converted (next quotes PR)
- The screens' Acknowledge for a superseded version (Approve is still hidden there), for the signed-copy upload (it does not send the header yet) and for prepare past the option limit. The server already answers each with the warning.
- Accepting with unknown validity (CLK-10), and the one-step change-order path for `version_accepted` and `another_version_accepted`.

### Pixels
An unknown-total draft on the Quote page now shows Approve enabled. The pixel gate and the canvas checks passed in CI on the first head, so no reference changed at rest and none was re-made.

### Migration note
Migration 350 patches the live text of `estimate_version_guard` and `quote_signed_copy_guard` (`pg_get_functiondef`), and fails loudly unless each refusal is found exactly once. A later migration that redefines either function must start from the live definition, or it drops these exceptions. The gates2-quotes tests would then fail.
