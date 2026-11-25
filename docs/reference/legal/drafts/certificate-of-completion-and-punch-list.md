<!--
Document: D19, Certificate of completion and punch list.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute requires this certificate or gives its words. Every sentence is "drafted" or "counsel to confirm".

Sources re-read for this draft on 2026-11-17:
- SDCL 15-2A-3, https://sdlegislature.gov/api/Statutes/15-2A-3.html (re-read 2026-11-17): no action for a construction deficiency "more than ten years after substantial completion of such construction. The date of substantial completion shall be determined by the date when construction is sufficiently completed so that the owner or his representative can occupy or use the improvement for the use it was intended." The certificate records that date in the statute's own terms, because it starts the ten-year limit.
- SDCL 44-9-15, https://sdlegislature.gov/api/Statutes/44-9-15.html (re-read 2026-11-17): the lien clock runs from "doing the last of such work, or furnishing the last item of such skill, services, material, or machinery". The certificate records the last day of work. The last material day is kept in the office part only.
- SDCL 44-9-14, https://sdlegislature.gov/api/Statutes/44-9-14.html (re-read 2026-11-17): the owner may, "by serving written request within fifteen days after the completion of the contract", require an itemized and verified account from anyone with lien rights. The office warns that this 15-day window opens at completion.
- AG-1, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17), the sign-off checklist before the final payment: "All work meets the standards spelled out in the contract. You have written warranties for materials and workmanship. You have proof that all subcontractors and suppliers have been paid. The job site has been cleaned up and cleared of excess materials, tools, and equipment. You have inspected and approved the completed work."
- CITY-3, the Sioux Falls building permit questions page (research step, 2026-11-17): a permit is required for re-shingling, and an inspection is requested under it. https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs
- Repository, read only: `docs/spec/c-asphalt.md` ("Closeout (Dec. 18, A21)": physical completion, paperwork and paid balance tracked separately, rule N18-12; punch items, a certificate of completion, and a warranty document). Decisions file, 2026-11-16: the certificate is a document that prints no customer amount, so the General contractor may open it.
-->

# D19. Certificate of completion and punch list (template draft)

## Drafting note (not printed)

**When the app makes one.** At closeout, after the final checklist and the closeout photos are stored. It can be made with open punch items; each item then shows "open". A new version is made when punch items close. The earlier version stays as it was.

**Who signs.** The customer and the company (the Owner or an Admin only, by Carson's answer of 2026-11-17, question 55; the General contractor may prepare it when assigned). The customer's signature says the customer has seen the work and the list. It does not say the customer accepts the work (counsel to confirm, below).

**What never prints.** Any dollar amount, the balance, a cost, a store or brand name, or a draft or inferred value. The certificate says "Completion is not payment." and points to the final invoice for money (rule N18-12).

**Office part (not printed).**
- Last day of work (the contractor's own latest uncorrected work day; decision A10, 2026-11-16) and last day material was furnished. The lien deadline uses the later of the two under SDCL 44-9-15 (Carson's answer 21, 2026-11-17). Carson took the plan's reading on 2026-11-17 (plan Q52; plan 1.4f): when only one of the two dates is recorded, the app counts from that one and says which date it used; the deadline reads "unknown" when neither is recorded, and while the 120 days is not accepted in Settings. The screens show this one date, labelled provisional. The earlier office target is shown on the lien pack (D22) only.
- The owner's 15-day window to demand an itemized account (SDCL 44-9-14) opens at completion. The app reminds the Owner to keep the itemized account ready (it is Part 4 of the lien pack, D22).
- Warranty: the workmanship warranty (D20) is produced from this certificate's completion date. While the labor warranty years are not set, the warranty is not produced and closing lists "Warranty: labor years not set" (decision A12a, 2026-11-16).
- Manufacturer registration: the deadline the manufacturer sets is tracked as a job clock (warranty research, 2026-11-17).

**Counsel to confirm.**
1. Whether the customer's signature should also say the customer accepts the work, and what that would mean for later claims (outline D19). The draft avoids the word "accept" and says that signing does not give up any right.
2. Whether the "ready for use" date should be stated as the date of substantial completion under SDCL 15-2A-3, since it starts the ten-year limit. The draft prints the date with the statute's own test in plain words.
3. Whether open punch items should delay the "ready for use" date. The draft lets the Owner enter the date and shows open items beside it.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{certificate_number}}`, `{{certificate_version}}` | Document numbering (NUM-1, format unset) | "not assigned" |
| `{{customer_names}}`, `{{property_address}}` | Every customer signer, joined with "and", and the property | "address not recorded" |
| `{{agreement_number}}`, `{{contract_version_number}}`, `{{job_number}}` | The agreement and project | "not assigned" / "not assigned" |
| `{{work_started_on}}` | The first work day | "not recorded" |
| `{{last_work_date}}` | The contractor's last work day (decision A10) | "not recorded" |
| `{{ready_for_use_on}}` | Entered by the Owner, an Admin or the Project manager | "not set", which blocks signing |
| `{{scope_summary[]}}` | Each roof section from the contract version: name, squares, pitch (measured or entered only). The values print with their units, as on the agreement (D02). | Never unknown: the certificate comes from an accepted version, and a version with an unmeasured priced section cannot be approved (`shared-fields-and-patterns.md`, section 4). |
| `{{product}}`, `{{colour}}` | Entered on the job | "not entered" |
| `{{change_orders[]}}` | Accepted change orders: number and one-line description, no amounts | "None." |
| `{{punch_items[]}}` | Each item: number, where, what, who fixes it, state ("open" or "done"), done date | "No punch items." |
| `{{permit_status}}` | The City permit's inspection status as recorded | "not recorded" |
| `{{clean_up_done}}` | The closeout checklist: yard, gutters and driveway checked for debris and nails | "not recorded" |
| `{{photos_count}}` | Closeout photos stored | "0 stored" |
| `{{manufacturer_registration}}` | The registration record | "Manufacturer registration: not entered" |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner or an Admin who signs for the company | Blank lines for a paper signing. |
| `{{#each signers}}` with `{{name}}` | Each customer signer on the agreement, for the signature lines | Blank lines for a paper signing. |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |
| `{{warranty_ready}}` | True when the workmanship warranty (D20) can be produced, which needs the labor warranty years set (decision A12a) | False |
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

# Certificate of Completion

- Certificate number: {{certificate_number}}, version {{certificate_version}}
- Customer: {{customer_names}}
- Property: {{property_address}}
- Agreement: {{agreement_number}}, contract version {{contract_version_number}} · Job number: {{job_number}}

## The work {{pending_counsel}}

<!-- drafted. The scope summary, the completion date and the last day of work (outline D19). Measured or entered values only. -->
We have finished the roofing work under the agreement and version above.

{{#each scope_summary}}
- {{section_name}}: {{squares}}, {{pitch}}
{{/each}}
- Product and color: {{product}}, {{colour}}
- Changes made by change order: {{#each change_orders}}{{number}} ({{description}}); {{/each}}

| | Date |
|---|---|
| Work started | {{work_started_on}} |
| Last day of work on the property | {{last_work_date}} |
| The roof was complete and ready for use | {{ready_for_use_on}} |

<!-- counsel to confirm (item 2). Plain words for the SDCL 15-2A-3 test (re-read 2026-11-17): the date "when construction is sufficiently completed so that the owner ... can occupy or use the improvement for the use it was intended". -->
"Ready for use" means the date the new roof was finished enough to protect the house as a roof should, even if small punch items were still open.

## Checks at completion

<!-- drafted. From the closeout checklist and the Attorney General's sign-off list (AG-1, re-read 2026-11-17). Each line prints the recorded state or "not recorded". -->
- City building permit inspection: {{permit_status}}
- Clean-up of the yard, gutters and driveway, including a nail sweep: {{clean_up_done}}
- Photos of the finished roof kept in your job file: {{photos_count}}
- {{manufacturer_registration}}

## Punch list

<!-- drafted. The punch items with their state (outline D19). -->
{{#if punch_items}}
| No. | Where | What needs doing | Who fixes it | State | Done on |
|---|---|---|---|---|---|
{{#each punch_items}}| {{number}} | {{location}} | {{description}} | {{fixer}} | {{state}} | {{done_on}} |
{{/each}}

We will finish every open item on this list. When they are all done, we give you a new version of this certificate.
{{else}}
No punch items.
{{/if}}

## What this certificate means {{pending_counsel}}

<!-- drafted. The recorded sentence (rule N18-12): physical completion, paperwork and the paid balance stay separate. -->
**Completion is not payment.** This certificate records that the physical work is done. Your final invoice shows any balance. Paying that balance is a separate step.

<!-- counsel to confirm (item 1). The draft avoids the word "accept" and keeps every right, so the signature cannot be read as giving up a later claim. -->
By signing, you say that you have seen the finished work and the punch list above. Signing does not give up any right you have under the agreement, the workmanship warranty, the manufacturer's warranty or the law.

<!-- drafted. Points to the warranty papers (D20; AG-1: written warranties for materials and workmanship before the final payment). -->
{{#if warranty_ready}}Your workmanship warranty starts on the "ready for use" date above. We give it to you with this certificate.{{else}}Your workmanship warranty starts on the "ready for use" date above. We will give it to you as a separate paper.{{/if}} The manufacturer's warranty on the roofing products is a separate paper from the manufacturer.

If you see a problem later, call us at {{company_phone}} or email {{company_email}}.

## Signatures

{{#each signers}}
Customer: {{name}}

Signature: ______________________________ Date: ____________________

{{/each}}

For {{company_display_name}}:

Name and role: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date: ____________________

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Certificate {{certificate_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->
