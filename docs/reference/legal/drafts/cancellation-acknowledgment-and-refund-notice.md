<!--
Document: D14, Cancellation acknowledgment and refund notice.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 6 and 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of this letter; every sentence is "drafted", and the comment after each names the duty it meets.

Sources re-read for this draft on 2026-11-17:
- SDCL 37-24-5.6, https://sdlegislature.gov/api/Statutes/37-24-5.6.html (read 2026-11-17). Within ten business days after receipt of a valid notice of cancellation of a door-to-door sale: refund all payments; return any goods or property traded in; cancel and return any negotiable instrument and end any security interest. Within ten business days of receipt, notify the buyer whether the seller intends to repossess or to abandon any shipped or delivered goods.
- 16 CFR 429.1(g) and (i), https://www.law.cornell.edu/cfr/text/16/429.1 (read 2026-11-17). The same duties, "within 10 business days after the receipt of such notice".
- SDCL 37-24-5.4(1), https://sdlegislature.gov/api/Statutes/37-24-5.4.html (read 2026-11-17), the form the customer holds: "TO CANCEL THIS TRANSACTION, MAIL, OR DELIVER A SIGNED AND DATED COPY OF THIS CANCELLATION NOTICE OR ANY OTHER WRITTEN NOTICE, OR SEND AN ELECTRONIC NOTICE ... NOT LATER THAN MIDNIGHT OF" the cancel-by date; and if the seller does not pick up goods made available "WITHIN TWENTY DAYS OF THE DATE OF YOUR NOTICE OF CANCELLATION", the buyer may keep or dispose of them. 16 CFR 429.1(b) (read 2026-11-17) has the same "mail, or deliver ... not later than midnight of" wording.
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html (read 2026-11-17). A mailed storm cancellation "is effective upon deposit in a mailbox if properly addressed to the contractor and the postage is prepaid". "Within ten days after such a contract has been canceled, the contractor shall tender to the insured any payments made by the insured and any note or other evidence of indebtedness for any goods and services not actually performed." The statute's form says "within ten business days following receipt by the contractor of your cancellation notice". A cancellation is "subject to the payment of the reasonable documented restocking fee by the third party supplier of the roofing materials, and the payment of the agreed upon or reasonable cost of any emergency repairs already performed by the contractor".

Difference found on re-reading, against the outline: the storm statute's body counts "ten days after such a contract has been canceled", and a mailed storm cancellation takes effect when it is put in the mailbox. So the storm ten days may run from the mailing day, which can be earlier than the day the company receives the letter. This draft counts the storm target from the earliest evidence of the mailing day (the postmark), or from receipt when the notice was handed over or emailed. Counsel to confirm.
-->

# D14. Cancellation acknowledgment and refund notice

## Drafting note (this section never prints)

**When it is used.** The app drafts it as soon as a cancellation is recorded. The Owner or an Admin approves and signs it before it goes out. It goes out by hand, by mail, or, when the customer agreed to electronic records (D10), by email from Carson's own mailbox, which the app logs. Mailing it with tracking or by certified mail costs postage and needs Carson's yes.

**Was the cancellation in time? A mailed notice counts from its postmark.** The door-to-door form tells the customer to "MAIL, OR DELIVER" the notice "NOT LATER THAN MIDNIGHT OF" the cancel-by date (SDCL 37-24-5.4(1); 16 CFR 429.1(b)). The customer meets that by mailing it in time. So the office applies these rules:

- **Mailed.** A notice postmarked on or before the cancel-by date is in time, even when it reaches the company days later. The office line "Inside the door-to-door three business days?" is answered from the postmark date, not from the day the letter arrived.
- **Mailed, with no postmark or one that cannot be read.** The office treats the notice as sent in time and honors it, and the app flags it for Carson and counsel. Refusing a cancellation that was in fact mailed in time would break SDCL 37-24-5.6 and 16 CFR 429.1(g), while honoring one that may have been late costs only the sale. The app keeps a photo of the envelope.
- **Handed over.** In time when the company receives it before midnight at the end of the cancel-by date, Central time (constants CLK-4, pending counsel).
- **Emailed or sent as another electronic notice.** In time when it arrives before midnight at the end of the cancel-by date, Central time, by the time the email shows as received.
- **Storm right.** A mailed storm cancellation takes effect when it is mailed (SDCL 37-24-51), so the postmark is also the evidence for the 72-hour storm windows. With no postmark, the same rule applies: the office treats it as mailed in time and flags it.

The refund deadline is a different count: the door-to-door ten business days run from the day the company receives the notice (SDCL 37-24-5.6; 16 CFR 429.1(g)), whatever the postmark says.

**Dates the app computes** (shown in the office part, Part 2):

- The door-to-door refund date: the tenth business day after the day the cancellation was received (constants CLK-8; SDCL 37-24-5.6; 16 CFR 429.1(g)).
- The storm refund date, on a storm job: ten calendar days after the cancellation took effect, which is the postmark date for a mailed notice and the receipt date otherwise (SDCL 37-24-51; counsel to confirm). With no postmark on a mailed notice, the mailing day is unknown, so this date reads "unknown: no postmark". Unknown is not a later date: the office then sends the refund on the day the letter is approved, rather than wait for a date it cannot compute.
- The goods notice date: the tenth business day after receipt (SDCL 37-24-5.6(2); 16 CFR 429.1(i)). This letter is that notice, so it goes out on or before that day.
- The target is the earliest of the dates that apply. The letter shows the target date only. The office part shows every date.

**What may be kept back.** Nothing, as the safe default, when the cancellation was made inside the D07 three business days (D08 header note, item 4), judged by the postmark rule above. On a storm right cancellation made after those three business days, the letter may list a supplier restocking fee, with the supplier's document attached. Emergency work done under a separate emergency authorization (D12) is billed under that authorization and is not kept back from an agreement refund. Any amount kept back needs the Owner's approval and, until counsel confirms the rule, counsel's yes.

**Counsel to confirm.**

1. The storm refund deadline (ten calendar days or ten business days) and the day it counts from.
2. When, if ever, a restocking fee may be kept back when both rules apply.
3. The postmark rules above, including the treatment of a mailed notice with no postmark. A notice that is late on its face (a postmark after the cancel-by date, or receipt after that date for a notice handed over or emailed) goes to Carson and counsel, and the app drafts no letter until they decide.
4. Whether the refund should go back the same way it was paid. The draft returns it by check unless the customer asks otherwise in writing.
5. Whether the goods paragraph is needed when nothing was delivered. The draft prints a one-line statement that nothing was delivered, so the duty to say what happens to delivered goods is visibly met.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company. | "not set" |
| `{{letter_date}}` | The day the letter is approved. | Never unknown. |
| `{{customer_names}}`, `{{customer_mailing_address}}` | Every customer signer, joined with "and", and the mailing address on the agreement. | Never unknown. |
| `{{customer_phone}}` | The phone number the customer gave for job messages (D11). | The pickup sentence reads "We will contact you first to set a time." |
| `{{property_address}}` | The property record. | Never unknown on an agreement. |
| `{{agreement_number}}`, `{{agreement_date}}` | The agreement canceled and its transaction date. | "not assigned" for the number; the date is never unknown on an executed agreement. |
| `{{cancel_by_date}}` | The cancel-by date printed on the door-to-door notice (D07). | Never unknown on an executed agreement. |
| `{{received_at}}` | When the company received the cancellation, Central time. | The letter is not drafted. |
| `{{received_how}}` | By hand, by mail, by email, or another written way. | The letter is not drafted. |
| `{{postmark_date}}` | The postmark on a mailed notice. | The sentence is left out of the letter. The office row prints "no postmark" for a mailed notice and "not mailed" otherwise. |
| `{{timing_basis}}` | Which time the office used to judge timing: "postmark", "no postmark, treated as mailed in time", "received by hand" or "received by email". | Never unknown once the cancellation is recorded. |
| `{{right_used}}` | "door-to-door right", "storm damage right" or both, as the office decides from the dates. | The letter is not drafted. |
| `{{inside_ftc_window}}` | Yes or no: was the notice mailed (by the postmark rule), handed over or emailed on or before the cancel-by date. | Never unknown: a mailed notice with no postmark is "yes" (drafting note). |
| `{{refund_due_ftc}}`, `{{refund_due_storm}}`, `{{goods_notice_due}}` | The three due dates (drafting note, "Dates the app computes"). | `refund_due_storm` prints "not a storm job" when both answers are no, and "unknown: no postmark" for a mailed storm cancellation with no readable postmark, which makes the target the day the letter is approved. The others are never unknown once received. |
| `{{refund_target_date}}` | The earliest of the due dates that apply. | The letter is not approved. |
| `{{payments_received}}` | The ledger's payments under this agreement, each with date, amount and tender type as a word. | "No payments are recorded." when the ledger shows none. This is a recorded fact, not an unknown; the letter is not drafted while the ledger cannot be read. |
| `{{kept_back_lines}}` | Each amount kept back, with its reason and attached document. | Not printed when none. |
| `{{kept_back_approvals}}` | The Owner's approval and counsel's yes for each amount kept back. | "none" when nothing is kept back. |
| `{{refund_amount}}`, `{{refund_method}}` | The amount returned and how. | The letter is not approved. |
| `{{no_instrument}}`, `{{instrument_description}}` | True when no note or other promise to pay was signed; otherwise a description of it. | True by default, because the plan takes no notes. |
| `{{goods_pick_up}}`, `{{goods_leave}}`, `{{goods_none}}` | The goods choice: "pick up", "leave" or "none delivered"; exactly one is true. | The letter is not approved. |
| `{{pickup_by_date}}` | The pickup date, when the choice is "pick up", within twenty days of the date of the customer's notice. | The letter is not approved. |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner or an Admin who signs the letter. | Blank lines for a paper letter. |
| `{{approved_by}}`, `{{approved_at}}` | Who approved the letter, and when. | The letter is not sent. |
| `{{refund_sent_at}}`, `{{credit_memo_number}}` | When the refund was sent, and the credit memo (D17) that records it. | "not sent yet" |
| `{{delivered_at}}`, `{{delivered_how}}` | When and how the letter reached the customer. | "not delivered yet" |
| `{{document_fingerprint}}`, `{{rules_pack_version}}`, `{{page}}`, `{{pages}}` | The stored letter. | Always present on a stored letter. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed letter starts here. Regular type, 11 or 12 point. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

{{letter_date}}

{{customer_names}}
{{customer_mailing_address}}

**Your cancellation of agreement {{agreement_number}}** {{pending_counsel}}

Dear {{customer_names}},

We received your cancellation of your roofing agreement {{agreement_number}}, dated {{agreement_date}}, for the work at {{property_address}}. We received it on {{received_at}}, {{received_how}}.{{#if postmark_date}} The envelope is postmarked {{postmark_date}}.{{/if}}
<!-- Drafted. The letter states the received date and the postmark date (outline D14). -->

Your agreement is canceled. We will not order materials for it or do any more work under it.
<!-- Drafted. Honoring a valid notice: SDCL 37-24-5.6(1); 16 CFR 429.1(g). A mailed notice postmarked on or before the cancel-by date is valid even when it arrives later (drafting note). -->

### Your money

You paid us under this agreement:

{{payments_received}}

{{#if kept_back_lines}}
Your cancellation came after the three business days on your door-to-door notice, under your storm damage right to cancel. South Dakota's storm damage roofing law lets us keep back the following. A copy of each document is enclosed.

{{kept_back_lines}}
<!-- Drafted. SDCL 37-24-51 (documented supplier restocking fee). Prints only with the Owner's approval and counsel's yes (drafting note, "What may be kept back"). -->
{{/if}}

We are returning **{{refund_amount}}** to you by {{refund_method}}, on or before **{{refund_target_date}}**.
<!-- Drafted. Door-to-door: within ten business days after receipt (SDCL 37-24-5.6(1); 16 CFR 429.1(g)). Storm: within ten days after the contract was canceled (SDCL 37-24-51). The target is the earliest date that applies. Method: check unless the customer asked otherwise in writing (counsel to confirm, item 4). -->

{{#if no_instrument}}
You did not sign any note, loan paper or other promise to pay us, and we hold no security interest in your property, so there is nothing else to return or cancel.
{{else}}
We are returning {{instrument_description}} to you with this letter, marked canceled, and we have ended any security interest that came from this agreement.
{{/if}}
<!-- Drafted. Cancel and return any negotiable instrument; end any security interest: SDCL 37-24-5.6(1); 16 CFR 429.1(g)(iii). The company's plan takes no notes, so the first paragraph is the usual one. -->

### Materials at your home

{{#if goods_pick_up}}
Materials we delivered for this job are at your home. We will pick them up, at our cost, on or before {{pickup_by_date}}. Please leave them where they are and in the same condition. {{#if customer_phone}}We will call {{customer_phone}} first to set a time.{{else}}We will contact you first to set a time.{{/if}}
<!-- Drafted. Notice that the seller intends to repossess delivered goods: SDCL 37-24-5.6(2); 16 CFR 429.1(i). The pickup date is within twenty days of the date of the customer's notice, the period after which the form lets the customer keep or dispose of the goods (SDCL 37-24-5.4(1)); the app blocks a later date. -->
{{/if}}
{{#if goods_leave}}
Materials we delivered for this job are at your home. We will not pick them up. You may keep them or dispose of them, and you owe us nothing for them.
<!-- Drafted. Notice that the seller intends to abandon delivered goods: SDCL 37-24-5.6(2); 16 CFR 429.1(i). -->
{{/if}}
{{#if goods_none}}
We did not deliver any materials to your home for this job.
<!-- Drafted. Counsel to confirm (item 5). -->
{{/if}}

If anything in this letter is wrong, or you have a question, please call {{company_phone}} or email {{company_email}}.

Sincerely,

______________________
{{company_signer_name}}, {{company_signer_role}}
For {{company_display_name}}
<!-- Drafted. The Owner or an Admin signs (outline D14). -->

---

<!-- Part 2. The office record. Never printed on the customer's letter. Stored by the app, never edited. -->

## Part 2. Office record (does not go to the customer)

| | |
|---|---|
| Agreement | {{agreement_number}} |
| Cancel-by date on the door-to-door notice | {{cancel_by_date}} |
| Cancellation received | {{received_at}}, {{received_how}} |
| Postmark | {{postmark_date}} |
| Timing judged by | {{timing_basis}} |
| Right used | {{right_used}} |
| Inside the door-to-door three business days? (by the postmark for a mailed notice; a mailed notice with no postmark counts as in time) | {{inside_ftc_window}} |
| Door-to-door refund due (tenth business day after receipt; constants CLK-8) | {{refund_due_ftc}} |
| Storm refund due (ten days after the cancellation took effect; counsel to confirm) | {{refund_due_storm}} |
| Goods notice due (tenth business day after receipt) | {{goods_notice_due}} |
| Target date (earliest of the above) | {{refund_target_date}} |
| Payments from the ledger | {{payments_received}} |
| Amounts kept back, with approvals | {{kept_back_lines}} {{kept_back_approvals}} |
| Refund sent | {{refund_sent_at}}, {{refund_method}}, credit memo {{credit_memo_number}} |
| Letter approved by | {{approved_by}}, {{approved_at}} |
| Letter delivered | {{delivered_at}}, {{delivered_how}} |
<!-- Drafted. The refund itself is a new ledger row and a credit memo (D17; rules P18 and A7). The storm row prints "not a storm job" when both answers are no. A notice with no postmark is flagged on the Owner's screen for Carson and counsel. -->

<!-- Footer, regular type (shared-fields-and-patterns.md, section 7). -->
{{company_display_name}} · Cancellation letter for agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
