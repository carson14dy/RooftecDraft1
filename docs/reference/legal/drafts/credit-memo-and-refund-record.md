<!--
Document: D17, Credit memo and refund record.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of a credit memo or a refund record. Every sentence here is "drafted".

Sources:
- SDCL 37-24-5.6, https://sdlegislature.gov/api/Statutes/37-24-5.6.html, and 16 CFR 429.1(g), https://www.law.cornell.edu/cfr/text/16/429.1 (research step and group B re-read, 2026-11-17). After a valid door-to-door cancellation, every payment is refunded within ten business days of receiving the notice.
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html (group B re-read, 2026-11-17). After a storm contract is canceled, "Within ten days after such a contract has been canceled, the contractor shall tender to the insured any payments made by the insured"; the statute's form says "within ten business days following receipt by the contractor of your cancellation notice".
- Repository, read only: `docs/spec/c-asphalt.md` (corrections go by adjustment invoice or credit memo, never by editing a sent or paid invoice, rule P18; refunds and reversals are new ledger rows, rule A7) and `packages/domain/src/payment-document.ts` (the engine's credit memo: the invoice it corrects, the amount, "This credit lowers the balance owed." and the reason).
- Decision D2, signed 2026-11-16 (decisions file, section 3.4): any credit memo on an agreement blocks a later change order on it. The office part below warns about this.

Difference found against the engine: the engine has a credit memo but no refund record document. The outline (D17) adds the refund record so the refund date that D14 promises is shown on paper. The engine names the corrected invoice by its issue day and installment because numbers are unset; this draft prints the invoice number, or "not assigned" with the issue day and installment when the number is unset.
-->

# D17. Credit memo and refund record (template draft)

## Drafting note (not printed)

This file holds two printed forms that share the identity block and footer:

- **Part A, Credit memo.** It lowers what the customer owes, for a stated reason, without changing any invoice already sent (rule P18). Examples: an invoice that charged too much, an extra that was not done, an agreed price reduction recorded by the Owner.
- **Part B, Refund record.** It records money paid back to the customer. Examples: a refund after a cancellation (D14), the return of an overpayment, or a refund that a credit memo leaves owing.

**When the app makes one.** When the Owner or an Admin records a correction or a refund (decisions file, 2026-11-16, money locks: "Record a customer payment, a customer invoice, a credit memo or a refund: the Owner or an Admin"). Each is a new ledger row and a new numbered document. Nothing earlier is edited.

**Who signs.** Nobody. The record of who approved it stays in the office.

**Office warnings (never printed).**
- A credit memo on an agreement blocks every later change order on that agreement under decision D2. The app warns before the credit memo is stored.
- On a cancellation refund, the office screen shows each deadline that applies (from D14): the tenth business day after receipt for the door-to-door right, and, on a storm job, ten calendar days after the cancellation took effect. The target is the earliest. The app warns when the "date sent" would fall after it.
- A balance never prints below $0.00 (the engine refuses a negative balance). When a credit is larger than the balance, the balance after prints $0.00, the refund sentence prints, and a Part B refund record follows.
- A refund is "sent" when the check is mailed or handed over. The record keeps the date sent; it does not claim the customer has cashed it.

**Counsel to confirm.** Nothing in this wording (outline D17). The storm refund deadline itself is a group B counsel item (D08, D14).

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{memo_number}}`, `{{refund_number}}` | Document numbering (NUM-1, format unset) | "not assigned" |
| `{{issued_on}}` | The day the document is stored, Central time | Never unknown. |
| `{{customer_names}}`, `{{customer_mailing_address}}` | The agreement | "mailing address not recorded" |
| `{{property_address}}`, `{{agreement_number}}`, `{{job_number}}` | The agreement and project | "address not recorded" / "not assigned" / "not assigned" |
| `{{corrected_invoice_number}}`, `{{corrected_invoice_number_set}}`, `{{corrected_invoice_date}}`, `{{corrected_installment}}` | The invoice the credit memo corrects, and true when that invoice has a number | While numbering is unset the words "invoice ... ," are left out and the line names the invoice by its installment and date, which always print |
| `{{credit_amount}}` | The credit as entered | The memo is not issued. |
| `{{credit_reason}}` | The reason in plain words, as entered | The memo is not issued. |
| `{{balance_before}}`, `{{balance_after}}` | The ledger before and after this document | Computed; never unknown. |
| `{{refund_amount}}` | The amount paid back | The record is not issued. |
| `{{refund_reason}}` | "cancellation of your agreement", "you paid more than the contract price", or another reason as entered | The record is not issued. |
| `{{refund_method}}` | "check mailed to you", "check handed to you", or another method as entered | The record is not issued. |
| `{{refund_sent_on}}` | The day the refund was mailed or handed over | The record is not issued. |
| `{{cancellation_received_on}}` | For a cancellation refund: the day the notice was received (from D14) | The line is left out for other refunds. |
| `{{kept_back_lines[]}}` | For a storm cancellation only: an amount kept back, its reason and the attached document (D14 rules) | The list is left out when none. |
| `{{payments_received_total}}` | The total the customer had paid | Never unknown: the ledger's sum, which is "$0.00" when no payment had settled (a recorded zero, not an unknown). |
| `{{refund_follows}}` | True when the balance after the credit is below what was paid | False |
| `{{cancellation_refund}}` | True when the refund follows a recorded cancellation (D14) | False |
| `{{no_kept_back}}` | True when the kept-back list is empty | True |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company | "not set" |
| `{{document_fingerprint}}`, `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The stored document | Always present. |
| `{{pending_counsel}}` | Each clause's counsel status | " (pending counsel)" |

---

<!-- BEGIN PRINTED DOCUMENT, PART A. Regular type, 11 or 12 point. -->

<!-- drafted. Company identity block (rule S49; outline section 1). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Credit Memo

- Credit memo number: {{memo_number}}
- Date: {{issued_on}}
- Customer: {{customer_names}}, {{customer_mailing_address}}
- Work at: {{property_address}}
- Agreement: {{agreement_number}} · Job number: {{job_number}}

<!-- drafted. What it corrects (rule P18; engine credit memo lines). -->
This credit memo corrects {{#if corrected_invoice_number_set}}invoice {{corrected_invoice_number}}, {{/if}}the {{corrected_installment}} invoice dated {{corrected_invoice_date}}. That invoice stays as it was sent. This memo is the correction.

| | Amount |
|---|---|
| **Credit** | **{{credit_amount}}** |
| Balance before this credit | {{balance_before}} |
| Balance after this credit | {{balance_after}} |

**Reason:** {{credit_reason}}

<!-- drafted. The engine's sentence, kept. -->
This credit lowers the balance you owe.

{{#if refund_follows}}
<!-- drafted. When the credit leaves money owed back to the customer. -->
You have paid more than the balance after this credit. We will refund the difference and send you a refund record.
{{/if}}

Questions: call {{company_phone}} or email {{company_email}}.

---

{{company_display_name}} · Credit memo {{memo_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT, PART A -->

---

<!-- BEGIN PRINTED DOCUMENT, PART B. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Refund Record

- Refund record number: {{refund_number}}
- Date: {{issued_on}}
- Paid to: {{customer_names}}, {{customer_mailing_address}}
- Work at: {{property_address}}
- Agreement: {{agreement_number}} · Job number: {{job_number}}

<!-- drafted. The refund facts (outline D17: the amount, the reason, the refund method and date). -->
| | |
|---|---|
| **Amount refunded** | **{{refund_amount}}** |
| Reason | {{refund_reason}} |
| How we refunded it | {{refund_method}} |
| Date sent | {{refund_sent_on}} |

{{#if cancellation_refund}}
<!-- drafted. Supports the dates promised in D14 (SDCL 37-24-5.6; 16 CFR 429.1(g); SDCL 37-24-51). The record states facts only; it does not restate the deadline rule, which D14 and the notices carry. -->
We received your cancellation on {{cancellation_received_on}}. You had paid us {{payments_received_total}} under the agreement.
{{#each kept_back_lines}}
- Kept back: {{amount}} for {{reason}}. The document for it is attached.
{{/each}}
{{#if no_kept_back}}
We returned every payment you made. Nothing was kept back.
{{/if}}
{{/if}}

<!-- drafted. -->
If you do not receive this refund within a few days of the date sent, call us at {{company_phone}} or email {{company_email}}.

---

{{company_display_name}} · Refund record {{refund_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT, PART B -->
