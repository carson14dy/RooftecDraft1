<!--
Document: D18, Lien waivers and releases (four forms).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: PROPOSAL ONLY, pending counsel. The repository's rule S39 says lien-waiver templates come from counsel (c-asphalt.md, "Numbering, waivers and liens"). These four forms are proposals for counsel to accept, change or replace. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". South Dakota sets no lien-waiver form, so there are no statute's words in this file. Every sentence is "drafted" or "counsel to confirm".

Sources re-read for this draft on 2026-11-17:
- SDCL 44-9-1, https://sdlegislature.gov/api/Statutes/44-9-1.html (research step, 2026-11-17): the lien for labor, skill, services and materials furnished for the "erection, alteration, repair, or removal of any building". A re-roof is within it.
- SDCL 44-9-15, https://sdlegislature.gov/api/Statutes/44-9-15.html (re-read 2026-11-17): "The lien shall cease at the end of one hundred twenty days after doing the last of such work, or furnishing the last item of such skill, services, material, or machinery, unless within such period a statement of the claim therefor be filed with the register of deeds of the county in which the improved premises are situated".
- SDCL 44-9-10 and 44-9-11, https://sdlegislature.gov/api/Statutes/44-9-10.html and https://sdlegislature.gov/api/Statutes/44-9-11.html (re-read 2026-11-17): a person who furnished items under a contract with the contractor may serve the owner "at any time" with a sworn account and notice of claim, and the owner "shall withhold from his contractor so much of the contract price as may be necessary to meet the claims". This is why the final forms carry the statement about crews and suppliers below.
- SDCL 44-9-21, https://sdlegislature.gov/api/Statutes/44-9-21.html (re-read 2026-11-17): a lien that was filed is released by a "satisfaction", signed before two witnesses or a notary. A waiver in this file is not a satisfaction. A filed lien needs the satisfaction in the lien pack (D22).
- AG-1, the Attorney General's construction guidance, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17): "Request Lien Wavers every time a payment is made." Before the final payment, check that "You have proof that all subcontractors and suppliers have been paid." And "Don't make the final payment or sign an affidavit of final release until you're satisfied."
- Research file, section 2 (2026-11-17): no South Dakota statute prescribes a lien-waiver form or makes a waiver mandatory (not confirmed outside chapter 44-9).

Format rules: none set by law. These forms are not filed with the county, so the recording format rules (SDCL 43-28-23, re-read 2026-11-17) do not apply. The draft uses 11-point regular type, with the warning box at the top of each unconditional form in bold so a signer cannot miss it.
-->

# D18. Lien waivers and releases (template draft)

## Drafting note (not printed)

**What these papers do.** A lien waiver is the company's signed statement that it gives up its right to claim a mechanic's lien on the property for the amount paid. It protects the homeowner. The Attorney General tells homeowners to ask for one with every payment (AG-1).

**The four forms.**

| Form | Use it when | The app allows it |
|---|---|---|
| 1. Conditional waiver on a progress payment | The customer is about to pay, or has paid but the payment has not cleared | At any time after the progress invoice is stored |
| 2. Unconditional waiver on a progress payment | The progress payment has cleared | Only after the ledger shows that payment settled (outline D18) |
| 3. Conditional waiver on the final payment | The customer is about to make the final payment | At any time after the final invoice is stored |
| 4. Unconditional waiver on the final payment | The final payment has cleared and the balance is $0.00 | Only after the ledger shows the final payment settled and the balance at $0.00 |

**Who signs.** The Owner or an Admin signs for the company. The app records the signer. No notary is needed for a waiver as drafted (no statute requires one; counsel to confirm).

**The same forms the other way round.** A crew or a supplier gives the company the matching form when the company pays them. The template's party fields swap: the "claimant" is the crew or supplier, and "paid by" is DeYoung Contracting. Those forms are kept in the job file. Before the company signs Form 4 for the customer, the app checks that every crew and supplier on the job has given the company a final waiver or is marked paid, and warns the Owner when one is missing (AG-1; SDCL 44-9-10).

**Why the conditional forms come first.** A conditional waiver takes effect only when the payment clears, so the company can hand it over at the moment of payment without giving up its rights on a check that later bounces. An unconditional waiver is final, so the app refuses to make one before the ledger shows the money settled.

**Counsel to confirm (all four forms; rule S39).**
1. Every sentence of all four forms.
2. Whether a waiver in South Dakota needs a notary, a witness, or any set wording to be effective.
3. The statement in Forms 3 and 4 that the company has paid or will pay every crew and supplier. It is a promise to the customer, and counsel decides how it should read.
4. Whether an unconditional final waiver should also waive claims other than the lien (the draft waives lien rights only, and keeps the company's contract rights, such as payment for later change orders).
5. What "exceptions" may be listed (for example, disputed extras) and how a listed exception affects the customer.
6. Whether a progress waiver should cover work "through" a date, or only the amount paid (the draft does both: the amount, for work through the date).

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{waiver_number}}` | Document numbering (NUM-1, format unset) | "not assigned" |
| `{{claimant_name}}`, `{{claimant_address}}` | The company's identity block, or the crew or supplier when the form runs the other way | Never unknown for the company's own forms. |
| `{{owner_names}}` | The property owner or owners as entered by a person on the job (never filled from public data) | "owner not recorded", which blocks the form |
| `{{paid_by}}` | The payer on the payment record | "payer not recorded", which blocks the form |
| `{{property_address}}` | The property record | "address not recorded", which blocks the form |
| `{{legal_description}}` | The property's legal description as entered | "legal description not entered" (prints; does not block) |
| `{{agreement_number}}`, `{{job_number}}` | The agreement and project | "not assigned" / "not assigned" |
| `{{invoice_number}}`, `{{receipt_number}}` | The invoice the payment answers, and its receipt once settled | "not assigned" / "no receipt yet" (conditional forms only) |
| `{{payment_amount}}` | The amount of this payment | The form is not issued. |
| `{{tender}}` | The tender as a word ("check" and so on) | The words "by ..." are left out. |
| `{{through_date}}` | The last day of work covered by this payment, entered by the Owner or an Admin | The progress forms are not issued. |
| `{{total_paid_to_date}}` | The ledger | Computed. |
| `{{exceptions[]}}` | Amounts or items expressly not waived, as entered | "None." |
| `{{settled_on}}` | The ledger's settled date for this payment | Unconditional forms are not issued without it. |
| `{{claimant_signer_name}}`, `{{claimant_signer_role}}` | The person who signs for the claimant: the Owner or an Admin on the company's own forms (the same person as `company_signer_name`), or the crew's or supplier's signer when the form runs the other way | Blank lines for a paper signing. |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company | "not set" |
| `{{document_fingerprint}}`, `{{rules_pack_version}}` | The stored document | Always present. |
| `{{pending_counsel}}` | Each clause's counsel status | " (pending counsel)" |

---

## Shared parts (printed on every form)

In each form below, `{{identity_block}}`, `{{facts_block}}`, `{{signature_block}}` and `{{footer}}` stand for the shared part of that name, printed in full at that place.

<!-- drafted. The identity block and the facts block print at the top of each form, then the form's own wording, then the signature block and footer. -->

**Identity block**

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

**Facts block**

<!-- drafted. Each form names the property, the owner, the payer, the amount, the through-date and the invoice it belongs to (outline D18). -->
- Waiver number: {{waiver_number}}
- Claimant (the party giving up lien rights): {{claimant_name}}, {{claimant_address}}
- Property: {{property_address}}
- Legal description: {{legal_description}}
- Owner of the property: {{owner_names}}
- Paid by: {{paid_by}}
- Agreement: {{agreement_number}} · Job number: {{job_number}}
- Invoice: {{invoice_number}} · Receipt: {{receipt_number}}

**Signature block**

<!-- drafted. Signed by the Owner or an Admin for the company (outline D18). -->
Signed for the claimant:

Name and role: {{claimant_signer_name}}, {{claimant_signer_role}}

Signature: ______________________________ Date: ____________________

**Footer**

{{company_display_name}} · Lien waiver {{waiver_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

---

<!-- BEGIN PRINTED DOCUMENT, FORM 1. Regular type, 11 point. -->

# Form 1. Conditional Waiver and Release on Progress Payment {{pending_counsel}}

{{identity_block}}

{{facts_block}}

<!-- drafted; counsel to confirm the whole form (rule S39). -->
**The payment this waiver is for:** {{payment_amount}}{{#if tender}} by {{tender}}{{/if}}, for work and materials furnished through {{through_date}}.

**What this waiver does.** When the claimant has received this payment and it has cleared, the claimant gives up and releases any mechanic's lien right it has on the property above for work and materials furnished through {{through_date}}, up to the amount of this payment.

**The condition.** This waiver takes effect only when the payment has actually been received and has cleared. If the payment is not made, or a check is returned unpaid, this waiver has no effect.

**What this waiver does not cover.**
- Work or materials furnished after {{through_date}}.
- Amounts not yet paid under the agreement, including later payments and approved change orders.
- These exceptions: {{exceptions}}

{{signature_block}}

{{footer}}

<!-- END PRINTED DOCUMENT, FORM 1 -->

---

<!-- BEGIN PRINTED DOCUMENT, FORM 2. Regular type, 11 point; the warning box in bold. -->

# Form 2. Unconditional Waiver and Release on Progress Payment {{pending_counsel}}

<!-- drafted. A plain warning to the signer. No statute requires it; it is there so nobody signs this form before the money is in. -->
**Notice to the person signing: This waiver is unconditional. Sign it only after the payment below has been received and has cleared.**

{{identity_block}}

{{facts_block}}

<!-- drafted; counsel to confirm the whole form (rule S39). -->
**The payment this waiver is for:** {{payment_amount}}{{#if tender}} by {{tender}}{{/if}}, received and cleared on {{settled_on}}, for work and materials furnished through {{through_date}}.

**What this waiver does.** The claimant has been paid the amount above. The claimant gives up and releases any mechanic's lien right it has on the property above for work and materials furnished through {{through_date}}, up to the amount of this payment.

**What this waiver does not cover.**
- Work or materials furnished after {{through_date}}.
- Amounts not yet paid under the agreement, including later payments and approved change orders.
- These exceptions: {{exceptions}}

{{signature_block}}

{{footer}}

<!-- END PRINTED DOCUMENT, FORM 2 -->

---

<!-- BEGIN PRINTED DOCUMENT, FORM 3. Regular type, 11 point. -->

# Form 3. Conditional Waiver and Release on Final Payment {{pending_counsel}}

{{identity_block}}

{{facts_block}}

<!-- drafted; counsel to confirm the whole form (rule S39). -->
**The final payment this waiver is for:** {{payment_amount}}{{#if tender}} by {{tender}}{{/if}}. With this payment, the total paid under the agreement will be {{total_paid_to_date}}.

**What this waiver does.** When the claimant has received this final payment and it has cleared, the claimant gives up and releases every mechanic's lien right it has on the property above for all work and materials it furnished for this job.

**The condition.** This waiver takes effect only when the final payment has actually been received and has cleared. If the payment is not made, or a check is returned unpaid, this waiver has no effect.

<!-- counsel to confirm. A promise about the claimant's own crews and suppliers, because they may serve the owner with a notice of claim (SDCL 44-9-10, re-read 2026-11-17) and the Attorney General tells owners to get proof that they were paid (AG-1). -->
**Crews and suppliers.** When this payment clears, the claimant will have paid, or will pay from it, every crew and supplier that furnished labor or materials for this job through the claimant.

**What this waiver does not cover.** These exceptions: {{exceptions}}

{{signature_block}}

{{footer}}

<!-- END PRINTED DOCUMENT, FORM 3 -->

---

<!-- BEGIN PRINTED DOCUMENT, FORM 4. Regular type, 11 point; the warning box in bold. -->

# Form 4. Unconditional Waiver and Release on Final Payment {{pending_counsel}}

<!-- drafted. -->
**Notice to the person signing: This waiver is unconditional and final. Sign it only after the final payment has been received and has cleared and the balance is $0.00.**

{{identity_block}}

{{facts_block}}

<!-- drafted; counsel to confirm the whole form (rule S39). -->
**The final payment:** {{payment_amount}}{{#if tender}} by {{tender}}{{/if}}, received and cleared on {{settled_on}}. Total paid under the agreement: {{total_paid_to_date}}. Balance: $0.00.

**What this waiver does.** The claimant has been paid in full for this job. The claimant gives up and releases every mechanic's lien right it has on the property above for all work and materials it furnished for this job.

<!-- counsel to confirm (as Form 3). -->
**Crews and suppliers.** The claimant has paid every crew and supplier that furnished labor or materials for this job through the claimant.

**What this waiver does not cover.** These exceptions: {{exceptions}}

<!-- drafted. Separates the lien waiver from the warranty and from a filed lien (SDCL 44-9-21, re-read 2026-11-17). -->
**Other papers.** This waiver does not change the workmanship warranty, which is a separate paper. If a lien statement was ever filed for this job, it is released by a separate satisfaction of lien filed with the county.

{{signature_block}}

{{footer}}

<!-- END PRINTED DOCUMENT, FORM 4 -->
