# Customer documents: the outline for drafting

Prepared 2026-11-17 by the advisor Carson named for customer documents (answers file, 2026-11-17, item 19).

This outline plans the document set. It does not contain the final wording. Three drafting groups write the wording from it (section 5).

This is research and planning, not legal advice. Carson's item 19 says the advisor researches the documents, the drafting session works them out with the advisor, and Carson approves what they find and make. The answers file also notes that a lawyer's review is still recommended before real customer use. That review costs money, so it needs Carson's yes (section 7).

## 0. What this outline was built from

- The legal research is in `docs/reference/legal/research-law.md`. Every legal fact here comes from it, with its source and the date read.
- The warranty research is in `docs/research/labor-warranty.md`.
- The design's customer document artboard is the spec named "A-Document" and its section 6.9a, "What each document prints".
- The engine's current wording rules are in `docs/spec/c-asphalt.md` and in the engine's document code (`packages/domain/src/agreement-document.ts`, `quote-document.ts` and `payment-document.ts`). The repository was read only.
- Carson's recorded answers are in the decision register (`docs/decisions/decision-register.md`).
- The advisor re-read eight primary sources on 2026-11-17 to check the form texts that the documents must copy: SDCL 37-24-5.2, 37-24-5.3, 37-24-5.4, 37-24-50, 37-24-51, 44-9-15 and 44-9-16, and 16 CFR 429.1. Section 10 lists every source with its address and the date read.

## 1. Company identity on every document

- The display name is DeYoung Contracting.
- The legal name is Carson DeYoung.
- The address is 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106.
- The phone is (712) 230-4608 and the email is deyoungtechnologiesllc@gmail.com (answers file, 2026-11-17, item 18, "for now").
- The licence numbers are not set. The City contractor licence line prints "City contractor licence: not set". The State excise licence line prints "State excise licence: not set".
- Carson's recorded answer (2026-11-16, question 6) is that screens show DeYoung Contracting and the legal name is used where a legal name belongs. A contract party and the "name of seller" blank in a statutory form are places where a legal name belongs.
- Proposed wording for the party line, for Carson to approve: "Carson DeYoung, doing business as DeYoung Contracting". The form of the business (sole proprietorship or company) is not confirmed, so this line is counsel to confirm.
- The design's sample block (a post-office box and a 605 phone number) is sample data. Real documents use the details above.
- No document says "licensed", "bonded" or "insured" while the licence, bond and insurance lines are not set.

## 2. Rules every document follows

1. Only measured or entered values print on a customer document. Draft, inferred and illustrative values never print (repository invariant 3, rule R8).
2. Unknown is not zero. An unset value prints as plain words, for example "Price valid until: not set", "Payment schedule: not set", "Labor warranty: not set" and "Number: not assigned". The design asks for plain words and no setting codes. The engine's contract prints a setting code on a few "not yet set" lines today, and the build task reconciles the two.
3. No customer document prints cost, overhead, margin, a labor rate, a supplier price or a payment reference.
4. The Owner or an Admin approves every quote version and every change-order version before it is sent. A Project manager may also approve a quote version (Carson, 2026-11-16). Sending is never acceptance.
5. Accepted versions and executed documents never change. A change makes a new version. Every stored document carries its fingerprint and its number, or "Number: not assigned" while the numbering format is unset.
6. Templates carry no store name and no brand name. A product name prints only when a person entered it on that job.
7. Each sentence in a document belongs to one of three wording classes.
   - "Statute's words" are copied word for word from the statute or rule, in the type size and weight the law requires. The drafting groups never edit them. Each group re-reads the source on the day it drafts and records the address and the date.
   - "Drafted" sentences are written by the drafting groups from this outline. Carson approves them. The repository's recorded rule is that wording counsel has not approved is labelled "pending counsel" (c-asphalt.md, "Counsel first"). That rule stays until Carson changes it by a dated line.
   - "Counsel to confirm" marks a point this outline could not settle from a primary source. The draft takes the safe default named here, and the point is listed for the lawyer.
8. A "pending counsel" label never sits inside a statutory form, because adding words could change the required form. It prints once, in the footer of the page, beside the rules pack version.
9. These clauses never appear in any document: a waiver of a cancellation right, a confession of judgment, and a promise to pay, waive or rebate an insurance deductible. Sources: SDCL 37-24-5.5, 16 CFR 429.1(d) and SDCL 37-24-50. The build tests check that they are absent.
10. The design's cancellation sentence ("or within 72 hours of signing, whichever is later") is not the recorded rule and appears on no stored document.
11. The language of the documents must match the language of the sales talk (16 CFR 429.1(a)). The app's documents are English only. Section 8 proposes how the app handles a sales talk in another language.
12. Times and dates are Central time (constants CLK-1).

## 3. Which papers a job gets

| Situation | Papers the app produces |
|---|---|
| Every job | The quote (D01), the roofing agreement (D02), the door-to-door notice of cancellation in two copies (D07), the oral notice record (D09), the execution record (D13), invoices and receipts (D15, D16), the certificate of completion (D19) and the workmanship warranty (D20). |
| The work repairs storm damage, or insurance pays any part, or either answer is unknown | The storm notice of cancellation in two copies (D08) is added. The insurance-funded job addendum (D03) is added when insurance pays any part. |
| The customer receives anything electronically | The electronic records consent (D10) comes first. |
| The customer picks a product or colour | The selection sheet (D04). |
| The scope or price changes after signing | A change order (D05). |
| The customer asked for urgent temporary work | The emergency work authorization and the customer's handwritten statement (D12). |
| The customer cancels | The cancellation acknowledgment and refund notice (D14) and a credit memo (D17). |
| A payment is made | A receipt (D16) and, when Carson uses them, a lien waiver (D18). |
| The customer does not pay | Reminder drafts (D21) and the lien pack for counsel (D22). The app never files anything. |

The storm notice question has three answers: yes, no and unknown. Unknown is treated as yes, because unknown is not "no". This is a proposal for Carson to approve.

Every signing at the customer's home counts as a door-to-door sale, even when the customer invited the visit (16 CFR 429.0(a); SDCL 37-24-5.1). The outline therefore attaches D07 to every agreement. Whether a signing at 1601 S Discovery Avenue would fall outside the rule is not confirmed, so no switch for it is planned.

## 4. The documents

Each document lists its purpose, when the app produces it, who signs, the required clauses with their source, the fields it pulls from the job, and what stays counsel to confirm.

### Group A: price and agreement papers

#### D01. Roof replacement quote

- **Purpose.** It gives the customer the scope and the price in writing before any agreement.
- **When.** The app stores it when the Owner, an Admin or a Project manager approves a quote version. Before approval it is a preview.
- **Who signs.** The customer signs to accept. Nobody signs for the company; the approval is recorded.
- **Required clauses and sources.**
  - No statute requires a written quote. The Attorney General recommends written price quotes (source AG-2).
  - The quote prints the company identity block, the scope by roof section, the product, the extras, the total, the "Work not included" section and the "Price valid until" date (c-asphalt.md, "Customer documents" and "Version terms").
  - The contractor's excise tax may print as a separate line (SDCL 10-46A-12). The line stays "not set" while the excise setting (constants MNY-4) waits on the accountant.
  - The quote says that it is not a contract and that the work starts only under a signed agreement.
- **Fields.** The company block; the customer's name; the property address; the job number; the version number and approval date; each section's squares and pitch; the product and the colour when entered; each extra with its amount; the total; the excluded sections with their reasons; the valid-until date.
- **Counsel to confirm.** Whether the accept line on a quote signed at the home makes the quote a "contract" that needs the notice of cancellation attached. The safe default is that acceptance of the quote leads to the agreement (D02), and the customer's binding signature is taken only on the agreement.

#### D02. Roofing agreement

- **Purpose.** It is the contract for the roof replacement. It is the longest document in the set.
- **When.** The app prepares it from an accepted quote version. It is stored when prepared and locked when executed.
- **Who signs.** Every signer for the customer signs and dates. The Owner or an Admin countersigns for the company. A warning shows when a signer is a tenant or other non-owner (rule C12).
- **Required clauses and sources.**
  - Statute's words: the date of the transaction, the seller's name and address, and the boldface 10-point buyer's statement placed right beside the customer's signature space (SDCL 37-24-5.3(1); 16 CFR 429.1(a)).
  - Statute's words: on a storm job, the boldface 10-point 72-hour statement, given before the customer signs (SDCL 37-24-51).
  - Statute: a statement that the company does not pay or rebate any part of an insurance deductible (SDCL 37-24-50). The outline prints this on every agreement.
  - Statute: no waiver of the right to cancel and no confession of judgment (SDCL 37-24-5.5; 16 CFR 429.1(d)).
  - Statute: the excise tax may be a separate line that is part of the total (SDCL 10-46A-12).
  - Recommended by the Attorney General (source AG-1), each as a drafted clause: the contractor's name, address, phone and licence numbers; estimated start and completion dates; the payment schedule; the contractor's duty to get the permit; how change orders work; the materials list with product, colour and size; the warranty terms and who honours them; what is included and what is not, including clean-up and hauling; and a line that spoken promises count only when written in.
  - Recorded in the repository, each as a drafted clause: the "Work not included" section; the price-valid-until date; the material price change rule (unset, so it prints "not set" and no escalation clause prints); hidden-condition unit prices and their cap (unset); the three installments; "Start date: set after the cancellation period"; "Changes to the work are made only by a signed change order."
  - Drafted clauses the outline adds: who the signers are and their authority to sign; the customer's part (access, driveway, pets, loose items in the attic); weather delays; protection of the property and daily clean-up; who registers the manufacturer's warranty; a pointer to the workmanship warranty (D20); and an invitation to ask for a lien waiver with each payment (source AG-1).
- **Fields.** The company block; the agreement number; the quote version and its fingerprint; each signer's name and relationship; the ownership check source and date; the property address; the scope, extras, total and "Work not included" exactly as on the quote version; the installment amounts and due-upon points; the valid-until date; the storm and insurance answers; the labor warranty years; the rules pack version; the transaction date.
- **Counsel to confirm.** The party line (section 1). The deposit amount against the cancellation window (constants MNY-7). Whether a late-payment charge or interest may be stated, and at what rate; this outline did not research it, so no such clause is drafted. Whether to add clauses on disputes, attorney's fees and the county for any court case; none is drafted. Whether a notice of lien rights to the owner should print; no statute requiring one was found. The meaning of "midnight" and the day counting (constants CLK-4, CLK-5).

#### D03. Insurance-funded job addendum

- **Purpose.** It records the insurance facts and keeps the company on the right side of the deductible rule and the claim boundary.
- **When.** The app adds it to the agreement when the job is marked insurance-funded.
- **Who signs.** The customer and the company, with the agreement.
- **Required clauses and sources.**
  - Statute: the company does not advertise, promise, pay or rebate any part of the deductible, and a contract that breaks this rule is void (SDCL 37-24-50).
  - Statute's words: the storm 72-hour statement and form travel with it (D08; SDCL 37-24-51).
  - Recorded in the repository: the customer deals with the insurer and decides the claim, and the company supplies the estimate, photos and documents only (rule W5). If the insurer denies the claim, a linked cash version needs fresh acceptance (rule C2). Money held by a mortgage company shows as "held by mortgage company", never as paid (rule CG11).
- **Fields.** The insurer's name; the claim number; the deductible amount as the customer entered it; who pays (insurer, customer, mortgage holder); the date the customer was told of a denial, when there is one.
- **Counsel to confirm.** Whether a roofer may speak with the insurer for the customer at all; no South Dakota source was found either way. Whether the agreement may depend on the insurer's approval, and how that clause reads.

#### D04. Material and colour selection sheet

- **Purpose.** It records the product and colour the customer chose, so the order and the roof match the choice.
- **When.** The app produces it when a product or colour is entered or changed before the order.
- **Who signs.** The customer signs or initials. A choice that changes the price goes by change order (D05) instead.
- **Required clauses and sources.** No statute requires it. The Attorney General recommends a detailed materials list with brand, colour and size, and a line on who chooses items later (source AG-1).
- **Fields.** The job number; the product, colour and accessory lines as entered; the squares; the selection date; who recorded it.
- **Counsel to confirm.** Nothing. This sheet carries no legal wording.

#### D05. Change order

- **Purpose.** It changes the scope or the price of an executed agreement as a new version.
- **When.** The app stores it when the Owner or an Admin approves the change-order version (the plan's current rule; question 35 in the answers file is still open).
- **Who signs.** The customer and the company.
- **Required clauses and sources.**
  - No statute sets its contents. The Attorney General recommends that the contract say how change orders are handled (source AG-1).
  - Recorded in the repository: it prints the reason, each line with its amount, the contract before the change, the change, the contract after the change, the payment schedule that results and the valid-until date. Hidden conditions inside the pre-authorized cap post at the contract unit price and are not change orders (rule C14).
  - The excise tax that applies to the contract applies to the change (source DOR-1).
- **Fields.** The agreement number; the version it amends; the reason in the customer's words; the added and removed lines; the three totals; the revised installments; the valid-until date.
- **Counsel to confirm.** Whether a change order signed at the home carries its own three-business-day right and needs its own notice (D07). The safe default is to attach a fresh notice to every change order of $25 or more signed at the home. How that default fits a change made in the middle of an install is open, together with the repository's open item on the mid-install method.

#### D06. Crew work order and subcontract terms

- **Purpose.** It tells the crew what to build and sets the terms between the company and a subcontract crew. It is not a customer document.
- **When.** The app produces a work order version from the accepted agreement version. The crew accepts each version.
- **Who signs.** The crew lead accepts for the crew. The Owner or an Admin signs the subcontract terms once per crew.
- **Required clauses and sources.**
  - Recorded in the repository: the terms cover the labor warranty, the callback duty, liability, workers' compensation or its exemption, and the crew's City licence. The State's prime contractor's exemption certificate is attached per project before the start (rule S36/C10; source DOR-1).
  - The work order prints quantities and instructions and no customer price.
- **Fields.** The job number and address; the sections and quantities; the delivery and crew dates; the crew's name; the expiry dates of the crew's licence and insurance documents; the exemption certificate reference.
- **Counsel to confirm.** All subcontract terms. Whether a crew is a subcontractor or an employee is for counsel and the accountant, and this outline did not research it.

### Group B: cancellation, consent and signing records

#### D07. Notice of cancellation, door-to-door sale (two copies)

- **Purpose.** It is the form the law requires so the customer can cancel within three business days.
- **When.** The app prints it with every agreement, as two completed copies, each on its own page so it can be detached.
- **Who signs.** Nobody at signing. The customer signs and dates one copy only to cancel.
- **Required clauses and sources.**
  - Statute's words: the full form in SDCL 37-24-5.4(1) and 16 CFR 429.1(b), in 10-point bold, captioned "NOTICE OF CANCELLATION".
  - The two forms differ in one phrase. The federal form says "or send a telegram". The South Dakota form, as amended in 2019, says "or send an electronic notice". The safe default prints both ways of sending in the one sentence.
  - The seller must complete both copies before handing them over: the seller's name, the address of the seller's place of business, the date of the transaction, and a cancel-by date no earlier than the third business day after it (SDCL 37-24-5.4(2); 16 CFR 429.1(c)).
- **Fields.** The seller's name and address; the transaction date; the cancel-by date from the rules pack (constants CLK-4 and CLK-5); the agreement number; the rules pack version in the footer.
- **Counsel to confirm.** Whether one sentence that names both the telegram and the electronic notice keeps the form "substantially" as each rule requires. Whether the engine's present practice of leaving the two dates as blanks filled by hand meets "completed"; the outline's default is that the app prints both dates when the signing day is known and that the notice is prepared again when the signing day changes. Which day is the transaction date when two signers sign on different days. The business-day table: the federal list includes Juneteenth and the South Dakota list does not, and the later date satisfies both. Whether a notice delivered only electronically is "attached and easily detachable"; the safe default is a paper notice handed over at signing.

#### D08. Notice of cancellation, storm damage roofing contract (two copies)

- **Purpose.** It is the second form South Dakota requires for storm damage roof repair. It gives 72 hours from signing and a further 72 hours from an insurer's denial.
- **When.** The app prints it with the agreement when the storm or insurance answer is yes or unknown. It must reach the customer before the customer signs.
- **Who signs.** Nobody at signing. The customer signs and dates one copy only to cancel.
- **Required clauses and sources.**
  - Statute's words: the boldface 10-point statement and the full form in SDCL 37-24-51, captioned "NOTICE OF CANCELLATION", in duplicate, attached and easily detachable, with the contractor's name and place-of-business address.
  - Statute: a mailed notice takes effect when it is put in a mailbox, properly addressed with postage paid. Any written sign that the customer does not wish to be bound is enough (SDCL 37-24-51).
  - Statute: a cancellation is subject to the supplier's reasonable documented restocking fee and to the agreed or reasonable cost of emergency repairs already done (SDCL 37-24-51).
- **Fields.** The contractor's name and address; the agreement number; the rules pack version in the footer. The statutory form has no cancel-by date blank.
- **Counsel to confirm.** Whether D07 and D08 may be merged into one form; the safe default prints both. Whether a plain sub-line outside the statutory text ("Form 1 of 2" and "Form 2 of 2") is allowed, since both forms share one caption. The refund deadline: the statute's body says "ten days" and its form says "ten business days". Whether a restocking fee may ever be charged when the door-to-door rule also applies, because that rule allows cancellation "without any penalty or obligation"; the safe default charges nothing on a cancellation made inside the three business days.

#### D09. Oral notice script and its record

- **Purpose.** The law requires that each buyer be told of the right to cancel in spoken words at signing. The script gives the words, and the record proves they were said.
- **When.** The script shows on the phone at signing. The record is stored before the agreement can be executed.
- **Who signs.** Nobody signs. The app records who gave the notice, to whom, and when.
- **Required clauses and sources.** Statute: tell each buyer orally at the time of signing, and never misstate the right (SDCL 37-24-5.3(2) and (3); 16 CFR 429.1(e) and (f)). The script is drafted, in plain words that say the same thing as D07 and, on a storm job, D08.
- **Fields.** The staff member's name; each signer's name; the time; the agreement number; which notices were explained.
- **Counsel to confirm.** The script's wording (the design lists it as a wording row that waits on counsel).

#### D10. Electronic records consent

- **Purpose.** It is the customer's agreement to receive documents and notices electronically.
- **When.** The customer link page shows it before the first document opens. The consent is recorded once per customer and can be withdrawn.
- **Who signs.** The customer taps "I agree". The tap is recorded with the time.
- **Required clauses and sources.**
  - Statute: before consent, a clear statement of the right to paper copies, the right to withdraw consent and what follows from withdrawing, what the consent covers, how to withdraw and how to update contact details, how to get a paper copy and whether there is a fee, and what hardware and software are needed. The consent must be given in a way that shows the customer can open the files (15 U.S.C. 7001(c)).
  - Statute: in South Dakota an electronic record meets a writing requirement only between parties who agreed to deal electronically (SDCL 53-12-8 and 53-12-17).
  - The design's present line ("I agree to receive these documents electronically. I can ask for paper copies at any time.") is too short for the list above. The drafting group writes the fuller card.
- **Fields.** The customer's name; the email or phone the link went to; the consent time; the withdrawal time when there is one.
- **Counsel to confirm.** The card's wording. Whether the copy of the contract that the door-to-door rules require may be delivered by email alone; the safe default is paper at the door.

#### D11. Contact consent record

- **Purpose.** It records how the customer agreed to be contacted by phone, text and email.
- **When.** It is recorded at the first contact and can be changed at any time.
- **Who signs.** The customer agrees in words or by a tick. The app records who took the answer and when.
- **Required clauses and sources.**
  - Rule: marketing texts or calls sent with an autodialer need the customer's prior express written consent (47 CFR 64.1200(a)(2); the research read only that part of the rule).
  - Statute: commercial email must not carry forged headers or a misleading subject line (SDCL 37-24-47).
  - Today the $0 path is a message from a person's own phone or mailbox, which the app composes and logs. App-sent texts and app-sent email cost money and are not planned (section 7).
- **Fields.** The customer's name; each channel with its yes or no; the date; who recorded it; any "do not contact" mark.
- **Counsel to confirm.** The consent wording, before any app-sent text is switched on.

#### D12. Emergency work authorization and the customer's handwritten statement

- **Purpose.** It lets urgent temporary work, such as a tarp, start before the three business days end, in the one way the law allows.
- **When.** The app produces the authorization only for the emergency job type. The app shows a short card that tells the customer what the handwritten statement must contain, and it stores a photo of the statement.
- **Who signs.** The customer writes, dates and signs the statement by hand. The customer and the company sign the authorization.
- **Required clauses and sources.**
  - Statute: the right to cancel is waived only when the buyer started the contact, the work meets a real and immediate personal emergency, and the buyer gives a separate statement in the buyer's own handwriting, dated and signed, that describes the emergency and expressly waives the right to cancel within three business days (SDCL 37-24-5.2(3); 16 CFR 429.0(a)(3)).
  - The company never writes or pre-prints the statement. The card gives guidance only.
  - Statute: there is no waiver of the storm 72-hour right. If the customer cancels a storm contract, the cost of emergency repairs already done is still payable (SDCL 37-24-51).
- **Fields.** The job number; the address; the description of the urgent work; the standing price (unset today, so the document cannot be issued until Carson sets it); the photo of the statement; the customer's spoken approval and its time.
- **Counsel to confirm.** The card's guidance wording. Whether a tarp before a full re-roof is one sale or two. The emergency job type itself still needs Carson's decision (c-asphalt.md, open item 11).

#### D13. Execution record

- **Purpose.** It is the app's own proof of how and when the agreement was signed.
- **When.** The app stores it when the agreement is executed.
- **Who signs.** Nobody. It is a record.
- **Required clauses and sources.** No statute requires it. It supports the duties above by recording each signer's signing time and method, each signer's acknowledgment of the notices, the oral notice with its giver and time, the countersignature, the execution time, the computed cancellation windows and order hold, the fingerprints of the contract and the notices, the paper of record, and how each signer got the executed copy (c-asphalt.md, "Cancellation mechanics" and "Lifecycle").
- **Fields.** All of the above, plus the electronic records consent state for each signer and the rules pack version.
- **Counsel to confirm.** Nothing in its wording. The clock values it shows wait on counsel's sign-off of the rules pack.

#### D14. Cancellation acknowledgment and refund notice

- **Purpose.** It tells the customer that the cancellation was received and when the refund is due, and it meets the duty to say what happens to delivered goods.
- **When.** The app drafts it when a cancellation is recorded. The Owner or an Admin approves it before it goes out.
- **Who signs.** The Owner or an Admin signs for the company.
- **Required clauses and sources.**
  - Statute: refund all payments within ten business days of receiving a valid door-to-door cancellation, cancel and return any note, and say within ten business days whether the company will take back or leave any delivered goods (SDCL 37-24-5.6; 16 CFR 429.1(g) and (i)).
  - Statute: for a storm contract, tender the payments within "ten days" (SDCL 37-24-51). The outline shows both dates and uses the earlier calendar date as the target.
  - The letter states the date the notice was received, the postmark date when it came by mail, the amount paid, the amount returned and how it is returned.
- **Fields.** The agreement number; the cancellation's received time and postmark date; which right was used; the payments from the ledger; the refund due date (constants CLK-8); any documented restocking fee or emergency repair cost.
- **Counsel to confirm.** The storm refund deadline. When, if ever, a restocking fee or emergency repair cost may be kept back (see D08).

### Group C: money, completion and lien papers

#### D15. Invoice (deposit, progress, final and adjustment)

- **Purpose.** It asks for a payment and shows the running balance.
- **When.** The app stores an invoice when an installment falls due or when a change order adjusts the balance. A sent invoice is never edited.
- **Who signs.** Nobody.
- **Required clauses and sources.**
  - No statute sets its contents beyond being accurate. The excise and use tax may be separate lines that are part of the total (SDCL 10-46A-12).
  - Recorded in the repository: the contract price, the amount paid to date, the amount due now and the installment name. An invoice is never proof of payment.
  - The pay line reads "Pay by check to DeYoung Contracting." A card or bank payment line prints only after Carson approves the fees (section 7).
- **Fields.** The company block; the invoice number; the customer and property; the installment; the contract price after change orders; the paid-to-date and due-now amounts; the due-upon point.
- **Counsel to confirm.** Any late-payment wording (none is drafted). The accountant confirms the tax line.

#### D16. Receipt

- **Purpose.** It shows the customer that a payment was received.
- **When.** The app stores it when a payment is recorded as settled in the ledger.
- **Who signs.** Nobody.
- **Required clauses and sources.** In a door-to-door sale the customer must get a completed receipt or contract copy at signing (16 CFR 429.1(a); SDCL 37-24-5.3(1)); the agreement copy meets that. The receipt prints who paid, the amount, the installment, the tender as a word and the balance after the payment.
- **Fields.** The payer; the amount; the date; the installment; the tender type; the balance.
- **Counsel to confirm.** Nothing.

#### D17. Credit memo and refund record

- **Purpose.** It corrects an invoice or records a refund without editing what was sent.
- **When.** The app stores it when a correction or refund is recorded.
- **Who signs.** Nobody.
- **Required clauses and sources.** Recorded in the repository: corrections go by adjustment invoice or credit memo, and refunds and reversals are new ledger rows (rules P18 and A7). After a cancellation it shows the refund date, which supports the deadlines in D14.
- **Fields.** The invoice it corrects; the amount; the reason; the refund method and date.
- **Counsel to confirm.** Nothing.

#### D18. Lien waivers and releases (four forms)

- **Purpose.** They tell the customer that the company gives up its lien right for the amount paid. The Attorney General tells homeowners to ask for one with every payment.
- **When.** The app offers a waiver at the progress and final payment points. An unconditional form can be produced only after the ledger shows the payment settled.
- **Who signs.** The Owner or an Admin signs for the company. Crews and suppliers sign the matching forms they give to the company.
- **Required clauses and sources.**
  - No South Dakota statute sets a waiver form (the research found none; not confirmed outside chapter 44-9). Waivers are recommended practice (source AG-1).
  - The four drafted forms are: conditional on a progress payment, unconditional on a progress payment, conditional on the final payment, and unconditional on the final payment.
  - Each names the property, the owner, the payer, the amount, the date the work is covered through, and the invoice it belongs to.
- **Fields.** The property address; the owner's name as entered; the payer; the amount; the through-date; the invoice and receipt numbers; the settled mark from the ledger.
- **Counsel to confirm.** All four forms. The repository says these templates come from counsel (rule S39), so the drafts are proposals until a lawyer signs them.

#### D19. Certificate of completion and punch list

- **Purpose.** It records that the physical work is done and lists anything still to fix.
- **When.** The app produces it at closeout, after the final checklist and photos.
- **Who signs.** The customer and the company.
- **Required clauses and sources.** No statute requires it. It prints the property, the agreement and version, the completion date, the scope summary, the punch items with their state, and the sentence "Completion is not payment." Physical completion, paperwork and the paid balance stay separate (rule N18-12).
- **Fields.** The property; the agreement and version; the physical completion date; the punch items; the last day of work.
- **Counsel to confirm.** Whether the customer's signature should also say that the customer accepts the work, and what that would mean for later claims.

#### D20. Workmanship warranty

- **Purpose.** It is the company's written promise about its own workmanship.
- **When.** The app produces it at closeout. The warranty text is also available before the sale. The federal rule that warranty terms be available before a sale covers product warranties (16 CFR 702.3), and the outline follows it here as good practice.
- **Who signs.** The Owner or an Admin signs for the company.
- **Required clauses and sources.**
  - A warranty that covers only the contractor's workmanship is outside the federal warranty act. A warranty that also covers materials must follow it (16 CFR 700.1(e) and (h)). The outline keeps this document to workmanship only. Materials are covered by the manufacturer's own warranty, which is a separate document.
  - The draft still follows the federal disclosure list as good practice: who is covered; what is and is not covered; what the company will do; when the term starts and how long it runs; the steps to make a claim with the company's name, address and phone; and the required sentences about state law where a limit or exclusion is used (16 CFR 701.3; 15 U.S.C. 2303 and 2308).
  - The Attorney General recommends stating who honours each warranty, its length and its limits (source AG-1).
  - Recorded in the repository: the labor warranty years print, or "Labor warranty: not set". The manufacturer registration number prints, or "Manufacturer registration: not entered".
  - The claim line uses the company's phone, (712) 230-4608.
- **Fields.** The property; the completion date; the colour and squares; the labor warranty years approved for that quote; the manufacturer registration number; the agreement number.
- **Counsel to confirm.** All warranty wording (the design lists it as a wording row that waits on counsel). Whether to label it "Limited warranty". Any limit on implied warranties or on indirect damages. Whether the warranty passes to a new owner. Whether it depends on payment in full. A term longer than ten years extends the usual time limit for construction claims (SDCL 15-2A-3), so the app warns inside the office when someone types more than ten.
- **Proposal for Carson, not his recorded answer.** The default is 5 years, changeable in Settings and per quote. His answer 9 asked only for research toward an average. The research found a usual range of one to five years, with ten years as a growing premium offer (sources MKT-1 to MKT-4).

#### D21. Payment reminder drafts

- **Purpose.** They are polite reminders for a balance that is due.
- **When.** The app drafts one when an installment is overdue. Nothing is sent until the Owner or an Admin approves it.
- **Who signs.** The sender signs with the company's name.
- **Required clauses and sources.** No statute sets the wording. Recorded in the repository: reminders are drafts for review, and a letter in the company's name goes to Carson as a draft unless he says to send it. A reminder states the facts and makes no threat. It never mentions a lien unless counsel approved that sentence.
- **Fields.** The customer; the invoice number; the amount due; the due-upon point; the days overdue.
- **Counsel to confirm.** Any sentence about liens, interest or collection.

#### D22. Lien pack for counsel

- **Purpose.** It gathers what a lawyer needs if a customer does not pay. It contains a draft lien statement, a cover letter for the owner's copy, an itemized account, and a draft satisfaction of lien for use after payment.
- **When.** The app prepares it only when the Owner asks. The app never mails or files anything.
- **Who signs.** The lien statement is verified by oath, so it is signed before a notary. A satisfaction is signed before two witnesses or a notary. Counsel directs both.
- **Required clauses and sources.**
  - Statute: the lien ends 120 days after the last work or the last material furnished unless a statement is filed with the register of deeds of the county, which is Minnehaha County for Sioux Falls (SDCL 44-9-15).
  - Statute: the statement sets out the notice of intention and the amount; that the amount is due and for what improvement; the names and post office addresses of the claimant and of the person the work was done for; the dates of the first and last items; a description of the property; the owner's name and address; and an itemized account. It is verified by oath (SDCL 44-9-16).
  - Statute: a copy goes to the owner by registered or certified mail before filing, and the post office receipt is attached to the filed statement (SDCL 44-9-17).
  - Statute: the owner may demand an itemized, verified account within 15 days after the contract is completed (SDCL 44-9-14).
  - Statute: a paid lien is released by a satisfaction, and failing to give one within ten days of a written demand has a cost (SDCL 44-9-21 and 44-9-22).
  - Statute: a lien must be enforced in court within six years of the last item (SDCL 44-9-24).
- **Fields.** The property address and its legal description as entered; the owner's name and address as entered; the first and last work dates; the last material date; the ledger's itemized account; the amount unpaid; the computed deadline, which shows "unknown" until a real job has its dates (Carson, 2026-11-17, item 21).
- **Counsel to confirm.** Everything in the pack. Whether the homestead exemption affects a lien on an owner-occupied house (SDCL 44-9-5). Certified mail, the filing fee and a notary may cost money, so each needs Carson's yes (section 7).

#### D23. Notice of project commencement and job-site posting (optional, off by default)

- **Purpose.** It is an optional filing that makes suppliers to subcontractors give written notice before they can claim a lien.
- **When.** The app prepares a draft only when the Owner asks. It is off by default.
- **Who signs.** The Owner signs. The filing goes to the register of deeds.
- **Required clauses and sources.** Statute: it is filed within 30 days of starting work, with the contractor's name and address, the owner's name and address, a general description of the work and the legal description of the property. The contractor's name and address and the location notice are posted at the site. The filing does not cloud the title (SDCL 44-9-50 to 44-9-53).
- **Fields.** The company block; the owner's name and address; the property's legal description; the work description; the start date.
- **Counsel to confirm.** Whether it is worth filing for a short re-roof. The filing fee is not confirmed and needs Carson's yes.

### Papers the app stores or points to but does not word

- The pick list and the inspection report are internal prints that already exist. They carry no legal wording and no price.
- The building permit application is the City's form. Sioux Falls requires a permit for re-shingling (source CITY-3).
- The prime contractor's exemption certificate is the State's form (source DOR-1).
- The manufacturer's warranty is the manufacturer's document. The app stores the registration evidence.
- The excise tax return and the accountant's export are not customer documents.

## 5. The three drafting groups

The groups are balanced by drafting effort, not by count. Group A has the fewest documents and the two longest. Group B has short documents that must match statutory text exactly. Group C has the most documents, three of which the engine already prints.

| Group | Documents | Main sources to re-read | Suggested hand-back file |
|---|---|---|---|
| A. Price and agreement papers | D01 quote, D02 roofing agreement, D03 insurance-funded job addendum, D04 selection sheet, D05 change order, D06 crew work order and subcontract terms | SDCL 37-24-5.3, 37-24-5.5, 37-24-50, 37-24-51 and 10-46A-12; 16 CFR 429.1(a) and (d); the Attorney General's construction page; c-asphalt.md | `docs/reference/legal/DRAFT-A-price-and-agreement.md` |
| B. Cancellation, consent and signing records | D07 door-to-door notice, D08 storm notice, D09 oral notice script and record, D10 electronic records consent, D11 contact consent record, D12 emergency authorization and handwritten statement, D13 execution record, D14 cancellation acknowledgment and refund notice | SDCL 37-24-1(2), 37-24-5.1 to 37-24-5.7 and 37-24-51; 16 CFR 429.0 to 429.2; 15 U.S.C. 7001(c); SDCL 53-12-8 and 53-12-17; 47 CFR 64.1200 | `docs/reference/legal/DRAFT-B-cancellation-and-consent.md` |
| C. Money, completion and lien papers | D15 invoice, D16 receipt, D17 credit memo and refund record, D18 lien waivers (four forms), D19 certificate of completion, D20 workmanship warranty, D21 payment reminder drafts, D22 lien pack for counsel, D23 notice of project commencement | SDCL 44-9-1 to 44-9-53, 10-46A-12 and 15-2A-3; 16 CFR 700.1, 701.3 and 702.3; 15 U.S.C. 2303 and 2308; the warranty research | `docs/reference/legal/DRAFT-C-money-completion-liens.md` |

What every group hands back:

1. The full wording of each document, in the order it prints, with each sentence marked "statute's words", "drafted" or "counsel to confirm".
2. For each statutory text, the address and the date it was re-read, and a note of any difference from this outline.
3. The list of fields each sentence needs, with the plain words that print when a field is unknown.
4. The questions for counsel and for the accountant that the group could not close.
5. Anything that would cost money, listed and not planned.

Shared rules for the groups:

- Group B owns the two statutory forms and the boldface statements. Group A places those statements in the agreement without changing a word.
- Group A owns the defined words (the customer, the company, the work, the agreement). Groups B and C use them.
- Sample values in the drafts are synthetic. No real customer name, price or supplier cost goes into a draft.
- No draft names a store or a brand.

## 6. Where the documents need a rule the repository does not have yet

The repository is read only for this step. Each line below is a proposed change to a recorded rule, so each needs Carson's dated line before a build task applies it.

1. The South Dakota door-to-door statute (SDCL 37-24-5.1 to 37-24-5.7 and 37-24-1(2)) is not cited in the spec. The notice (D07) must follow it as well as the federal rule.
2. The lien clock (constants CLK-9) counts from the last work day only. The statute and Carson's item 21 count from the last work or the last material delivery, whichever is later. The job needs a last-material date.
3. The refund clock (constants CLK-8) is ten business days. For a storm contract the statute's body says "ten days". The outline shows both dates and aims for the earlier one until counsel decides.
4. The engine prints one notice with both rights and with blank dates. This outline plans two statutory forms (D07 and D08) and printed dates on D07.
5. The engine prints the storm right on every agreement. This outline prints D08 when the storm or insurance answer is yes or unknown.
6. The engine labels each unapproved clause "pending counsel" at the end of the line. This outline keeps the label out of the statutory forms and prints it once in the footer of those pages.
7. The warranty document is recorded only as "labor-warranty years". This outline adds the disclosure layout in D20.
8. The record of the language of the sales talk is new (section 8, question 3).
9. The suggested time to keep a whole job file is ten years after completion, because construction claims can run that long (SDCL 15-2A-3). This is a recommendation, not a statute, and no retention rule is recorded for it yet.

## 7. Things that cost money and are not planned without Carson's yes

- A lawyer's review of the drafted documents. This outline recommends it before any real customer signs an app-made document.
- Card or bank payment processing, which carries a fee on each payment. Carson's item 10 says payments and invoices should be done in the app or website. The $0 path until he approves fees is the invoice, the check and the manual ledger.
- App-sent text messages and app-sent email, which carry carrier or service fees. The $0 path is a message from a person's own phone or mailbox, composed and logged by the app.
- A paid e-signature service. The $0 paths are a signed paper copy and the app's own signing page, which stays in practice mode until counsel approves it.
- Certified mail, the register of deeds filing fee and a notary, for the lien pack and the optional commencement notice. The filing fee amount is not confirmed.
- A paid translation of the documents into another language.
- Any manufacturer programme that charges a fee to register a warranty or to enrol the company.
- The company's own start-up costs are Carson's and are not the app's: the City licence exam and fee, the $20,000 bond, the $300,000 liability insurance certificate, the State excise tax licence and the permit fees (sources CITY-1 to CITY-3 and DOR-1).

## 8. Open questions

For Carson:

1. Does he approve 5 years as the default labor warranty, and should 10 years be offered as a standard choice? (D20.)
2. The first real job is 1601 S Discovery Avenue (his item 22), which is also the company's address. The answers file does not say who the customer is on that job. If Carson owns the property, job 1 has no outside customer and its papers are a practice run.
3. Does he approve this rule for a sales talk held in a language other than English: the app records the language, and the app-made English papers cannot be the paper of record for that sale until a translated set exists?
4. Does he approve treating an unknown storm or insurance answer as yes, so D08 prints?
5. Is DeYoung Contracting a sole proprietorship, or a company such as an LLC? The party line and the trade-name filing depend on it (SDCL 37-11-1).
6. The repository recommends that jobs 1 and 2 are signed on the company's existing paper while the app runs beside it. The answers file does not record that an existing paper contract exists. Which paper do jobs 1 and 2 use?
7. Does he approve a lawyer's review, and its cost, before a real customer signs?

For counsel (in the order of risk):

1. Whether one form may serve both notice statutes, and whether the printed dates and the sub-lines are right (D07, D08).
2. The storm refund deadline and whether any restocking fee may be kept when both rules apply (D08, D14).
3. Whether a change order signed at the home needs its own notice (D05).
4. Whether electronic delivery of the contract copy and the notices is enough (D10).
5. The party line and the form of the business (section 1).
6. The deposit against the cancellation window, and any late-payment wording (D02, D15).
7. All warranty wording (D20) and all four lien waivers (D18).
8. What a roofer may say and do on an insurance claim (D03).
9. The lien pack and the homestead question (D22).
10. The oral notice script, the consent card and the emergency card (D09, D10, D12).
11. Whether a licensed contractor who knocks on doors needs the City's peddler licence, which decides whether canvassing can start (source CITY-4; the City code itself was not readable).

For the accountant:

1. The excise tax line on quotes, agreements and invoices, and whether the 2.041% factor is included in the price base (constants MNY-4; source DOR-1).
2. The reporting limit for payments to crews, which the research could not confirm.

Not researched and so not drafted: interest and late-fee limits, dispute and court clauses, federal lead-safe work rules on older homes, and whether a crew is an employee or a subcontractor.

## 9. A gate that is not wording

The research found that Sioux Falls requires a Residential Roofing and Repair Contractor licence, a $20,000 bond and a $300,000 liability insurance certificate, and that the State requires a contractor's excise tax licence (sources CITY-1, CITY-2 and DOR-1). The company's numbers are not set. The documents can be drafted and tested with "not set" on those lines. The advisor recommends that a real customer agreement wait until the numbers exist, because the documents would otherwise show the gap to the customer. This is a recommendation for Carson, not his recorded answer.

## 10. Sources

Every address below was read on 2026-11-17. "Research step" means the legal or warranty research file read it. "Re-read" means the advisor read it again for this outline on the same day.

South Dakota codified laws, at `https://sdlegislature.gov/api/Statutes/<section>.html`:

- SDCL 37-24-1 (business day): https://sdlegislature.gov/api/Statutes/37-24-1.html (research step).
- SDCL 37-24-5.1: https://sdlegislature.gov/api/Statutes/37-24-5.1.html (research step).
- SDCL 37-24-5.2: https://sdlegislature.gov/api/Statutes/37-24-5.2.html (re-read).
- SDCL 37-24-5.3: https://sdlegislature.gov/api/Statutes/37-24-5.3.html (re-read).
- SDCL 37-24-5.4: https://sdlegislature.gov/api/Statutes/37-24-5.4.html (re-read).
- SDCL 37-24-5.5, 37-24-5.6 and 37-24-5.7: https://sdlegislature.gov/api/Statutes/37-24-5.5.html, https://sdlegislature.gov/api/Statutes/37-24-5.6.html and https://sdlegislature.gov/api/Statutes/37-24-5.7.html (research step).
- SDCL 37-24-47: https://sdlegislature.gov/api/Statutes/37-24-47.html (research step).
- SDCL 37-24-49: https://sdlegislature.gov/api/Statutes/37-24-49.html (research step).
- SDCL 37-24-50: https://sdlegislature.gov/api/Statutes/37-24-50.html (re-read).
- SDCL 37-24-51: https://sdlegislature.gov/api/Statutes/37-24-51.html (re-read).
- SDCL 44-9-5, 44-9-14, 44-9-17, 44-9-21, 44-9-22, 44-9-24 and 44-9-50 to 44-9-53: https://sdlegislature.gov/api/Statutes/44-9-5.html, and the same address pattern for each section (research step).
- SDCL 44-9-15: https://sdlegislature.gov/api/Statutes/44-9-15.html (re-read).
- SDCL 44-9-16: https://sdlegislature.gov/api/Statutes/44-9-16.html (re-read).
- SDCL 10-46A-12: https://sdlegislature.gov/api/Statutes/10-46A-12.html (research step).
- SDCL 15-2A-3: https://sdlegislature.gov/api/Statutes/15-2A-3.html (research step).
- SDCL 37-11-1: https://sdlegislature.gov/api/Statutes/37-11-1.html (research step).
- SDCL 53-12-8 and 53-12-17: https://sdlegislature.gov/api/Statutes/53-12-8.html and https://sdlegislature.gov/api/Statutes/53-12-17.html (research step).

Federal rules and statutes, on Cornell's Legal Information Institute copy:

- 16 CFR 429.0: https://www.law.cornell.edu/cfr/text/16/429.0 (research step).
- 16 CFR 429.1: https://www.law.cornell.edu/cfr/text/16/429.1 (re-read).
- 16 CFR 429.2: https://www.law.cornell.edu/cfr/text/16/429.2 (research step).
- 16 CFR 700.1, 701.3 and 702.3: https://www.law.cornell.edu/cfr/text/16/700.1, https://www.law.cornell.edu/cfr/text/16/701.3 and https://www.law.cornell.edu/cfr/text/16/702.3 (research step).
- 15 U.S.C. 2303 and 2308: https://www.law.cornell.edu/uscode/text/15/2303 and https://www.law.cornell.edu/uscode/text/15/2308 (research step).
- 15 U.S.C. 7001: https://www.law.cornell.edu/uscode/text/15/7001 (research step).
- 47 CFR 64.1200: https://www.law.cornell.edu/cfr/text/47/64.1200 (research step).

State and City agencies:

- AG-1, the Attorney General's construction guidance: https://consumer.sd.gov/fastfacts/construction.aspx (research step).
- AG-2, the Attorney General's door-to-door guidance: https://consumer.sd.gov/fastfacts/doortodoor.aspx (research step).
- DOR-1, the Department of Revenue's Contractor's Excise Tax Guide, July 2025: https://dor.sd.gov/media/3nzdcy0n/2025-7-contractors-excise-tax-guide.pdf (research step).
- CITY-1, the Sioux Falls roofing licence page: https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/licensing/contractor-licensing/roof-repair-contractor (research step).
- CITY-2, the Sioux Falls licence information sheet, updated September 2025: https://www.siouxfalls.gov/files/assets/public/v/1/business-and-permits/building-services/contractor-licensing-info/2b25023-information-sheet-for-building-contractor.pdf (research step).
- CITY-3, the Sioux Falls building permit questions page: https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs (research step).
- CITY-4, the Sioux Falls peddler licence application: https://siouxfalls.gov/files/assets/public/v/1/business-and-permits/licenses/peddler-license/peddler-license-application-updated-logo.pdf (research step).

Market sources for the warranty length (research step):

- MKT-1, a shingle manufacturer's guidance page that says contractor workmanship warranties are typically one to five years: Maker C's own guidance page
- MKT-2, a trade magazine article of 6 June 2025: https://www.roofingcontractor.com/articles/100894-exploring-warranties-in-roofing.
- MKT-3, a trade magazine article of 12 June 2015: https://www.proremodeler.com/home-improvement/article/55186823/roofing-warranty-creep.
- MKT-4, a trade magazine article of 22 September 2016: https://www.proremodeler.com/roofing-warranties-straightening-out-confusion.

Limits of this outline: it rests on the research step for every source not marked "re-read". No formal survey of warranty lengths was found, so the 5-year figure is a judgment. The points the research could not confirm are listed in its section 11 and are carried here as "counsel to confirm".
