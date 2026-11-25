<!--
Document: D23, Notice of project commencement and job-site posting (optional, off by default).
Template: draft 1, 2026-11-17, with the drafting session's fixes of the same day (advisor's review, must-fix 9; shared patterns in `shared-fields-and-patterns.md`). Drafting group C (the drafting session, working with the advisor Carson named for customer documents), approved by Carson on 2026-11-17 for practice mode.
Status: OPTIONAL and OFF BY DEFAULT. Pending counsel. The app prepares a draft only when the Owner asks. The app never files or posts anything. Nothing here is legal advice.

Wording classes: "statute's words", "drafted", "counsel to confirm". The job-site location notice is the statute's words. The notice of project commencement follows the statute's list of contents; its wording is drafted.

Sources re-read for this draft on 2026-11-17 (all at https://sdlegislature.gov/api/Statutes/<section>.html):
- SDCL 44-9-50 (re-read): "Any owner or any person entering into a direct agreement with the owner, or the duly authorized agent or representative of the owner, may file with the register of deeds of the county in which the improved premises are situated a notice of project commencement. The notice of project commencement shall contain the following information: (1) The name and address of the person filing the notice of project commencement; (2) The name and address of the owner or developer; (3) A general description of the improvement; and (4) The location of the project, including the legal description of the property. The notice shall be filed within thirty days of the commencement of work and shall be accompanied by a filing fee as provided in subdivision 7-9-15(3)."
- SDCL 7-9-15(3) (re-read): the fee is "the sum of thirty dollars for the first fifty pages plus two dollars for each page or fraction thereof exceeding fifty pages".
- SDCL 44-9-51 (re-read): "Any person filing a notice of project commencement shall post the name and address of the contractor and location notice at the job site. The location notice shall contain the following statement: The contractor on this project has filed a notice of project commencement at the county courthouse. Any sub-subcontractor and any supplier to a subcontractor shall comply with the notice provisions of § 44-9-53 before filing liens in connection with this project." (The Legislature's page prints "sub - subcontractor" with spaces around the hyphen; the posting prints "sub-subcontractor". Counsel to confirm that this is the same word.)
- SDCL 44-9-52 (re-read): the filing "does not constitute a cloud, lien, or encumbrance upon, or defect to, the title of the real property described in the notice".
- SDCL 44-9-53 (re-read): once 44-9-50 and 44-9-51 are "first invoked", a sub-subcontractor or a supplier to a subcontractor may not extend a lien unless it gives notice of furnishing by certified or registered mail to the contractor named in the notice, with a copy to the owner of record, "not later than sixty days after doing the last of such work, or furnishing the last item". It "does not apply to claims of individual laborers when the amount of their lien is less than two thousand dollars".
- SDCL 43-28-23 and 7-9-1 (re-read): the format and "Prepared by" legend for documents recorded with the register of deeds (see D22). The safe default is to meet them; counsel to confirm whether a filed notice must.

Format rules:
- The filed notice: 8.5 by 11 inch white paper of at least 20 pound weight, black ink, type no smaller than 10 point, a blank space of at least 3 inches at the top of the first page with the "Prepared by" legend on the left half, other margins at least 1 inch, and the title below the blank space (SDCL 43-28-23; 7-9-1).
- The job-site posting: the statute sets no size or type. The draft prints it on one 8.5 by 11 inch sheet in bold type of at least 18 point so it can be read from the driveway, in a weatherproof sleeve. That size is a drafting choice, not law.
-->

# D23. Notice of project commencement and job-site posting (template draft)

## Drafting note (not printed)

**What it is for.** The filing is optional. It does one thing: once the notice is filed and the posting is up, a supplier to a crew, or a crew's own sub-crew, must send written notice by certified or registered mail within 60 days of its last work or material before it can extend a lien (SDCL 44-9-53). It does not cloud the owner's title (SDCL 44-9-52). It does not change the company's own lien rights.

**Is it worth it on a re-roof?** Probably rarely. In the app's plan the company buys the materials itself and pays each crew directly, so a supplier to a crew, or a crew's own sub-crew, is unusual on a re-roof. Those are the only people the notice affects. This is counsel to confirm, and Carson decides job by job (outline D23). The setting stays off by default.

**Who may file.** The owner, or anyone with a direct agreement with the owner, which includes the company (SDCL 44-9-50). The Owner of the company signs. Counsel or the Owner files it with the register of deeds of the county where the property is. Sioux Falls lies in Minnehaha and Lincoln counties (see D22), so the county comes from the property record.

**When.** Within 30 days of the start of work (SDCL 44-9-50). The app counts from the earlier of the first material delivery and the first day of work, because either could be the "commencement of work" (counsel item 3), and shows the last filing day as that date plus 30 calendar days, labelled "counsel to confirm". Counting from the earlier day can never give a date later than the statute allows. It shows "unknown" until that date is recorded.

**Things that cost money (not planned).** The filing fee of $30 for the first 50 pages (SDCL 7-9-15(3)), any county charge beyond it (not checked), and any mailing or travel. Each needs Carson's yes.

**Data rules.** The owner's name and address and the legal description are entered by a person from the deed or the county record. The app never fills them from public data services (CLAUDE.md guardrails; plan sections 5 and 6).

**Counsel to confirm.**
1. Whether it is worth filing for a short re-roof.
2. Whether the filed notice must meet the recording format (SDCL 43-28-23 and 7-9-1).
3. The 30-day count from "commencement of work": which day starts it (for example, material delivery or the first day on the roof).
4. That "sub-subcontractor" in the posting is the statute's word.
5. Whether the notice should be signed before a notary (the statute does not say so; the draft has no notary block).

**Fields.**

| Field | What fills it | Prints when unknown |
|---|---|---|
| `{{seller_name}}`, `{{seller_address}}`, `{{company_phone}}` | The company record (`shared-fields-and-patterns.md`, section 1): today "Carson DeYoung, doing business as DeYoung Contracting", "1601 S Discovery Avenue, Sioux Falls, South Dakota 57106" and "(712) 230-4608" (counsel to confirm the party line). The company is both the person filing the notice (SDCL 44-9-50(1)) and the contractor named on the posting (SDCL 44-9-51). | Never unknown. |
| `{{owner_names}}`, `{{owner_address}}` | Entered by a person from the deed or county record | "not entered", which blocks the notice |
| `{{improvement_description}}` | Drafted from the agreement: "removal of the old roofing and installation of a new roof on the house" | Never unknown on a real job. |
| `{{property_address}}` | The property record | "not recorded", which blocks the notice |
| `{{legal_description}}` | Entered from the deed or county record | "not entered", which blocks the notice |
| `{{county}}` | The property record | "not entered", which blocks the notice |
| `{{work_started_on}}` | The first day of work | "unknown", which blocks the notice |
| `{{file_by}}` | The earlier of the first material delivery and the first day of work, plus 30 calendar days (counsel item 3). An office date; it does not print on the notice. | "unknown" |
| `{{preparer_name}}`, `{{preparer_address}}`, `{{preparer_phone}}` | Carson's details by default, or counsel's | Carson's details. |
| `{{company_signer_name}}`, `{{company_signer_role}}` | The Owner | Blank lines. |

---

<!-- BEGIN PRINTED DOCUMENT, PART 1. The filed notice. Format per SDCL 43-28-23 and 7-9-1 (see the header). The app prints in 11 point. -->

[Blank space, 3 inches. Left half:]
Prepared by: {{preparer_name}}, {{preparer_address}}, {{preparer_phone}}

# Notice of Project Commencement

**State of South Dakota, County of {{county}}**

<!-- drafted. Filed under SDCL 44-9-50; the four items follow the statute's list. -->
This notice of project commencement is filed under South Dakota Codified Laws section 44-9-50.

<!-- statute's list: SDCL 44-9-50(1). -->
**1. The person filing this notice:** {{seller_name}}, {{seller_address}}. The filer has a direct agreement with the owner for the improvement below.

<!-- statute's list: SDCL 44-9-50(2). -->
**2. The owner:** {{owner_names}}, {{owner_address}}.

<!-- statute's list: SDCL 44-9-50(3). -->
**3. General description of the improvement:** {{improvement_description}}.

<!-- statute's list: SDCL 44-9-50(4). -->
**4. Location of the project:** {{property_address}}, {{county}} County, South Dakota. Legal description: {{legal_description}}.

<!-- drafted. The contractor's identity, which the posting also carries (SDCL 44-9-51). -->
**Contractor on this project:** {{seller_name}}, {{seller_address}}, telephone {{company_phone}}.

**Work began on:** {{work_started_on}}.

Signed: ______________________________ Date: ____________________
{{company_signer_name}}, {{company_signer_role}}, for {{seller_name}}

<!-- END PART 1 -->

---

<!-- BEGIN PRINTED DOCUMENT, PART 2. The job-site posting. Bold, at least 18 point, one 8.5 by 11 inch sheet (a drafting choice; the statute sets no size). Posted at the job site by the person who filed the notice (SDCL 44-9-51). -->

# NOTICE

<!-- statute's requirement: "post the name and address of the contractor" (SDCL 44-9-51, re-read 2026-11-17). Labels drafted. -->
**Contractor:** {{seller_name}}
**Address:** {{seller_address}}

<!-- statute's words: SDCL 44-9-51, https://sdlegislature.gov/api/Statutes/44-9-51.html, re-read 2026-11-17. Do not edit. Counsel to confirm the spelling "sub-subcontractor" (item 4). -->
**The contractor on this project has filed a notice of project commencement at the county courthouse. Any sub-subcontractor and any supplier to a subcontractor shall comply with the notice provisions of § 44-9-53 before filing liens in connection with this project.**

<!-- drafted. Identifies the project the posting belongs to. Outside the statute's statement, in smaller regular type (12 point). -->
Project: {{property_address}}. Posted on ____________________.

<!-- END PART 2 -->
