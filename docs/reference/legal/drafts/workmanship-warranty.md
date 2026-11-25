<!--
Document: D20, Workmanship warranty.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 7 and 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. The design lists the warranty wording as a row that waits on counsel, and the decisions file (2026-11-16, labor warranty years) says counsel confirms the printed wording, read against the manufacturer's own terms, before the first customer receives one. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". The only statute's words here are three sentences from 16 CFR 701.3, used as good practice. Everything else is "drafted" or "counsel to confirm".

Sources re-read for this draft on 2026-11-17:
- 16 CFR 700.1(h), https://www.law.cornell.edu/cfr/text/16/700.1 (re-read 2026-11-17): "warranties on services are not covered. Therefore, warranties which apply solely to a repairer's workmanship in performing repairs are not subject to the Act. Where a written agreement warrants both the parts provided to effect a repair and the workmanship in making that repair, the warranty must comply with the Act and the rules thereunder." 700.1(e) names "roofing" among materials that are consumer products when a consumer contracts for them for the improvement or repair of a home.
- 16 CFR 701.3(a), https://www.law.cornell.edu/cfr/text/16/701.3 (re-read 2026-11-17): the nine disclosures, "in a single document in simple and readily understood language", including the exact sentences quoted below for (a)(7), (a)(8) and (a)(9).
- 15 U.S.C. 2303(a), https://www.law.cornell.edu/uscode/text/15/2303 (re-read 2026-11-17): a covered written warranty must be "clearly and conspicuously" designated a "full (statement of duration) warranty" or a "limited warranty".
- 15 U.S.C. 2308(a) and (b), https://www.law.cornell.edu/uscode/text/15/2308 (re-read 2026-11-17): a supplier that gives a written warranty may not disclaim implied warranties, but may limit their duration to that of the written warranty "if such limitation is conscionable and is set forth in clear and unmistakable language and prominently displayed on the face of the warranty".
- 16 CFR 702.3, https://www.law.cornell.edu/cfr/text/16/702.3 (research step, 2026-11-17): warranty text available before the sale. Followed here as good practice; the warranty is shown before signing (the agreement, D02, points to it).
- SDCL 15-2A-3, https://sdlegislature.gov/api/Statutes/15-2A-3.html (re-read 2026-11-17): ten years after substantial completion for construction-deficiency actions. The research step (2026-11-17) read SDCL 15-2A-1 and recorded that a contractor who "expressly warranted or guaranteed the improvement for a longer time period" is outside that limit.
- AG-1, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17): the contract should give warranty details "with names and addresses of who is honoring them - the contractor, distributor, or manufacturer. The length of the warranty period and any limitations also should be spelled out." The same page lists, among warning signs, a contractor who "offers a lifetime warranty or long-term guarantee".
- Warranty research, `docs/research/labor-warranty.md` (2026-11-17): contractor workmanship warranties are typically one to five years (MKT-1, Maker C's own guidance page, read 2026-11-17; MKT-3, https://www.proremodeler.com/home-improvement/article/55186823/roofing-warranty-creep, 12 June 2015, read 2026-11-17; MKT-4, https://www.proremodeler.com/roofing-warranties-straightening-out-confusion, 22 September 2016, read 2026-11-17), and many manufacturers require the contractor to guarantee its work for at least two years (MKT-2, https://www.roofingcontractor.com/articles/100894-exploring-warranties-in-roofing, 6 June 2025, read 2026-11-17).

Why workmanship only. A warranty that covers only the company's installation work is outside the federal warranty act (700.1(h)). A warranty that also promised the materials would be inside it and would need the full federal form. So this warranty covers workmanship only, and the materials are covered by the manufacturer's own warranty, which is a separate paper (outline D20). The draft still follows the 701.3 disclosure list, as good practice, so a homeowner sees every term in one place.

Format rules: no statute sets a type size for a workmanship-only warranty. As good practice the draft follows the federal "clearly and conspicuously" standard (15 U.S.C. 2303(a)): the title "Limited Workmanship Warranty" prints at the top of the first page in bold, at least 14 point; the term in years prints in bold beside it; and any limit on implied warranties, if counsel adds one, prints on the face of the warranty in bold (15 U.S.C. 2308(b)).

Difference found against the outline: the outline says the warranty prints "Labor warranty: not set" while the years are unset. Decision A12a (signed 2026-11-16) says the warranty document is not generated while the years are unset, and closing lists "Warranty: labor years not set". This draft follows the decision: the app makes no customer copy while the years are unset. The pre-sale sample (below) prints "Workmanship warranty: not set" instead, so the customer can still read the terms before signing.
-->

# D20. Workmanship warranty (template draft)

## Drafting note (not printed)

**When the app makes one.**
- **Pre-sale sample.** The text is available before the sale (16 CFR 702.3, followed as good practice). The sample prints the terms with "Sample. Your own warranty is made when the work is complete." and the term approved on the quote, or "Workmanship warranty: not set".
- **The customer's warranty.** Made at closeout from the certificate of completion (D19). The Owner or an Admin signs it. It keeps the years it was written with, so a later change in Settings never changes it (decision A12a).

**The term.**
- The term is the labor warranty years approved for that quote version. The app does not invent a number.
- **The printed term.** `warranty_term` writes the years as "1 year" or "N years", never "1 years". The setting keeps its recorded name, `labor_warranty_years` (decision A12a).
- **One customer word.** The quote, the agreement and this warranty all call the promise the "workmanship warranty" (`shared-fields-and-patterns.md`, section 8). The quote and the agreement print "Workmanship warranty: 5 years", for example. Carson approved this choice with the drafts on 2026-11-17.
- **Decided 2026-11-17 (Carson's answer to question 58, "recommended on everything"):** a default of 5 years in Settings, changeable for the company and per quote. Carson's answer 9 (2026-11-17) asked for research toward an average. The research found one to five years typical, with ten as a premium offer, so 5 sits at the top of the usual range. Ten years is offered as the standard other choice, as Carson agreed on 2026-11-17. The value is entered as a company value at the first set-up, with that answer as its source, and a warranty keeps the years it was written with.
- The office warns, and never prints the warning, when someone types more than ten years: a written term longer than ten years extends the usual ten-year limit for construction claims (SDCL 15-2A-3; research step on 15-2A-1). The Attorney General also lists a "lifetime warranty or long-term guarantee" among warning signs (AG-1), so the app offers no "lifetime" choice.

**Options that are off by default.** Each needs Carson's choice and counsel's wording before it can be switched on. While off, the block does not print.
1. `limit_implied_warranties`: limits implied warranties to the warranty term. It must print on the face of the warranty in clear words (15 U.S.C. 2308(b)) with the 701.3(a)(7) sentence.
2. `limit_indirect_damages`: excludes incidental and consequential damages (for example, damage to ceilings or belongings from a leak). It prints with the 701.3(a)(8) sentence.
3. `requires_payment_in_full`: the warranty applies only after the balance is paid.
4. `transferable`: the warranty passes to a later owner of the house for the rest of the term. While off, the warranty states that it covers only the owners named, as 701.3(a)(1) asks a warrantor to disclose.

Section 5, "What can end this warranty early", reads from options 3 and 4, so it always agrees with sections 2 and 7. With `transferable` off, the sale of the property is the one thing that ends the whole warranty early. With it on, nothing ends the whole warranty early. With `requires_payment_in_full` on, section 5 adds that the warranty does not yet apply while the agreement is unpaid; that is a start condition, not an end, and it is stated in both places so the customer does not read section 6 alone.

**Counsel to confirm.**
1. All warranty wording (outline D20; decisions file, labor warranty years).
2. The label "Limited Workmanship Warranty". The draft uses "limited" because the warranty has limits, which is the accurate word if the federal act ever applies; counsel decides.
3. Whether to limit implied warranties, and whether to exclude indirect damages (options 1 and 2).
4. Whether the warranty should pass to a new owner (option 4), and whether it should depend on payment in full (option 3).
5. The exclusions list, especially wind and hail, ice dams, ventilation and existing decking.
6. Whether a South Dakota rule requires written notice of a defect before suit; the warranty research saw a search summary citing SDCL 21-1-16 but could not read it (not confirmed).
7. The response sentence ("within a reasonable time"). No number of days is drafted.
8. Section 5, "What can end this warranty early". The wording is the advisor's recommended clause (`docs/reference/legal/REVIEW.md`, section 5, item 7), with the transfer and payment-in-full options added.

**Things that cost money (not planned).** Any manufacturer program that charges a fee to enrol the company or to register a warranty needs Carson's yes. The warranty names the manufacturer's registration only when one was actually made.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{warranty_number}}` | Document numbering (NUM-1, format unset) | "not assigned" |
| `{{sample}}` | True for the pre-sale sample | False |
| `{{owner_names}}` | The customer signers who own the property, as entered | The customer copy is not made. |
| `{{property_address}}` | The property record | The customer copy is not made. |
| `{{agreement_number}}`, `{{job_number}}` | The agreement and project | "not assigned" / "not assigned" |
| `{{start_date}}` | The "ready for use" date on the certificate of completion (D19) | The customer copy is not made. The sample prints "the day your roof is complete and ready for use". |
| `{{labor_warranty_years}}` | The years approved for this quote version (the setting; used as a condition) | The customer copy is not made. The sample prints "Workmanship warranty: not set". |
| `{{warranty_term}}` | The same years, written "1 year" or "N years" | As `labor_warranty_years`. |
| `{{end_date}}` | The start date plus the years, Central time | Computed. The sample prints "set when the work is complete". |
| `{{scope_sections[]}}` | Each roof section we installed: name and squares (measured or entered only). The squares value prints with its unit, as on the agreement (D02). | Never unknown: the warranty comes from an accepted version, and a version with an unmeasured priced section cannot be approved (`shared-fields-and-patterns.md`, section 4). |
| `{{colour}}` | Entered on the job | "not entered" |
| `{{work_not_included[]}}` | The agreement's "Work not included" list | "None listed." |
| `{{manufacturer_registration}}` | The registration record | "Manufacturer registration: not entered" |
| `{{transferable}}`, `{{limit_implied_warranties}}`, `{{limit_indirect_damages}}`, `{{requires_payment_in_full}}` | Company settings, each off by default | Off |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner or Admin who signs | Blank lines for a paper signing. |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). The warrantor's name, address and phone are disclosures under 701.3(a)(5). | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company | "not set" |
| `{{document_fingerprint}}`, `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The stored document | Always present. |
| `{{pending_counsel}}` | Each clause's counsel status | " (pending counsel)" |

---

<!-- BEGIN PRINTED DOCUMENT. Body in regular type, 11 or 12 point. The title in bold, at least 14 point, at the top of the first page; the term in bold (good practice under 15 U.S.C. 2303(a), "clearly and conspicuously"). -->

<!-- drafted. Company identity block (rule S49; outline section 1). The warrantor's name, address and phone are disclosures under 701.3(a)(5). -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Limited Workmanship Warranty <!-- counsel to confirm: the label (item 2). -->

{{#if sample}}
**Sample. Your own warranty is made when the work is complete.**

{{#if labor_warranty_years}}**Term: {{warranty_term}} from the day your roof is complete and ready for use.**{{else}}**Workmanship warranty: not set.**{{/if}}
{{else}}
**Term: {{warranty_term}} from {{start_date}}, ending {{end_date}}.**
{{/if}}

- Warranty number: {{warranty_number}}
- Property: {{property_address}}
- Agreement: {{agreement_number}} · Job number: {{job_number}}

## 1. Who gives this warranty {{pending_counsel}}

<!-- drafted. AG-1: who honors each warranty. 701.3(a)(5): the warrantor's name and address. -->
{{seller_name}}, gives this warranty. We stand behind it ourselves. No manufacturer, supplier or crew gives this warranty.

## 2. Who it covers {{pending_counsel}}

<!-- drafted. 701.3(a)(1): disclose when the warranty is limited to the original purchaser. Option 4 (transferable) is off by default; counsel to confirm. -->
{{#if transferable}}
This warranty covers {{owner_names}}, the owners of the property when the work was done. If the property is sold during the term, it passes to the new owner for the rest of the term.
{{else}}
This warranty covers {{owner_names}}, the owners of the property when the work was done. It does not pass to a later owner of the property.
{{/if}}

## 3. What it covers {{pending_counsel}}

<!-- drafted. 701.3(a)(2). Workmanship only, so the warranty stays outside the federal act (16 CFR 700.1(h), re-read 2026-11-17). -->
This warranty covers our workmanship: the way we installed the roof. It covers the roof sections we installed on this job:

{{#each scope_sections}}
- {{section_name}}, {{squares}}
{{/each}}

If, during the term, a leak or other defect is caused by the way we installed the roof, this warranty covers it. Examples are flashing we installed that comes loose, shingles we installed that were not fastened the way the manufacturer's instructions require, and a leak at a part of the roof we installed.

## 4. What it does not cover {{pending_counsel}}

<!-- drafted; counsel to confirm the list (item 5). 701.3(a)(2): exclusions where needed for clarity. -->
This warranty does not cover:

- **The roofing products themselves.** A defect in the shingles, underlayment or other products is covered by the manufacturer's warranty, not by this one. See section 9.
- **Storms and other events.** Damage from hail, from wind stronger than the products are made to withstand, from falling trees or branches, from fire, or from other events we do not control.
- **Work by others.** Damage caused by anyone other than us or our crew, including work done on the roof after we finish, such as antennas, satellite dishes, solar panels, gutters or other attachments.
- **Parts of the house we did not replace.** The framing, any decking we did not replace, chimneys, skylights, walls and anything else outside our work. These items from your agreement were not part of our work: {{#each work_not_included}}{{item}}; {{/each}}
- **Conditions inside the house.** Condensation, moisture or ice build-up caused by attic ventilation or insulation that was not part of our work.
- **Lack of care.** Damage from walking on the roof, from blocked gutters, or from not reporting a problem when it was found.
- **Normal weathering and appearance.** Fading, color differences, stains, moss or algae, and normal wear.

## 5. What can end this warranty early {{pending_counsel}}

<!-- counsel to confirm (item 8). The advisor's recommended clause (docs/reference/legal/REVIEW.md, section 5, item 7), kept in step with options 3 and 4. -->
{{#if transferable}}
Nothing ends this whole warranty early. If the property is sold during the term, the warranty passes to the new owner for the rest of the term (section 2).
{{else}}
Nothing ends this whole warranty early except the sale of the property. If the property is sold during the term, this warranty ends on the day of the sale, because it does not pass to a new owner (section 2).
{{/if}}

A problem listed in section 4 is not covered, but the rest of this warranty stays in force.

If someone other than us repairs or changes a part of the roof we installed, this warranty no longer covers that part. It still covers the rest of the roof we installed.

{{#if requires_payment_in_full}}
This warranty does not apply until the agreement is paid in full (section 7). Once it is paid in full, the warranty covers the whole term from its start date.
{{/if}}

## 6. What we will do {{pending_counsel}}

<!-- drafted. 701.3(a)(3). The response sentence avoids a number of days (counsel item 7). -->
If something covered by this warranty goes wrong during the term, we will:

1. Come and look at it within a reasonable time after you tell us. If water is getting in, we will put on a temporary cover as soon as weather and safety allow.
2. Tell you in writing whether the problem is covered and, if it is not, why.
3. Repair the defect at no charge to you for our labor or for the materials the repair needs. If a repair will not fix it, we will replace the affected part of the roof we installed.

{{#if limit_indirect_damages}}
<!-- counsel to confirm (option 2, off by default). The second sentence is the statute's words: 16 CFR 701.3(a)(8), https://www.law.cornell.edu/cfr/text/16/701.3, re-read 2026-11-17. Do not edit. -->
**This warranty does not pay for damage to other property, such as ceilings, walls or belongings, or for other indirect losses caused by a defect.** Some States do not allow the exclusion or limitation of incidental or consequential damages, so the above limitation or exclusion may not apply to you.
{{/if}}

## 7. When it starts and how long it lasts {{pending_counsel}}

<!-- drafted. 701.3(a)(4). The start event is the "ready for use" date on the certificate of completion (D19). -->
This warranty starts on {{start_date}}, the day your roof was complete and ready for use, as shown on your certificate of completion. {{#if labor_warranty_years}}It lasts **{{warranty_term}}** and ends on {{end_date}}.{{else}}Workmanship warranty: not set.{{/if}} A repair under this warranty does not start a new term.

{{#if requires_payment_in_full}}
<!-- counsel to confirm (option 3, off by default). -->
This warranty applies once the agreement is paid in full.
{{/if}}

{{#if limit_implied_warranties}}
<!-- counsel to confirm (option 1, off by default). Must print on the face of the warranty in clear words (15 U.S.C. 2308(b), re-read 2026-11-17). The second sentence is the statute's words: 16 CFR 701.3(a)(7), re-read 2026-11-17. Do not edit. -->
**Any implied warranty on our workmanship lasts only as long as this warranty.** Some States do not allow limitations on how long an implied warranty lasts, so the above limitation may not apply to you.
{{/if}}

## 8. How to make a claim {{pending_counsel}}

<!-- drafted. 701.3(a)(5): a step-by-step claim procedure with the warrantor's name, mailing address and phone. -->
1. Tell us as soon as you can after you find the problem, and before the term ends. Call {{company_phone}}, email {{company_email}}, or write to {{company_display_name}}, {{seller_address}}.
2. Tell us your name, the property address, your warranty number ({{warranty_number}}) and what you see. Photos help.
3. Let us onto the property, and onto the roof, to inspect and repair it.
4. Keep this warranty and your certificate of completion.

Only {{company_display_name}}, or a crew we send, does warranty work. If someone else repairs the problem without asking us first, we cannot cover that repair, and section 5 explains what that means for the rest of the roof.

<!-- drafted. 701.3(a)(6): availability of an informal dispute settlement mechanism. None is offered. -->
We do not use an outside dispute settlement program.

## 9. The manufacturer's warranty {{pending_counsel}}

<!-- drafted. AG-1: who honors each warranty. Recorded: the registration number prints, or "Manufacturer registration: not entered" (outline D20). -->
The roofing products carry the manufacturer's own warranty, which is a separate paper. The manufacturer, not {{company_display_name}}, honors it. {{manufacturer_registration}}

## 10. Your rights under the law {{pending_counsel}}

<!-- statute's words, used as good practice: 16 CFR 701.3(a)(9), https://www.law.cornell.edu/cfr/text/16/701.3, re-read 2026-11-17. Do not edit. -->
This warranty gives you specific legal rights, and you may also have other rights which vary from State to State.

<!-- drafted. -->
Nothing in this warranty takes away a right you have under your agreement or under South Dakota law.

## Signature

For {{company_display_name}}:

Name and role: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date: ____________________

---

<!-- drafted. Page footer. -->
{{company_display_name}} · Warranty {{warranty_number}} · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->
