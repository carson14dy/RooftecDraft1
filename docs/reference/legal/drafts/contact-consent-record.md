<!--
Document: D11, Contact consent record (calls, texts and email).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of this record; every sentence is "drafted", and the comment after each sentence names the rule it serves.

Sources re-read for this draft on 2026-11-17:
- 47 CFR 64.1200, Cornell LII copy, https://www.law.cornell.edu/cfr/text/47/64.1200 (read 2026-11-17):
  - (a)(2): a call or text "that includes or introduces an advertisement or constitutes telemarketing, using an automatic telephone dialing system or an artificial or prerecorded voice", to a wireless number and the other listed lines, needs the called party's "prior express written consent".
  - (f)(9): "prior express written consent" is a signed written agreement that names the phone number and clearly authorizes such calls, with a clear and conspicuous disclosure that (A) signing authorizes those calls and (B) "The person is not required to sign the agreement (directly or indirectly), or agree to enter into such an agreement as a condition of purchasing any property, goods, or services." An electronic signature counts where federal or state law recognizes it.
  - (a)(10): a person may revoke consent "by using any reasonable method"; words such as "stop", "quit", "end", "revoke", "opt out", "cancel" or "unsubscribe" in reply to a text are a revocation; revocations are honored "within a reasonable time not to exceed ten business days"; a sender may not name an exclusive way to revoke.
  - (c)(1): no telephone solicitation to a residential subscriber "before the hour of 8 a.m. or after 9 p.m. (local time at the called party's location)".
  - (c)(2): no telephone solicitation to a number on the national do-not-call registry, unless the caller meets the rule's safe-harbor standards, which include checking a copy of the registry no more than 31 days old.
- 15 U.S.C. 7704, Cornell LII copy, https://www.law.cornell.edu/uscode/text/15/7704 (read 2026-11-17): a commercial email carries a working way to opt out, the sender stops within 10 business days of an opt-out request, and the email carries a clear identification that it is an advertisement or solicitation, a notice of the opt-out, and "a valid physical postal address of the sender" ((a)(3), (a)(4), (a)(5)).
- SDCL 37-24-47, https://sdlegislature.gov/api/Statutes/37-24-47.html (read 2026-11-17): a commercial email advertisement sent from or to South Dakota may not use a third party's domain name without permission, carry falsified, misrepresented or forged header information, or have a subject line the sender knows is likely to mislead.

Limits of this reading: the research read only parts of 47 CFR 64.1200 and did not read the definitions in 15 U.S.C. 7702 (for example what makes an email "commercial" rather than about an existing job). Those gaps are listed for counsel.
-->

# D11. Contact consent record

## Drafting note (this section never prints)

**When it is recorded.** At the first contact with a lead or customer, and again whenever the person changes an answer. Each answer is a new record; old records are kept.

**How messages are sent today.** Job messages go from a person's own phone or mailbox, which the app composes and logs. The app does not send texts or email by itself and uses no automatic dialer and no prerecorded voice. App-sent texts and app-sent email carry carrier or service fees and are not planned without Carson's yes (outline section 7). Part 3 below is the written consent that would be needed before any app-sent marketing text or automated call is switched on. It stays off, and it is not shown to customers, until counsel approves it and Carson approves the cost.

**Approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11).**

1. Two kinds of message are asked about separately: messages about the customer's own job, and offers or reminders (marketing). Saying no to offers never affects the job.
2. A "stop" from the customer is honored the same day, which is faster than the ten business days the rule allows.
3. No marketing call or text goes out before 8 a.m. or after 9 p.m. at the customer's location, and the same hours are used for job messages as a courtesy.
4. Before any cold call or text to a lead who has not given consent, the number is checked against the national do-not-call registry. Access to the registry may carry a fee, so this step needs Carson's yes before any cold calling starts; until then, the app plans no cold calls or texts.

**Counsel to confirm.**

1. The wording of Parts 1 to 3.
2. Whether a reminder about a roof check after a storm, sent to a past customer, is marketing.
3. Whether a text sent by hand from a person's own phone, with the app only composing it, falls outside the automatic-dialer rule.
4. Whether the canvassing flow (door-knocking) needs anything more on this record, and the City's peddler license question (outline section 8, counsel item 11).
5. What makes an email "commercial" under 15 U.S.C. 7702, which was not read.
6. Whether a spoken consent, recorded by the staff member, is enough for job messages. The draft accepts spoken consent for job messages only and requires the customer's own tick or signature for offers.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{person_name}}` | The lead or customer. | Never unknown. |
| `{{phone_number}}`, `{{email_address}}` | The numbers and addresses the answers apply to. | "not given" |
| `{{job_calls}}`, `{{job_texts}}`, `{{job_email}}` | Yes or no for each. | "not asked", which means the app treats it as no. |
| `{{offer_calls}}`, `{{offer_texts}}`, `{{offer_email}}` | Yes or no for each. | "not asked", which means no. |
| `{{do_not_contact}}` | Yes when the person asked not to be contacted at all. | "no" |
| `{{answer_method}}` | Spoken, ticked on paper, or ticked on the link page. | Never unknown. |
| `{{recorded_by}}`, `{{recorded_at}}` | The staff member and the time, Central time. | Never unknown. |
| `{{previous_record}}` | The earlier record this one replaces. | "none (first record)" |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}`, `{{city_licence_number}}`, `{{state_excise_licence_number}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). `seller_address` is also the mailing address every offer email shows (15 U.S.C. 7704(a)(5)). | License lines: "not set". The others are never unknown. |
| `{{document_fingerprint}}`, `{{page}}`, `{{pages}}` | The stored record. | Always present once stored. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed document starts here. Part 1 is what the staff member asks, or what the customer sees on the link page. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

## Part 1. How may we contact you? {{pending_counsel}}

### About your job

May we contact you about your roofing job, for example to set a time, send a quote or tell you the crew is on the way?
<!-- Drafted. Job messages (approved item 1). -->

| | Yes | No |
|---|---|---|
| Phone calls to {{phone_number}} | [ ] | [ ] |
| Text messages to {{phone_number}} | [ ] | [ ] |
| Email to {{email_address}} | [ ] | [ ] |

### Offers and reminders

May we also send you occasional offers and reminders, for example a reminder to have your roof checked after a hail storm?
<!-- Drafted. Marketing (approved item 1). -->

| | Yes | No |
|---|---|---|
| Phone calls to {{phone_number}} | [ ] | [ ] |
| Text messages to {{phone_number}} | [ ] | [ ] |
| Email to {{email_address}} | [ ] | [ ] |

You do not have to say yes to offers and reminders to hire us. Saying no will not change your job, your price or your warranty.
<!-- Drafted. Mirrors 47 CFR 64.1200(f)(9)(i)(B) (consent is not a condition of purchase). No box is ticked in advance. -->

### Changing your mind

You can change any answer at any time. Reply "stop" to any text, tell the person who calls you, call {{company_phone}}, email {{company_email}}, or write to us at {{seller_address}}. Any clear way of telling us is enough, and we stop the same day we get your message.
<!-- Drafted. 47 CFR 64.1200(a)(10): any reasonable method; "stop" and similar words; no exclusive method; honored within ten business days at most. "Same day" is approved item 2. -->

We call and text only between 8 a.m. and 9 p.m. your time.
<!-- Drafted. 47 CFR 64.1200(c)(1) for solicitations; extended to job messages as a courtesy (approved item 3). -->

Every offer we email you says that it is an offer, shows our mailing address, {{seller_address}}, and has a way to tell us to stop. Our emails always come from our own address and have honest subject lines.
<!-- Drafted. 15 U.S.C. 7704(a)(3), (a)(4) and (a)(5); SDCL 37-24-47(2) and (3). -->

---

## Part 2. The record

<!-- Drafted. Stored by the app, never edited. A change is a new record that points to the one it replaces. -->

| | |
|---|---|
| Person | {{person_name}} |
| Phone | {{phone_number}} |
| Email | {{email_address}} |
| Job messages | Calls: {{job_calls}} · Texts: {{job_texts}} · Email: {{job_email}} |
| Offers and reminders | Calls: {{offer_calls}} · Texts: {{offer_texts}} · Email: {{offer_email}} |
| Do not contact at all | {{do_not_contact}} |
| How the answer was given | {{answer_method}} |
| Recorded by | {{recorded_by}} |
| Recorded at | {{recorded_at}} (Central time) |
| Replaces record | {{previous_record}} |

Rules the app applies to this record:

- An answer that was never asked counts as no.
- "Do not contact at all" overrides every other answer.
- An offer by call or text needs the person's own tick or signature, not only a spoken yes (counsel to confirm, header note, item 6).
- A "stop" or similar reply, or any other clear request, is recorded as a new record the same day it is received.
<!-- Drafted. 47 CFR 64.1200(a)(10) and (a)(11). -->

---

## Part 3. Written consent for automated marketing calls and texts (not in use) {{pending_counsel}}

<!-- Not in use. Shown to no customer until counsel approves the wording and Carson approves the cost of app-sent messages (outline section 7). Drafted to meet 47 CFR 64.1200(f)(9). The disclosure prints in the same type size as the rest of the card and directly above the signature line, so that it is clear and conspicuous. -->

By signing below, I agree that {{company_display_name}} may send me marketing calls and text messages at {{phone_number}} using an automatic dialing system or a prerecorded or artificial voice. I understand that I do not have to sign this, or agree to it, to buy any goods or services. I can withdraw this consent at any time in any reasonable way, including by replying "stop" to a text.
<!-- Drafted. 47 CFR 64.1200(f)(9)(i)(A) and (B); revocation per (a)(10). Counsel to confirm. -->

Name: ______________________  Signature: ______________________  Date: __________
Phone number: {{phone_number}}

<!-- Footer, regular type. -->
{{company_display_name}} · Contact consent record · Fingerprint {{document_fingerprint}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
