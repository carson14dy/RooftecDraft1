<!--
Document: D12, Emergency work authorization and the customer's handwritten statement.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 1 and 9). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: drafted and unused. Path B is in effect (Carson's answer of 2026-11-17, question 45): no emergency authorization is issued, and urgent work goes on an ordinary agreement with its cancellation notice honored in full. Path A waits for an attorney's answer. Pending counsel. Nothing here is legal advice. It cannot be issued yet: the emergency job type still needs Carson's decision (c-asphalt.md, open item 11), and its standing price is unset.

Wording classes: "statute's words", "drafted", "counsel to confirm".

Sources re-read for this draft on 2026-11-17:
- SDCL 37-24-5.2(3), https://sdlegislature.gov/api/Statutes/37-24-5.2.html (read 2026-11-17). A transaction is not a door-to-door sale when "the buyer has initiated the contact and the goods or services are needed to meet a bona fide immediate personal emergency of the buyer, and the buyer furnishes the seller with a separate dated and signed personal statement in the buyer's handwriting describing the situation requiring immediate remedy and expressly acknowledging and waiving the right to cancel the sale within three business days".
- 16 CFR 429.0(a)(3), https://www.law.cornell.edu/cfr/text/16/429.0 (read 2026-11-17). The same words, with "within 3 business days".
- SDCL 37-24-5.3(3), https://sdlegislature.gov/api/Statutes/37-24-5.3.html, and 16 CFR 429.1(f), https://www.law.cornell.edu/cfr/text/16/429.1 (both read 2026-11-17): it is a deceptive act to "Misrepresent in any manner the buyer's right to cancel."
- SDCL 37-24-5.5, https://sdlegislature.gov/api/Statutes/37-24-5.5.html (read 2026-11-17): no waiver of the right to cancel in a door-to-door contract or receipt.
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html (read 2026-11-17): the storm right has no waiver in the text read, and a storm cancellation is subject to "the agreed upon or reasonable cost of any emergency repairs already performed by the contractor".

The four conditions the law sets, all of which must be true:
1. The customer started the contact.
2. The work meets a real ("bona fide") and immediate personal emergency of the customer.
3. The customer gives a separate statement in the customer's own handwriting, dated and signed.
4. The statement describes the situation that needs an immediate remedy and expressly acknowledges and waives the right to cancel within three business days.
-->

# D12. Emergency work authorization and the customer's handwritten statement

## Drafting note (this section never prints)

**One path, printed.** The first draft handed the customer the door-to-door notice (D07) with this authorization, "in case the emergency exclusion turns out not to apply". That notice says the customer may cancel "WITHOUT ANY PENALTY OR OBLIGATION" within three business days, on the same visit where the customer wrote by hand that the right is given up. Handing over a notice the company does not mean to honor would misstate the right, which is itself a deceptive act (SDCL 37-24-5.3(3); 16 CFR 429.1(f)). So the two papers never go together. There are two paths, and a job uses only one of them for the emergency work:

- **Path A, drafted here.** The emergency work is done under this authorization and relies on the emergency exclusion (SDCL 37-24-5.2(3); 16 CFR 429.0(a)(3)). No D07 notice and no door-to-door statement come with this authorization. The authorization says so in plain words (Part 2). The app issues it only when all four conditions above are recorded.
- **Path B, the fallback.** When any condition is missing or doubtful (for example, the company made the first contact, or the customer does not want to write a statement), this authorization is not used at all. The emergency work is then done, if the company chooses, under an ordinary agreement with its D07 notice, honored in full. Work done inside the three business days is then done at the company's risk: if the customer cancels in time, the customer owes nothing for it. No handwritten statement is asked for on Path B, because a waiver on the same visit as an honored notice would contradict it.

Path B is the company's rule by Carson's answer of 2026-11-17 (plan Q45). Path A waits for an attorney's answer (counsel item 6 below) and for the emergency job type and its price. Path A is drafted because it is the only lawful way to start work inside the three business days, and Path B needs no separate paper.

**Why the waiver is not in this authorization.** The waiver is valid only in the customer's own handwriting, on a separate statement. A door-to-door contract may not contain a waiver of the right to cancel (SDCL 37-24-5.5; 16 CFR 429.1(d)). So the authorization below contains no waiver words, the company never writes or pre-prints the statement, and the guidance card gives no sentence to copy.

**What it covers.** Only the urgent temporary work described on it, such as a tarp or a temporary patch. A full re-roof, even on the same day and at the same house, is a separate agreement with all its own notices (D07, D08, D09), and that agreement's D07 notice is honored in full. On that agreement, the storm cover page (D08) and the spoken script (D09) say that the emergency work is billed under this authorization and is not part of the agreement. This is the safe default; whether a tarp before a re-roof is one sale or two is for counsel.

**The storm right stays.** A storm damage repair contract can still be canceled within 72 hours under SDCL 37-24-51, and nothing here waives that. If it is canceled, the agreed cost of emergency repairs already done is still payable. On a storm job, a D08 set is handed over before the customer signs this authorization, and its cover page uses the emergency wording (D08, `issued_with_emergency_authorization`).

**When the app blocks it.** The app does not issue this authorization unless all of these are recorded:

- how and when the customer started the contact (an incoming call, text or visit, with the time);
- a standing price for the emergency work (unset today, so it cannot be issued);
- a photo of the customer's handwritten statement, dated and signed;
- the staff member's check, against the card, that the statement covers each point;
- on a storm job, the time the D08 set was handed over, which must be earlier than the first customer signature.

**Counsel to confirm.**

1. The guidance card's wording.
2. Whether a tarp before a full re-roof is one sale or two.
3. Whether the staff member may tell the customer which points the statement must cover, and in what words, without the statement ceasing to be the customer's "personal statement".
4. Whether a photo of the statement is a good enough record, or whether the original must be kept. The safe default keeps the original paper with the job file and stores the photo too.
5. What counts as a "bona fide immediate personal emergency" for a roof: for example, water coming in now, or an opening in the roof with rain forecast.
6. Path A or Path B as the company's rule (above), and the Part 2 sentence that tells the customer no door-to-door notice comes with this authorization.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}`, `{{city_licence_number}}`, `{{state_excise_licence_number}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1) | License lines: "not set". The others are never unknown. |
| `{{emergency_authorization_number}}` | Document numbering (format unset, constants NUM-1) | "not assigned" |
| `{{job_number}}` | The job's number. | "not assigned" |
| `{{property_address}}` | The property. | Never unknown. |
| `{{customer_names}}` | Every customer signer, joined with "and". | Never unknown. |
| `{{#each signers}}` with `{{name}}` | Each customer signer, for the signature lines. | Never unknown. |
| `{{contact_started_by_customer}}` | How and when the customer first contacted the company, from the contact log. | The authorization is not issued. |
| `{{emergency_description}}` | The staff member's short description of the urgent work, for example "tarp over the open area on the north slope". | The authorization is not issued. |
| `{{emergency_price}}` | The standing price for the emergency job type (unset today). | The authorization is not issued. It never prints "not set" as a price on an issued authorization. |
| `{{storm_notice_required}}` | Yes when the storm or insurance answer is yes or unknown. | Treated as yes. |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner or an Admin who signs for the company. | Blank lines for a paper signing. |
| `{{statement_photo}}` | The stored photo of the handwritten statement. | The authorization is not issued. |
| `{{statement_received_at}}` | When the handwritten statement was received, Central time. | The authorization is not issued. |
| `{{original_filed_where}}` | Where the original paper statement is kept, for example "job file, office cabinet". | "not recorded" |
| `{{checked_by}}`, `{{checked_at}}` | The staff member who checked the statement against the card, and when. | The authorization is not issued. |
| `{{points_checked}}` | The four points the staff member ticked. | The authorization is not issued unless all four are ticked. |
| `{{spoken_approval_at}}` | The time the customer said yes aloud, Central time. | "not recorded" |
| `{{storm_notice_handed_at}}` | On a storm job, when the D08 set was handed over. | "not a storm job" when both answers are no; on a storm job the authorization is not issued without it. |
| `{{document_fingerprint}}`, `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The stored document. | Always present on a stored document. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed document starts here. Part 1 is the guidance card, shown to the customer on the staff member's phone or as a printed card. It gives guidance only and never a sentence to copy. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

## Part 1. Guidance card: if you want emergency work to start right away {{pending_counsel}}

<!-- Drafted. Counsel to confirm (header note, items 1 and 3). -->

The law gives you three business days to cancel an agreement you sign at home. Because of that, we normally wait three business days before we start any work.
<!-- Drafted. SDCL 37-24-5.4(1); 16 CFR 429.1(b); the order and dispatch hold (constants CLK-7). -->

If you called us because of a real emergency, such as water coming into your home right now, you can ask us to start the emergency work today. To do that, the law asks you to write a short statement yourself, by hand.
<!-- Drafted. SDCL 37-24-5.2(3); 16 CFR 429.0(a)(3). -->

We cannot write it for you, and we cannot give you words to copy. Please write it in your own words, on a separate sheet of paper. It needs to:

1. describe the emergency at your home and why it needs fixing right away;
2. say that you know you have the right to cancel within three business days, and that you give up that right for this emergency work;
3. be dated; and
4. be signed by you.
<!-- Drafted. Points 1 to 4 restate the elements of SDCL 37-24-5.2(3) and 16 CFR 429.0(a)(3). That the customer started the contact is recorded by the company, not asked of the customer. -->

You do not have to do this. If you would rather not, we will wait the three business days, and you keep your full right to cancel.
<!-- Drafted. -->

Giving up this right covers only the emergency work on this card. It does not cover a full roof replacement. A roof replacement would be a separate agreement with its own notice and its own full right to cancel.
<!-- Drafted. Safe default (header note, item 2). -->

{{#if storm_notice_required}}
Because this is storm damage work, you also keep your separate storm damage right to cancel within 72 hours. That right is not given up. If you cancel under it, you still pay the agreed price of the emergency work we already did.
<!-- Drafted. SDCL 37-24-51. -->
{{/if}}

---

<!-- Part 2. The authorization. Signed by each customer signer and by the company after the handwritten statement is received and checked. -->

## Part 2. Emergency work authorization {{pending_counsel}}

| | |
|---|---|
| Authorization number | {{emergency_authorization_number}} |
| Job number | {{job_number}} |
| Property | {{property_address}} |
| Customer | {{customer_names}} |
| You first contacted us | {{contact_started_by_customer}} |
| Emergency work | {{emergency_description}} |
| Price for this work | {{emergency_price}} |

You asked us to do the emergency work described above at your home, and we agree to do it for the price shown.
<!-- Drafted. -->

This work is only a temporary fix. It is not a roof replacement and carries no warranty beyond what is written here.
<!-- Drafted. Counsel to confirm whether any warranty wording belongs here; none is drafted. -->

You gave us a separate handwritten statement, dated and signed, about this emergency. It is kept with this authorization.
<!-- Drafted. Refers to the statement; contains no waiver words (SDCL 37-24-5.5). -->

No notice of cancellation for a door-to-door sale comes with this authorization, because you asked us in your own handwriting to start this emergency work now. If you later sign an agreement for a roof replacement, it comes with its own notice of cancellation and its own full right to cancel, and this emergency work is not part of it.
<!-- Counsel to confirm (header note, item 6). Path A: the exclusion of SDCL 37-24-5.2(3) and 16 CFR 429.0(a)(3) is relied on, so no D07 copy and no door-to-door statement print with this authorization. The sentence describes the papers handed over and does not tell the customer what the law provides, so it cannot overstate or narrow the right (SDCL 37-24-5.3(3); 16 CFR 429.1(f)). -->

{{#if storm_notice_required}}
This is storm damage roofing work. You were given the storm damage notice of cancellation before signing, and your 72-hour storm right to cancel is not affected.
<!-- Drafted. SDCL 37-24-51. -->

**You may cancel this contract within seventy-two hours after you:**
**(a) Have entered into the contract; or**
**(b) Have been notified that your property insurance carrier has denied coverage for your claim, in whole or in part, to pay for the goods and services to be provided under this contract. See attached notice of cancellation form for an explanation of this right.**
<!-- Statute's words. SDCL 37-24-51, read 2026-11-17. Boldface, at least 10 point, placed above the customer signature spaces. The D08 forms are attached behind this page. -->
{{/if}}

We never pay, waive or give back any part of an insurance deductible.
<!-- Drafted. SDCL 37-24-50. -->

{{#each signers}}
Customer: ______________________  Date: __________
{{name}}

{{/each}}
For {{company_display_name}}: ______________________  Date: __________
{{company_signer_name}}, {{company_signer_role}}

<!-- Path A (header note, "One path, printed"): no D07 copy and no door-to-door statement is handed over or printed with this authorization. -->

---

<!-- Part 3. The office record. Stored by the app, never edited. -->

## Part 3. The record

| | |
|---|---|
| Customer started the contact | {{contact_started_by_customer}} |
| Handwritten statement received | {{statement_received_at}} |
| Statement photo | {{statement_photo}} |
| Original statement filed | {{original_filed_where}} |
| Checked against the card by | {{checked_by}}, {{checked_at}} |
| Points covered (emergency described; right acknowledged and waived; dated; signed) | {{points_checked}} |
| Customer's spoken approval | {{spoken_approval_at}} |
| Storm notice handed over before signing | {{storm_notice_handed_at}} |
| Door-to-door notice handed over | None. Path A: this authorization relies on the emergency exclusion. |

<!-- Footer, regular type, on every page (shared-fields-and-patterns.md, section 7). -->
{{company_display_name}} · Emergency work authorization {{emergency_authorization_number}} · Job {{job_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
