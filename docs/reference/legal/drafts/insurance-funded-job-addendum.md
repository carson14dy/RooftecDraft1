# D03. Insurance-funded job addendum (template draft)

## Drafting note (not printed)

This note is for Carson and for counsel. Nothing above the line "BEGIN PRINTED DOCUMENT" prints on the customer's copy.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D03), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice. A lawyer's review is recommended before real customer use, and it needs Carson's yes because it costs money.

### How to read this template

The conventions are the same as in `roofing-agreement.md`: `{{field}}` is filled from the job, `{{#if}}` blocks print only when they apply, `{{pending_counsel}}` prints "(pending counsel)" until counsel approves that clause, and an HTML comment before each clause names its wording class. The field table at the end lists the plain words that print when a value is unknown.

### When this document exists

- The app adds this addendum to the roofing agreement (D02) when the job is marked insurance-funded. It is signed with the agreement, by the customer and the company.
- An insurance-funded job always carries the storm notice of cancellation in two copies (D08, group B), because the storm notice prints when the storm or insurance answer is yes or unknown (outline section 3).

### Format rules the law sets

- The 72-hour statement in section 4 prints in bold type of at least 10 points, and the customer must have it before signing (SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html, re-read 2026-11-17). The same statement also prints at the signature in D02; repeating it here does no harm and keeps it with the insurance facts.
- The storm notice (D08) is attached to the agreement and easily detachable, in duplicate (SDCL 37-24-51).

### What never appears in this document

- Any promise to pay, waive or rebate any part of the deductible, in money, a lower price, a credit or a gift (SDCL 37-24-50, https://sdlegislature.gov/api/Statutes/37-24-50.html, re-read 2026-11-17).
- Any sentence that says the company will negotiate with, argue with, or speak for the customer to the insurer (rule W5).
- Any waiver of a right to cancel (SDCL 37-24-5.5, re-read 2026-11-17).

### Counsel to confirm

1. Whether a roofer may speak with the insurer for the customer at all. No South Dakota source was found either way. SDCL 58-30-144.1 requires an agent license for an insurance consultant who charges a fee for advice (research step, https://sdlegislature.gov/api/Statutes/58-30-144.1.html, read 2026-11-17); whether helping with a roof claim counts is not addressed. The safe default here is the boundary in rule W5: the customer deals with the insurer, and the company supplies documents only.
2. Whether the agreement may depend on the insurer's approval, and how that clause would read. No such condition is drafted. The customer's statutory right to cancel after a denial is the only link between the agreement and the claim in this draft.
3. What happens to the original agreement when the insurer denies the claim and the customer neither cancels within the 72 hours nor accepts the cash version (section 5). The draft does not settle it.
4. Whether to say anything about money paid by the insurer directly to the company, or about checks made out jointly to the customer, the mortgage company and the company. Not researched, so not drafted beyond the mortgage-company line.

### Sources

All read on 2026-11-17.

- SDCL 37-24-50, re-read: https://sdlegislature.gov/api/Statutes/37-24-50.html
- SDCL 37-24-51, re-read: https://sdlegislature.gov/api/Statutes/37-24-51.html
- SDCL 37-24-5.5, re-read: https://sdlegislature.gov/api/Statutes/37-24-5.5.html
- SDCL 58-30-144.1 (research step): https://sdlegislature.gov/api/Statutes/58-30-144.1.html
- Repository rules (read only): `docs/spec/c-asphalt.md`, "Insurance-funded jobs" (S25, C2, W5, CG11, A17).

---

<!-- BEGIN PRINTED DOCUMENT -->

<!-- drafted. Company identity block (rule S49). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Insurance-Funded Job Addendum

<!-- drafted. -->
This addendum is part of roofing agreement {{agreement_number}} for the property at {{property_address}}. It uses the words defined in that agreement.

## 1. The insurance facts {{pending_counsel}}

<!-- drafted. A17's minimum fields: insurer, claim number, deductible, payer (c-asphalt.md). Values print as the customer gave them. -->
- Insurance company: {{insurer_name}}
- Claim number: {{claim_number}}
- Your deductible, as you told us: {{deductible_amount}}
- Who is expected to pay for the work: {{payers}}
{{#if denial_notified_on}}
- Date you were told of a denial: {{denial_notified_on}}
{{/if}}

## 2. Your deductible {{pending_counsel}}

<!-- drafted from SDCL 37-24-50 (re-read 2026-11-17): "No contractor providing residential roofing goods and services to any person or entity may advertise or promise to pay or rebate all or part of any applicable insurance deductible. If a contractor violates this section, any contract entered into between the contractor and that person or entity is null and void." The statute gives no required wording. The app refuses a discount equal to the deductible (rule S25). -->
You pay your own deductible. We do not advertise or promise to pay or rebate all or any part of it. We will not cover it by a lower price, a credit, a gift, a payment, or by leaving work out of the price, and nobody working for us may offer to.

South Dakota law makes a roofing contract void if the roofer promises to pay or rebate any part of the customer's insurance deductible. <!-- counsel to confirm: this plain-English summary of the statute's consequence. -->

## 3. Your claim is yours {{pending_counsel}}

<!-- counsel to confirm: item 1. The boundary is the repository's recorded rule W5. -->
You deal with your insurance company, and you make every decision about your claim. If you ask, we give you our estimate, photos of the roof and copies of our documents for you to send to your insurer. We do not negotiate with your insurer or act for you on the claim.

<!-- counsel to confirm: item 2. Safe default: no insurance condition on the price; only the statutory right to cancel after a denial links the agreement to the claim. -->
The price of the work is the price in the roofing agreement. It does not change because of what your insurer pays, except by a change order that you sign.

## 4. If your insurer denies the claim {{pending_counsel}}

<!-- statute's words: SDCL 37-24-51, re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-51.html. FORMAT: bold type of at least 10 points, given to the customer before signing. The two-copy storm notice of cancellation (D08, group B) is attached to the agreement. Never edit; never add "pending counsel" inside it. -->
**You may cancel this contract within seventy-two hours after you: (a) Have entered into the contract; or (b) Have been notified that your property insurance carrier has denied coverage for your claim, in whole or in part, to pay for the goods and services to be provided under this contract. See attached notice of cancellation form for an explanation of this right.**

<!-- drafted. Rule C2: if the insurer denies the claim, a linked cash version needs fresh acceptance. counsel to confirm: item 3. -->
If your insurer denies the claim in whole or in part, please tell us the date you were told. If you want to go ahead and pay for some or all of the work yourself, we prepare a new version of the price for you. That new version binds you only if you accept it in writing.

## 5. Money held by your mortgage company {{pending_counsel}}

<!-- drafted. Rule CG11: funds held by a mortgage holder show as "held by mortgage company", never as paid. -->
If your mortgage company holds insurance money for this work, that money counts as paid to us only when we receive it. Until then, your invoices and receipts show it as "held by mortgage company".

Your payments fall due as the payment schedule in the roofing agreement says.

## 6. Signatures

<!-- drafted. Signed with the agreement, by every customer signer and by the Owner or an Admin. -->
{{#each signers}}
**Customer: {{name}} ({{relationship}})**

Signature: ______________________________ Date and time: ____________________

{{/each}}

**For {{seller_name}}**

Name and role: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date and time: ____________________

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Agreement {{agreement_number}} · Insurance addendum · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->

---

## Field table (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `agreement_number` | Document numbering (format unset, constants NUM-1) | not assigned |
| `property_address` | The property record | address not recorded |
| `insurer_name` | Entered from the customer | not entered |
| `claim_number` | Entered from the customer | not entered |
| `deductible_amount` | Entered as the customer stated it; the company never sets it | not entered |
| `payers` | Entered: any of "your insurer", "you", "your mortgage company" | not entered |
| `denial_notified_on` | Entered when the customer reports a denial (the second 72-hour trigger, constants CLK-3) | the line is left out |
| `signers[]`, `company_signer_name`, `company_signer_role` | The agreement's signer records, and the Owner or the Admin who signs for the company | Blank lines for a paper signing |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `document_fingerprint`, `rules_pack_version`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | Each clause's counsel status | " (pending counsel)" |
