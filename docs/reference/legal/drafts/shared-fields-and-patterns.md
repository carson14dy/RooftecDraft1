# Shared fields and patterns for every customer document (not printed)

Written 2026-11-17 by the drafting session, applying must-fix 9 of the advisor's review (`docs/reference/legal/REVIEW.md`, section 5). This file is for the build and for counsel. Nothing in it prints. Every draft in this folder follows it, and a build task reads it before it turns a draft into a template.

This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice.

**Approved 2026-11-17.** Carson's answer to question 43, "recommended on everything", approved the 23 documents as the templates the app prints, in practice mode, with "pending counsel" printed once in the footer. No real customer signs one until an attorney has looked at the short list in `docs/reference/legal/REVIEW.md`, section 7, or Carson records a dated decision that changes that rule. The same answer took the recommended spelling (section 9) and settled the points listed in `docs/reference/legal/REVIEW.md`, section 11.

## 1. The identity block

Every printed document that a customer, a crew or an owner receives starts with the same block, filled from the company record in Settings. No template types the company's details in. The exceptions have no letterhead of their own: the spoken script (D09), the reminder messages (D21, which end with the same fields as a signature), counsel's working sheet (D22, Part 1), and the papers filed with the register of deeds (D22, Parts 2, 4 and 5; D23), whose top of page the recording rules set (SDCL 43-28-23, https://sdlegislature.gov/api/Statutes/43-28-23.html; SDCL 7-9-1, https://sdlegislature.gov/api/Statutes/7-9-1.html; both read 2026-11-17).

```
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}
```

| Field | What fills it today | Prints when unknown |
|---|---|---|
| `company_display_name` | Settings, Company: "DeYoung Contracting" | Never unknown. |
| `seller_name` | Settings, Company, the party line: "Carson DeYoung, doing business as DeYoung Contracting" (counsel to confirm; Carson's question on the form of the business) | Never unknown. |
| `seller_address` | Settings, Company: "1601 S Discovery Avenue, Sioux Falls, South Dakota 57106" (answers file 2026-11-16, Q18) | Never unknown. |
| `company_phone` | Settings, Company: "(712) 230-4608" (Carson's answer 18, 2026-11-17, "for now") | Never unknown. |
| `company_email` | Settings, Company: "deyoungtechnologiesllc@gmail.com" (Carson's answer 18, 2026-11-17, "for now") | A sentence that needs it does not print. |
| `city_licence_number`, `state_excise_licence_number` | Settings, Company. No numbers exist yet (answers file 2026-11-16, Q18). | not set |

The same fields are used in the body of a document wherever the company's name, address, phone or email appears, for example "Pay by check to {{company_display_name}}" and "**For {{seller_name}}**". The statutory forms use `seller_name` and `seller_address` in their blanks: the door-to-door form's "(Name of seller)" and "(address of seller's place of business)", the storm form's "(name of contractor)" and "(address of contractor's place of business)", and the posting's contractor name and address. The field names never print.

The lien papers keep `claimant_name` and `claimant_address`, and the waivers keep `claimant_signer_name` and `claimant_signer_role`, because on a crew's or supplier's waiver (D18) the claimant is not the company. On the company's own papers they are filled from `seller_name`, `seller_address`, `company_signer_name` and `company_signer_role`.

## 2. One name for each thing

| Meaning | The one field name | Names it replaces |
|---|---|---|
| Every customer signer on the job, joined with "and" | `customer_names` | `customer_name` where it meant all signers, `signer_names` |
| The one customer signer a page, a copy or a record is for | `customer_name` | `buyer_name` |
| One signer inside a `{{#each signers}}` loop | `{{name}}` and `{{relationship}}` | `signer_name`, `signer_relationship` |
| Every owner of record, as entered by a person | `owner_names` | `owner_name` |
| The person who signs for the company, and their role | `company_signer_name`, `company_signer_role` | `countersigner_name`, `countersigner_role`, `countersigned_by`, `signer_name` and `signer_role` (where they meant the company), `sender_name` |
| The time the company signed | `company_signed_at` | `countersigned_at` |
| A quote version's number | `quote_version_number` | `version_number` |
| The contract version a document stands on (the accepted version with the highest number in the root's lineage, decision D1) | `contract_version_number` | `agreement_version`, `agreement_version_number`, `base_version_number` |
| The contract version a change order creates | `new_contract_version_number` | `new_version_number` |
| The fingerprint of the document being printed | `document_fingerprint` | `notice_fingerprint`, `record_fingerprint` |

Who may be `company_signer_name`: the Owner or an Admin. The Project manager is not a company signer on the certificate of completion (Carson's answer of 2026-11-17, question 55), and no draft names the Project manager as a company signer.

A document may also name another stored document's fingerprint, for example `quote_fingerprint` on the agreement or `contract_fingerprint` on the execution record. Those keep their own names.

## 3. Plain words for unknown values

- A number after a label that already says "number" prints "not assigned". So "Invoice number: not assigned", never "Invoice number: Number: not assigned".
- Unknown is not zero (invariant 6). A money field that is unknown prints plain words, or the document is not issued. A ledger sum with no payments is a recorded zero, not an unknown.
- An empty list that a person has confirmed as empty prints "None." A list that nobody has answered yet prints "not set". The two are never printed the same way.
- "Preview, not approved" and "set when you sign" print only on a preview. A paper copy handed over at a signing always shows the real date (section 6).

## 4. Measured values only

Only measured or entered values reach the customer (invariant 3, rule R8). A quote version cannot be approved, and an agreement cannot be prepared, while any priced roof section would print "area not measured" or "pitch not measured". A section that was not measured is not priced. It belongs under "Work not included", with its reason, for example "Garage roof: not measured, so not priced in this quote." The two phrases may print only on a preview marked "Preview, not approved", and on later documents (the work order, the certificate of completion, the warranty) they can never appear, because those come from an accepted version.

## 5. The price sentence

Under every total on the quote (D01), the agreement (D02), the change order (D05) and the invoice (D15), one sentence prints:

> The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top.

It is drafted for the accountant to confirm. A contractor may list the contractor's excise tax and any use tax as a separate line, and that line "is a part of the contractor's total bill" (SDCL 10-46A-12, https://sdlegislature.gov/api/Statutes/10-46A-12.html, read 2026-11-17). While the excise setting is unset (constants MNY-4), the line "Contractor's excise tax: not set" still prints, and the sentence tells the customer that nothing will be added to the total because of it.

## 6. The transaction date on paper

The date of the transaction prints on the agreement, the change order and both copies of each notice (SDCL 37-24-5.3(1), https://sdlegislature.gov/api/Statutes/37-24-5.3.html; SDCL 37-24-5.4(2), https://sdlegislature.gov/api/Statutes/37-24-5.4.html; 16 CFR 429.1(a) and (c), https://www.law.cornell.edu/cfr/text/16/429.1; all read 2026-11-17). The paper set handed over at a signing is printed with that day's date and the cancel-by date computed from it. "Set when you sign" may print only on a preview. When the signing day changes, for example because a second signer signs on a later day or the signing is moved, the app prepares the agreement and the whole notice set again with the new date and hands the new set to every signer. The earlier set is kept and marked "replaced".

## 7. The pending-counsel mark and the footer

- Each drafted clause that waits on counsel carries `{{pending_counsel}}` after its heading. It prints "(pending counsel)" until counsel approves that clause and nothing after. It never prints inside a statute's words or inside a statutory form.
- Every printed page ends with the same two-line footer. Segments that do not apply to a document are left out (for example, a quote and a selection sheet use no rules pack):

```
{{company_display_name}} · <document label and number> · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
```

- The `{{pending_counsel}}` in the footer also covers the party line in the identity block, which waits on counsel on every document. So the second line prints on every page until counsel has approved the party line and every marked clause on that page. No document prints "Wording pending counsel" or "are not final terms".

## 8. The customer's word for the warranty

The customer word is "workmanship warranty" on every document: "Workmanship warranty: 5 years" on the quote and the agreement, and "Limited Workmanship Warranty" as the warranty's title. "Workmanship" is the word the federal rule uses for a warranty that covers only installation work (16 CFR 700.1(h), https://www.law.cornell.edu/cfr/text/16/700.1, read 2026-11-17). The setting keeps its recorded name, `labor_warranty_years` (decision A12a, 2026-11-16), and screens may keep "labor warranty years". The printed term comes from `warranty_term`, which the app writes as "1 year" or "N years", never "1 years". Carson approved this choice with the drafts on 2026-11-17.

## 9. Spelling (decided 2026-11-17)

Carson took the recommended spelling on 2026-11-17 (question 56, "recommended on everything"). The drafts now print the United States spelling, applied once to the printed words of every template from this list. The earlier outline spelling is in the left column.

| Earlier spelling | Printed spelling |
|---|---|
| licence | license |
| colour | color |
| honour, honours, honoured | honor, honors, honored |
| programme | program |
| neighbour | neighbor |
| cancelled, cancelling | canceled, canceling |

The words inside a statute's text stay exactly as the statute prints them ("CANCELED" in the door-to-door form). Field names such as `city_licence_number` and `colour` do not print and do not change. The draft file `material-and-colour-selection-sheet.md` keeps its file name so that no reference breaks; the sheet's printed title is "Material and Color Selection Sheet".
