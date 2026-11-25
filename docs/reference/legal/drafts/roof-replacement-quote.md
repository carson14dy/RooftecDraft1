# D01. Roof replacement quote (template draft)

## Drafting note (not printed)

This note is for Carson and for counsel. Nothing above the line "BEGIN PRINTED DOCUMENT" prints on the customer's copy.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D01), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 3, 8 and 9). The shared field names, identity block, footer and unknown words are in `shared-fields-and-patterns.md`. This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice. A lawyer's review is recommended before real customer use, and it needs Carson's yes because it costs money.

### How to read this template

The conventions are the same as in `roofing-agreement.md`: `{{field}}` is filled from the job, `{{#if}}` and `{{#each}}` blocks print only when they apply, `{{pending_counsel}}` prints "(pending counsel)" until counsel approves that clause, and an HTML comment before each clause names its wording class ("statute's words", "drafted" or "counsel to confirm"). The field table at the end lists the plain words that print when a value is unknown. No setting code prints on the page.

### When this document exists

- The app stores the quote when the Owner, an Admin or a Project manager approves a quote version (answers file, 2026-11-16, Sales sending answer). Before approval it is a preview marked "Preview, not approved" and cannot be handed over.
- Sales may hand an approved quote to the customer from their own phone (same answer).
- Sending a quote is never acceptance (c-asphalt.md, "Approval and versions").

### Format rules

- No statute requires a written quote, so no wording on it is statute's words. The Attorney General recommends written price quotes (AG-2, https://consumer.sd.gov/fastfacts/doortodoor.aspx, research step, read 2026-11-17) and written estimates (AG-1, https://consumer.sd.gov/fastfacts/construction.aspx, re-read 2026-11-17).
- The company identity block prints on the quote (rule S49).
- Only measured or entered values print (invariant 3, rule R8). Internal cost, overhead, margin, labor rates and supplier prices never print.
- **A quote version cannot be approved while any priced section prints "area not measured" or "pitch not measured".** A section that was not measured is not priced. It belongs under "Work not included", with its reason, for example "Garage roof: not measured, so not priced in this quote." The two phrases may print only on a preview marked "Preview, not approved". The agreement (D02) cannot be prepared from a version in that state either.
- **The price sentence.** Under the total, one sentence says that the total is the full price and that any contractor's excise tax is inside it and is never added on top (SDCL 10-46A-12, re-read 2026-11-17: the excise and use tax line "is a part of the contractor's total bill"). While the excise setting is unset (constants MNY-4), the line "Contractor's excise tax: not set" could otherwise read as a tax that might be added later. Drafted for the accountant to confirm.
- **Extras.** "Extras: None." prints when the approver recorded that the version has no extras. "Extras: not set" prints when nobody has answered. The two are never printed the same way.

### Counsel to confirm

1. Whether the customer's accept line on a quote signed at the home makes the quote a "contract" that needs the notice of cancellation attached. The safe default used here: the accept line says plainly that it is not a contract, and the customer's binding signature is taken only on the roofing agreement (D02), which carries the notices.
2. The party line "Carson DeYoung, doing business as DeYoung Contracting" (outline section 1).
3. Whether the deductible sentence belongs on the quote as well as on the agreement. It is included here as a safe default; SDCL 37-24-50 forbids advertising a rebate, and the sentence says the opposite.

### Approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)

- The quote shows the payment schedule summary and the workmanship warranty line, so the customer sees them before the agreement. Both print "not set" while unset.
- The customer word for the warranty is "workmanship warranty" on every document (`shared-fields-and-patterns.md`, section 8).
- Spelling: the same as D02 ("license", "color"). Carson took the recommended spelling on 2026-11-17 (question 56); the list is in `shared-fields-and-patterns.md`, section 9.

### Sources

All read on 2026-11-17.

- AG-1, re-read: https://consumer.sd.gov/fastfacts/construction.aspx
- AG-2 (research step): https://consumer.sd.gov/fastfacts/doortodoor.aspx
- SDCL 37-24-50, re-read: https://sdlegislature.gov/api/Statutes/37-24-50.html
- SDCL 10-46A-12, re-read: https://sdlegislature.gov/api/Statutes/10-46A-12.html
- Repository rules (read only): `docs/spec/c-asphalt.md`, "Customer documents" and "Version terms"; `packages/domain/src/quote-document.ts`.

---

<!-- BEGIN PRINTED DOCUMENT -->

<!-- drafted. Company identity block (rule S49); values as recorded (answers file 2026-11-16, Q18; 2026-11-17, item 18). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line. -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Roof Replacement Quote

<!-- drafted. -->
- Prepared for: {{customer_names}}
- Property: {{property_address}}
- Job number: {{job_number}}
- Quote number: {{quote_number}}
- Quote version: {{quote_version_number}}, approved on {{approved_on}}
- Price valid until: {{price_valid_until}}

## What this quote is {{pending_counsel}}

<!-- counsel to confirm: item 1. Safe default wording. -->
This quote tells you, in writing, the work we propose and its price. It is not a contract. Work starts only after you and we sign a roofing agreement and the time to cancel that starts at signing has ended.

## The roof {{pending_counsel}}

<!-- drafted. Each roof section prints with its measured squares and pitch, or the plain words for a missing value. -->
A "square" is 100 square feet of roof surface. "Pitch" is how many inches the roof rises for every 12 inches it runs.

{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}
{{/each}}

- Shingle product: {{product}}
- Color: {{colour}}
{{#each material_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}

## Price {{pending_counsel}}

<!-- drafted. Amounts as approved on this version. -->
- Roof replacement: {{roof_price}}
{{#if extras_none}}
- Extras: None.
{{else}}{{#if extras_set}}
{{#each extras}}
- {{extra_name}}: {{extra_amount}}
{{/each}}
{{else}}
- Extras: not set
{{/if}}{{/if}}
- Contractor's excise tax: {{excise_line}} <!-- drafted. A contractor may list the contractor's excise tax and any use tax as a separate line that is part of the total bill (SDCL 10-46A-12, re-read 2026-11-17). The setting waits on the accountant (constants MNY-4), so it prints "not set" today. -->
- **Total: {{total_price}}**

The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top.
<!-- drafted; for the accountant to confirm. SDCL 10-46A-12 (re-read 2026-11-17). Prints on every quote, also while the excise line reads "not set" (format rules, "The price sentence"). -->

## Work not included {{pending_counsel}}

<!-- drafted; the section is a recorded rule (c-asphalt.md, "Customer documents"). -->
This quote does not include:
{{#each work_not_included}}
- {{item}}: {{reason}}
{{/each}}

## Hidden conditions {{pending_counsel}}

<!-- drafted. Rule C14; unit prices and the limit are unset (constants PRC-10), so the second branch prints today. -->
Some problems, such as damaged roof deck boards, cannot be seen until the old roofing is off.
{{#if hidden_condition_prices_set}}
If we find them, we replace damaged roof deck at these unit prices, up to the limit shown, and you see the photos and the count on your invoice:
{{#each hidden_condition_prices}}
- {{item}}: {{unit_price}} per {{unit}}
{{/each}}
- Limit without a change order: {{hidden_condition_limit}}
{{else}}
Hidden-condition unit prices: not set. If we find a hidden problem, we show you photos, and any work that adds to the price needs your signed change order first.
{{/if}}

## Payments, permit and warranty {{pending_counsel}}

<!-- drafted. -->
- Payment schedule: {{payment_schedule_summary}}
- Pay by check to {{company_display_name}}.
- We get the City of Sioux Falls building permit before we start. <!-- drafted. Sioux Falls requires a permit for re-shingling (CITY-3, research step, read 2026-11-17, https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs). -->
- Workmanship warranty: {{warranty_term}}. You may ask us for the full text of our workmanship warranty before you sign anything. <!-- drafted. The outline follows 16 CFR 702.3 as good practice (research step, https://www.law.cornell.edu/cfr/text/16/702.3, read 2026-11-17). -->
- The roofing products carry the manufacturer's own separate warranty.

## Insurance deductibles {{pending_counsel}}

<!-- counsel to confirm: item 3. Drafted from SDCL 37-24-50 (re-read 2026-11-17), which forbids a contractor to advertise or promise to pay or rebate any part of an insurance deductible. -->
We do not pay, rebate or discount any part of an insurance deductible. If insurance pays for any of this work, you pay your own deductible.

## To go ahead {{pending_counsel}}

<!-- counsel to confirm: item 1. The customer's acceptance is recorded, but the binding signature is taken only on the roofing agreement (D02). -->
If you would like us to do this work, sign below. We will then prepare a roofing agreement from this quote for you to read and sign. Signing here does not bind you to anything; you are bound only when you sign the roofing agreement.

I accept quote version {{quote_version_number}} and ask {{company_display_name}} to prepare a roofing agreement from it.

Customer signature: ______________________________ Date: ____________________

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Quote {{quote_number}} · Version {{quote_version_number}} · Fingerprint {{document_fingerprint}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->

---

## Field table (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `customer_names` | The customer record | name not recorded |
| `property_address` | The property record | address not recorded |
| `job_number` | The project | not assigned |
| `quote_number` | Document numbering (format unset, constants NUM-1) | not assigned |
| `quote_version_number`, `approved_on` | The approved quote version | Always present on a stored quote; a preview prints "Preview, not approved" instead |
| `price_valid_until` | Typed by the approver at approval while price-hold days is unset (answers file 2026-11-16, Q4; constants CLK-10) | not set |
| `sections[]` | The quote version: name, system, squares, pitch | On a preview only: squares "area not measured", pitch "pitch not measured". A version cannot be approved while a priced section prints either phrase; the unmeasured section moves to `work_not_included[]` with its reason. |
| `product`, `colour` | Entered on the job | not chosen yet |
| `material_lines[]` | Accessory lines as entered | the list is left out |
| `roof_price`, `total_price` | The quote version | not set |
| `extras_none`, `extras_set`, `extras[]` | The quote version: `extras_none` is true when the approver recorded no extras; `extras_set` is true when extras are entered | "Extras: None." when `extras_none`; "Extras: not set" when neither is true |
| `excise_line` | Settings (constants MNY-4) | not set |
| `work_not_included[]` | The quote version | None listed. |
| `hidden_condition_prices_set`, `hidden_condition_prices[]`, `hidden_condition_limit` | Settings and the quote version (constants PRC-10) | the "not set" branch prints |
| `payment_schedule_summary` | The payment schedule (constants MNY-6, MNY-7), for example "three payments: deposit, progress and final" with amounts | not set |
| `warranty_term` | The labor warranty years approved for this quote version (setting `labor_warranty_years`), written "1 year" or "N years" | not set |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `document_fingerprint`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | Each clause's counsel status | " (pending counsel)" |
