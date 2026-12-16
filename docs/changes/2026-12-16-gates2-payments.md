## 2026-12-16: Gates 2, payments and commission warn with Acknowledge for the Owner

Task record: [docs/tasks/gates2-documents-money.md](../tasks/gates2-documents-money.md) ("Payments, deposits, invoices, receivables" and "Commissions"). Branch `claude/gates2-payments`, on top of `claude/gates2-quotes`. Built on legal 1's shared block ([acknowledge.md](../spec/acknowledge.md), migrations 341 and 360).

Carson, 2026-12-16: "For legal things I want an acknowledge button but nevers stops you. Only warns with acknowledge"

Carson, 2026-12-16: "I want that for the entire rooftec app as well. Nothing for the owner should be blocked"

Carson, 2026-12-16, on the exceptions (sign-in security; signed or accepted versions never overwritten; a truly impossible action says what to add): "Keep the exceptions".

These quotes are the dated sign-off for every test below that asserted one of these refusals and now asserts the warning. No golden fixture value changed.

### What changed
Each rule answers 409 `acknowledge_required` with the warning sentence and writes nothing; with the press it goes through, the press is recorded and shows in the job's History. Every figure is what it was computed to be: schedule amounts, deposit amounts, balances and receipts are unchanged, and an unknown amount stays unknown.

| Warning | Where |
|---|---|
| `payment.schedule_not_executed` | an installment schedule on a cancelled agreement (`server/payment-ledger.ts`) |
| `payment.deposit_over_cap` | a schedule's deposit past the cap, naming the cap; a deposit payment past it (`payment-ledger.ts`, `server/payment-inbound.ts`). A schedule so entered is stored with cap check `over_cap_acknowledged` and reads "Deposit is over the cap (acknowledged)", never "passed". |
| `payment.schedule_replaces_invoiced` | a new schedule for the same contract after an invoice: it supersedes in one step; issued invoices stay as issued |
| `payment.record_not_executed` | a payment on an agreement that is not executed (`payment-inbound.ts`) |
| `payment.invoice_not_executed`, `payment.credit_memo_not_executed` | `server/payment-documents.ts` |
| `payment.second_invoice` | a second invoice for an installment, naming the first; the first stays |
| `payment.credit_exceeds_due` | credits past the invoice's amount due (but within the installments invoiced through it) |
| `payment_document.required_fields` | the contractor's legal name or address, the customer's name or the property's address not set: the invoice, credit memo or receipt prints "not set" there. A payment is recorded either way; its receipt prints "not set". The paper builders already took `acknowledged: ["required_fields"]`. |
| `commission.approve_unknown_amount` | approve a line with an unknown amount (`server/commission.ts`); it stays unknown, never 0 |
| `commission.pay_out_unapproved` | pay out a line never approved; its approval stays empty |
| `commission.rates_start_day` | a pair of rates starting on or before today, or before the pair before it |

- **Database (migrations 352 to 354).** Each converted rule is also a trigger refusal, so each trigger lets the write through when `warning_acknowledged()` (migration 360) finds the press for that subject and key; the route records the press in the same transaction before the write.
  - 352: `payment_schedule_guard`, `payment_schedule_commit_check`, `payment_schedule_invoiced_guard`, `inbound_event_guard`, `payment_event_guard`; `payment_schedule.cap_check` takes `over_cap_acknowledged`.
  - 353: `payment_document_guard`; the unique index of one invoice per installment on an agreement becomes a plain index (the guard still refuses a second one without the press). The ledger's "invoiced" is the cumulative installments through the latest invoice, so a second invoice does not double it.
  - 354: `commission_line_guard`, `commission_rate_guard`; `state_shape` lets an approved line have no amount and a paid-out line have no approval.
  - Each function's text is read from the database and patched with an exactly-once check, so a later migration that redefines one must start from the live text.
- **Screen** (`app/pages/project/payments/save.ts`, `Payments.tsx`, `app/components/payments/payments-view.ts`): a sheet's request the server answers with a warning closes the sheet and shows the sentence with Acknowledge (the shared `AcknowledgeWarnings`); the press sends the same request again with the fingerprints. The deposit cap's check line has its new word.
- **Spec:** [acknowledge.md](../spec/acknowledge.md) lists the keys; [data-model.md](../spec/data-model.md) says "warns with Acknowledge for the Owner" beside the invoice and credit memo.

### Kept as stops (exception 3: say what to add)
- no schedule, nothing due, a credit memo that does not correct an invoice;
- credits past the installments invoiced through the invoice (`exceeds_due`): the ledger holds no credit beyond what was invoiced and its read would fail, so this is a stop that says the amount (the database guard keeps it too). Allowing it needs a change to `ledgerSummary` in `packages/domain`: a choice for Carson;
- an unknown contract total, and an agreement that was never executed (no accepted contract, so nothing to schedule: "execute the agreement first");
- a day on which a pair of rates already starts (`start_day_taken`), and paying out an unknown amount ("nothing can be paid out");
- a text that would print an internal word or constant ID on a customer document (R8, the database backstop);
- stale schedule, key reuse, event reuse, conflict, and every role check.

### Tests flipped (each asserted a refusal that is now a warning)
`tests/integration/`: `t14-ledger-api.test.ts:187`, `:249`, `:273` (no schedule now says so first), `:317`, `:325`; `t14-ledger-core.test.ts:71`, `:79`; `t14-documents.test.ts:124`, `:145`; `t14-documents-api.test.ts:122`, `:127`, `:185`; `t14-inbound.test.ts:102` (no schedule), `:123`, `:133`, `:256`; `t14-concurrency.test.ts:58`, `:69`; `t14-review-f21.test.ts:38`, `:56`; `t14-review-f27.test.ts:126`; `t15-money-api.test.ts:188`; `t15-money-sql.test.ts:235` (the per-agreement index is plain); `t15-change-order-api.test.ts:478`; `a34a-payments-rules.test.ts:341`; `a15b-commission.test.ts:182`, `:512`.
`tests/unit/`: `t14-payments-view.test.ts:32`; `a34c-payments-bag.test.ts:366` (new line: a 409 warning comes back to the sheet).
No e2e spec asserted one of these refusals. New e2e: `tests/e2e/a34c-payments.spec.ts:643`, a credit memo past the amount due warns on the page and Acknowledge writes it.

New: `tests/integration/gates2-payments.test.ts`. For each converted stop: without Acknowledge, 409 naming the rule and nothing written; with it, the action succeeds; the `warning_ack` row and the History line; money exact (schedule and deposit amounts, balances, due now, the commission amount).

### Not converted here
- The commission card on the Payments page has no live Approve or Pay out control (the generated card draws one disabled button), so there is no screen for those two warnings yet. The server answers them.
- `payment.credit_memo_not_executed`: no agreement reaches that state through the app (see Review fixes for how the test builds it).
- Change orders and closeout documents still call `customerDocumentFacts` and stop on missing fields; they belong to other branches.
- MNY-7: counsel checks the deposit against the cancellation window, so legal 1 is told that a deposit over the cap can now be recorded.

### Migration note
Migrations 352 to 354 patch the live text of eight guard functions (`pg_get_functiondef`) and fail loudly unless each refusal is found exactly once. They run before 360 on a fresh database; the trigger text only calls `warning_acknowledged()` when it runs.

### Review fixes (2026-12-16)
- **Credit memo not executed (blocker).** The route asked `payment.credit_memo_not_executed` under the invoice (`payment_document/<invoiceId>`, with `payment.credit_exceeds_due`) while trigger 353 looked under the agreement, so an acknowledged credit memo on a voided or approved agreement was still refused by the database. Migration 353 now checks that key under the invoice the memo corrects (`new.corrects_document_id`); `docs/spec/acknowledge.md` says so. Test: `gates2-payments.test.ts` (409 without Acknowledge, 201 with, `warning_ack` row under the invoice). The state is not reachable through the app (the executed fields are tied to the state by a check), so the test sets it by SQL with triggers off for that one update; the credit memo itself goes through the route and the guard.
- **Accrual double count (blocker).** An acknowledged second invoice for an installment was counted again in `agreementBalance`, doubling revenue and receivable in the accrual export. One invoice now counts per installment (the earliest by day, then id, whatever the order); the second invoice's row still shows its amount and moves nothing. An unreadable amount on any invoice still makes the agreement unknown. Tests: `packages/domain/test/owner6-accrual.test.ts` (balances in every order, rows, closing row, unknown) and `tests/integration/owner6-accrual-export.test.ts` (totals with two invoices equal one). Existing accrual fixtures are unchanged. The unpaid-by-age report still counts the duplicate as a second unpaid invoice: it is a real document.
- **Fingerprints.** `payment.second_invoice` carries `invoicesSoFar` and `payment.record_not_executed` carries `paymentsSoFar`, so a third invoice and each further payment ask again. Tests in `gates2-payments.test.ts`.
- **Rates start day.** Only a stored pair makes `start_day_taken`; the base pair is not stored. A day before 0001-01-01 (the database cannot hold it) is a plain 400 invalid. Test in `gates2-payments.test.ts`.
- **Noted, not changed.** The triggers' `warning_acknowledged()` match the agreement (or invoice) and key, not the fingerprint (defense in depth; the route asks again on changed facts). `recordSimulatedInbound` is the simulated-provider seam, reached only through `POST /simulated-provider/events` when `seams.simulatedProvider` is on, and by tests.
