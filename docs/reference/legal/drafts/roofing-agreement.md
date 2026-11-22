# D02. Roofing agreement (template draft)

## Drafting note (not printed)

This note is for Carson and for counsel. Nothing above the line "BEGIN PRINTED DOCUMENT" prints on the customer's copy.

Drafted 2026-11-17 by the drafting session with the advisor's outline (`docs/reference/legal/OUTLINE.md`, D02), and revised the same day for the advisor's review (`docs/reference/legal/REVIEW.md`, must-fix 3, 4, 5, 8 and 9). The shared field names, identity block, footer and unknown words are in `shared-fields-and-patterns.md`. This is a draft that Carson approved on 2026-11-17 as a template for practice mode. It is not legal advice. A lawyer's review is recommended before a real customer signs it, and that review costs money, so it needs Carson's yes.

### How to read this template

- `{{field}}` is a value the app fills from the job. The field table at the end says where each value comes from and the plain words that print when it is unknown. Nothing unknown prints as 0 or $0.00.
- `{{#if name}} ... {{/if}}` is a block that prints only when the condition is true. `{{#each list}} ... {{/each}}` repeats for each item.
- `{{pending_counsel}}` prints the words "(pending counsel)" until counsel approves that clause, and prints nothing after. It never appears inside a statute's words.
- Each clause carries an HTML comment that names its wording class. A class comment covers every sentence up to the next class comment.
  - "statute's words": copied word for word from the law. Never edit. The source address and the date it was re-read are in the comment.
  - "drafted": written for this template from the outline. Carson approved it on 2026-11-17; counsel's review is recommended.
  - "counsel to confirm": a point the research could not settle. The text is the safe default from the outline, and the point is on the list below.
- The app shows no setting codes (such as constant IDs) on the printed page. They appear only in these comments.

### Format rules the law sets for this document

- The door-to-door statement in section 19 prints in bold type of at least 10 points, in immediate proximity to the space where the customer signs (SDCL 37-24-5.3(1), https://sdlegislature.gov/api/Statutes/37-24-5.3.html, re-read 2026-11-17; 16 CFR 429.1(a), https://www.law.cornell.edu/cfr/text/16/429.1, re-read 2026-11-17). The template prints it directly above each customer signer's signature line.
- On a storm or insurance job, the 72-hour statement in section 19 prints in bold type of at least 10 points, and the customer must have it before signing (SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html, re-read 2026-11-17).
- The agreement shows the date of the transaction and the seller's name and address (SDCL 37-24-5.3(1); 16 CFR 429.1(a)).
- The agreement is in the same language as the sales talk (16 CFR 429.1(a)). The app's documents are English only. If the sales talk was held in another language, this English agreement cannot be the paper of record for that sale (outline section 8, question 3; approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)).
- The customer gets a fully completed copy of the agreement at signing (SDCL 37-24-5.3(1); 16 CFR 429.1(a)). The safe default is a paper copy handed over at the door.
- The paper copy handed over at signing shows the real date of the transaction and the real cancel-by date. "Set when you sign" and "printed on the notice when you sign" may print on a preview only, marked "Preview, not for signing". When the signing day changes, for example because a second signer signs on a later day, the app prepares the agreement and the whole notice set again with the new date and hands the new set to every signer (`shared-fields-and-patterns.md`, section 6).
- The notice of cancellation (D07, two copies) is attached to every agreement. On a storm or insurance job, the storm notice of cancellation (D08, two copies) is also attached. Both are owned by drafting group B, in `notice-of-cancellation-door-to-door.md` and `notice-of-cancellation-storm-damage.md` in this folder. Shared field names (`transaction_date`, `cancel_by_date`, `agreement_number`, `rules_pack_version`, `city_licence_number`, `state_excise_licence_number`) match those files. Because both forms are attached, the last sentence of the door-to-door statement needs no change (16 CFR 429.1(a)).

### Only measured values reach the customer

An agreement cannot be prepared while any priced section of the quote version would print "area not measured" or "pitch not measured", and the quote version itself cannot be approved in that state (invariant 3, rule R8; D01). A section that was not measured is not priced. It belongs under "Work not included", with its reason, for example "Garage roof: not measured, so not priced in this agreement." So on an agreement every line under section 3 shows a measured area and pitch.

### The price sentence

Under the total in section 4, one sentence tells the customer that the total is the full price and that any contractor's excise tax is inside it and is never added on top. A contractor may list the excise and use tax as a separate line, and that line "is a part of the contractor's total bill" (SDCL 10-46A-12, re-read 2026-11-17). While the excise setting is unset (constants MNY-4), "Contractor's excise tax: not set" could otherwise read as a tax that might be added later. The sentence is drafted for the accountant to confirm.

### What never appears in this document

- Any waiver of a right to cancel, and any confession of judgment (SDCL 37-24-5.5, https://sdlegislature.gov/api/Statutes/37-24-5.5.html, re-read 2026-11-17; 16 CFR 429.1(d)).
- Any promise to pay, waive or rebate an insurance deductible (SDCL 37-24-50, https://sdlegislature.gov/api/Statutes/37-24-50.html, re-read 2026-11-17).
- The words "licensed", "bonded" or "insured" while the license, bond and insurance lines are not set.
- Cost, overhead, margin, a labor rate, a supplier price, a payment reference, a store name or a brand name. A product name prints only when a person entered it on this job.
- Any draft, inferred or illustrative value.
- The sentence "or within 72 hours of signing, whichever is later".

### Counsel to confirm (the lawyer's list for this document)

1. The party line "Carson DeYoung, doing business as DeYoung Contracting". The form of the business (sole proprietorship or company) is not confirmed (SDCL 37-11-1, https://sdlegislature.gov/api/Statutes/37-11-1.html, research step 2026-11-17).
2. The deposit amount against the cancellation window. The installment amounts are not set yet.
3. Whether a late-payment charge or interest may be stated, and at what rate. Not researched, so no such clause is drafted.
4. Whether to add clauses on disputes, attorney's fees, the county for any court case, or ending the agreement for the other side's default. None is drafted.
5. Whether a notice of lien rights to the owner should print. No statute requiring one was found, so none is drafted.
6. The meaning of "midnight" and the day counting used for the cancel-by date.
7. Which day is the date of the transaction when two signers sign on different days.
8. The sentence that makes each customer signer responsible for the whole agreement (section 2).
9. The signer-authority sentence and its effect when a tenant or other non-owner signs (section 2).
10. The property-damage sentence (section 12).
11. The hidden-conditions clause (section 8), including how it reads once unit prices and a limit are set.
12. The plain-English sentence in section 14 that tells the customer a contract is void if a roofer promises to pay or rebate a deductible.
13. Whether quote acceptance (D01) already forms a contract signed at the home.
14. Whether the paper copy at the door may be replaced by an emailed copy for a customer who consented to electronic records (D10).
15. Whether checks may be made out to the trade name "DeYoung Contracting" (also a question for Carson's bank).
16. The restocking-fee and emergency-repair terms on a storm cancellation. This agreement does not restate them; the storm notice (D08, group B) carries the law's words. Emergency work under a separate authorization (D12) is never part of this agreement.
17. The two lines in section 15 that print the storm answer and the insurance answer, and the sentence that an unknown answer is treated as yes for the storm notice.

### Approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)

- An unknown storm or insurance answer is treated as yes, so the storm statement and the storm notice print (outline section 3 and section 8, question 4).
- The app does not let this agreement leave practice mode while any of these print "not set": the total price, the extras, the payment schedule, the price-valid-until date or the workmanship warranty term. A real customer would otherwise sign a contract with blanks in its money terms. "Extras: None." is an answer and does not block; "Extras: not set" does.
- The start-of-work promise in section 6 and the Owner override of the order hold (constants CLK-7) must agree. The recorded hold lets the Owner override it with a reason. The printed promise allows only emergency work under a separate written authorization. Carson took the default on 2026-11-17 (Q53): the engine override stays as recorded, and the app offers it only after both cancellation windows end. So the override is not offered on a job whose papers carry the promise while the time to cancel that starts at signing is open. After that time has passed, the override may still release the rest of the hold, such as an unset mail grace (constants CLK-6). If Carson wants the override available inside the window, the promise has to say when it may be used, and counsel reviews that sentence. This question was settled by Carson on 2026-11-17 (`docs/reference/legal/REVIEW.md`, "Fixes applied", item 5, and section 11).
- The customer word for the warranty is "workmanship warranty" on every document (`shared-fields-and-patterns.md`, section 8).
- By Carson's answer of 2026-11-17 (Q59) a real agreement stays in practice mode until both license numbers are entered in Settings (outline section 9).
- Spelling: the printed words are "license" and "color". Carson took the recommended spelling on 2026-11-17 (question 56), and the build applied it once from the list in `shared-fields-and-patterns.md`, section 9.

### Sources

All read on 2026-11-17. "Re-read" means the drafter read the primary text again on that day while drafting.

- SDCL 37-24-5.3, re-read: https://sdlegislature.gov/api/Statutes/37-24-5.3.html
- SDCL 37-24-5.4, re-read: https://sdlegislature.gov/api/Statutes/37-24-5.4.html
- SDCL 37-24-5.5, re-read: https://sdlegislature.gov/api/Statutes/37-24-5.5.html
- SDCL 37-24-50, re-read: https://sdlegislature.gov/api/Statutes/37-24-50.html
- SDCL 37-24-51, re-read: https://sdlegislature.gov/api/Statutes/37-24-51.html
- SDCL 10-46A-12, re-read: https://sdlegislature.gov/api/Statutes/10-46A-12.html
- 16 CFR 429.1, re-read on Cornell's copy: https://www.law.cornell.edu/cfr/text/16/429.1
- AG-1, the Attorney General's construction guidance, re-read: https://consumer.sd.gov/fastfacts/construction.aspx
- CITY-3, the Sioux Falls building permit questions page (research step): https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs
- DOR-1, the Department of Revenue's Contractor's Excise Tax Guide, July 2025 (research step): https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf
- Repository rules (read only): `docs/spec/c-asphalt.md` and `packages/domain/src/agreement-document.ts` in `/home/user/siouxfallsapp`.

---

<!-- BEGIN PRINTED DOCUMENT -->

<!-- drafted. Company identity block (rule S49). Values are DeYoung Contracting's as recorded: legal name and address, answers file 2026-11-16, Q18; phone and email, answers file 2026-11-17, item 18 ("for now"). The license lines read from Settings and print "not set" until Carson enters a number. -->
**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (counsel list, item 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

# Roofing Agreement

<!-- statute's words requirement: the date of the transaction and the seller's name and address must show (SDCL 37-24-5.3(1); 16 CFR 429.1(a), both re-read 2026-11-17). The labels around them are drafted. -->
- Date of this transaction: {{transaction_date}}
- Seller: {{seller_name}}, {{seller_address}}
- Agreement number: {{agreement_number}}
- Job number: {{job_number}}
- Made from quote version {{quote_version_number}}, approved on {{quote_approved_on}}. Quote fingerprint: {{quote_fingerprint}}

## 1. The words we use {{pending_counsel}}

<!-- drafted. Group A owns these defined words; groups B and C use them. -->
In this agreement, "you" means each person who signs below as the customer. "We", "us" and "the company" mean {{seller_name}}. "The property" is the house at the address in section 2. "The work" is the roofing work described in section 3, together with any change made by a signed change order. "This agreement" means this document, the attachments listed in section 18 and every signed change order.

## 2. The property and who is signing {{pending_counsel}}

<!-- drafted. Fields from the agreement's signer records and the ownership check (rule C12). -->
- Property: {{property_address}}
{{#each signers}}
- Customer signer: {{name}} ({{relationship}})
{{/each}}
- Ownership checked: {{owner_check_source}} on {{owner_check_date}}

<!-- counsel to confirm: signer authority (counsel list, item 9). The app warns the company, before signing, when a signer is a tenant or other non-owner (rule C12); that warning is a screen message and does not print. -->
Each person who signs as the customer states that he or she owns the property, or has the written permission of every owner to order this work.

<!-- counsel to confirm: responsibility of more than one signer (counsel list, item 8). -->
If more than one person signs as the customer, each of you is responsible for the whole agreement.

## 3. The work {{pending_counsel}}

<!-- drafted. The scope, extras and "Work not included" print exactly as on the approved quote version (rule: accepted versions never change, invariant 2). Only measured or entered values print (invariant 3, rule R8). -->
We will remove the old roofing and install a new roof on the sections listed below, as described in quote version {{quote_version_number}}.

A "square" is 100 square feet of roof surface. "Pitch" is how many inches the roof rises for every 12 inches it runs.

{{#each sections}}
- {{section_name}}: {{system}}, {{squares}}, {{pitch}}
{{/each}}

**Materials.** <!-- drafted. The Attorney General recommends a materials list with brand, color and size, and a line on who chooses items later (AG-1, https://consumer.sd.gov/fastfacts/construction.aspx, re-read 2026-11-17). Product names print only as entered on this job. -->
- Shingle product: {{product}}
- Color: {{colour}}
{{#each material_lines}}
- {{line_name}}: {{line_detail}}
{{/each}}
- Items still to be chosen: {{items_to_choose}}. You choose them, and we record your choice on a signed selection sheet before we order. A choice that changes the price is made by change order.

**Extras.**
{{#if extras_none}}
None.
{{else}}{{#if extras_set}}
{{#each extras}}
- {{extra_name}}: {{extra_amount}}
{{/each}}
{{else}}
Extras: not set
{{/if}}{{/if}}

**Work not included.** <!-- drafted; the section itself is a recorded rule (c-asphalt.md, "Customer documents"). -->
The following is not part of this agreement:
{{#each work_not_included}}
- {{item}}: {{reason}}
{{/each}}

## 4. The price {{pending_counsel}}

<!-- drafted. Amounts print exactly as on the quote version. -->
- Roof replacement: {{roof_price}}
- Extras: {{#if extras_none}}None.{{else}}{{extras_total}}{{/if}}
- Contractor's excise tax: {{excise_line}} <!-- drafted. A contractor may list the contractor's excise tax and any use tax as a separate line, and that line is part of the total bill (SDCL 10-46A-12, https://sdlegislature.gov/api/Statutes/10-46A-12.html, re-read 2026-11-17). The accountant confirms the treatment (constants MNY-4). While the setting is unset the line prints "not set". -->
- **Total contract price: {{total_price}}**

The total is the full price for the work. Any contractor's excise tax is inside the total and is never added on top.
<!-- drafted; for the accountant to confirm. SDCL 10-46A-12 (re-read 2026-11-17): the excise and use tax line "is a part of the contractor's total bill". Prints on every agreement, also while the excise line reads "not set" (drafting note, "The price sentence"). -->

The total covers everything in section 3. It changes only by a signed change order, or by hidden-condition work under section 8.

## 5. How and when you pay {{pending_counsel}}

<!-- drafted. Three installments are a recorded rule (constants MNY-6). Amounts and due points are unset (MNY-7); counsel checks the deposit against the cancellation window (counsel list, item 2). While unset, the whole list below is replaced by the one line "Payment schedule: not set". -->
{{#if payment_schedule_set}}
You pay the total in three payments:
{{#each installments}}
- {{installment_name}}: {{installment_amount}}, due {{due_upon}}
{{/each}}
{{else}}
Payment schedule: not set
{{/if}}

<!-- drafted. The pay line from the outline (D15). A card or bank payment line prints only after Carson approves the fees (outline section 7). -->
Pay by check to {{company_display_name}}.

We send you an invoice for each payment and give you a receipt for each payment we receive. An invoice is a request for payment. It is not proof that you have paid.

<!-- drafted. The Attorney General tells homeowners to ask for a lien waiver every time a payment is made (AG-1, re-read 2026-11-17). -->
You may ask us for a lien waiver each time you make a payment. A lien waiver is a signed paper in which we give up our right to claim a lien on your property for the amount you paid.

## 6. Dates {{pending_counsel}}

<!-- drafted. "Start date: set after the cancellation period" is the repository's recorded line. Estimated dates are recommended by AG-1. Material orders and dispatch stay on hold until the cancellation time has passed (rule S32). -->
- Start date: set after the cancellation period.
- Estimated time on site once work starts: {{estimated_work_days}}
- Estimated completion: {{estimated_completion}}

We do not order materials or start work under this agreement until the time to cancel that starts when this agreement is signed has ended. Emergency work that you ask for in writing under a separate emergency authorization is not part of this agreement. We will tell you the start date as soon as it is set. <!-- counsel to confirm. The Owner override of the order hold (constants CLK-7; rule S32) was settled by Carson taking the default on 2026-11-17 (Q53): the engine override stays as recorded and is offered only after both cancellation windows end, so it is not offered while this time to cancel is open. -->

We do not tear off a roof in rain, high wind, or other weather that is not safe for the work or for your house. Weather can move the start date and the finish date. When it does, we tell you the new dates.

## 7. Permit {{pending_counsel}}

<!-- drafted. Sioux Falls requires a building permit for re-shingling (CITY-3, research step, read 2026-11-17). The Attorney General says a competent contractor gets the needed permits before starting (AG-1, re-read 2026-11-17). -->
We get the City of Sioux Falls building permit for this work before we start, and we arrange the City's inspection. The permit fee is {{permit_fee_treatment}}.

## 8. Hidden conditions {{pending_counsel}}

<!-- counsel to confirm (counsel list, item 11). Rule C14: hidden conditions inside a pre-authorized limit post at the contract unit price with photos and are not change orders; above the limit a change order is needed. The unit prices and limit are unset (constants PRC-10), so the second branch prints today. -->
Some problems cannot be seen until the old roofing is off, such as rotten or broken roof deck boards. If we find one, we cover the open area against the weather, take photos, and show them to you.

{{#if hidden_condition_prices_set}}
We replace damaged roof deck at these unit prices, up to the limit below, without a change order. We show you the photos and the count on your invoice.
{{#each hidden_condition_prices}}
- {{item}}: {{unit_price}} per {{unit}}
{{/each}}
- Limit without a change order: {{hidden_condition_limit}}

Any hidden-condition work above that limit needs a signed change order first.
{{else}}
Hidden-condition unit prices: not set. We do no hidden-condition work that adds to the price unless you first sign a change order for it.
{{/if}}

## 9. Material price changes {{pending_counsel}}

<!-- drafted. The material price change rule is unset (constants CLK-11), so this line prints "not set" and no escalation clause prints (outline D02). -->
Material price changes: {{material_price_change_rule}}

## 10. Changes to the work {{pending_counsel}}

<!-- drafted. The first sentence is the repository's recorded line. A change order is a new version that amends the accepted version (decision D1, signed 2026-11-16). When a change moves the total, the deposit and progress payments stay the same and the final payment absorbs the change (decision D2, signed 2026-11-16). The AG recommends that the contract say how change orders are handled (AG-1). -->
Changes to the work are made only by a signed change order.

A change order lists what is added or removed and shows the contract price before the change, the amount of the change, and the contract price after the change. You and we both sign it. Any change in price is added to or taken off your final payment. Your deposit and progress payments stay the same.

Nobody on the crew can agree to a change for us.

## 11. Your part {{pending_counsel}}

<!-- drafted (outline D02, "the customer's part"). -->
- Give us and the crew access to the roof, the driveway and the yard on work days.
- Move vehicles out of the driveway and away from the house before the crew arrives.
- Keep children and pets away from the work area and inside while the crew works.
- Cover or move items in the attic and in rooms under the roof. Tear-off can shake dust and small debris loose.
- Take down pictures and shelves on walls under the roof, which can shake during the work.
- Tell us before we start about anything we should know, such as a skylight, a satellite dish, solar panels, or underground lines near the driveway.

## 12. Our part: protection and clean-up {{pending_counsel}}

<!-- drafted. The AG recommends the contract say what is included, including clean-up and hauling (AG-1, re-read 2026-11-17). -->
- We protect your landscaping, walls and windows during tear-off as well as the site allows.
- We clean up each work day, and we sweep the yard and driveway with a magnet for nails when the job is done.
- Removal and disposal of the old roofing: {{disposal_treatment}}

<!-- counsel to confirm: the property-damage sentence (counsel list, item 10). -->
If you believe our work damaged your property, tell us as soon as you can. We will look at it with you and repair the damage we caused.

## 13. Warranties {{pending_counsel}}

<!-- drafted. The workmanship warranty is a separate document (D20, group C). The AG recommends stating who honors each warranty, its length and its limits (AG-1). The federal rule that warranty terms be available before a sale covers product warranties (16 CFR 702.3, research step, https://www.law.cornell.edu/cfr/text/16/702.3); the outline follows it as good practice. -->
- **Our workmanship.** Workmanship warranty: {{warranty_term}}. Our workmanship warranty covers our installation work only, on the terms written in it. You may read it before you sign, and we give you your copy when the work is complete.
- **The materials.** The roofing products carry the manufacturer's own warranty, which is a separate document from the manufacturer. We do not add to it. When the manufacturer offers registration at no charge, we register the warranty for you and give you the registration record. Manufacturer registration: {{manufacturer_registration}}

## 14. Insurance deductibles {{pending_counsel}}

<!-- drafted from the statute; this paragraph prints on every agreement (outline D02). SDCL 37-24-50 (re-read 2026-11-17): "No contractor providing residential roofing goods and services to any person or entity may advertise or promise to pay or rebate all or part of any applicable insurance deductible. If a contractor violates this section, any contract entered into between the contractor and that person or entity is null and void." The statute gives no required wording, so this is drafted. The app refuses a discount equal to the deductible (c-asphalt.md, "Insurance-funded jobs"). -->
We do not advertise or promise to pay or rebate all or any part of an insurance deductible. If an insurance claim pays for any of this work, you pay your own deductible. We will not cover it by a lower price, a credit, a gift, a payment or in any other way.

<!-- counsel to confirm: this plain-English summary of the statute's consequence (counsel list, item 12). -->
South Dakota law makes a roofing contract void if the roofer promises to pay or rebate any part of the customer's insurance deductible.

## 15. Storm damage and insurance {{pending_counsel}}

<!-- counsel to confirm (counsel list, item 17). The outline lists both answers as agreement fields. Each prints "yes", "no" or "unknown". Unknown-as-yes: approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11) (outline section 3). -->
- Is this work to repair storm damage? {{storm_answer}}
- Is insurance paying for any of this work? {{insurance_answer}}

An answer of "unknown" is treated as "yes" for the storm damage notice, so you get that notice and its right to cancel.

<!-- drafted. Prints only when the job is marked insurance-funded. The addendum is D03. -->
{{#if insurance_funded}}
Insurance is paying part or all of this work. The insurance-funded job addendum, signed with this agreement, is part of this agreement.
{{/if}}

## 16. Your right to cancel {{pending_counsel}}

<!-- drafted. A pointer to the attached statutory notices. It does not restate the notices' terms, to avoid misstating the right (SDCL 37-24-5.3(3), re-read 2026-11-17; 16 CFR 429.1(f)). The bold statements the law requires are in section 19, next to your signature. -->
You have the right to cancel this agreement as explained in the attached notice of cancellation{{#if storm_notice_required}} and the attached notice of cancellation for storm damage roofing contracts{{/if}}. Each notice comes in two copies. Keep one copy. To cancel, sign and date the other copy and mail or deliver it to us at the address on the notice, or send us any other written notice that you do not want to go ahead.

Cancel-by date printed on your door-to-door notice: {{cancel_by_date}}. <!-- drafted. The date is the one the seller writes on the notice, no earlier than the third business day after the transaction (SDCL 37-24-5.4(2) and 16 CFR 429.1(c), re-read 2026-11-17). The draft does not explain "midnight" in its own words; counsel list, item 6. -->

<!-- drafted; it supports SDCL 37-24-5.5 and 16 CFR 429.1(d), which forbid any waiver of the right to cancel. -->
Nothing in this agreement takes away or limits any right to cancel that the law gives you.

## 17. Electronic copies {{pending_counsel}}

<!-- drafted. Electronic delivery needs the customer's prior consent (15 U.S.C. 7001(c), research step, https://www.law.cornell.edu/uscode/text/15/7001; SDCL 53-12-8, research step, https://sdlegislature.gov/api/Statutes/53-12-8.html). The consent card is D10 (group B). -->
We give you paper copies of this agreement and the notices when you sign. We send you documents electronically only if you have agreed to receive them that way, and you can ask for paper at any time.

## 18. The whole agreement {{pending_counsel}}

<!-- drafted. The AG recommends that verbal promises be written into the contract (AG-1, re-read 2026-11-17). -->
This agreement is made up of:
- this document;
- the notice of cancellation, two copies;
{{#if storm_notice_required}}
- the notice of cancellation for storm damage roofing contracts, two copies;
{{/if}}
{{#if insurance_funded}}
- the insurance-funded job addendum;
{{/if}}
{{#if selection_sheet}}
- the material and color selection sheet dated {{selection_sheet_date}};
{{/if}}
- every change order that you and we both sign later.

Only what is written in this agreement counts. A spoken promise is part of this agreement only if it is written in here or in a signed change order.

<!-- drafted. An expired quote version cannot be accepted (c-asphalt.md, "Version terms"). -->
Price valid until: {{price_valid_until}}. This agreement can be signed only on or before that date.

All dates and times in this agreement are Central time.

## 19. Signatures

{{#if storm_notice_required}}
<!-- statute's words: SDCL 37-24-51, re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-51.html. FORMAT: bold type of at least 10 points. The customer must be given this statement, and the two-copy storm notice (D08), before signing. Prints when the storm or insurance answer is yes or unknown (outline section 3; unknown-as-yes: approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)). Never edit; never add "pending counsel" inside it. -->
**You may cancel this contract within seventy-two hours after you: (a) Have entered into the contract; or (b) Have been notified that your property insurance carrier has denied coverage for your claim, in whole or in part, to pay for the goods and services to be provided under this contract. See attached notice of cancellation form for an explanation of this right.**
{{/if}}

<!-- drafted. One block for each customer signer. The acknowledgment lines record the notices; the execution record (D13) stores who explained them out loud and when. -->
{{#each signers}}
**Customer: {{name}} ({{relationship}})**

I have read this agreement. I received a completed copy of it, and two completed copies of the notice of cancellation{{#if storm_notice_required}} and two completed copies of the notice of cancellation for storm damage roofing contracts{{/if}}. My right to cancel was explained to me out loud.

<!-- statute's words: SDCL 37-24-5.3(1), re-read 2026-11-17 at https://sdlegislature.gov/api/Statutes/37-24-5.3.html. The same words are in 16 CFR 429.1(a), re-read 2026-11-17 at https://www.law.cornell.edu/cfr/text/16/429.1, in sentence case; the South Dakota capitals are used so one statement serves both. FORMAT: bold type of at least 10 points, in immediate proximity to the customer's signature space; it prints directly above every customer signer's signature line, so it stays beside each signature on any page. Prints on every agreement. Never edit; never add "pending counsel" inside it. -->
**YOU, THE BUYER, MAY CANCEL THIS TRANSACTION AT ANY TIME PRIOR TO MIDNIGHT OF THE THIRD BUSINESS DAY AFTER THE DATE OF THIS TRANSACTION. SEE THE ATTACHED NOTICE OF CANCELLATION FORM FOR AN EXPLANATION OF THIS RIGHT.**

Signature: ______________________________ Date and time: ____________________

{{/each}}

<!-- drafted. The Owner or an Admin countersigns for the company (outline D02). -->
**For {{seller_name}}**

Name and role: {{company_signer_name}}, {{company_signer_role}}

Signature: ______________________________ Date and time: ____________________

---

<!-- drafted. Page footer on every page. The rules pack line and the meaning of the pending-counsel label print here once per page, never inside a statute's words (outline rule 8). -->
{{company_display_name}} · Agreement {{agreement_number}} · Quote version {{quote_version_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.

<!-- END PRINTED DOCUMENT -->

---

## Field table (not printed)

| Field | Comes from | Prints when unknown |
|---|---|---|
| `city_licence_number` | Settings, Company | not set |
| `state_excise_licence_number` | Settings, Company | not set |
| `transaction_date` | The day the last customer signer signs, Central time, the same day that prints on the notice of cancellation (D07 takes the later day when signers sign on different days; counsel list, item 7). The paper set handed over at signing is printed with the real date; when the signing day changes, the agreement and the notice set are prepared again (drafting note, format rules) | The agreement cannot be executed without it. "set when you sign" prints on a preview only, never on a paper copy handed over at signing |
| `agreement_number` | Document numbering (format unset, constants NUM-1) | not assigned |
| `job_number` | The project | not assigned |
| `quote_version_number`, `quote_approved_on`, `quote_fingerprint` | The accepted quote version | Always present: an agreement is made only from an approved version |
| `property_address` | The property record | address not recorded |
| `signers[].name`, `signers[].relationship` | The agreement's signer records | relationship prints as "owner", "co-owner", "tenant (not an owner)" or "other signer (not an owner)" |
| `owner_check_source`, `owner_check_date` | The ownership check (rule C12) | not recorded |
| `sections[]` | The quote version: name, system, squares, pitch, each priced section measured | Never unknown on an agreement: an agreement cannot be prepared while a priced section would print "area not measured" or "pitch not measured"; an unmeasured section is listed under `work_not_included[]` with its reason (drafting note, "Only measured values reach the customer") |
| `product`, `colour` | Entered on the job | not chosen yet |
| `material_lines[]` | Accessory lines as entered | the list is left out |
| `items_to_choose` | Entered on the job | none |
| `extras_none`, `extras_set`, `extras[]` | The quote version: `extras_none` is true when the approver recorded that this version has no extras; `extras_set` is true when the extras are entered | "None." when `extras_none`; "Extras: not set" when neither is true, which keeps the agreement in practice mode |
| `work_not_included[]` | The quote version | None listed. |
| `roof_price`, `extras_total`, `total_price` | The quote version | not set (the extras line prints "None." when `extras_none`) |
| `excise_line` | Settings (constants MNY-4), confirmed by the accountant | not set |
| `payment_schedule_set`, `installments[]` | The payment schedule (constants MNY-6, MNY-7) | Payment schedule: not set |
| `estimated_work_days`, `estimated_completion` | Entered by the Owner, an Admin or the Project manager | not set |
| `permit_fee_treatment` | Entered: "included in the total price" or "listed as an extra" | not set |
| `hidden_condition_prices_set`, `hidden_condition_prices[]`, `hidden_condition_limit` | Settings and the quote version (constants PRC-10) | the "not set" branch prints |
| `material_price_change_rule` | Settings (constants CLK-11) | not set |
| `disposal_treatment` | Entered: "included in the total price" or "not included" | not set |
| `warranty_term` | The labor warranty years approved for this quote version (setting `labor_warranty_years`), written "1 year" or "N years" | not set |
| `manufacturer_registration` | The registration record | not entered |
| `insurance_funded` | The job's insurance answer | false (the block is left out) |
| `storm_answer`, `insurance_answer` | The job's storm answer and insurance answer: "yes", "no" or "unknown" | unknown |
| `storm_notice_required` | True when the storm answer or the insurance answer is yes or unknown | true |
| `selection_sheet`, `selection_sheet_date` | A signed selection sheet (D04) exists | the line is left out |
| `cancel_by_date` | The rules pack (constants CLK-4, CLK-5), from the transaction date | "printed on the notice when you sign" on a preview only; a paper copy handed over at signing always shows the date |
| `price_valid_until` | Typed by the approver at approval (answers file 2026-11-16, Q4) or price-hold days (CLK-10) | not set |
| `company_signer_name`, `company_signer_role` | The Owner or the Admin who countersigns | Blank lines for a paper signing |
| `company_display_name`, `seller_name`, `seller_address`, `company_phone`, `company_email` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown |
| `document_fingerprint`, `rules_pack_version`, `page`, `pages` | The stored document | Always present on a stored document |
| `pending_counsel` | Each clause's counsel status | " (pending counsel)" |
