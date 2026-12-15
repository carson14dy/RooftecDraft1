---
publish: false
type: session
project: Rooftec
date: 2026-12-15
tier: L
status: in review
---
# 2026-12-15 owner6: the accrual-basis CPA export

- Mission: Carson's answer 3 of 2026-12-15 ("yes": build the accrual CPA export with standard rules as defaults). Tier L. Agents: Explore x2, builder, reviewer. Advisor gates: plan (twice) and done. Pull request #261.
- Built: Reports' CPA export takes a basis; Cash is byte-identical; Accrual gives revenue, receivable, customer-deposit liability, payable, expense and cash changes plus per-job closing balances. Rules AC-1 to AC-12 (`ACCRUAL_RULES`, `packages/domain/src/accrual.ts`) are each a choice for the CPA.
- Lessons: an invoice row carries no amount (the installment's amount is on the invoice's schedule, one invoice per installment), so summing invoices is wrong; compute balances from the set of events up to an instant and take row changes as differences, which makes the result independent of event order. The shared CSV writer's formula guard turned negative numbers into text; number cells now skip it.
- Open for the CPA: every rule; a refund of an invoiced, paid installment re-creates a receivable until a credit memo; cost_entry is not in the export; a cancelled job's kept deposit stays a liability.
- Record: docs/tasks/owner6-accrual-export.md; change note docs/changes/2026-12-15-owner6-accrual-export.md. Brain not reachable (`../dyt-brain` absent): parked here.
