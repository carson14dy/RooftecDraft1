# Brief: owner6, the accrual-basis CPA export (Carson's answer 3 of 2026-12-15)

Project: Rooftec
Tier guess: L (money)
Skill stack (DYT Brain, Skill stacks): Feature build

## Goal
On Reports, the Owner picks the basis (Cash, as today, or Accrual) beside the same period picker and downloads a CSV. The accrual CSV gives each row's effect on revenue, receivables, customer-deposit liability, payables, expense and cash, and per-job period-end balances, under standard accrual rules that are listed as choices the CPA can change.

## Why
Carson, 2026-12-15, to "The accrual-basis CPA export is not built; it needs the CPA's rules.": "yes" (build it). Recommended defaults: revenue when earned/invoiced; receivables and payables at period end; deposits as liabilities until earned. S47 (`docs/spec/c-asphalt.md:133`): a company-period CSV with the basis and period the CPA picks, an `owner_furnished` flag, and deposit liability only on an accrual basis.

## Scope
- In: a pure accrual builder in `packages/domain/src/reports.ts` (or a new `packages/domain/src/accrual.ts`); `GET /api/reports/cpa-export.csv?from&to&basis=accrual` (`server/reports.ts:177`); the basis picker on `app/pages/reports/ReportsPage.tsx:274-291` with English and Spanish words; tests.
- Out: the cash export's output (no `basis`, or `basis=cash`, stays byte-identical); constants.md; golden fixtures; any schema change (no migration); `cost_entry` (no paid date; costs reach the export through supplier invoices); change orders as their own rows (revenue follows invoices).

## The accrual rules (recommended defaults; each a named choice the CPA can change, listed in the code as `ACCRUAL_RULES` with an id and one sentence, and in the change note)

Facts the rules rest on (recon, 2026-12-15): an invoice row carries no amount (`payment_document.amount_cents` is null for kind `invoice`, 018:46); each installment (deposit, progress, final) is invoiced at most once per agreement (027:15-16, `already_invoiced`); the installment's amount is on the invoice's `schedule_id` (a change order writes a new schedule; final = old final + change); a settled payment, refund or reversal resolves to an installment (`payment_event_installment`, 017:135); a credit memo carries `amount_cents` and `corrects_document_id` (the invoice it credits).

**Method: balances first, flows as differences.** For each agreement and installment, the state at any instant is computed from the set of events up to that instant, never by replaying increments, so the result does not depend on the order events arrive in. Per installment `i`: `B` = the installment's amount once invoiced (else 0), `C` = credit memos on its invoice, `P` = net cash on it (settled in, refunds and reversals out, cash-gate rows only).
- **AC-1 Revenue when invoiced:** a progress or final installment is revenue `B − C` once invoiced.
- **AC-2 Deposits are liabilities:** until earned, the deposit installment's customer-deposit liability is `max(B − C, P)` and its revenue is 0.
- **AC-3 Deposit earned at the final invoice:** once the agreement's final installment is invoiced, the deposit is revenue `B − C` (or `P` when the deposit was never invoiced), and its liability is only any overpayment. This is its own `deposit_earned` row on the final invoice's day.
- **AC-4 Paid before invoiced:** cash on an installment not yet invoiced (or above its billed amount) is a customer-deposit liability: `max(P − (B − C), 0)` for progress and final.
- **AC-5 Receivable:** `max(B − C − P, 0)` per installment. Identity checked in tests for every state: receivable + cash = revenue + liability, per installment.
- **AC-6 Refunds, reversals, credit memos:** they change `P` or `C`; the effect follows from the balances (a refund reduces liability or, once earned, nothing else is assumed: the CPA decides).
- **AC-7 Payables:** per material order: expense = supplier invoices − supplier credits; payable = invoices − credits − payments (negative = prepaid to the supplier); cash = −payments (`supplier_cost_event`, dated `occurred_on`; the job is the material order's project).
- **AC-8 Rows that move nothing:** pending, failed, held and released rows and simulated-mode rows have empty effect cells, as on the cash basis.
- **AC-9 Period-end balances:** one `closing_balance` row per job with any history up to the period end, dated the period's last day, with the receivable, the customer-deposit liability and the payable at the end of that day in their own closing columns (computed from the whole history).
- **AC-10 Unknown stays unknown:** an installment whose amount cannot be read leaves its effect cells empty and that agreement's balances unknown (empty) from then on, never 0.
- **AC-11 A cancelled agreement's kept deposit** stays a customer-deposit liability until refunded; whether it becomes income (a forfeited deposit) is the CPA's choice. Listed, not built.
- **AC-12 A change order after its installment was invoiced** (the final grows after the final invoice) adds no revenue until invoiced, and the installment cannot be invoiced again: listed for the CPA.

## Shape
- Columns: the cash export's first eleven (`job_number` … `amount_cents`), then the row's changes `revenue_cents`, `receivable_cents`, `deposit_liability_cents`, `payable_cents`, `expense_cents`, `cash_cents` (signed integer cents), then the balances `closing_receivable_cents`, `closing_deposit_liability_cents`, `closing_payable_cents` (filled on `closing_balance` rows only), then `owner_furnished` ("unknown", as on cash) and `basis` ("accrual"). Empty cell = unknown or not applicable.
- Row kinds: the cash export's, plus `invoice`, `deposit_earned`, `supplier_invoice`, `supplier_credit`, `supplier_payment`, `closing_balance`. An invoice row's `amount_cents` is the installment's amount.
- Filename `cpa-export-accrual-<from>-to-<to>.csv`; the same guards (payment.read, the commission lock, the revenue switch); the `audit_event` `after` gains `basis: "accrual"` on the accrual export only (the cash export's audit row stays as it is).
- Money: bigint cents only (`packages/domain/src/units.ts`); no floats.

## Context pointers
- `server/reports.ts:115-200` (the cash export, `cpaExport`, `dayParam`), `packages/domain/src/reports.ts:155-185` (`collectedDirection`, `cashEffect`, `CPA_EXPORT_COLUMNS`), `packages/domain/src/csv.ts`.
- `db/migrations/016_payment_schedule.sql:6-10`, `018_payment_documents.sql:6-40`, `017_payment_ledger.sql`, `030_materials_costs.sql:84-110` (material_order), `:255-280` (supplier_cost_event).
- `app/pages/reports/ReportsPage.tsx:274-291`, `app/pages/reports/client.ts:101`, `app/pages/reports/values.ts:99-100`, `:308-318`.
- Tests: `tests/unit/a48a-reports.test.ts:97-116`, `tests/integration/a48a-cpa-export.test.ts`, `tests/e2e/a48b-reports.spec.ts:336`, `:586`.

## Acceptance checks
- [ ] Domain unit tests for every rule AC-1 … AC-10; the same events fed in every order give the same balances; the identity receivable + cash = revenue + liability holds at every step; on a fully invoiced and fully paid job, lifetime revenue equals net cash collected and the closing receivable and deposit liability are 0.
- [ ] The cash export is byte-identical: an integration test compares `basis` absent and `basis=cash` against the same request on the same data; existing a48a tests unchanged and passing.
- [ ] Integration (CI): the accrual CSV's header, a deposit invoice then payment then final invoice sequence, a supplier invoice and payment, the closing rows, `basis=other` refused (400), the guards as on cash.
- [ ] `npm run typecheck`, `npm test`, `npm run secrets:check`, `npm run licenses:check`, `npm run constants:check`; CI green.
- [ ] Reports shows a Basis picker (Cash, Accrual) beside From and To; Cash sends the unchanged URL (no `basis` parameter) and downloads as today; Accrual downloads `cpa-export-accrual-…csv`.

## Open questions
- For the CPA: every AC rule; whether progress invoices should instead earn by percent complete; whether `cost_entry` should feed expense.
