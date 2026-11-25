<!--
Document: D10, Electronic records consent.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute gives the words of this card; every sentence is "drafted". Each sentence answers one item the federal statute lists, and the comment after it names the item.

Sources re-read for this draft on 2026-11-17:
- 15 U.S.C. 7001(c), Cornell LII copy, https://www.law.cornell.edu/uscode/text/15/7001 (read 2026-11-17). Before consenting, the consumer gets a clear and conspicuous statement of: (B)(i) the right to paper and the right to withdraw consent, with any conditions, consequences or fees of withdrawing; (B)(ii) whether the consent covers one transaction or identified categories of records; (B)(iii) how to withdraw and how to update electronic contact details; (B)(iv) how to get a paper copy after consenting and whether there is a fee; (C)(i) the hardware and software needed to open and keep the records; and (C)(ii) consent given electronically "in a manner that reasonably demonstrates that the consumer can access information in the electronic form". (D) If the requirements change in a way that risks access, the consumer gets the new requirements and a free right to withdraw, and consents again. (c)(4) A withdrawal does not undo records already delivered and takes effect within a reasonable time.
- SDCL 53-12-8, https://sdlegislature.gov/api/Statutes/53-12-8.html (read 2026-11-17): the electronic transactions chapter applies only between parties who each agreed to deal electronically.
- SDCL 53-12-17, https://sdlegislature.gov/api/Statutes/53-12-17.html (read 2026-11-17): an electronic record meets a writing requirement only if it is "capable of retention by the recipient at the time of receipt", and it is not if the sender "inhibits the ability of the recipient to print or store the electronic record".
-->

# D10. Electronic records consent

## Drafting note (this section never prints)

**When it shows.** On the customer link page, before the first document opens. It is recorded once per customer signer and can be withdrawn at any time. Each customer signer consents for themselves; one signer's consent does not cover another.

**What it does not change.** The signed agreement copy and the notices of cancellation (D07, D08) are still handed over on paper at signing, even when the customer consents (outline D07 and D10, safe default). This card says so.

**Delivery at $0.** A document is sent from Carson's own mailbox or phone, and the app records the recipient, the time and the file's fingerprint (c-asphalt.md, "Delivery at $0"). App-sent email and app-sent texts carry service fees and are not planned without Carson's yes (outline section 7).

**Counsel to confirm.**

1. The card's wording as a whole.
2. Whether the copy of the contract that the door-to-door rules require may be delivered by email alone. The safe default is paper at the door.
3. The scope chosen: all records for the customer's job or jobs at one property, for as long as the company works with the customer on that property, including the warranty period (15 U.S.C. 7001(c)(1)(B)(ii)(II), "identified categories of records").
4. Whether the access test (opening a test document and typing the code inside it) "reasonably demonstrates" access under 15 U.S.C. 7001(c)(1)(C)(ii).
5. Whether "within two business days" is a reasonable time for a withdrawal to take effect (15 U.S.C. 7001(c)(4)). It is a drafted company promise.
6. Whether a consent given by a tap and a typed name is enough, or whether a signed paper version should also be offered. The draft offers a paper version on request.

**Approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11).**

- Paper copies are free, always. The statute requires the card to say whether there is a fee; it does not require the copy to be free.
- Withdrawal takes effect within two business days.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{customer_name}}` | The customer signer giving consent. | Never unknown. |
| `{{property_address}}` | The property the consent covers. | Never unknown. |
| `{{delivery_address}}` | The email address or phone number the link went to. | Never unknown; the link has a destination. |
| `{{access_code}}` | A four-digit code printed inside the test document, new for each consent. | Never unknown. |
| `{{consented_at}}` | The time of the tap, Central time. | "not consented" |
| `{{withdrawn_at}}` | The time a withdrawal was received. | "not withdrawn" |
| `{{card_version}}` | This card's version. | Never unknown. |
| `{{access_test_result}}` | "passed" or "not passed", with the time of the test. | "not taken" |
| `{{withdrawal_channel}}` | How a withdrawal came in: the link page, a call, an email or a letter. | "not withdrawn" |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}`, `{{city_licence_number}}`, `{{state_excise_licence_number}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). | License lines: "not set". The others are never unknown. |
| `{{document_fingerprint}}`, `{{page}}`, `{{pages}}` | The stored card and record. | Always present once stored. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed document starts here. It shows as a card on the customer link page and prints the same way on request. The whole card is shown before the "I agree" button, with nothing hidden behind a link: 15 U.S.C. 7001(c)(1)(B) asks for a "clear and conspicuous statement" before consent. Body type at least 12 point on screen; headings in bold. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

## Getting your papers electronically {{pending_counsel}}

You can choose to get the papers for your roofing job electronically, by email or by text message link, instead of on paper. You do not have to. If you say no, we give you everything on paper.
<!-- Drafted. Consent is a choice: 15 U.S.C. 7001(c)(1)(A); SDCL 53-12-8. -->

### What this covers

If you agree, we may send you these papers for your job at {{property_address}} electronically: quotes, the agreement and copies of it, change orders, invoices, receipts, letters about your job, the completion certificate and the warranty. This lasts for as long as we work with you on this property, including the warranty period, unless you withdraw.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(B)(ii): identified categories of records. Counsel to confirm (header note, item 3). -->

Some papers still come to you on paper. On the day you sign, we hand you a paper copy of your signed agreement and paper copies of your notices of cancellation, even if you agree here.
<!-- Drafted. Safe default (header note, item 2). -->

### Your right to paper

You can ask for a paper copy of any paper we sent you electronically, at any time. Call {{company_phone}}, email {{company_email}}, or write to us at {{seller_address}}. Paper copies are free.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(B)(i)(I) and (B)(iv). "Free" is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11). -->

### Withdrawing your consent

You can withdraw your consent at any time, for free. Tap "Stop electronic delivery" on your link page, call {{company_phone}}, email {{company_email}}, or write to us at {{seller_address}}.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(B)(i)(II) and (B)(iii). -->

If you withdraw, we send you everything on paper from then on, by mail or by hand. Nothing else changes: your agreement, your price and your warranty stay the same, and there is no fee. Your withdrawal takes effect within two business days after we receive it. Papers we sent you electronically before then still count.
<!-- Drafted. Conditions, consequences and fees: 15 U.S.C. 7001(c)(1)(B)(i)(II). Prospective effect: 15 U.S.C. 7001(c)(4). "Two business days" is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11); counsel to confirm (header note, item 5). -->

### Keeping your email and phone number current

If your email address or phone number changes, tell us by calling {{company_phone}} or emailing {{company_email}}, or change it on your link page.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(B)(iii). -->

### What you need

To open and keep these papers you need:

- a phone, tablet or computer with a current web browser and an internet connection;
- a program that opens PDF files, which most phones and computers already have;
- the email address or phone number above, so the link reaches you; and
- a way to save the files, or a printer if you want paper.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(C)(i). No third-party brand names. -->

Our papers are PDF files. We never stop you from saving or printing them.
<!-- Drafted. SDCL 53-12-17 (a record must be capable of retention; the sender may not inhibit printing or storing). -->

If what you need ever changes in a way that could stop you opening our papers, we will tell you what is new, ask for your consent again, and you can withdraw for free.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(D). -->

### Show that you can open our files

Open the test document below. It is a PDF file like the ones we will send. Type the four-digit code printed inside it.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(C)(ii). Counsel to confirm (header note, item 4). -->

[ Open the test document ]  Code: [ _ _ _ _ ]
<!-- The "I agree" button stays off until the code matches {{access_code}}. -->

### Your answer

[ ] I have read this card. I agree to get the papers for my roofing job electronically, as described above. I know I can ask for paper copies for free and can withdraw at any time.
<!-- Drafted. 15 U.S.C. 7001(c)(1)(A): affirmative consent. The box is never ticked in advance. -->

Your name: [ {{customer_name}} ]

[ I agree ]   [ No thanks, send me paper ]
<!-- Drafted. Both buttons are the same size and weight, so the paper choice is as easy as the electronic one. -->

If you would rather sign this on paper, ask us and we will bring a printed copy.
<!-- Drafted. Counsel to confirm (header note, item 6). -->

---

<!-- Part 2. The record. Stored by the app, never edited. A withdrawal is a new record that points to the consent it ends. -->

## The consent record

| | |
|---|---|
| Customer | {{customer_name}} |
| Property | {{property_address}} |
| Link sent to | {{delivery_address}} |
| Card version shown | {{card_version}} |
| Access test | {{access_test_result}} (passed or not passed, with the time) |
| Consented at | {{consented_at}} (Central time) |
| Withdrawn at | {{withdrawn_at}} |
| How the withdrawal came in | {{withdrawal_channel}} |

<!-- Footer, regular type. -->
{{company_display_name}} · Electronic records consent, card {{card_version}} · Fingerprint {{document_fingerprint}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
