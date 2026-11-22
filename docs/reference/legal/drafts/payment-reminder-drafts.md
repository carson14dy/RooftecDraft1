<!--
Document: D21, Payment reminder drafts.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel for any sentence about liens, interest or collection; none is drafted. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute sets the wording of a payment reminder. Every sentence is "drafted".

Sources:
- 15 U.S.C. 1692a(6), https://www.law.cornell.edu/uscode/text/15/1692a (read 2026-11-17). The federal debt collection act's "debt collector" is, in general, a business that collects debts "owed or due ... another", but the term "includes any creditor who, in the process of collecting his own debts, uses any name other than his own which would indicate that a third person is collecting or attempting to collect such debts." So every reminder goes out in the company's own name and never under another name, such as a made-up collections department. Whether any other part of that act or any South Dakota collection rule applies to the company was not researched (counsel to confirm).
- AG-1, https://consumer.sd.gov/fastfacts/construction.aspx (re-read 2026-11-17): the homeowner is told to "Know when you can withhold payment" and not to make the final payment "until you're satisfied". A reminder therefore never pushes past an open complaint about the work (rule 4 below).
- SDCL 37-24-6, research step 2026-11-17 (https://sdlegislature.gov/api/Statutes/37-24-6.html, as summarised in the research file, section 3): a deceptive act in connection with a sale is unlawful. A reminder states the facts and makes no threat or false statement.
- 47 CFR 64.1200(a)(2), https://www.law.cornell.edu/cfr/text/47/64.1200 (research step, 2026-11-17), and SDCL 37-24-47, https://sdlegislature.gov/api/Statutes/37-24-47.html (research step, 2026-11-17): consent rules for autodialed marketing texts and the ban on misleading email subject lines. A reminder is not marketing and is sent person to person from Carson's own phone or mailbox; its subject line names the invoice plainly.
- Repository, read only: `docs/spec/c-asphalt.md` ("Reminders are drafts for Owner/Admin review"; "An invoice, receipt or request is never proof of settlement"). CLAUDE.md: "A letter or message in Carson's or the company's name goes to Carson as a draft unless Carson says to send it."
-->

# D21. Payment reminder drafts (template draft)

## Drafting note (not printed)

**What the app does.** When an installment is past due, the app drafts a reminder. Nothing is sent until the Owner or an Admin reads it, edits it if needed, and approves it. Approving it opens Carson's own email or text app with the words filled in; the person presses send. The app logs that a reminder was approved and when. The app sends nothing itself.

**Things that cost money (not planned).** App-sent email and app-sent text messages carry service or carrier fees and need Carson's yes (outline section 7). A payment link in a reminder needs card or bank processing, which carries fees and needs Carson's yes (constants MNY-8). Certified mail for a reminder letter costs postage and needs Carson's yes.

**Rules every reminder follows.**
1. It goes out in the company's own name, DeYoung Contracting, signed by a real person. It never uses another name (15 U.S.C. 1692a(6)).
2. It states the facts: the invoice, the amount, what it was due upon and how many days ago. It makes no threat. It never mentions a lien, interest, a late fee, a collection agency, a lawyer, a court or a credit report. Any such sentence needs counsel's approval first (outline D21).
3. It is polite at every step. The third reminder asks for a call; it does not escalate the tone.
4. No reminder is drafted while the customer has an open complaint about the work, an open punch item that the customer has said holds back payment, or an insurer payment recorded as "held by mortgage company". The app shows the Owner the reason instead.
5. No reminder is drafted for a deposit while any cancellation right is still open. Pressing for money during the cancellation period could look like pressure not to cancel.
6. It goes only to the customer who signed the agreement, at a phone or email the customer gave and agreed to be contacted at (the contact consent record, D11). Never to a neighbor, an employer or a family member who did not sign.
7. It is sent between 8 a.m. and 8 p.m. Central time, as a courtesy (constants CLK-1). No law was researched for this; it is good practice.
8. Text messages are short and carry no amount when the phone might be shared. The draft's text versions name the invoice and ask the customer to check their email or call.
9. At most three reminders per invoice. After the third, the app stops drafting and shows the Owner the option of preparing the lien pack for counsel (D22). The app never says so to the customer.

**Schedule (approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)).** First reminder 7 days after the due-upon point, second at 21 days, third at 45 days. These are business choices, not law. The lien deadline does not wait for reminders: the Owner sees the lien deadline (D22) on the job from the last day of work, whatever the reminders say.

**Counsel to confirm.** Any sentence about liens, interest or collection (none is drafted). Whether any debt collection rule applies to a contractor collecting its own invoice in its own name.

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{customer_first_name}}`, `{{customer_name}}` | The one customer signer this reminder goes to | The reminder is not drafted. |
| `{{invoice_number}}`, `{{invoice_date}}` | The past-due invoice | "not assigned" (the date always prints) |
| `{{installment_name}}` | Deposit, Progress payment or Final payment | Never unknown. |
| `{{amount_due}}` | The invoice's amount still unpaid | The reminder is not drafted. |
| `{{due_upon}}`, `{{due_point_date}}` | The due-upon point and the day it was reached | The reminder is not drafted. |
| `{{days_overdue}}` | Days since the due-upon point, Central time | Computed. |
| `{{property_address}}` | The property record | "your property" |
| `{{company_signer_name}}` | The Owner or Admin who approves it and sends it from their own phone or mailbox | The reminder is not approved. |
| `{{company_display_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | Settings, Company (`shared-fields-and-patterns.md`, section 1) | Never unknown. |

---

<!-- BEGIN DRAFT 1. Email or letter, first reminder. Regular type. -->

**Subject:** Invoice {{invoice_number}} from {{company_display_name}}

Hello {{customer_first_name}},

<!-- drafted. -->
This is a friendly reminder that invoice {{invoice_number}}, dated {{invoice_date}}, for the {{installment_name}} on the roof at {{property_address}}, is still open. The amount due is {{amount_due}}. It was due {{due_upon}}, which was reached on {{due_point_date}}.

If you have already sent it, thank you, and please ignore this note. If you have a question about the invoice or the work, call me at {{company_phone}} or reply to this email.

You can pay by check to {{company_display_name}}, mailed or handed to us at {{seller_address}}. Please write the invoice number on the check.

Thank you,
{{company_signer_name}}
{{company_display_name}}
{{company_phone}} · {{company_email}}

<!-- END DRAFT 1 -->

---

<!-- BEGIN DRAFT 2. Email or letter, second reminder. -->

**Subject:** Second reminder: invoice {{invoice_number}} from {{company_display_name}}

Hello {{customer_first_name}},

<!-- drafted. -->
Our records show that invoice {{invoice_number}}, for the {{installment_name}} on the roof at {{property_address}}, is still unpaid. The amount due is {{amount_due}}, and it is now {{days_overdue}} days past the date it was due.

If something about the work or the invoice is holding up payment, please tell me. I would rather fix a problem than send another reminder. If the payment is on its way, thank you.

You can pay by check to {{company_display_name}} at {{seller_address}}. Please write the invoice number on the check.

Thank you,
{{company_signer_name}}
{{company_display_name}}
{{company_phone}} · {{company_email}}

<!-- END DRAFT 2 -->

---

<!-- BEGIN DRAFT 3. Email or letter, third reminder. -->

**Subject:** Please call us about invoice {{invoice_number}}

Hello {{customer_first_name}},

<!-- drafted. No threat and no mention of a lien, interest or collection (rule 2). -->
Invoice {{invoice_number}}, for the {{installment_name}} on the roof at {{property_address}}, is still unpaid. The amount due is {{amount_due}}, now {{days_overdue}} days past due.

Please call me at {{company_phone}} this week so we can settle it. If paying the whole amount at once is hard, tell me, and we can talk about it.

Thank you,
{{company_signer_name}}
{{company_display_name}}
{{company_phone}} · {{company_email}}

<!-- END DRAFT 3 -->

---

<!-- BEGIN TEXT MESSAGE VERSIONS. Sent from Carson's own phone. No amount (rule 8). -->

<!-- drafted. -->
**Text 1:** Hi {{customer_first_name}}, this is {{company_signer_name}} with {{company_display_name}}. A friendly reminder that invoice {{invoice_number}} for your roof is still open. Details are in your email. Questions? Call {{company_phone}}. Thank you!

**Text 2:** Hi {{customer_first_name}}, {{company_signer_name}} with {{company_display_name}} again. Invoice {{invoice_number}} is still open. If anything about the work is holding it up, please let me know. {{company_phone}}.

**Text 3:** Hi {{customer_first_name}}, {{company_signer_name}} with {{company_display_name}}. Could you give me a call this week about invoice {{invoice_number}}? {{company_phone}}. Thank you.

<!-- END TEXT MESSAGE VERSIONS -->
