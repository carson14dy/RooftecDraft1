<!--
Document: D15, Invoice (deposit, progress, final and adjustment).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 3 and 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel and pending the accountant. Nothing here is legal or tax advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of an invoice. Every sentence here is "drafted", and the comment after each names the rule or source it meets.

Sources re-read for this draft:
- SDCL 10-46A-12, https://sdlegislature.gov/api/Statutes/10-46A-12.html (re-read 2026-11-17). "A contractor may list the contractor's excise tax and any use tax imposed under chapter 10-45, 10-46, 10-52, or 10-52B, as a separate line item on all contracts and bills, both for public and private entities. The line item for excise and use taxes is a part of the contractor's total bill and is collectible from all entities, both public and private." (Source note: SL 2026, ch 55, section 2.) The line is optional ("may").
- AG-1, the Attorney General's construction guidance, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17). It tells homeowners to tie payments to completed work, to limit the down payment, not to pay cash, and to "Request Lien Wavers every time a payment is made."
- SDCL 37-24-5.6, https://sdlegislature.gov/api/Statutes/37-24-5.6.html (research step, 2026-11-17), and 16 CFR 429.1(f), https://www.law.cornell.edu/cfr/text/16/429.1 (research step, 2026-11-17). A seller may not misrepresent the buyer's right to cancel. The deposit invoice's cancellation sentence below only points to the notice and says nothing that could narrow the right.
- Repository, read only: `docs/spec/c-asphalt.md` ("Payments (T14)": running-balance invoice P4, corrections by adjustment invoice or credit memo P18, "An invoice, receipt or request is never proof of settlement"), `docs/spec/constants.md` (MNY-4, MNY-6, MNY-7, MNY-8, NUM-1) and `packages/domain/src/payment-document.ts` (the engine's invoice lines).

Differences found against the outline and the engine:
1. The engine prints "Number: not yet assigned". After a label that already says "number", this draft prints "not assigned", so the line reads "Invoice number: not assigned" (`shared-fields-and-patterns.md`, section 3). The build task reconciles the engine's words.
2. The engine prints "Taxes and the contractor's excise: pending CPA review" as a terms line. This draft prints "Contractor's excise tax: not set" while the setting is unset, in the outline's plain-word style, and prints the line as an amount once the accountant confirms it.
3. The engine prints "Lien waiver: to be attached - pending counsel" on progress and final invoices. This draft keeps the same idea in a plain sentence that invites the customer to ask for a waiver.
4. The adjustment invoice is drafted here, but the app has no path for it yet. Decision D2 (signed 2026-11-16) refuses a change after the final invoice, and Carson took the default on 2026-11-17 (plan Q49, the same point as E8): a change after the final invoice is refused with the reason, and no adjustment-invoice path is built. The adjustment form stays switched off.

Things that cost money and are not planned without Carson's yes:
- A card or bank payment line, or a "Pay online" link. Card and bank processing carries a fee on each payment (constants MNY-8; outline section 7). Carson's answer 10 (2026-11-17) asks for payments and invoices in the app or website, with documents sent by email and by phone number. The $0 path until he approves fees: the app makes the invoice, Carson or staff send it from their own mailbox or phone, the customer pays by check, and the payment is recorded by hand in the ledger.
- App-sent email or text. The $0 path is the person's own mailbox or phone, composed and logged by the app.
-->

# D15. Invoice (template draft)

## Drafting note (not printed)

**When the app makes one.** The app stores an invoice when an installment falls due (deposit, progress or final). No adjustment invoice is stored: Carson took the default on 2026-11-17 (plan Q49). The Owner or an Admin records customer invoices (decisions file, 2026-11-16, money locks). A stored invoice is never edited. A mistake is corrected by a credit memo (D17), which has its own number. Rule P18 also names an adjustment invoice; that form is switched off (plan Q49).

**Who signs.** Nobody. An invoice is a request for payment, not a contract and not proof of payment.

**How it reaches the customer.** By hand, by mail, or, when the customer agreed to electronic records (D10), as a link or file sent from Carson's own mailbox or phone, which the app logs. Nothing is sent by the app itself until Carson approves the fees for app-sent messages.

**The four kinds.** One template serves all four. The heading and two lines change by kind:

| Kind | Heading | "This invoice is for" line |
|---|---|---|
| Deposit | Invoice: deposit | The deposit due under your agreement |
| Progress | Invoice: progress payment | The progress payment due under your agreement |
| Final | Invoice: final payment | The final payment due under your agreement |
| Adjustment | Invoice: adjustment | A change to an amount we invoiced before, for the reason below |

**Rules the template keeps.**
- Only entered or measured values print. Nothing unknown prints as $0.00 (invariant 6).
- No cost, overhead, margin, labor rate, supplier price, store name, brand name or payment reference prints.
- The money lines are exact sums in whole cents with no rounding line (constants MNY-1, MNY-3).
- No late fee, interest or collection wording is drafted. That point was not researched and is for counsel.
- No lien wording beyond the invitation to ask for a lien waiver.
- The excise line prints as an amount only when the accountant has confirmed the setting (MNY-4). While unset, it prints "Contractor's excise tax: not set".
- Under the account table, one sentence says that the contract price is the full price and that any contractor's excise tax is inside it and is never added on top. A contractor may list the excise and use tax as a separate line, and that line "is a part of the contractor's total bill" (SDCL 10-46A-12, re-read 2026-11-17). Without the sentence, "not set" beside a total could read as a tax that may be added later. Drafted for the accountant to confirm.

**Counsel to confirm.**
1. Any late-payment wording. None is drafted.
2. Whether checks may be made out to the trade name "DeYoung Contracting" (also a question for Carson's bank; the agreement's counsel list, item 15).
3. Whether the deposit invoice may be issued and collected inside the cancellation window, and how large the deposit may be against that window (constants MNY-7; agreement counsel list, item 2).
4. The adjustment invoice wording, if that form is ever switched on. It is off (plan Q49).

**For the accountant.**
1. Whether the contractor's excise tax line prints on invoices, and whether the 2.041% bid factor is already inside the contract price (MNY-4; DOR-1, the Department of Revenue's Contractor's Excise Tax Guide, July 2025, https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf, research step 2026-11-17).
2. How an adjustment invoice is reported.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{invoice_kind}}` | deposit, progress, final or adjustment | Never unknown. |
| `{{invoice_kind_heading}}` | "deposit", "progress payment", "final payment" or "adjustment" | Never unknown. |
| `{{adjustment}}` | True when the kind is adjustment | False |
| `{{excise_line_set}}` | True once the accountant confirms the excise setting (MNY-4) | False |
| `{{excise_treatment}}` | The MNY-4 include-in-base setting: "included in the contract price" or "shown as a separate line in the contract price" | The excise block prints "not set". |
| `{{invoice_number}}` | Document numbering (format unset, constants NUM-1) | "not assigned" |
| `{{issued_on}}` | The day the invoice is stored, Central time | Never unknown. |
| `{{customer_names}}` | Each customer signer on the agreement | Never unknown on a stored invoice. |
| `{{customer_mailing_address}}` | The mailing address on the agreement | "mailing address not recorded" |
| `{{property_address}}` | The property record | "address not recorded" |
| `{{agreement_number}}`, `{{contract_version_number}}` | The executed agreement and its contract version (the accepted version with the highest number in the root's lineage, decision D1) | "not assigned" |
| `{{job_number}}` | The project | "not assigned" |
| `{{installment_name}}` | Deposit, Progress payment or Final payment | Not printed on an adjustment invoice. |
| `{{due_upon}}` | The due-upon point as entered (for example "at material delivery") | "Due: not set" |
| `{{original_contract_price}}` | The accepted agreement version's total | The invoice is not issued. |
| `{{change_orders[]}}` | Each accepted change order: number, date, amount added or taken off | The list is left out when none. |
| `{{contract_price_now}}` | The original price plus or minus every accepted change order | The invoice is not issued. |
| `{{paid_to_date}}` | Settled payments in the ledger before this invoice | Never unknown: the ledger's sum, which is "$0.00" when no payment has settled (a recorded zero, not an unknown). |
| `{{credits_to_date}}` | Credit memos issued on the agreement | The line is left out when none. |
| `{{amount_due_now}}` | This installment's amount, or the adjustment amount | The invoice is not issued. |
| `{{balance_after_this}}` | Contract price now, less paid to date, credits and this invoice | Computed; never unknown. |
| `{{excise_line}}` | The excise and use tax amount, once the accountant confirms MNY-4 | "Contractor's excise tax: not set" |
| `{{adjusts_invoice_number}}`, `{{adjustment_reason}}` | Adjustment only: the invoice it adjusts and the reason in plain words | The adjustment invoice is not issued. |
| `{{lien_waiver_offered}}` | True on progress and final invoices | False on deposit and adjustment invoices. |
| `{{within_cancellation_window}}` | True when the invoice date is before the end of every cancellation right that applies | False |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company | "not set" |
| `{{rules_pack_version}}`, `{{document_fingerprint}}`, `{{page}}`, `{{pages}}` | The stored document | Always present on a stored document. |
| `{{pending_counsel}}` | Each clause's counsel status | " (pending counsel)" |

---

<!-- BEGIN PRINTED DOCUMENT. Regular type, 11 or 12 point. No statute sets a type size for an invoice. -->

<!-- drafted. Company identity block (rule S49; outline section 1). Phone and email from Carson's answer 18, 2026-11-17, "for now". The license lines read from Settings and print "not set" until Carson enters a number. -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Invoice: {{invoice_kind_heading}}

<!-- drafted. Header facts. Numbering per NUM-1; plain words when unset (outline rule 2). -->
- Invoice number: {{invoice_number}}
- Date of this invoice: {{issued_on}}
- Agreement: {{agreement_number}}, contract version {{contract_version_number}}
- Job number: {{job_number}}

**Bill to:** {{customer_names}}, {{customer_mailing_address}}
**Work at:** {{property_address}}

## What this invoice is for

<!-- drafted. One line by kind (table in the drafting note). -->
{{#if adjustment}}
This invoice adjusts invoice {{adjusts_invoice_number}}. Reason: {{adjustment_reason}}
{{else}}
This invoice is for the {{installment_name}} due under your agreement. It is due {{due_upon}}.
{{/if}}

## Your account

<!-- drafted. The running balance (rule P4). The contract price after change orders, the paid-to-date and due-now amounts (outline D15). Exact cents, no rounding line (MNY-3). -->
| | Amount |
|---|---|
| Original contract price | {{original_contract_price}} |
{{#each change_orders}}| Change order {{number}}, {{date}} | {{amount_signed}} |
{{/each}}| **Contract price now** | **{{contract_price_now}}** |
| Paid to date | {{paid_to_date}} |
{{#if credits_to_date}}| Credits to date | {{credits_to_date}} |
{{/if}}| **Amount due now** | **{{amount_due_now}}** |
| Balance after this invoice is paid | {{balance_after_this}} |

The contract price is the full price for the work. Any contractor's excise tax is inside it and is never added on top.
<!-- drafted; for the accountant to confirm. SDCL 10-46A-12 (re-read 2026-11-17). Prints on every invoice, also while the excise line reads "not set". -->

<!-- drafted. The tax line (SDCL 10-46A-12, re-read 2026-11-17: the excise and use tax "may" be a separate line and is part of the total bill). While the accountant has not confirmed the setting (MNY-4), the plain-word line prints and no tax amount is shown or added. -->
{{#if excise_line_set}}
South Dakota contractor's excise tax: {{excise_line}}, {{excise_treatment}}. It is part of your total and is never charged twice.
{{else}}
Contractor's excise tax: not set.
{{/if}}

## How to pay

<!-- drafted. The pay line from the outline (D15). A card or bank line prints only after Carson approves the fees (outline section 7; constants MNY-8). -->
Pay by check to {{company_display_name}}. Write the invoice number on your check. Mail it or hand it to us at {{seller_address}}.

<!-- drafted. The Attorney General tells homeowners not to pay cash (AG-1, re-read 2026-11-17). The app does not refuse cash; it simply does not invite it. -->
Please do not pay in cash. A check gives you and us a clear record.

<!-- drafted. Recorded rule: an invoice is never proof of payment (c-asphalt.md, Payments). -->
This invoice is a request for payment. It is not a receipt. We give you a receipt for every payment we receive.

{{#if lien_waiver_offered}}
<!-- drafted. AG-1 (re-read 2026-11-17): "Request Lien Wavers every time a payment is made." The waiver forms are D18, pending counsel. -->
You may ask us for a lien waiver for this payment. A lien waiver is a signed paper in which we give up our right to claim a lien on your property for the amount you paid. We will give you one when your payment has cleared. {{pending_counsel}}
{{/if}}

{{#if within_cancellation_window}}
<!-- drafted. Prints only while a cancellation right is still open. It points to the notice and does not restate the right, so it cannot narrow or misstate it (16 CFR 429.1(f); SDCL 37-24-5.3(3), research step 2026-11-17). -->
Paying this invoice does not end your right to cancel the agreement. Your notice of cancellation explains that right and how to use it.
{{/if}}

## Questions

<!-- drafted. -->
If anything on this invoice looks wrong, call us at {{company_phone}} or email {{company_email}} before you pay. We correct a mistake with a new document. We never change an invoice after we send it.

---

<!-- drafted. Page footer. The pending-counsel label prints once here (outline rule 8). -->
{{company_display_name}} · Invoice {{invoice_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->
