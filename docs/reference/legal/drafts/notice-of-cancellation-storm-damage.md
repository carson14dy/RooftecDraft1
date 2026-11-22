<!--
Document: D08, Notice of cancellation, storm damage roofing contract (two completed copies for each customer).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 1 and 9). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice. A lawyer's review is recommended before a real customer signs; that review costs money and needs Carson's yes.

Wording classes: "statute's words" (copied word for word, never edited), "drafted" (Carson approved on 2026-11-17), "counsel to confirm" (safe default taken, listed for the lawyer).

Sources re-read for this draft on 2026-11-17:
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html (read 2026-11-17). Source note on the page: SL 2012, ch 198, § 2. No later amendment is shown.
- SDCL 37-24-50, https://sdlegislature.gov/api/Statutes/37-24-50.html (read 2026-11-17).
- SDCL 37-24-49 (who is a "contractor" for these sections), from the research step: https://sdlegislature.gov/api/Statutes/37-24-49.html (read 2026-11-17 by the research step, not re-read here).

Differences found on re-reading, against the outline:
1. The statute says "Furnish each customer a fully completed form in duplicate". The outline says "two copies". This draft prints two copies for each customer signer.
2. The statute's signature line is labelled "(Insured's signature)", not "(Buyer's signature)". The draft keeps the statute's label, also on a job where insurance pays nothing. Counsel to confirm whether that label confuses a cash customer.
3. The statute's form has no date-of-transaction blank and no cancel-by date blank. The draft adds neither inside the form. The two 72-hour windows are explained on the cover page, outside the form.
4. The statute requires the statement and the form "before entering such a contract". The draft therefore has the app hand this notice over, and record the time, before the first customer signature (see D13).
-->

# D08. Notice of cancellation, storm damage roofing contract

## Drafting note (this section never prints)

**When it prints.** With every agreement whose storm answer or insurance answer is yes or unknown. Unknown is treated as yes, because unknown is not "no" (outline section 3; approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)). On a storm job it also prints with an emergency work authorization (D12), before the customer signs that authorization.

**Two cover-page wordings, never mixed.** The cover page says what a cancellation costs, and that depends on which paper the notice goes with:

- With an agreement, the customer owes nothing under the agreement for a cancellation inside the door-to-door three business days. Emergency work is never part of the agreement: on a job that has an emergency authorization, the cover page says that the emergency work is billed under that authorization, whether or not the customer cancels the agreement. So the agreement's cover page lists only the supplier's restocking fee for a later storm cancellation.
- With an emergency authorization (D12, Path A), no door-to-door notice is handed over, so the cover page does not mention one. It says that a storm cancellation still leaves the agreed price of emergency work already done payable (SDCL 37-24-51), and that nothing is owed for emergency work not yet done.

**Counsel to confirm.**

1. Whether D07 and D08 may be merged into one form. The safe default prints both, each as its own form.
2. Whether the plain labels printed above the form, outside the statutory text ("Storm damage roofing notice, copy 1 of 2"), are allowed, since D07 and D08 share the caption "NOTICE OF CANCELLATION".
3. The refund deadline. The statute's body says the contractor tenders the payments "Within ten days after such a contract has been canceled". The statute's form says payments "will be returned within ten business days following receipt by the contractor of your cancellation notice". The form's words print unchanged. The app's internal target is the earlier of the two dates (see D14).
4. Whether a restocking fee or the cost of emergency repairs may ever be kept when the door-to-door rule also applies, because that rule allows cancellation "WITHOUT ANY PENALTY OR OBLIGATION". The safe default keeps nothing on a cancellation made inside the three business days of D07.
5. Whether an email counts as "written notice ... at the address stated in the contract". The draft's cover page says the company accepts an email, which is a promise the company makes, not a reading of the statute.
6. Whether the "(Insured's signature)" label should stay on a job with no insurance claim (difference 2 above).
7. Whether the form should state, outside the statutory text, that the second 72-hour window opens when the customer is told of a denial "in whole or in part".

**Placement and type rules (from the law).**

- The form is captioned "NOTICE OF CANCELLATION", is in boldface type of at least 10 points, is attached to the contract and is easily detachable (SDCL 37-24-51). The template uses 12-point bold for the form.
- It is "fully completed" before it is furnished: the contractor's name and the address of the contractor's place of business are filled in (SDCL 37-24-51).
- It is furnished, with the 72-hour statement, before the customer enters the contract (SDCL 37-24-51). The app shows and hands it over before the first customer signature, and the execution record (D13) stores the time.
- Each copy prints on its own page with a cut line, and the pages are stapled behind the agreement, after the D07 copies.
- The pending-counsel mark never prints inside the form. It prints after the cover page heading and in the page footer (`shared-fields-and-patterns.md`, section 7).
- There is no waiver of this right in the statute that was read. An emergency authorization (D12) does not remove it.
- The agreement never promises to pay, waive or rebate any part of an insurance deductible. A contract that does is void (SDCL 37-24-50).

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{company_display_name}}`, `{{company_phone}}`, `{{city_licence_number}}`, `{{state_excise_licence_number}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). | License lines: "not set". The others are never unknown. |
| `{{seller_name}}` | The legal name in the party form Carson approves. Proposed: "Carson DeYoung, doing business as DeYoung Contracting" (counsel to confirm). | Never unknown. |
| `{{seller_address}}` | "1601 S Discovery Avenue, Sioux Falls, South Dakota 57106". It must match the address stated in the contract, because the statute sends the notice "to the contractor at the address stated in the contract". | Never unknown. |
| `{{company_email}}` | "deyoungtechnologiesllc@gmail.com" | The email sentence on the cover page does not print. |
| `{{customer_name}}` | The customer signer this set is for. | Never unknown. |
| `{{copy_number}}`, `{{copy_number_is_1}}` | 1 or 2, and true for copy 1. | Never unknown. |
| `{{agreement_number}}` | The agreement's number. | "not assigned" |
| `{{issued_with_emergency_authorization}}` | True when this set goes with an emergency work authorization (D12) rather than with an agreement. | False |
| `{{emergency_authorization_number}}` | The D12 authorization's number, when the set goes with one. | "not assigned" |
| `{{emergency_authorization_on_job}}`, `{{emergency_authorization_date}}` | True when the job has a signed D12 authorization, and the day it was signed, Central time. Used on the agreement's set. | False; the sentence is left out. |
| `{{storm_answer}}`, `{{insurance_answer}}` | Yes, no or unknown, as recorded on the job. | "unknown" |
| `{{document_fingerprint}}` | The stored notice's fingerprint. | Never unknown once stored. |
| `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The rules pack version used, and the page count. | Never unknown. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

**Statement furnished before the contract.** Group B owns this text. Group A places it in the roofing agreement (D02) on a storm job, above the customer signature spaces, in boldface type of at least 10 points, without changing a word. The app also shows it on the signing screen before the customer signs.

> **You may cancel this contract within seventy-two hours after you:**
> **(a) Have entered into the contract; or**
> **(b) Have been notified that your property insurance carrier has denied coverage for your claim, in whole or in part, to pay for the goods and services to be provided under this contract. See attached notice of cancellation form for an explanation of this right.**
<!-- Statute's words. SDCL 37-24-51, item (1) of "Before entering such a contract", https://sdlegislature.gov/api/Statutes/37-24-51.html, read 2026-11-17. Boldface, at least 10 point. The statute says "in substantially the following form". -->

---

<!-- Printed document starts here. Page 1 is the cover page, a separate page so that no word of it sits inside the statutory form. -->

## Cover page: your storm damage right to cancel, in plain words {{pending_counsel}}

<!-- Drafted. Counsel to confirm. Prints once per customer signer, before that signer's two copies. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}
<!-- Drafted. Identity block (outline section 1). -->

{{#if issued_with_emergency_authorization}}Emergency work authorization: {{emergency_authorization_number}}{{else}}Agreement: {{agreement_number}}{{/if}} · Prepared for: {{customer_name}}

South Dakota gives you a separate right to cancel a contract to repair storm damage to your roof. You have this right in two situations.
<!-- Drafted. SDCL 37-24-51. -->

First, you may cancel for any reason within 72 hours after you enter into the agreement. We count the 72 hours from the time both you and we have signed it.
<!-- Drafted. SDCL 37-24-51(1) says "after entering into the contract". The app counts from the execution time, when the company's countersignature is recorded (constants CLK-3), which is never earlier than the customer's own signature, so this sentence never shortens the right. Counsel to confirm when a contract is "entered into". -->

Second, if your insurance company tells you it will not pay for all or part of this work, you may cancel within 72 hours after you are told. This can happen later, even after work has started.
<!-- Drafted. SDCL 37-24-51(2). "Even after work has started": the statute sets no outer limit on this trigger; counsel to confirm. -->

To cancel, sign and date one of the two notices behind this page, or write us any note that says you do not want to go ahead. Mail it or hand it to us at {{seller_address}}. If you mail it, it counts from the moment you put it in the mailbox, as long as it is addressed to us and has a stamp. We also accept an email to {{company_email}}.
<!-- Drafted. Mailbox rule and "any form of written expression": SDCL 37-24-51. The email sentence is the company's own promise; counsel to confirm (header note, item 5). -->

If you cancel, we return the payments you made for anything we have not done.
<!-- Drafted. SDCL 37-24-51 (payments "for any goods and services not actually performed"). The deadline is stated in the form itself and is not restated here (header note, item 3). -->

{{#if issued_with_emergency_authorization}}
This notice goes with your emergency work authorization. If you cancel under this storm right, you still pay the agreed price of the emergency work we already did. You owe nothing for emergency work we have not done.
<!-- Drafted. SDCL 37-24-51 ("the agreed upon or reasonable cost of any emergency repairs already performed by the contractor"). No door-to-door notice goes with the authorization (D12, Path A), so this wording does not mention one. Counsel to confirm (header note, item 4). -->
{{else}}
If you cancel within the three business days on your door-to-door notice, you owe us nothing under this agreement. If you cancel later under this storm right, you may have to pay the restocking fee the supplier charged us, with its receipt.
<!-- Drafted. SDCL 37-24-51 (restocking fee "by the third party supplier"). The first sentence is the safe default of outline D08; counsel to confirm (header note, item 4). Emergency repairs are never part of the agreement, so no emergency repair cost is listed here. -->
{{#if emergency_authorization_on_job}}
The emergency work you authorized separately in writing on {{emergency_authorization_date}} is not part of this agreement. It is billed under that authorization, whether or not you cancel this agreement.
<!-- Drafted. Carves the separately authorized emergency work (D12) out of "you owe us nothing" (advisor's review, must-fix 1). -->
{{/if}}
{{/if}}

We never pay, waive or give back any part of your insurance deductible.
<!-- Drafted. SDCL 37-24-50. -->

If you have a question, call {{company_phone}}.

---

<!-- Page 2 and page 3: the two copies for this customer. Repeat pages 1 to 3 for each customer signer. Each copy is its own page with a cut line at the top. -->

<!-- Outside the form, regular type, not bold. Counsel to confirm (header note, item 2). -->
Storm damage roofing notice, copy {{copy_number}} of 2 for {{customer_name}}. {{#if copy_number_is_1}}Keep this copy.{{else}}Use this copy if you decide to cancel.{{/if}}

✂ - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - -

<!-- FORM BEGINS. Every line from the caption to the signature label prints in boldface type of at least 10 points; the template sets 12-point bold. Statute's words throughout; the only entries are the contractor's name and place-of-business address in the two blanks. Source for the whole form: SDCL 37-24-51, item (2) of "Before entering such a contract", https://sdlegislature.gov/api/Statutes/37-24-51.html, read 2026-11-17. -->

**NOTICE OF CANCELLATION**
<!-- Statute's words. Caption. -->

**You may cancel this contract for any reason within seventy-two hours after entering into this contract. In addition, if your insurer denies coverage for your claim, in whole or in part, to pay for goods and services to be provided under this contract, you may cancel the contract by mailing or delivering a signed and dated copy of this cancellation notice or any other written notice to {{seller_name}} at {{seller_address}} at any time within seventy-two hours after you have been notified that your claim has been denied. If you cancel, any payments made by you under the contract for any goods and services not actually performed will be returned within ten business days following receipt by the contractor of your cancellation notice.**
<!-- Statute's words. The two blanks are "(name of contractor)" and "(address of contractor's place of business)". "ten business days" is the form's own phrase; the statute's body says "ten days" (header note, item 3). -->

**I HEREBY CANCEL THIS TRANSACTION.**
<!-- Statute's words. -->

**____________________ (date)**

**____________________ (Insured's signature)**
<!-- Statute's words for both labels, including the statute's lower-case "(date)". These lines stay blank. The customer fills them only to cancel. -->

<!-- FORM ENDS. -->

<!-- Page footer, regular type, outside the form (shared-fields-and-patterns.md, section 7). -->
{{company_display_name}} · Storm damage notice for {{#if issued_with_emergency_authorization}}emergency work authorization {{emergency_authorization_number}}{{else}}agreement {{agreement_number}}{{/if}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
