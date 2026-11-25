# D05. Change order (template draft)

## Drafting note (not printed)

This note is for Carson and for counsel. Nothing above the line "BEGIN PRINTED DOCUMENT" prints on the customer's copy.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D05), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 2, 3 and 9). The shared field names, identity block, footer and unknown words are in `shared-fields-and-patterns.md`. This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice. A lawyer's review is recommended before real customer use, and it needs Carson's yes because it costs money.

### How to read this template

The conventions are the same as in `roofing-agreement.md`: `{{field}}` is filled from the job, `{{#if}}` and `{{#each}}` blocks print only when they apply, `{{pending_counsel}}` prints "(pending counsel)" until counsel approves that clause, and an HTML comment before each clause names its wording class. The field table at the end lists the plain words that print when a value is unknown.

### When this document exists

- The app stores a change order when the Owner or an Admin approves the change-order version. Carson took the default on 2026-11-17 (plan Q35): the General contractor enters the scope, the quantities and the costs, and the Owner or an Admin sets the price.
- A change order is a new version that amends the accepted version. The accepted version, its documents, its work order and its material order never change (decision D1, signed 2026-11-16, the decisions record in the decision register (`docs/decisions/decision-register.md`, part B) section 3.3).
- When a change moves the total, the deposit and progress installments stay the same and the final installment becomes the old final plus the change (decision D2, signed 2026-11-16, section 3.4). The app refuses the change when the final is already invoiced, when any credit memo exists on the agreement, when the new final would not be positive, or when it would be below what is already paid on the final. A change after the final invoice is refused with the reason; no adjustment-invoice path is built (plan Q49, Carson's default of 2026-11-17).
- A change-order version takes its valid-until date at approval, as a quote version does (answers file 2026-11-16, Q4).
- Hidden-condition work inside the limit set in the agreement is billed at the agreement's unit prices and is not a change order (rule C14).
- The contractor's excise tax that applies to the contract applies to the change (DOR-1, research step, https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf, read 2026-11-17).

### Format rules the law may set

- If a fresh notice of cancellation is attached (section 5), the door-to-door statement prints in bold type of at least 10 points in immediate proximity to the customer's signature space, and two completed copies of the notice (D07, group B) are attached (SDCL 37-24-5.3(1), https://sdlegislature.gov/api/Statutes/37-24-5.3.html, re-read 2026-11-17; 16 CFR 429.1(a), https://www.law.cornell.edu/cfr/text/16/429.1, re-read 2026-11-17).
- No statute sets the contents of a change order. The Attorney General recommends that the contract say how change orders are handled (AG-1, https://consumer.sd.gov/fastfacts/construction.aspx, re-read 2026-11-17).

### Unsettled: the outline's safe default and a signed decision point different ways

- The outline's safe default is to attach a fresh door-to-door notice (D07) to every change order of $25 or more signed at the home.
- Decision D1 (signed 2026-11-16) says a change order starts, moves, extends or shortens no cancellation clock and no hold, and that until counsel answers, the change-order screens show "whether a change order carries a right to cancel" as unknown, set by counsel.
- Printing a fresh notice gives the customer a written right that the app would run no clock for. This draft therefore puts the notice blocks behind one condition, `{{#if change_order_notice}}`. Whether that condition is on or off, and how a running clock would work with D1, is for counsel and Carson. It is not settled here.
- Only Carson can change a signed decision. If counsel answers that a change order signed at the home carries its own right to cancel, D1's "no new clock" cannot simply be overridden by a template; Carson records a dated decision on how that clock runs before the notice blocks are switched on.

### While the answer is unknown, the form stays in practice mode

`change_order_notice` and `change_order_storm_notice` each hold "yes", "no" or "unknown". Today both are unknown, set by counsel. Unknown is not "no" (invariant 6): an unknown condition must never be read as off, because then no notice would print on a change order that may need one.

Until counsel answers, or Carson records a dated decision that settles both conditions:

- A real change order cannot be signed at the customer's home. The app does not offer the customer signature step for a change order at the property, on paper or on the app's signing page.
- The change-order form runs in practice mode only. Every page prints "Practice copy. This is not a change order and binds no one." at the top, the app stores it as a practice record and not as a contract version, and it starts, moves or applies nothing (no new contract version, no revised installments, no work-order version).
- The screens show both conditions as "unknown, set by counsel" and show why the form is in practice mode.

What this means in practice: no change order can be made for a real customer until the answer is in, because a roofing change order is normally signed at the home. Hidden-condition work inside a pre-authorized limit is not a change order and is not affected (rule C14), but that limit is unset today (constants PRC-10), so hidden-condition work that adds to the price is also blocked. Carson took the default on 2026-11-17 (plan Q47): decision D1 stands and the change order stays a practice copy until an attorney answers or he records a dated decision (`docs/reference/legal/REVIEW.md`, "Fixes applied", item 2, and section 11).

When the answer is "yes", the notice blocks print and a fresh notice set (D07, and D08 on a storm job) is attached. When it is "no", the blocks are left out and the form leaves practice mode, subject to the rest of the agreement's practice-mode rules.
- Also for counsel: whether the $25 test applies to the amount added, the amount removed, or either; and whether a change order on a storm job also needs the storm 72-hour statement and its notice (D08). The storm block is drafted behind `{{#if change_order_storm_notice}}` for the same reason.
- How any of this fits a change made in the middle of an install is open, together with the repository's open item on the mid-install method (c-asphalt.md, open item 7).

### The price sentence

Under the contract price after the change, one sentence says that the total is the full price and that any contractor's excise tax is inside it and is never added on top (SDCL 10-46A-12, re-read 2026-11-17). Drafted for the accountant to confirm.

### Counsel to confirm

1. Whether a change order signed at the home carries its own three-business-day right and needs its own notice, and the $25 test (above).
2. Whether a change order on a storm job carries its own 72-hour right (above).
3. Who may sign a field change for the customer (decision D1's open point).
4. The printed wording of the change order (decision D1's open point).
5. The final-payment and lien-waiver wording when the final installment moves (decision D2's review point).
6. The party line (outline section 1).

### Sources

All read on 2026-11-17.

- SDCL 37-24-5.3, re-read: https://sdlegislature.gov/api/Statutes/37-24-5.3.html
- SDCL 37-24-51, re-read: https://sdlegislature.gov/api/Statutes/37-24-51.html
- SDCL 10-46A-12, re-read: https://sdlegislature.gov/api/Statutes/10-46A-12.html
- 16 CFR 429.0 (research step): https://www.law.cornell.edu/cfr/text/16/429.0 (the $25 threshold at the buyer's residence)
- 16 CFR 429.1, re-read: https://www.law.cornell.edu/cfr/text/16/429.1
- AG-1, re-read: https://consumer.sd.gov/fastfacts/construction.aspx
- DOR-1 (research step): https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf
- Repository rules and decisions (read only): `docs/spec/c-asphalt.md`, "Readiness, change orders and closeout"; the decisions record in the decision register (`docs/decisions/decision-register.md`, part B), sections 3.3 and 3.4.

---

<!-- BEGIN PRINTED DOCUMENT -->

{{#if practice_mode}}
**Practice copy. This is not a change order and binds no one.**
<!-- drafted. Prints at the top of every page while change_order_notice or change_order_storm_notice is unknown (drafting note, "While the answer is unknown, the form stays in practice mode"). -->
{{/if}}

<!-- drafted. Company identity block (rule S49). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line. -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Change Order

<!-- drafted. The date of the transaction and the seller's name and address are shown, as the door-to-door rule requires whenever a notice is attached (SDCL 37-24-5.3(1)). -->
- Change order number: {{change_order_number}}
- Date of this change order: {{transaction_date}}
- Seller: {{seller_name}}, {{seller_address}}
- For roofing agreement: {{agreement_number}}
- Property: {{property_address}}
- This change order amends contract version {{contract_version_number}} of the agreement and becomes contract version {{new_contract_version_number}}.
- Price valid until: {{price_valid_until}}. This change order can be signed only on or before that date.

## 1. Why the work is changing {{pending_counsel}}

<!-- drafted. The reason prints as entered, in the customer's words where the customer gave it. -->
{{change_reason}}

## 2. What changes {{pending_counsel}}

<!-- drafted. Each added or removed line with its amount. A removed line shows its amount as a reduction. -->
Added:
{{#each added_lines}}
- {{line_description}}: {{line_amount}}
{{/each}}

Removed:
{{#each removed_lines}}
- {{line_description}}: {{line_amount}}
{{/each}}

- Contractor's excise tax on this change: {{excise_change_amount}} <!-- drafted. SDCL 10-46A-12 (re-read 2026-11-17) allows the tax as a separate line that is part of the total; the tax that applies to the contract applies to the change (DOR-1). -->

## 3. The contract price {{pending_counsel}}

<!-- drafted. The three totals (rule A6/S33/A7/P3). -->
- Contract price before this change: {{price_before}}
- This change: {{change_amount}}
- **Contract price after this change: {{price_after}}**

The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top.
<!-- drafted; for the accountant to confirm. SDCL 10-46A-12 (re-read 2026-11-17). -->

## 4. Your payments after this change {{pending_counsel}}

<!-- drafted. Decision D2, signed 2026-11-16: the deposit and progress installments stay the same, and the final installment absorbs the change. -->
Your deposit and progress payments stay the same. The change is added to or taken off your final payment.

{{#each revised_installments}}
- {{installment_name}}: {{installment_amount}}, due {{due_upon}}
{{/each}}

Pay by check to {{company_display_name}}.

## 5. Dates {{pending_counsel}}

<!-- drafted. A change order moves no cancellation clock and no hold (decision D1). The schedule effect prints as entered. -->
Effect on the schedule: {{schedule_effect}}

Everything else in the roofing agreement stays the same.

{{#if change_order_notice}}
## 6. Your right to cancel this change {{pending_counsel}}

<!-- counsel to confirm: items 1 and 2 in the drafting note. Prints only when the condition is "yes". While it is "unknown", the whole form is in practice mode and cannot be signed at the home. -->
The attached notice of cancellation{{#if change_order_storm_notice}} and the attached notice of cancellation for storm damage roofing contracts{{/if}} explain your right to cancel this change order. Each comes in two copies. Nothing in this change order takes away or limits any right to cancel that the law gives you.
{{/if}}

## Signatures

{{#if change_order_storm_notice}}
<!-- statute's words: SDCL 37-24-51, re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-51.html. FORMAT: bold type of at least 10 points, given before signing. Prints only when counsel says a storm-job change order carries the right (condition "yes"; drafting note). Never edit; never add "pending counsel" inside it. -->
**You may cancel this contract within seventy-two hours after you: (a) Have entered into the contract; or (b) Have been notified that your property insurance carrier has denied coverage for your claim, in whole or in part, to pay for the goods and services to be provided under this contract. See attached notice of cancellation form for an explanation of this right.**
{{/if}}

<!-- drafted. -->
{{#each signers}}
**Customer: {{name}} ({{relationship}})**

I agree to this change order.{{#if change_order_notice}} I received a completed copy of it and two completed copies of each attached notice of cancellation, and my right to cancel was explained to me out loud.{{/if}}

{{#if change_order_notice}}
<!-- statute's words: SDCL 37-24-5.3(1), re-read 2026-11-17; the same words are in 16 CFR 429.1(a), re-read 2026-11-17. FORMAT: bold type of at least 10 points, directly above every customer signer's signature line. Never edit; never add "pending counsel" inside it. -->
**YOU, THE BUYER, MAY CANCEL THIS TRANSACTION AT ANY TIME PRIOR TO MIDNIGHT OF THE THIRD BUSINESS DAY AFTER THE DATE OF THIS TRANSACTION. SEE THE ATTACHED NOTICE OF CANCELLATION FORM FOR AN EXPLANATION OF THIS RIGHT.**
{{/if}}

Signature: ______________________________ Date and time: ____________________

{{/each}}

**For {{seller_name}}**

Approved by: {{approver_name}}, {{approver_role}}, on {{approved_on}}

Signed by: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date and time: ____________________

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Agreement {{agreement_number}} · Change order {{change_order_number}} · Version {{new_contract_version_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->

---

## Field table (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `change_order_number` | Document numbering (format unset, constants NUM-1) | not assigned |
| `transaction_date` | The day the last customer signer signs, Central time (the same rule as the agreement and D07). A paper copy handed over at signing shows the real date; when the signing day changes, the change order and any notice set are prepared again (`shared-fields-and-patterns.md`, section 6) | "set when you sign" on a preview only |
| `agreement_number` | The agreement | not assigned |
| `property_address` | The property record | address not recorded |
| `contract_version_number`, `new_contract_version_number` | The contract version this change order amends (`base_version_id`, decision D1) and the contract version it creates | Always present |
| `price_valid_until` | Typed by the approver at approval (answers file 2026-11-16, Q4) | not set |
| `change_reason` | Entered, in the customer's words where given | reason not recorded |
| `added_lines[]`, `removed_lines[]` | The change-order version, priced by the Owner or an Admin | "None." for an empty list |
| `excise_change_amount` | Settings (constants MNY-4), confirmed by the accountant | not set (the line always prints, as on the agreement) |
| `price_before`, `change_amount`, `price_after` | The three totals stored on the change order | A change order is not stored without its three totals (migration 026, per the decisions record in the decision register (`docs/decisions/decision-register.md`, part B)) |
| `revised_installments[]` | The new payment schedule written with the change (decision D2) | Payment schedule: not set |
| `schedule_effect` | Entered: for example "no change to the dates" or the new estimated dates | not set |
| `change_order_notice` | Counsel's answer on a change order's right to cancel, or Carson's dated decision: "yes", "no" or "unknown" (unsettled; drafting note) | "unknown, set by counsel". Unknown is not "no": while unknown, `practice_mode` is true and the form cannot be signed at the home |
| `change_order_storm_notice` | The same, for storm jobs | "unknown, set by counsel", with the same effect |
| `practice_mode` | True while either condition above is unknown | true |
| `signers[]` | The agreement's signer records | Blank lines for a paper signing |
| `approver_name`, `approver_role`, `approved_on` | The Owner or the Admin who approved the version | Always present on a stored change order |
| `company_signer_name`, `company_signer_role` | The Owner or the Admin who signs for the company | Blank lines for a paper signing |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `document_fingerprint`, `rules_pack_version`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | Each clause's counsel status | " (pending counsel)" |
