<!--
Document: D16, Receipt.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of a payment receipt. Every sentence here is "drafted".

Sources:
- 16 CFR 429.1(a), https://www.law.cornell.edu/cfr/text/16/429.1, and SDCL 37-24-5.3(1), https://sdlegislature.gov/api/Statutes/37-24-5.3.html (both research step and outline re-read, 2026-11-17). In a door-to-door sale the buyer must get "a fully completed receipt or copy of any contract" at signing. The executed agreement copy (D02) meets that duty. This payment receipt is a different paper and does not replace the agreement copy.
- AG-1, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17): keep "A record of all payments. You may need receipts for tax purposes." and "Request Lien Wavers every time a payment is made."
- DOR-1, the Department of Revenue's Contractor's Excise Tax Guide, July 2025, https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf (research step, 2026-11-17): sales invoices are among the records to keep at least three years.
- Repository, read only: `docs/spec/c-asphalt.md` (ledger A7; "An invoice, receipt or request is never proof of settlement"; tender types and a receipt PDF) and `packages/domain/src/payment-document.ts` (the engine's receipt lines: amount received, tender, applied to, paid to date, remaining, and "Paid over the contract total" when overpaid).

Difference found against the engine: the engine prints "Number: not yet assigned"; after a label that already says "number", this draft prints "not assigned", so the line reads "Receipt number: not assigned".
-->

# D16. Receipt (template draft)

## Drafting note (not printed)

**When the app makes one.** The app stores a receipt when the Owner or an Admin records a payment as settled in the ledger. For a check, "settled" means the check has cleared, so a receipt never covers a payment that might still bounce. A pending or simulated payment row never makes a receipt.

**Who signs.** Nobody. The record of who entered the payment stays in the office.

**What never prints.** A payment reference (such as a check number, bank reference or card digits), a staff member's name, a cost, a margin, a store name or a brand name (outline rule 3). The tender prints only as a word: "check", "cash", "money order", or another word the person entered.

**Counsel to confirm.** Nothing (outline D16). A receipt is not offered at the door when a check is handed over but has not cleared. Carson approved the draft as written on 2026-11-17 (plan Q43), and he can change this by naming it: the app prints a receipt only once the ledger shows the payment settled, and a person may write a plain "check received, not yet cleared" note on paper if the customer asks.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{receipt_number}}` | Document numbering (NUM-1, format unset) | "not assigned" |
| `{{received_on}}` | The day the payment was received, Central time | The receipt is not issued. |
| `{{payer_name}}` | The name on the payment as entered | The receipt is not issued. |
| `{{customer_names}}` | The customer signers on the agreement | Never unknown. |
| `{{property_address}}` | The property record | "address not recorded" |
| `{{agreement_number}}`, `{{job_number}}` | The agreement and project | "not assigned" / "not assigned" |
| `{{amount_received}}` | The settled ledger row | The receipt is not issued. |
| `{{tender}}` | The tender type as a word | The tender line is left out. |
| `{{applied_to}}` | Deposit, Progress payment, Final payment, or the adjustment invoice number | The receipt is not issued. |
| `{{invoice_number}}` | The invoice this payment answers | "no invoice" |
| `{{contract_price_now}}` | The contract price after accepted change orders | Never unknown on a stored receipt. |
| `{{paid_to_date}}` | All settled payments, this one included | Never unknown. |
| `{{credits_to_date}}` | Credit memos issued | The line is left out when none. |
| `{{balance_remaining}}` | Contract price now, less paid to date and credits | Computed; "$0.00" when paid in full. |
| `{{overpaid_amount}}` | The amount paid over the contract price | The line is left out when none. |
| `{{paid_in_full}}` | True when the balance remaining is $0.00 | False |
| `{{lien_waiver_number}}` | The waiver issued for this payment (D18), if any | The ask-for-a-waiver sentence prints instead. |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company | "not set" |
| `{{document_fingerprint}}`, `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The stored document | Always present. |
| `{{pending_counsel}}` | Each clause's counsel status | " (pending counsel)" |

---

<!-- BEGIN PRINTED DOCUMENT. Regular type, 11 or 12 point. -->

<!-- drafted. Company identity block (rule S49; outline section 1). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Payment Receipt

<!-- drafted. Header facts (outline D16: who paid, the amount, the installment, the tender as a word and the balance after the payment). -->
- Receipt number: {{receipt_number}}
- Date received: {{received_on}}
- Received from: {{payer_name}}
- Customer: {{customer_names}}
- Work at: {{property_address}}
- Agreement: {{agreement_number}} · Job number: {{job_number}}

## The payment

| | |
|---|---|
| **Amount received** | **{{amount_received}}** |
{{#if tender}}| Paid by | {{tender}} |
{{/if}}| Applied to | {{applied_to}} (invoice {{invoice_number}}) |

## Your account after this payment

<!-- drafted. Running balance after the payment (outline D16; engine receipt lines). -->
| | Amount |
|---|---|
| Contract price now | {{contract_price_now}} |
| Paid to date, including this payment | {{paid_to_date}} |
{{#if credits_to_date}}| Credits to date | {{credits_to_date}} |
{{/if}}| **Balance remaining** | **{{balance_remaining}}** |
{{#if overpaid_amount}}| Paid over the contract price | {{overpaid_amount}} |
{{/if}}

{{#if overpaid_amount}}
<!-- drafted. An overpayment is returned by a refund record (D17), never kept silently. -->
You paid {{overpaid_amount}} more than the contract price. We will return it to you and send you a refund record.
{{/if}}

{{#if paid_in_full}}
<!-- drafted. Completion, paperwork and the paid balance stay separate (rule N18-12); this line speaks only of the balance. -->
Your agreement is paid in full.
{{/if}}

<!-- drafted. Thanks and the record-keeping tip (AG-1). -->
Thank you. We received this payment and it has cleared. Please keep this receipt with your agreement.

{{#if lien_waiver_number}}
<!-- drafted. -->
Our lien waiver for this payment is number {{lien_waiver_number}}. It is attached. {{pending_counsel}}
{{else}}
<!-- drafted. AG-1 (re-read 2026-11-17). -->
You may ask us for a lien waiver for this payment. Call {{company_phone}} or email {{company_email}}. {{pending_counsel}}
{{/if}}

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Receipt {{receipt_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->
