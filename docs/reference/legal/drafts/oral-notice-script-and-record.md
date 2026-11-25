<!--
Document: D09, Oral notice script and its record.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 1, 5 and 9). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". Every sentence of the script is "drafted": no statute gives spoken words. The script says the same thing as the printed notices (D07 and D08) in plain words.

Sources re-read for this draft on 2026-11-17:
- SDCL 37-24-5.3(2) and (3), https://sdlegislature.gov/api/Statutes/37-24-5.3.html (read 2026-11-17): it is a deceptive act to "Fail to inform each buyer orally, at the time he signs the contract or purchases the goods or services, of his right to cancel" and to "Misrepresent in any manner the buyer's right to cancel."
- 16 CFR 429.1(e) and (f), https://www.law.cornell.edu/cfr/text/16/429.1 (read 2026-11-17): the same two duties, "each buyer", "at the time the buyer signs the contract".
- 16 CFR 429.1(a), same page: the contract is in the language principally used in the oral sales presentation.
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html (read 2026-11-17): the storm right. The statute does not require an oral notice for the storm right; the script explains it anyway so that the customer hears both rights together.
-->

# D09. Oral notice script and its record

## Drafting note (this section never prints)

**Counsel to confirm.**

1. The script's wording as a whole (the design lists it as a wording row that waits on counsel).
2. Whether reading the script from the phone, word for word, is the right practice, or whether the staff member may say it in their own words as long as each point is covered. The draft asks for the script to be read as written, because a misstatement is itself a violation (SDCL 37-24-5.3(3)).
3. The spoken form of "midnight at the end of" the cancel-by date (constants CLK-4).
4. Whether the record should note that the customer answered "yes, I understand", or whether that question could be read as pressure. The draft asks it as an open invitation to ask questions.
5. The proposed rule for a sales talk in a language other than English (outline section 8, question 3). It is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11).
6. The two sentences for a job with an emergency work authorization (D12): that the emergency work is the only work before the time to cancel ends, and that it is billed under its own authorization.

**The language of the sales talk.** The rule turns on the language "principally used in the oral sales presentation" (16 CFR 429.1(a)), which is a fact about the talk that already happened, not a preference. So the staff member records the language the sales talk was actually held in, before the script starts. The script never asks the customer which language they would like to use.

**The start-of-work sentence and the Owner override.** The script promises that materials are not ordered and work does not start before the time to cancel has passed. The recorded hold has an Owner override with a reason (constants CLK-7). Carson took the default on 2026-11-17 (Q53): the engine override stays as recorded, and the app offers it only after both cancellation windows end, so the override is not offered on a job whose papers carry this promise while that time to cancel is open. After it has passed, the override may still release the rest of the hold, such as an unset mail grace (constants CLK-6). This was settled by Carson on 2026-11-17 (`docs/reference/legal/REVIEW.md`, "Fixes applied", item 5, and section 11).

**When it is used.** The script shows on the staff member's phone at signing, right before each customer signer signs. The app does not let the agreement be executed until a record exists for every customer signer (c-asphalt.md, "Cancellation mechanics").

**Who says it.** The staff member who is with the customer at signing. It is said to each customer signer. When two signers are present together, it may be said once to both, and the record names both.

**Recording.** The app does not record audio. The record is the staff member's entry, made at the time.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{staff_name}}`, `{{staff_role}}` | The signed-in staff member who gave the notice. | Never unknown; the app fills it from the session. |
| `{{company_display_name}}`, `{{company_phone}}` | Settings, Company (`shared-fields-and-patterns.md`, section 1). | Never unknown. |
| `{{property_address}}` | The property record. | Never unknown on an agreement. |
| `{{customer_names}}` | Each customer signer who heard it. | The record cannot be saved without at least one signer. |
| `{{given_at}}` | The time it was given, Central time (constants CLK-1). | Never unknown; the app stamps it. |
| `{{agreement_number}}` | The agreement's number. | "not assigned" |
| `{{cancel_by_date_spoken}}` | The D07 cancel-by date in words, for example "Friday, November 20". | The script cannot be shown; D07 is not issued either. |
| `{{notices_explained}}` | "Door-to-door notice" and, on a storm job, "storm damage roofing notice". | Never unknown. |
| `{{sales_talk_language}}` | The language the sales talk was actually held in, recorded by the staff member before the script starts. Never a preference asked of the customer. | "not recorded", which blocks execution. |
| `{{storm_notice_required}}` | True when the storm or insurance answer is yes or unknown (the same field as D02, D07 and D12). | Treated as true. |
| `{{emergency_authorization_on_job}}` | True when the job has a signed emergency work authorization (D12). | False |
| `{{copies_handed_over}}` | The notice copies handed to each signer, with the time. | "not recorded", which blocks execution. |
| `{{customer_questions}}` | A short note of the questions asked. | "None asked." |
| `{{script_version}}`, `{{rules_pack_version}}` | The script's version and the rules pack used. | Never unknown. |
| `{{document_fingerprint}}`, `{{page}}`, `{{pages}}` | The stored record. | Always present on a stored record. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed document starts here. Part 1 is what shows on the phone. -->

## Part 1. The script {{pending_counsel}}

<!-- Drafted. Read word for word (header note, item 2). Lines in [brackets] are instructions for the staff member and are not read aloud. -->

[Before you start: hand each customer signer the cover page and the two copies of the door-to-door notice{{#if storm_notice_required}}, and the cover page and the two copies of the storm damage roofing notice{{/if}}. The copies already show the dates and our address.]

[Before you start, record in the app the language the sales talk was actually held in: the language you and the customer spoke during the sales presentation. Do not ask the customer which language they would prefer. If the sales talk was in a language other than English, stop here. Do not take a signature on the English papers.]
<!-- Drafted. 16 CFR 429.1(a): the contract is in the language "principally used in the oral sales presentation", which is a fact to record, not a preference to ask. The stop is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11) (outline section 8, question 3). -->

Before you sign, I need to tell you about your right to cancel.

You can cancel this agreement for any reason, with no penalty, until midnight at the end of {{cancel_by_date_spoken}}. That is three business days after today. Saturdays count as business days. Sundays and holidays do not.
<!-- Drafted. Same meaning as D07: SDCL 37-24-5.4(1); 16 CFR 429.1(b); business day per SDCL 37-24-1(2) and 16 CFR 429.0(f). -->

To cancel, sign and date one of these two notices, or write us any note that says you cancel. Then mail it to us, hand it to us, or email it to us before that time. The address and the email are printed on the notice.
<!-- Drafted. Same meaning as D07. -->

If you cancel, we will return everything you paid under this agreement within ten business days after we get your notice.
<!-- Drafted. SDCL 37-24-5.6(1); 16 CFR 429.1(g). -->

We will not order your materials or start the work under this agreement until that time has passed.
{{#if emergency_authorization_on_job}}
The only work we will do before then is the emergency work you asked for in writing. That work is under its own separate authorization, and it is not part of this agreement.
{{/if}}
<!-- Drafted. Company practice (constants CLK-7, provisional). The emergency sentences print only on a job with a signed emergency authorization (D12); counsel to confirm (header note, item 6). The Owner override of the hold: header note, "The start-of-work sentence and the Owner override". -->

{{#if storm_notice_required}}
Because this is storm damage roofing work, South Dakota gives you a second, separate right to cancel. It is on this other notice.
<!-- Drafted. SDCL 37-24-51. -->

You can cancel for any reason within 72 hours after the agreement is signed by you and by us. And if your insurance company tells you it will not pay for all or part of this work, you can cancel within 72 hours after you hear that, even if that happens later on.
<!-- Drafted. SDCL 37-24-51(1) and (2). The 72 hours count from the execution time (constants CLK-3), the same as the D08 cover page and the execution record (D13). -->

If you cancel under this storm right after the three business days are over, you may have to pay the supplier's restocking fee, with its receipt. If you cancel within the three business days, you owe nothing under this agreement.
{{#if emergency_authorization_on_job}}
The emergency work you authorized separately is billed under that authorization, whether or not you cancel this agreement.
{{/if}}
<!-- Drafted. SDCL 37-24-51. The "owe nothing" sentence is the outline's safe default; counsel to confirm (D08 header note, item 4). Emergency work is never part of the agreement (D12, Path A), so it is carved out here and is not listed as a cost of canceling the agreement, matching the D08 cover page. -->

We never pay or give back any part of your insurance deductible.
<!-- Drafted. SDCL 37-24-50. -->
{{/if}}

Nothing I have said takes away any of these rights, and nothing in the agreement does either.
<!-- Drafted. SDCL 37-24-5.5; 16 CFR 429.1(d). -->

What questions do you have about canceling?

[Answer only from these notices. If you do not know an answer, say so, and say that Carson will call back at {{company_phone}}. Never guess about the right to cancel.]
<!-- Drafted. SDCL 37-24-5.3(3); 16 CFR 429.1(f). -->

[Then record Part 2 before anyone signs.]

---

## Part 2. The record

<!-- Drafted. Stored by the app, never edited after it is saved. A correction is a new record that points to the one it corrects. -->

**Oral notice of the right to cancel**

| | |
|---|---|
| Agreement | {{agreement_number}} |
| Property | {{property_address}} |
| Given by | {{staff_name}}, {{staff_role}} |
| Given to | {{customer_names}} |
| Given at | {{given_at}} (Central time) |
| Language of the sales talk | {{sales_talk_language}} |
| Notices explained | {{notices_explained}} |
| Copies handed over before the notice was given | {{copies_handed_over}} |
| Cancel-by date said aloud | {{cancel_by_date_spoken}} |
| Questions the customer asked, in brief | {{customer_questions}} |
| Script version | {{script_version}} |
| Rules pack | {{rules_pack_version}} |

The staff member confirms: "I read the script above to each person named, at the time shown, before they signed."
<!-- Drafted. The staff member taps to confirm; the tap is stored with the time. -->

<!-- Footer, regular type (shared-fields-and-patterns.md, section 7). -->
{{company_display_name}} · Oral notice record · Agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
