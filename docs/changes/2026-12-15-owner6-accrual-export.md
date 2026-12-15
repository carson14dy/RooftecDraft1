## 2026-12-15: owner6, the accrual-basis CPA export (Carson's answer 3)

Scope: Carson's answer of 2026-12-15 to "The accrual-basis CPA export is not built; it needs the CPA's rules.": "3. yes" (build it with standard accrual rules as the recommended defaults, each listed as a choice the CPA can change). Brief: [docs/briefs/owner6-accrual-export.md](../briefs/owner6-accrual-export.md); task record: [docs/tasks/owner6-accrual-export.md](../tasks/owner6-accrual-export.md). No migration.

What the Owner can do: on Reports, "Export for the CPA" has a Basis picker (Cash, Accrual) beside From and To. Cash downloads exactly what it did before (same URL, columns, filename and audit row). Accrual downloads `cpa-export-accrual-<from>-to-<to>.csv`.

Built:

- `GET /api/reports/cpa-export.csv?from&to&basis=accrual` (`server/reports.ts`, `accrualExport`); `basis` absent or `cash` runs the unchanged cash export; any other value is refused (400). Same guards (payment.read, the commission lock, the revenue switch); the audit row gains `basis: "accrual"` on the accrual export only.
- Pure rules and row builder in `packages/domain/src/accrual.ts`. Method: for each agreement and installment, the balances at any instant come from the set of events up to that instant (invoiced amount, credit memos, net cash), never from replayed increments, so the same events in any order give the same result; each row's change cells are balance differences. Tests check that, and that receivable + cash = revenue + liability at every step.
- Columns: the cash export's first eleven, then the row's changes `revenue_cents`, `receivable_cents`, `deposit_liability_cents`, `payable_cents`, `expense_cents`, `cash_cents` (signed cents), then `closing_receivable_cents`, `closing_deposit_liability_cents`, `closing_payable_cents` (on `closing_balance` rows only), `owner_furnished` ("unknown") and `basis`. Empty = unknown or not applicable, never 0.

The accrual rules (recommended defaults; Carson, 2026-12-15: "3. yes"; **each one is a choice for the CPA**, as `ACCRUAL_RULES`):

- **AC-1** Revenue when invoiced: a progress or final installment is revenue (its amount less credit memos) once invoiced.
- **AC-2** Deposits are liabilities until earned.
- **AC-3** The deposit is earned when the final installment is invoiced (its own `deposit_earned` row).
- **AC-4** Cash paid before an installment is invoiced, or above its billed amount, is a customer-deposit liability.
- **AC-5** Receivable: invoiced less credits less cash, never below zero.
- **AC-6** Refunds, reversals and credit memos follow from the balances; what a refund of earned revenue means is the CPA's call. Read literally, a refund of an invoiced and paid installment puts its receivable back (a deposit invoiced and paid at $3,000 then refunded reads receivable $3,000 and liability $3,000) until a credit memo cancels the invoice: the CPA decides whether a refund should credit the invoice by itself.
- **AC-7** Payables per material order: supplier invoices less credits is expense and payable; supplier payments reduce the payable (negative = prepaid).
- **AC-8** Pending, failed, held, released and simulated rows move nothing, as on cash.
- **AC-9** One `closing_balance` row per job at the end of the period's last day, from the job's whole history.
- **AC-10** Unknown stays unknown: an amount that cannot be read empties the cells and that agreement's balances from then on.
- **AC-11 (listed, not built)** A cancelled agreement's kept deposit stays a liability until refunded; whether it becomes income is the CPA's call.
- **AC-12 (listed)** A change order after its installment was invoiced adds no revenue (the installment cannot be invoiced twice).

Facts the rules rest on: an invoice row carries no amount (`payment_document.amount_cents` is null on an invoice); each installment is invoiced at most once per agreement (027); the amount is the installment's on the invoice's schedule; payments, refunds and reversals resolve to an installment (`payment_event_installment`).

Not in the export (for the CPA): `cost_entry` job costs (no paid date; supplier costs come through supplier invoices); progress earned by percent complete instead of by invoice. Same-day events are ordered by a fixed rank (invoice, money in, credit memo, refund, reversal). The Reports note now says what the accrual basis adds (English and Spanish rows; the Spanish is unreviewed).

- **CSV cells:** a number or bigint cell is never given the spreadsheet-formula apostrophe (`packages/domain/src/csv.ts`), so a negative amount reads as a number; a typed text cell that starts with a minus is still escaped. The cash export prints no negative number, so its bytes are unchanged. The other callers of `csvCell`/`toCsvRow` are `server/index-lists.ts` (the Index lists) and `server/project-export.ts` (the job export): a negative number there now reads as a number too; typed text is escaped as before.

Checks:

- `npx vitest run packages/domain/test/owner6-accrual.test.ts tests/unit/a48a-reports.test.ts tests/unit/reports-values.test.ts`: 3 files, 143 passed.
- `npm test`: 328 files passed, 1 skipped. `npm run typecheck`: pass. `node scripts/words-check.mjs`: ok, 7861 keys each.
- `tests/integration/owner6-accrual-export.test.ts` (7 tests: byte-identical cash, the accrual header and sequences, closing rows, 400 on another basis, the guards): CI, PostgreSQL 18 + PostGIS. First run: 2 failed, a defect found and fixed: the shared CSV writer put the spreadsheet-formula apostrophe before every negative amount (`'-300000`), so a CPA's spreadsheet would have read signed cents as text; number cells now skip it (`packages/domain/test/csv.test.ts` pins both cases). Second run: 7 passed, every CI job green on `2089748b`.
- `tests/e2e/a48b-reports.spec.ts`: picking Accrual downloads `cpa-export-accrual-…csv` whose header ends in `basis` and every row in `accrual`; Cash keeps its own name.
- No golden fixture, constants.md value, schema or pixel reference changed.
