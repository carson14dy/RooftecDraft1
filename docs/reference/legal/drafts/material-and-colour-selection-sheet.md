# D04. Material and color selection sheet (template draft)

## Drafting note (not printed)

This note is for Carson. Nothing above the line "BEGIN PRINTED DOCUMENT" prints on the customer's copy.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D04), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). This is a draft that Carson approved on 2026-11-17 as a template for practice mode.

### How to read this template

The conventions are the same as in `roofing-agreement.md`. This sheet carries no legal wording, so every sentence is "drafted" and no clause waits on counsel.

### When this document exists

- The app produces it when a product or color is entered or changed before the material order.
- The customer signs or initials it. A choice that changes the price is made by change order (D05) instead; the app does not produce this sheet for a priced change.
- No statute requires it. The Attorney General recommends a detailed materials list with brand, color and size, and a line on who chooses items later (AG-1, https://consumer.sd.gov/fastfacts/construction.aspx, re-read 2026-11-17).
- Product names print only as a person entered them on this job. The template itself names no store and no brand.

### Counsel to confirm

Nothing in the sheet's own wording (outline D04). The party line in the identity block is the same counsel item as on every other document (outline section 1).

### Approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)

- The color-sample sentence in section 2 is a plain caution, not a legal term. Carson may drop it.
- A new sheet replaces the old one for ordering, and the old one is kept unchanged in the job file (the repository's rule that executed documents never change, invariant 2).

---

<!-- BEGIN PRINTED DOCUMENT -->

<!-- drafted. Company identity block (rule S49). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Material and Color Selection Sheet

<!-- drafted. -->
- Customer: {{customer_names}}
- Property: {{property_address}}
- Job number: {{job_number}}
- Agreement number: {{agreement_number}}
- Sheet date: {{selection_date}}

## 1. What you chose

<!-- drafted. Lines print as entered on the job. Squares come from the accepted version's measured sections. -->
- Shingle product: {{product}}
- Color: {{colour}}
{{#each accessory_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}
- Roof area: {{squares_total}} (a square is 100 square feet of roof surface)

{{#if items_to_choose}}
Still to be chosen: {{items_to_choose}}. You choose them, and we record your choice on a new sheet before we order.
{{/if}}

## 2. Please check before you sign

<!-- drafted. -->
We order exactly what is on this sheet. Please check the product and the color name carefully. Colors on a screen or a printed page can look different from a real roof, so we suggest you look at a physical sample before you sign.

If you change your mind after we order, tell us at once. A change that alters the price needs a signed change order.

## 3. Signature

<!-- drafted. The customer signs or initials; the app records who recorded the choice. -->
I chose the products and color listed above.

Customer signature or initials: ______________________________ Date: ____________________

Recorded by: {{recorded_by_name}}, {{recorded_by_role}}, on {{recorded_at}}

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Job {{job_number}} · Selection sheet · Fingerprint {{document_fingerprint}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->

---

## Field table (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `customer_names` | Every customer signer, joined with "and" | name not recorded |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `property_address` | The property record | address not recorded |
| `job_number` | The project | not assigned |
| `agreement_number` | The agreement, when one exists | not signed yet |
| `selection_date` | The day the sheet is produced, Central time | Always present |
| `product`, `colour` | Entered on the job | not chosen yet |
| `accessory_lines[]` | Accessory lines as entered (for example ridge cap, underlayment, vents) | the list is left out |
| `squares_total` | The accepted version's measured sections | "area not measured" only before an accepted version exists; after acceptance it is never unknown (`shared-fields-and-patterns.md`, section 4) |
| `items_to_choose` | Entered on the job | the block is left out |
| `recorded_by_name`, `recorded_by_role`, `recorded_at` | The person who entered the choice | Always present |
| `document_fingerprint`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | The party line's counsel status (the sheet's own wording waits on no one) | " (pending counsel)" |
