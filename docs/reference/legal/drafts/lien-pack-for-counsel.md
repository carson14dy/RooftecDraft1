<!--
Document: D22, Lien pack for counsel (counsel's checklist, draft lien statement, owner's cover letter, itemized account, satisfaction of lien).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: DRAFTS FOR COUNSEL ONLY. Everything in this pack is counsel to confirm (outline D22). The app prepares the pack only when the Owner asks. The app never mails, files, signs or notarizes anything. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". South Dakota gives no form for a lien statement or a satisfaction; it lists what each must contain. So the content items below follow the statute's list item by item (marked "statute's list"), and every sentence is "drafted" for counsel.

Sources re-read for this draft on 2026-11-17 (all at https://sdlegislature.gov/api/Statutes/<section>.html):
- SDCL 44-9-15 (re-read): "The lien shall cease at the end of one hundred twenty days after doing the last of such work, or furnishing the last item of such skill, services, material, or machinery, unless within such period a statement of the claim therefor be filed with the register of deeds of the county in which the improved premises are situated". Sioux Falls lies in two counties, Minnehaha and Lincoln (Wikipedia, "Sioux Falls, South Dakota", https://en.wikipedia.org/wiki/Sioux_Falls,_South_Dakota, read 2026-11-17; a secondary source, not confirmed from a county source). So the county, and its register of deeds, comes from the property record for each job (counsel to confirm). The outline names Minnehaha County for Sioux Falls; this draft does not assume it.
- SDCL 44-9-16 (re-read): the statement "shall be verified by the oath of some person shown by such verification to have knowledge of the facts stated, and shall set forth: (1) A notice of intention to claim and hold a lien, and the amount thereof; (2) That such amount is due and owing to the claimant for labor performed, or for skill, services, material, or machinery furnished, and for what improvement the same was done or supplied; (3) The names and post office addresses of the claimant, and of the person for or to whom performed or furnished; (4) The dates when the first and last items of the claimant's contribution were made; (5) A description of the property to be charged, identifying the same with reasonable certainty; (6) The name and address of the owner thereof at the time of making such statement, according to the best information then had; and (7) An itemized statement of the account upon which the lien is claimed."
- SDCL 44-9-17 (re-read): "Before filing such lien statement, the person claiming the lien shall mail to the property owner at his last known post office address, by registered or certified mail, a copy of such lien statement and the post office receipt for such mailing shall be attached to the lien statement and filed in the office of register of deeds."
- SDCL 44-9-19 (re-read) and 7-9-15(3) (re-read): the register of deeds charges the fee in 7-9-15(3) for filing and indexing a lien, which is "the sum of thirty dollars for the first fifty pages plus two dollars for each page or fraction thereof exceeding fifty pages". "No fee may be charged for filing any satisfaction". This settles the fee the research file left "not confirmed"; the county may add charges not in the statute, which was not checked.
- SDCL 43-28-23 (re-read): format of real estate documents recorded with the register of deeds: sheets 8.5 by 11 to 8.5 by 14 inches; black ink; "print type of the document may not be smaller than 10-point type"; white paper of at least twenty pound weight; "a blank space at the top measuring no less than three inches" on the first page (the right half for the register, the left half for the preparer's legend); all other margins at least one inch; a title "prominently displayed at the top of the first page below the blank space". A document that does not conform still has the same effect for recording purposes.
- SDCL 7-9-1 (re-read): a document presented for recording "shall contain a typed, stamped, or printed legend stating the words, prepared by, followed by the name, address, and telephone number of the preparer".
- SDCL 44-9-14 (re-read): the owner may, "by serving written request within fifteen days after the completion of the contract", require "an itemized and verified account of his lien claim, the amount thereof, and his name and address. No action or other proceeding shall be commenced for the enforcement of such lien until ten days after such statement is so furnished".
- SDCL 44-9-21 and 44-9-22 (re-read): when a filed lien is "satisfied by payment, foreclosure, compromise, or other method, the creditor shall execute and deliver to the owner of the property a satisfaction describing the lien by its date, date of filing, amount claimed, description of the property, and the names of the lien claimants and owner of the property. Such satisfaction shall be executed before two witnesses or acknowledged before a notary public". Failing to deliver it "within ten days after written demand" makes the holder liable for "all damages, costs, and expenses, including attorney's fees, and an additional penalty of one hundred dollars".
- SDCL 44-9-24 (re-read): no lien may be enforced unless asserted in court "within six years after the date of the last item of the lien holder's claim as set forth in the filed and entered lien statement".
- SDCL 44-9-5 (re-read): "The lien shall not extend to nor affect any rights in any homestead so far as the same is exempt from levy and sale on execution."
- Carson's answer 21 (2026-11-17): "Must be within 120 days of last day of work or material delivery. So it will be unknown until a real project is made."

Format rules for the filed papers (Parts 2 and 5): follow SDCL 43-28-23 and 7-9-1 as listed above. Whether a filed lien statement must meet the recording format is counsel to confirm; the safe default is to meet it. Parts 1, 3 and 4 are not filed and use regular 11-point type.
-->

# D22. Lien pack for counsel (template draft)

## Drafting note (not printed)

**When the app makes it.** Only when the Owner asks, on a job with an unpaid balance. The Owner chooses "Prepare lien pack for counsel". The app fills these five parts from the job and hands them to the Owner as files. It never mails, files or sends anything. Counsel directs every next step.

**The deadline the app shows.**
- Statutory reading: 120 calendar days after the later of the last day of work and the last day material was furnished (SDCL 44-9-15; Carson's answer 21). The day count is calendar days on the Central time calendar (constants CLK-1). The statute does not say business days.
- Office target: the same count from the contractor's own last work day, which is the same date or earlier, never later (decision A10, 2026-11-16). This pack shows the earlier date as the office target until counsel confirms. The screens show one date only, the statutory reading above, labelled provisional (plan 1.4f; plan Q52, Carson's default of 2026-11-17).
- Both show "unknown" until the job has its dates. Constants CLK-9 is unset in production, so the deadline reads "unknown" there in any case (decision A10). Today no real job has these dates, so every deadline is unknown (Carson's answer 21).
- The repository's CLK-9 counts from the last work day only. Carson's answer 21 adds the last material date, and he took the plan's reading of it on 2026-11-17 (plan Q52; plan 1.4f). Task A10 writes his dated note in the header of the constants file and adds the date to the reader. The CLK-9 row itself is not rewritten.

**Things that cost money (not planned).** Each needs Carson's yes before anyone does it:
- Counsel's review and any court case.
- Certified or registered mail of the owner's copy (SDCL 44-9-17).
- The register of deeds filing fee: $30 for the first 50 pages under SDCL 7-9-15(3), by way of 44-9-19. A satisfaction is filed free.
- A notary for the verification (Part 2) and for the satisfaction (Part 5), unless two witnesses sign the satisfaction instead.

**Data rules.** The owner's name and mailing address and the legal description are entered by a person from the deed or the county record for this job. The app never fills owner names or contact data from public data services (CLAUDE.md guardrails; plan sections 5 and 6). Nothing in this pack is committed to git.

**Counsel to confirm (everything in the pack).**
1. Every sentence in Parts 2 to 5.
2. Whether the lien statement must meet the recording format rules (SDCL 43-28-23 and 7-9-1).
3. The verification wording and the notary certificate wording under South Dakota law (not researched).
4. Whether the homestead exemption affects a lien on an owner-occupied house (SDCL 44-9-5).
5. What counts as the last work and the last material, and whose (decision A10), including a punch-list visit or a warranty repair.
6. The county for each property (Minnehaha or Lincoln).
7. Whether the cover letter should say anything beyond the facts, and whether to send it before or with any final demand.
8. Whether any supplier or crew notice of claim (SDCL 44-9-10) has been served on the owner, which affects what the owner may hold back.

**Fields (shared by every part).**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{claimant_name}}` | `seller_name` from the company record, today "Carson DeYoung, doing business as DeYoung Contracting" (counsel to confirm the party line) | Never unknown. |
| `{{claimant_address}}` | `seller_address` from the company record, today "1601 S Discovery Avenue, Sioux Falls, South Dakota 57106" | Never unknown. |
| `{{customer_names}}`, `{{customer_mailing_address}}` | Every customer signer on the agreement, joined with "and": the person "for or to whom" the work was done | "not recorded" |
| `{{owner_names}}`, `{{owner_mailing_address}}` | Every owner of record, joined with "and", entered by a person from the deed or county record | "not entered", which blocks the pack |
| `{{property_address}}` | The property record | "not recorded", which blocks the pack |
| `{{legal_description}}` | Entered from the deed or county record | "not entered", which blocks Parts 2 and 5 |
| `{{county}}` | The property record (Minnehaha or Lincoln) | "not entered", which blocks Part 2 |
| `{{agreement_number}}`, `{{agreement_date}}`, `{{job_number}}` | The agreement and project | "not assigned" / "not assigned" |
| `{{improvement_description}}` | Drafted from the agreement: "removal of the old roofing and installation of a new roof on the house" with the sections | Never unknown on a real job. |
| `{{first_item_date}}` | The first day of work or of material delivery, whichever is earlier | "unknown" |
| `{{last_work_date}}` | The contractor's last work day | "unknown" |
| `{{last_material_date}}` | The last day material was furnished to the property | "unknown" |
| `{{statutory_deadline}}`, `{{office_target}}` | Computed as above | "unknown" |
| `{{contract_price_now}}`, `{{paid_to_date}}`, `{{credits_to_date}}`, `{{amount_unpaid}}` | The ledger | Computed. |
| `{{account_lines[]}}` | The itemized account (Part 4) | Computed from the ledger. |
| `{{last_item_date}}` | The later of the last work date and the last material date | "unknown", which blocks Part 2 |
| `{{verifier_name}}`, `{{verifier_role}}`, `{{verifier_knowledge}}` | The person who swears to the facts (the Owner by default), the role, and how they know (for example "ran the job and kept its records") | Blank for counsel. |
| `{{preparer_name}}`, `{{preparer_address}}`, `{{preparer_phone}}` | The preparer legend (SDCL 7-9-1); Carson's details by default, or counsel's | Carson's details. |
| `{{mail_class}}`, `{{mailed_on}}` | "certified" or "registered", and the mailing day, entered after counsel's direction | Blank lines. |
| `{{prepared_on}}`, `{{letter_date}}` | The day the part is prepared | Never unknown. |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner, or the person counsel names, who signs the cover letter and the satisfaction for the company | Blank lines. |
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}`, `{{city_licence_number}}`, `{{state_excise_licence_number}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). `claimant_name` and `claimant_address` are filled from `seller_name` and `seller_address`. | License lines: "not set". The others are never unknown. |
| `{{reminder_dates}}` | Approved reminders (D21) | "none" |
| `{{account_demand_received}}` | Entered when an owner's written request arrives | "none recorded" |
| `{{supplier_notice}}` | Entered when a notice of claim is served | "none recorded" |
| `{{owner_occupied}}` | Entered | "not known" |
| `{{missing_items}}` | Every blocking field still unknown | "Nothing missing." |
| `{{lien_filed_on}}`, `{{lien_document_number}}`, `{{lien_dated_on}}`, `{{amount_claimed}}`, `{{satisfied_by}}` | Part 5 only: from the filed lien and the ledger | Part 5 is not prepared. |

---

<!-- BEGIN PART 1. Counsel's checklist. Not filed. Regular type, 11 point. -->

# Part 1. Lien pack summary for counsel

<!-- drafted. A working sheet for the lawyer. -->
**Prepared on {{prepared_on}} by {{company_display_name}} for counsel's review. Draft only. Nothing has been mailed or filed.**

| | |
|---|---|
| Claimant | {{claimant_name}}, {{claimant_address}}, {{company_phone}} |
| Customer | {{customer_names}}, {{customer_mailing_address}} |
| Owner of record, as entered | {{owner_names}}, {{owner_mailing_address}} |
| Property | {{property_address}} |
| Legal description, as entered | {{legal_description}} |
| County | {{county}} |
| Agreement | {{agreement_number}}, dated {{agreement_date}} · Job {{job_number}} |
| First item furnished | {{first_item_date}} |
| Last day of work | {{last_work_date}} |
| Last day material was furnished | {{last_material_date}} |
| 120-day date, from the later of the two (SDCL 44-9-15) | {{statutory_deadline}} |
| Office target, from the contractor's last work day | {{office_target}} |
| Contract price now | {{contract_price_now}} |
| Paid to date | {{paid_to_date}} |
| Credits | {{credits_to_date}} |
| Amount unpaid | {{amount_unpaid}} |
| Reminders sent (dates) | {{reminder_dates}} |
| Owner's 15-day demand for an account (SDCL 44-9-14) received | {{account_demand_received}} |
| Any notice of claim from a crew or supplier (SDCL 44-9-10) | {{supplier_notice}} |
| Homestead: owner-occupied, as far as known (SDCL 44-9-5) | {{owner_occupied}} |

**Steps the statute names, for counsel to direct:**
1. Prepare the lien statement (Part 2) with the contents in SDCL 44-9-16, verified by oath.
2. Before filing, mail a copy to the owner at the last known post office address by registered or certified mail (SDCL 44-9-17). The cover letter is Part 3.
3. Attach the post office receipt to the statement and file both with the register of deeds of {{county}} County before the 120-day date (SDCL 44-9-15, 44-9-17). Filing fee: $30 for the first 50 pages (SDCL 44-9-19; 7-9-15(3)).
4. If the owner serves a written request within 15 days after completion, furnish an itemized and verified account (Part 4); no enforcement action until ten days after it is furnished (SDCL 44-9-14).
5. Enforcement in court, if any, within six years after the last item in the filed statement (SDCL 44-9-24).
6. When the lien is satisfied, deliver a satisfaction (Part 5) to the owner, signed before two witnesses or a notary, within ten days of any written demand (SDCL 44-9-21, 44-9-22). Filing it is free.

**Missing before this pack can be used:** {{missing_items}}

<!-- END PART 1 -->

---

<!-- BEGIN PART 2. Draft lien statement. Filed paper: follow SDCL 43-28-23 (8.5 by 11 inch white paper of at least 20 pound weight, black ink, type no smaller than 10 point, a blank space of at least 3 inches at the top of the first page, other margins at least 1 inch, the title below the blank space) and SDCL 7-9-1 (the "Prepared by" legend). The app prints in 11 point. -->

<!-- drafted. The 3-inch blank space. The left half carries the preparer legend (SDCL 43-28-23(4); 7-9-1). The right half stays blank for the register of deeds. -->
[Blank space, 3 inches. Left half:]
Prepared by: {{preparer_name}}, {{preparer_address}}, {{preparer_phone}}
<!-- counsel to confirm: counsel may be the preparer. The default preparer is Carson DeYoung, 1601 S Discovery Avenue, Sioux Falls, South Dakota 57106, (712) 230-4608. -->

# Mechanic's Lien Statement

**State of South Dakota, County of {{county}}**

<!-- statute's list: SDCL 44-9-16(1). Wording drafted; counsel to confirm. -->
**1. Notice of intention.** {{claimant_name}} gives notice that it intends to claim and hold a lien under South Dakota Codified Laws chapter 44-9 on the property described in item 5, in the amount of **{{amount_unpaid}}**.

<!-- statute's list: SDCL 44-9-16(2). -->
**2. The amount is due.** That amount is due and owing to the claimant for labor performed and materials furnished for this improvement: {{improvement_description}}, at {{property_address}}, under agreement {{agreement_number}} dated {{agreement_date}}.

<!-- statute's list: SDCL 44-9-16(3). -->
**3. Names and post office addresses.**
- Claimant: {{claimant_name}}, {{claimant_address}}.
- The person for whom the work was done: {{customer_names}}, {{customer_mailing_address}}.

<!-- statute's list: SDCL 44-9-16(4). -->
**4. Dates.** The first item of the claimant's labor or materials was furnished on {{first_item_date}}. The last item was furnished on {{last_item_date}}.

<!-- statute's list: SDCL 44-9-16(5). -->
**5. The property.** {{legal_description}}, {{county}} County, South Dakota, commonly known as {{property_address}}.

<!-- statute's list: SDCL 44-9-16(6). -->
**6. The owner.** According to the best information the claimant has on the date of this statement, the owner of the property is {{owner_names}}, {{owner_mailing_address}}.

<!-- statute's list: SDCL 44-9-16(7). -->
**7. Itemized account.** The itemized statement of the account on which the lien is claimed is attached as Exhibit A (Part 4).

<!-- drafted. SDCL 44-9-17: the post office receipt is attached. -->
**8. Copy to the owner.** A copy of this statement was mailed to the owner by {{mail_class}} mail on {{mailed_on}}. The post office receipt is attached as Exhibit B.

Claimant: {{claimant_name}}

By: ______________________________ Date: ____________________
{{verifier_name}}, {{verifier_role}}

**Verification** <!-- statute's requirement: "verified by the oath of some person shown by such verification to have knowledge of the facts stated" (SDCL 44-9-16, re-read 2026-11-17). Wording drafted; counsel to confirm (item 3). -->

State of South Dakota )
County of ____________ ) ss.

I, {{verifier_name}}, being first sworn, say that I am the {{verifier_role}} of the claimant, that I have personal knowledge of the facts stated in this lien statement because I {{verifier_knowledge}}, and that the facts stated in it are true.

______________________________
{{verifier_name}}

Subscribed and sworn to before me on ____________________.

______________________________
Notary Public, State of South Dakota
My commission expires: ____________________
(Seal)

<!-- END PART 2 -->

---

<!-- BEGIN PART 3. Cover letter for the owner's copy. Not filed. Regular type, 11 point. Sent only by counsel's direction, by registered or certified mail (SDCL 44-9-17), which needs Carson's yes for the postage. -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

{{letter_date}}

By {{mail_class}} mail

{{owner_names}}
{{owner_mailing_address}}

**Copy of lien statement for {{property_address}}**

Dear {{owner_names}},

<!-- drafted; counsel to confirm (item 7). Facts only. No threat. -->
South Dakota law asks a contractor who plans to file a mechanic's lien statement to mail a copy to the property owner first (SDCL 44-9-17). The enclosed lien statement is that copy. It concerns our roofing work at {{property_address}} under agreement {{agreement_number}}.

Our records show {{amount_unpaid}} unpaid. The enclosed itemized account shows each charge, payment and credit.

If you believe our records are wrong, or if you have already paid, please call me at {{company_phone}} or write to the address above. If the balance is paid before the statement is filed, we will not file it. If it is paid after filing, we will give you a signed satisfaction of the lien.

Sincerely,

______________________________
{{company_signer_name}}
{{company_display_name}}

Enclosures: Lien statement; itemized account.

<!-- END PART 3 -->

---

<!-- BEGIN PART 4. Itemized account (Exhibit A to the lien statement; also the account an owner may demand under SDCL 44-9-14). Attached to the filed statement, so it follows the same format as Part 2 when filed. -->

# Exhibit A. Itemized Statement of Account

<!-- statute's list: SDCL 44-9-16(7), "An itemized statement of the account upon which the lien is claimed"; SDCL 44-9-14, "an itemized and verified account of his lien claim, the amount thereof, and his name and address". Lines come from the accepted versions and the ledger only. No cost, margin or supplier price prints; the account is what the customer was charged and paid. -->

- Claimant: {{claimant_name}}, {{claimant_address}}
- Property: {{property_address}}
- Agreement: {{agreement_number}}, dated {{agreement_date}}

| Date | Item | Charge | Payment or credit | Balance |
|---|---|---|---|---|
{{#each account_lines}}| {{date}} | {{description}} | {{charge}} | {{payment_or_credit}} | {{running_balance}} |
{{/each}}
| | **Amount unpaid** | | | **{{amount_unpaid}}** |

<!-- drafted. -->
The charges are the contract price in the agreement and each signed change order. The payments and credits are every payment received and every credit memo issued, as recorded in our ledger.

<!-- drafted; counsel to confirm. When the owner demands a verified account under SDCL 44-9-14, the same verification block as Part 2 is added under this exhibit. -->

<!-- END PART 4 -->

---

<!-- BEGIN PART 5. Draft satisfaction of lien. Prepared only after a filed lien is satisfied. Filed paper: same format as Part 2 (SDCL 43-28-23; 7-9-1). Filing is free (SDCL 44-9-19; 7-9-15(3)). -->

[Blank space, 3 inches. Left half:]
Prepared by: {{preparer_name}}, {{preparer_address}}, {{preparer_phone}}

# Satisfaction of Mechanic's Lien

**State of South Dakota, County of {{county}}**

<!-- statute's list: SDCL 44-9-21, the satisfaction describes the lien "by its date, date of filing, amount claimed, description of the property, and the names of the lien claimants and owner of the property". Wording drafted; counsel to confirm. -->
{{claimant_name}}, the lien claimant, states that the mechanic's lien described below has been satisfied by {{satisfied_by}}, and releases it in full.

- Date of the lien statement: {{lien_dated_on}}
- Date filed with the register of deeds: {{lien_filed_on}}, document number {{lien_document_number}}
- Amount claimed: {{amount_claimed}}
- Property: {{legal_description}}, {{county}} County, South Dakota, commonly known as {{property_address}}
- Lien claimant: {{claimant_name}}, {{claimant_address}}
- Owner of the property: {{owner_names}}, {{owner_mailing_address}}

The register of deeds is asked to file this satisfaction and cancel the lien of record.

Claimant: {{claimant_name}}

By: ______________________________ Date: ____________________
{{company_signer_name}}, {{company_signer_role}}

<!-- drafted. SDCL 44-9-21: "executed before two witnesses or acknowledged before a notary public". Counsel chooses one; the notary certificate wording is counsel to confirm (item 3). -->
**Either:** signed in the presence of these two witnesses:

Witness 1: ______________________________ Printed name: ____________________
Witness 2: ______________________________ Printed name: ____________________

**Or:** acknowledged before a notary:

State of South Dakota )
County of ____________ ) ss.

On ____________________, before me, the undersigned notary, personally appeared {{company_signer_name}}, known to me or proved to be the person who signed this satisfaction, and acknowledged that he or she signed it for the purposes stated in it.

______________________________
Notary Public, State of South Dakota
My commission expires: ____________________
(Seal)

<!-- drafted. Office reminder, not printed on the filed copy: deliver this satisfaction to the owner within ten days of any written demand, or the claimant may owe damages, costs, attorney's fees and a $100 penalty (SDCL 44-9-22, re-read 2026-11-17). -->

<!-- END PART 5 -->
