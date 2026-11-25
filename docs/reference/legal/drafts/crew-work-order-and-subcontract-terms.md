# D06. Crew work order and subcontract terms (template draft)

## Drafting note (not printed)

This note is for Carson, for counsel and for the accountant. Nothing above the line "BEGIN PRINTED DOCUMENT" prints.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D06), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice. **This is not a customer document.** It has two parts:

- Part 1, the work order. The app produces a work order version from the accepted agreement version, and from each later accepted change. The crew lead accepts or declines each version (rule C1).
- Part 2, the subcontract terms. The Owner or an Admin and the crew's owner sign them once per crew. Every work order the crew accepts is done under them.

### How to read this template

The conventions are the same as in `roofing-agreement.md`: `{{field}}` is filled from the job, `{{#if}}` and `{{#each}}` blocks print only when they apply, and an HTML comment before each clause names its wording class. `{{pending_counsel}}` prints "(pending counsel)" until counsel approves that clause. The field tables at the end list the plain words that print when a value is unknown.

### Rules this document follows

- **No dollar amount prints on the work order.** The work order prints quantities and instructions and no customer price (outline D06). The crew phone shows no dollar amount to any viewer, the General contractor included (the app plan, crew phone row). The crew's pay therefore sits in Schedule 1 of the subcontract terms, which is a paper between the company and the crew's owner and does not show on the crew phone.
- The work order shows no customer phone number or email unless the Owner or an Admin adds it for that job. It shows the customer's name and the property address so the crew finds the house. The work order is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11).
- The General contractor prepares and publishes work orders, assigns the crew and may change a crew's pay rate (answers file 2026-11-17, items 5 and 7; the decisions record in the decision register (`docs/decisions/decision-register.md`, part B), production row).
- An expired crew document blocks the readiness sign-off (rule A16/S18/P11).
- Static Spanish and English labels print on the work order if the crew lead reads Spanish first (rule C6). The labels are a fixed list; the job text is not translated.
- The subcontract terms cover the crew's workmanship warranty to the company (the repository's "labor warranty", rule S36/C10), the callback duty, liability, workers' compensation or its exemption, and the crew's City license. The State's prime contractor's exemption certificate is attached per project before the start (rule S36/C10; DOR-1).

### Counsel and the accountant to confirm

1. **All subcontract terms** (outline D06).
2. **Whether a crew is a subcontractor or an employee.** This is for counsel and the accountant, and it was not researched. These terms are drafted for a crew that works as an independent business. They do not decide the question.
3. Whether a crew that works under the company's City license needs its own Sioux Falls Residential Roofing and Repair Contractor license. The City requires that license for shingling on one-family and two-family homes and townhomes (CITY-1, research step, https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/licensing/contractor-licensing/roof-repair-contractor, read 2026-11-17). The repository records the crew's City license as a required document (rule S36/C10). This draft requires it.
4. The minimum liability insurance a crew must carry, and whether the company is named on the crew's certificate. Not set.
5. Whether workers' compensation is required for each crew, and what proof of an exemption looks like. Not researched.
6. The crew's warranty term and callback time (section 4), and the right to have a callback fixed by someone else and deduct the cost.
7. The damage and responsibility clause (section 6).
8. How these terms end, and what happens to a work order in progress.
9. The reporting limit for payments to crews, which the research could not confirm (outline section 8, accountant question 2).
10. Whether the crew must sign lien waivers on each payment, and their form (D18, group C).

### Work order approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11). Subcontract terms and the crew warranty term are held for the attorney

- The crew's own workmanship warranty to the company runs at least as long as the workmanship warranty the company gives the customer on that job, so a callback is always covered.
- The crew never takes money from a customer and never talks about price, insurance or deductibles with a customer. This keeps the deductible rule (SDCL 37-24-50) and the claim boundary (rule W5) safe in the field.
- A crew never starts work, and never has materials delivered, before the company's start notice, because the customer's time to cancel must end first (rule S32).

### Sources

All read on 2026-11-17.

- SDCL 37-24-50, re-read: https://sdlegislature.gov/api/Statutes/37-24-50.html
- DOR-1, the Department of Revenue's Contractor's Excise Tax Guide, July 2025 (research step): https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf. It recommends a prime contractor's exemption certificate before work starts with subcontractors, and the certificate relieves a subcontractor of the contractor's excise tax only.
- CITY-1, the Sioux Falls roofing license page (research step): https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/licensing/contractor-licensing/roof-repair-contractor
- CITY-3, the Sioux Falls building permit questions page (research step): https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs
- Repository rules (read only): `docs/spec/c-asphalt.md`, "Agreements, clocks and hold" (S32, S36/C10) and "Readiness, change orders and closeout" (C1, C6, A16/S18/P11); `docs/spec/permissions.md`, the Crew row.

---

<!-- BEGIN PRINTED DOCUMENT: PART 1, WORK ORDER -->

<!-- drafted. Company identity block (shared-fields-and-patterns.md, section 1). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Work Order

- Work order: {{work_order_number}}, version {{work_order_version}}
- Job number: {{job_number}}
- Property: {{property_address}}
- Customer: {{customer_names}}
- Crew: {{crew_name}}, crew lead {{crew_lead_name}}
- Made from contract version {{contract_version_number}}{{#if replaces_version}}. This version replaces work order version {{replaces_version}}; what changed is listed in section 7{{/if}}.

## 1. Dates

<!-- drafted. -->
- Material delivery: {{delivery_date}} ({{delivery_status}})
- Crew dates: {{crew_dates}} ({{schedule_status}})
- Start notice: {{start_notice}}

Do not start work, and do not accept a material delivery, until the start notice above says "released". The customer has a legal right to cancel, and the job is on hold until that time ends.

## 2. The roof

<!-- drafted. Quantities from the accepted version's measured sections and the material order. No dollar amounts. -->
{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}, layers to remove: {{layers}}
{{/each}}

Materials on the order:
{{#each material_lines}}
- {{line_name}}: {{quantity}} {{unit}}{{#if colour}}, color {{colour}}{{/if}}
{{/each}}

Not part of this job:
{{#each work_not_included}}
- {{item}}
{{/each}}

## 3. Instructions

<!-- drafted. -->
1. Install every product according to the manufacturer's written instructions. The manufacturer's warranty depends on it.
2. Follow the building permit and the City's inspection. Permit status: {{permit_status}}.
3. Take every photo on the shot list in the app, at the stage it asks for.
4. If you find a hidden problem, such as damaged roof deck, stop that part, cover it against the weather, and report it in the app with photos before doing any extra work. Pre-approved limit for this job: {{hidden_condition_limit_words}}.
5. Protect landscaping, walls and windows during tear-off. Clean up each day, and sweep the yard and driveway with a magnet for nails at the end of the job.
6. Site notes from the customer: {{site_notes}}
7. Special instructions: {{special_instructions}}

## 4. With the customer

<!-- drafted; work order approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11). -->
Be polite and keep the site tidy. Do not take any payment from the customer. Do not discuss the price, insurance, or deductibles. Do not agree to any change in the work; send the customer to {{company_display_name}} at {{company_phone}}.

## 5. Crew documents on file

<!-- drafted. An expired document blocks the readiness sign-off (rule A16/S18/P11). -->
- City contractor license: {{crew_city_licence_number}}, expires {{crew_city_licence_expiry}}
- Liability insurance certificate: expires {{crew_insurance_expiry}}
- Workers' compensation certificate or exemption: {{crew_workers_comp_status}}, expires {{crew_workers_comp_expiry}}
- Prime contractor's exemption certificate for this project: {{exemption_certificate_reference}}

## 6. Acceptance

<!-- drafted. The crew lead accepts or declines each version (rule C1). Whether acceptance may be given offline is an open item (photo-contract.md, open item 2). -->
I accept work order version {{work_order_version}} for {{crew_name}}, under the subcontract terms signed on {{subcontract_terms_signed_on}}.

Crew lead: {{crew_lead_name}} · Accepted: {{accepted_at}} · or Declined: {{declined_at}}, reason: {{decline_reason}}

{{#if replaces_version}}
## 7. What changed from the last version

<!-- drafted. From the change-impact list (rule CG10). -->
{{#each changes}}
- {{change_line}}
{{/each}}
{{/if}}

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Job {{job_number}} · Work order {{work_order_number}} v{{work_order_version}} · Fingerprint {{document_fingerprint}} · Page {{page}} of {{pages}}

<!-- END PRINTED DOCUMENT: PART 1 -->

---

<!-- BEGIN PRINTED DOCUMENT: PART 2, SUBCONTRACT TERMS -->

<!-- drafted. -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Subcontract Terms for Roofing Crews

<!-- counsel to confirm: every section of Part 2 (drafting note, item 1). -->
These terms are between {{seller_name}} ("the company"), and {{crew_business_name}} ("the crew"), whose owner is {{crew_owner_name}}, address {{crew_address}}, phone {{crew_phone}}. They apply to every work order the crew accepts from the company.

## 1. How work is given {{pending_counsel}}

The company offers each job as a work order in the app. The crew lead accepts or declines each version. A new version replaces the old one only when the crew lead accepts it. The crew does no work on a job until it has accepted the work order and the company's start notice says "released".

## 2. Documents the crew keeps current {{pending_counsel}}

<!-- counsel to confirm: items 3, 4 and 5. -->
Before its first job, and whenever one expires, the crew gives the company:
- its Sioux Falls contractor license;
- a certificate of liability insurance, with coverage of at least {{crew_min_liability}};
- a certificate of workers' compensation insurance, or proof that the crew is exempt;
- a completed federal tax form W-9.

The company does not schedule a crew whose documents have expired.

## 3. Excise tax certificate {{pending_counsel}}

<!-- drafted. DOR-1 (research step, read 2026-11-17) recommends that the prime contractor give subcontractors a prime contractor's exemption certificate before work starts. The certificate relieves the subcontractor of the contractor's excise tax only. -->
For each project, the company gives the crew a South Dakota prime contractor's exemption certificate before the work starts. The certificate covers the contractor's excise tax on that project only.

## 4. Quality, warranty and callbacks {{pending_counsel}}

<!-- counsel to confirm: item 6. The term length is held for the attorney with the subcontract terms (plan Q43; docs/reference/legal/REVIEW.md section 11). -->
The crew does its work in a good and workmanlike way, to the manufacturer's written instructions, the work order, the permit and the building code.

The crew warrants its workmanship to the company for {{crew_warranty_term}}. If a problem caused by the crew's workmanship appears in that time, the crew returns to fix it within {{callback_days}} of the company's request, at no charge. If the crew does not, the company may have it fixed by others and take the reasonable cost from money it owes the crew.

## 5. Safety and conduct {{pending_counsel}}

The crew is responsible for the safety of its own people and follows every safety law that applies to roofing work. The crew follows section 4 of the work order when dealing with customers: no payments taken, no talk of price, insurance or deductibles, and no promised changes. The crew does not sign anything for the company. The crew uses customer names, addresses and photos only for the job, and does not share them.

## 6. Damage and responsibility {{pending_counsel}}

<!-- counsel to confirm: item 7. -->
The crew is responsible for damage that it or its workers cause to the customer's property, and tells the company the same day. The crew keeps the insurance in section 2 in force while it works for the company.

## 7. Pay {{pending_counsel}}

<!-- drafted. Pay is in Schedule 1, not on the work order, because the crew phone shows no dollar amount (drafting note). The General contractor may change a crew's pay rate (answers file 2026-11-17, item 5). counsel and the accountant to confirm: items 2 and 9. -->
The company pays the crew at the rates in Schedule 1 for each work order it completes. The company may change Schedule 1 by giving the crew a new written schedule; the new rates apply to work orders accepted after the crew receives it. Callback work under section 4 is not paid.

Payment timing: {{crew_payment_timing}}

{{#if crew_lien_waivers}}
The crew gives the company a signed lien waiver for each payment it receives.
{{/if}}

## 8. Independent business {{pending_counsel}}

<!-- counsel and the accountant to confirm: item 2. Not researched. This section states what the parties intend; it does not decide the crew's status in law. -->
The crew runs its own business. It chooses how to do the work within these terms and the work order, supplies its own tools, and pays its own workers and their taxes.

## 9. Ending these terms {{pending_counsel}}

<!-- counsel to confirm: item 8. -->
Either side may end these terms by written notice. A work order the crew has already accepted is finished under these terms unless both sides agree otherwise in writing.

## Signatures

**For {{seller_name}}**

Name and role: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date: ____________________

**For {{crew_business_name}}**

Name and title: {{crew_owner_name}}, {{crew_owner_title}}

Signature: ______________________________ Date: ____________________

## Schedule 1: crew pay rates

<!-- drafted. Entered by the Owner, an Admin or the General contractor. These are the company's costs and never print on a customer document or on the crew phone. -->
Effective from {{schedule_effective_date}}:
{{#each crew_pay_rates}}
- {{rate_name}}: {{rate_amount}} per {{rate_unit}}
{{/each}}

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Subcontract terms · {{crew_business_name}} · Fingerprint {{document_fingerprint}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT: PART 2 -->

---

## Field table, Part 1 (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `work_order_number`, `work_order_version` | The work order record (rule C1) | number: not assigned |
| `job_number` | The project | not assigned |
| `property_address` | The property record | address not recorded |
| `customer_names` | Every customer signer, joined with "and" | name not recorded |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `crew_name`, `crew_lead_name` | The crew record | not assigned |
| `contract_version_number`, `replaces_version` | The contract version the work order is made from (decision D1), and the work order version it replaces | Always present / the clause is left out |
| `delivery_date`, `delivery_status` | The material order; status "tentative" or "confirmed" | not set |
| `crew_dates`, `schedule_status` | The schedule entry; status "tentative" or "confirmed" | not set |
| `start_notice` | The order hold (rule S32): "on hold" or "released" | on hold |
| `sections[]` | The accepted version: name, system, squares, pitch; layers as entered | squares and pitch are never unknown, because a version with an unmeasured priced section cannot be approved (`shared-fields-and-patterns.md`, section 4); layers: not recorded |
| `material_lines[]` | The material order: quantities and units only | the list is left out |
| `work_not_included[]` | The accepted version | None listed. |
| `permit_status` | The permit record (rule S2/P12) | not recorded |
| `hidden_condition_limit_words` | The agreement's hidden-condition limit, as a count of sheets with no price (constants PRC-10) | none; report every hidden problem before doing extra work |
| `site_notes`, `special_instructions` | Entered | None. |
| `crew_city_licence_number`, `crew_city_licence_expiry`, `crew_insurance_expiry`, `crew_workers_comp_status`, `crew_workers_comp_expiry` | The crew's documents | not on file (and readiness is blocked) |
| `exemption_certificate_reference` | The prime contractor's exemption certificate for this project | not attached (and readiness is blocked) |
| `subcontract_terms_signed_on` | The crew's signed Part 2 | not signed |
| `accepted_at`, `declined_at`, `decline_reason` | The crew lead's answer | not answered |
| `changes[]` | The change-impact list (rule CG10) | the section is left out |
| `document_fingerprint`, `page`, `pages` | The stored document | Always present on a stored document |

## Field table, Part 2 (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number`, `state_excise_licence_number` | Settings, Company | not set |
| `crew_business_name`, `crew_owner_name`, `crew_owner_title`, `crew_address`, `crew_phone` | The crew record | not recorded |
| `crew_min_liability` | Settings (no value recorded; counsel item 4) | not set |
| `crew_warranty_term` | Settings (proposal: at least the customer's workmanship warranty term on that job) | not set |
| `callback_days` | Settings (no value recorded) | not set |
| `crew_payment_timing` | Settings (no value recorded) | not set |
| `crew_lien_waivers` | Settings (counsel item 10) | false (the sentence is left out) |
| `company_signer_name`, `company_signer_role` | The Owner or an Admin | Blank lines for a paper signing |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `schedule_effective_date`, `crew_pay_rates[]` | Entered by the Owner, an Admin or the General contractor (install work pay) | Schedule 1: not set |
| `document_fingerprint`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | Each clause's counsel status | " (pending counsel)" |
