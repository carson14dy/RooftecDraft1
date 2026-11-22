<!--
Document: D13, Execution record.
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 5 and 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group B, working with the advisor, approved by Carson on 2026-11-17 for practice mode.
Status: pending counsel for the clock values it shows. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". No statute requires this record. Every line is "drafted". It is the app's own proof that the duties below were met, and each line's comment names the duty it supports.

Sources re-read for this draft on 2026-11-17:
- SDCL 37-24-5.3(1) and (2), https://sdlegislature.gov/api/Statutes/37-24-5.3.html: a fully completed contract copy at execution, with the date, the seller's name and address and the boldface statement; oral notice to each buyer.
- SDCL 37-24-5.4(1) and (2), https://sdlegislature.gov/api/Statutes/37-24-5.4.html: the completed duplicate notice for each buyer at signing.
- SDCL 37-24-51, https://sdlegislature.gov/api/Statutes/37-24-51.html: the storm statement and duplicate notice "before entering such a contract"; the two 72-hour triggers.
- 16 CFR 429.1(a), (b), (c) and (e), https://www.law.cornell.edu/cfr/text/16/429.1: the same federal duties, and the language of the sales talk.
- 15 U.S.C. 7001(c), https://www.law.cornell.edu/uscode/text/15/7001: consent before electronic delivery.
All read 2026-11-17.
Repository, read only: c-asphalt.md, "Cancellation mechanics", "Clocks", "Hold" and "Who signs and on what"; constants.md CLK-1 to CLK-8 and the rules pack; packages/domain/src/agreement-document.ts (the engine's present execution record).
-->

# D13. Execution record

## Drafting note (this section never prints on a customer copy)

**When it is stored.** When the agreement is executed, that is, when the last required signature, the company's countersignature, is recorded. It is never edited. A correction is a new record that points to the one it corrects.

**Who sees it.** It is an office record. A customer may ask for a copy, and the app can print one. It prints no price, no cost and no payment reference.

**What blocks execution.** The app does not execute the agreement unless, for every customer signer: the D07 copies were handed over; on a storm job, the D08 copies and the 72-hour statement were handed over before that signer signed; the oral notice record (D09) exists; and the language of the sales talk is recorded as English (c-asphalt.md, "Cancellation mechanics"; the language rule is approved by Carson 2026-11-17 with the drafts, practice-mode papers (plan Q43, Q57; docs/reference/legal/REVIEW.md section 11)). The language is the one the sales talk was actually held in, recorded by the staff member, not a preference asked of the customer (16 CFR 429.1(a)).

**The order hold and the Owner override.** The agreement, the door-to-door cover page and the spoken script all promise that materials are not ordered and work does not start under the agreement until the time to cancel that starts at signing has passed. The recorded hold has an Owner override with a reason (constants CLK-7). Carson took the default on 2026-11-17 (Q53): the engine override stays as recorded, and the app offers it only after both cancellation windows end, so the override is not offered while that time to cancel is open; after it has passed, the override may release the rest of the hold, such as an unset mail grace (constants CLK-6). The record prints any override with its time and reason, so the office can show it was used only after that time. This question was settled by Carson on 2026-11-17 (`docs/reference/legal/REVIEW.md`, "Fixes applied", item 5, and section 11).

**Counsel to confirm.**

1. The clock values the record shows. They come from the rules pack, which counsel has not signed (constants CLK-1 to CLK-8, "pending counsel").
2. How the record should treat two signers who sign on different days (D07 header note, item 6).
3. The release time of the order hold, which is unknown while the mail grace (constants CLK-6) is unset.

**Fields.** Every field below prints, or prints the words in the last column.

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{company_display_name}}`, `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}`, `{{company_email}}` | The identity block, from Settings, Company (`shared-fields-and-patterns.md`, section 1). | Never unknown. |
| `{{city_licence_number}}`, `{{state_excise_licence_number}}` | Settings, Company. | "not set" |
| `{{agreement_number}}` | The agreement's number. | "not assigned" |
| `{{contract_version_number}}` | The contract version executed (the accepted root version, decision D1). | Never unknown on an executed agreement. |
| `{{property_address}}` | The property record. | Never unknown on an agreement. |
| `{{contract_fingerprint}}`, `{{notice_d07_fingerprint}}`, `{{notice_d08_fingerprint}}` | The stored agreement and notice sets. | "not stored", which blocks execution. The D08 line prints "not required" when both answers are no. |
| `{{storm_answer}}`, `{{insurance_answer}}` | The job's answers: "yes", "no" or "unknown". | "unknown" |
| `{{sales_talk_language}}` | The language the sales talk was actually held in, from the oral notice record (D09). | "not recorded", which blocks execution. |
| `{{rules_pack_version}}` | The rules pack used. | Never unknown. |
| `{{#each signers}}` with `{{name}}`, `{{relationship}}` | Each customer signer and how they relate to the property ("owner", "co-owner", "tenant (not an owner)" or "other signer (not an owner)"). | Never unknown. |
| `{{owner_check_source}}`, `{{owner_check_date}}`, `{{not_owner}}` | The ownership check for that signer (rule C12), and true when the signer is not shown as an owner. | "Owner check: not recorded", with the tenant or non-owner warning. |
| `{{d07_handed_at}}` | When that signer's two D07 copies were handed over. | Blocks execution. |
| `{{d08_handed_at}}` | When that signer's two D08 copies and the 72-hour statement were handed over. | Blocks execution on a storm job; "not required" when both answers are no. |
| `{{oral_notice_by}}`, `{{oral_notice_at}}`, `{{oral_notice_record}}` | Who gave the oral notice, when, and the D09 record's number. | Blocks execution. |
| `{{notice_acknowledged_at}}` | When that signer acknowledged receiving the notices. | Blocks execution. |
| `{{signed_at}}`, `{{signing_method}}` | When that signer signed, and how: "paper, signed by hand" or "the app's signing page (practice mode)". | Blocks execution. |
| `{{erecords_consent_state}}` | That signer's electronic records consent (D10). | "not consented" (paper only). |
| `{{executed_copy_delivery}}` | How and when that signer got the executed copy. | "not recorded" |
| `{{company_signer_name}}`, `{{company_signer_role}}`, `{{company_signed_at}}` | The Owner or an Admin who countersigned, and when. | Blocks execution. |
| `{{executed_at}}` | The execution time, which is the countersignature time. | Never unknown once executed. |
| `{{transaction_date}}`, `{{cancel_by_date}}` | The transaction date (the day the last customer signer signed) and the D07 cancel-by date. | Never unknown once executed. |
| `{{storm_signing_window_ends}}` | 72 hours after `executed_at` (constants CLK-3). | "not required" when both answers are no; "unknown" if the rules pack cannot compute it. |
| `{{insurer_denial_notified_at}}`, `{{storm_denial_window_ends}}` | When the customer was told of an insurer's denial, and 72 hours after that. | "not started" until a denial is recorded. |
| `{{order_hold_release}}` | The hold's release time (constants CLK-6, CLK-7). | "unknown" while constants CLK-6 is unset. |
| `{{order_hold_override}}` | Any Owner override of the hold: who, when and the reason. | "none" |
| `{{emergency_authorization}}`, `{{emergency_authorization_number}}`, `{{statement_received_at}}` | True when the job has a signed emergency work authorization (D12), its number, and when the handwritten statement was received. | The block is left out. |
| `{{paper_of_record}}`, `{{signed_page_photos}}`, `{{originals_location}}` | The signed paper set or the stored PDF with its fingerprint, the photos of the signed pages, and where the originals are kept. | "not recorded" |
| `{{document_fingerprint}}`, `{{page}}`, `{{pages}}` | This stored record. | Always present on a stored record. |
| `{{pending_counsel}}` | Each clause's counsel status. | " (pending counsel)" |

---

<!-- Printed record starts here. Regular type throughout; no statutory form appears on this record. Times are Central time (constants CLK-1), stored in UTC (CLK-2). -->

**{{company_display_name}}**
{{seller_name}} <!-- counsel to confirm: the party line (outline section 1). -->
{{seller_address}}
Phone {{company_phone}} · Email {{company_email}}
City contractor license: {{city_licence_number}} · State excise license: {{state_excise_licence_number}}

## Execution record

| | |
|---|---|
| Agreement | {{agreement_number}}, contract version {{contract_version_number}} |
| Property | {{property_address}} |
| Contract fingerprint | {{contract_fingerprint}} |
| Door-to-door notice fingerprint | {{notice_d07_fingerprint}} |
| Storm damage notice fingerprint | {{notice_d08_fingerprint}} |
| Storm answer · Insurance answer | {{storm_answer}} · {{insurance_answer}} |
| Language of the sales talk | {{sales_talk_language}} |
| Rules pack | {{rules_pack_version}} |
<!-- Drafted. Language: 16 CFR 429.1(a). The D08 line prints "not required" when both answers are no. -->

### Each customer signer

{{#each signers}}
**{{name}}**, {{relationship}}

| | |
|---|---|
| Owner check | {{owner_check_source}}, {{owner_check_date}} {{#if not_owner}}· Warning: this signer is not shown as an owner{{/if}} |
| Door-to-door notice: two copies handed over | {{d07_handed_at}} |
| Storm damage notice and 72-hour statement: two copies handed over | {{d08_handed_at}} |
| Oral notice given | by {{oral_notice_by}} at {{oral_notice_at}} (record {{oral_notice_record}}) |
| Signer acknowledged receiving the notices | {{notice_acknowledged_at}} |
| Signed | {{signed_at}}, by {{signing_method}} |
| Electronic records consent | {{erecords_consent_state}} |
| Executed copy received | {{executed_copy_delivery}} |

{{/each}}
<!-- Drafted. D07 at signing: SDCL 37-24-5.4(1); 16 CFR 429.1(b). D08 before signing: SDCL 37-24-51; the record shows that {{d08_handed_at}} is earlier than {{signed_at}}. Oral notice: SDCL 37-24-5.3(2); 16 CFR 429.1(e). Completed contract copy at execution: SDCL 37-24-5.3(1); 16 CFR 429.1(a). Signing method is "paper, signed by hand" or "the app's signing page (practice mode)"; the app's own page stays in practice mode until counsel approves it (c-asphalt.md, "Signing at $0"). Consent: 15 U.S.C. 7001(c); "not consented" means paper only. -->

### Company countersignature

| | |
|---|---|
| Countersigned by | {{company_signer_name}}, {{company_signer_role}} |
| Countersigned at | {{company_signed_at}} |
| Agreement executed at | {{executed_at}} |
<!-- Drafted. The Owner or an Admin countersigns (outline D02). -->

### Cancellation windows and order hold {{pending_counsel}}

| Right | Opens | Ends |
|---|---|---|
| Door-to-door right to cancel (SDCL 37-24-5.4; 16 CFR 429.1) | {{transaction_date}} | Midnight at the end of {{cancel_by_date}} |
| Storm damage right, from signing (SDCL 37-24-51(1)) | {{executed_at}} | {{storm_signing_window_ends}} |
| Storm damage right, from an insurer's denial (SDCL 37-24-51(2)) | When the customer is told of a denial: {{insurer_denial_notified_at}} | 72 hours after that: {{storm_denial_window_ends}} |
| Order and dispatch hold | {{executed_at}} | {{order_hold_release}} |
| Owner override of the hold | {{order_hold_override}} | |
<!-- Drafted. Values from the rules pack (constants CLK-3, CLK-4, CLK-5, CLK-7), pending counsel. The hold row is constants CLK-7; the code is named only here, because no setting code prints on a page a customer may be given (outline section 2, rule 2). The storm rows print "not required" when both storm and insurance answers are no. The denial row prints "not started" until a denial is recorded; it has no end date before then. Which time the "signing" storm window counts from on a two-signer agreement: counsel to confirm (header note, item 2); the draft counts from {{executed_at}}, as constants CLK-3 does. The hold prints "unknown" while CLK-6 is unset. The override row prints "none", or who used it, when and why (drafting note, "The order hold and the Owner override"). -->

{{#if emergency_authorization}}
Emergency work authorization: {{emergency_authorization_number}}, handwritten statement received {{statement_received_at}}. That emergency work is under its own authorization and is not part of this agreement. The hold on this agreement is not changed by it.
<!-- Drafted. SDCL 37-24-5.2(3); 16 CFR 429.0(a)(3); see D12, Path A. -->
{{/if}}

### Paper of record

| | |
|---|---|
| Paper of record | {{paper_of_record}} |
| Photos of the signed pages | {{signed_page_photos}} |
| Where the originals are kept | {{originals_location}} |
<!-- Drafted. "Paper of record" is the signed paper set when signing was on paper, or the stored PDF with its fingerprint when the app's signing page was used. -->

<!-- Footer, regular type (shared-fields-and-patterns.md, section 7). -->
{{company_display_name}} · Execution record for agreement {{agreement_number}} · Fingerprint {{document_fingerprint}} · Rules pack {{rules_pack_version}}{{pending_counsel}} · Page {{page}} of {{pages}}
Lines marked pending counsel have not been reviewed by a lawyer yet.
