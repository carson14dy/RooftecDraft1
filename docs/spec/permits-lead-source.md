# Permits lead source

Approved by Carson DeYoung on 2026-11-06 (drafted in session 1).

- **Sources:** plan §6 ("Permits lead source", "Rules that always apply"), §7 LP2, §21 LP1–LP5, §18 (City data).
- **Decisions involved:** §2 rows 26, 29 and 30; Dec. 9; G4; G9; W6.
- **Exit lines served:**
  - A.4 (the source-rights ledger);
  - B2.1, B2.2, B2.3, B2.4 and B2.5 (LP2 runs in B2a).

## What the layer holds

The City's Building Permits layer covers City limits only. Facts from read-only count queries, as of 2026-11-05:
- **Re-shingle permits.** 21,386 rows with WORKCLASS = 'Reshingle', issued 2015-01-06 to 2026-11-02, at 19,867 distinct addresses.
- **Two wave years.** 2015 and 2022 together issued 10,963 permits, 51% of the total.
- **History limits.**
  - The layer starts in September 2014, and its first re-shingle row is January 6, 2015, so an older replacement shows no record.
  - Some Finaled rows lack a finalize date: 78 at the 2026-11-02 check.
- **Updates.** The layer changed between November 2 and 5. No refresh cadence is published.
- **The whole layer (2026-11-17).** 183,341 rows of every permit type and work class, residential and commercial. The layer has no description field. The City's Building Permit Database page shows a description and exports it, for the last five years.
- **Licence.**
  - The layer's text names "Creative Commons Attribution 4.0 United States" but links to the international CC BY 4.0, and the City's hub lists the international version.
  - Two sentences still need the City's answer: "should not be solely relied upon for any decision making" and "not intended for use in mapping products for resale".

## Steps

| ID | Step | Stage | Needs | Acceptance |
|---|---|---|---|---|
| LP1 | Two lead-source values, "City permit record" and "Neighbor of a Rooftec job". The job's own permit stays in the permit record (S2/P12). It is typed by a person, or looked up in the City's Building Permits data with "Look up at the City" and saved only when Owner/Admin or the General contractor confirms the result with "Use these". A saved value keeps "From the City", the date and who confirmed it | Pilot (T7) | Nothing new for tagging; fits G9 and Dec. 9. In the pilot, a permit-sourced address is contacted only by a licensed knock (§2 row 26), and nothing is mailed before §20 step 0b | The pilot report counts leads and jobs per source, including both values. Nothing from a lookup is saved to a job without a person's confirmation |
| LP2 | Permit history per property, for the company's own use. Shows the permits at the matched address from the permit store: number, type, status, applied, issued and finaled dates, valuation, the roof tag and the description. Shows "data as of" and the City credit with a note of changes | Built from the permit store (Carson, 2026-11-17). Carson answered City question 3 for his own use, so it no longer waits for the City | §2 row 29. The City inquiry (G4) is deferred until the company sells to customers (Carson, 2026-11-18) | See the LP2 tests below |
| LP3 | Aging-roof address list. Addresses inside City limits with no re-shingle permit since 2015, or a last permit older than a number of years Carson sets. Each list needs a second signal: a recent wave nearby, a hail date, or building age, which is never read as roof age. Addresses only; the Owner reviews every list | Post-pilot | §2 row 30; LP2; a peddler license for each canvasser (W6); counsel before any version is offered to other contractors | See the LP3 tests below |
| LP4 | Storm overlay: permit waves and LP3 candidates against NOAA hail dates | Post-pilot, with the weather increment | LP2; plan §15 | The 2015 and 2022 waves are matched to storm dates or flagged as unexplained |
| LP5 | Coverage outside the City: Harrisburg, Tea, Brandon, and unincorporated Minnehaha and Lincoln counties | Later | A public permit source for each; none found yet | Outside City limits the panel says "no permit source", not "no permit" |

**LP2 tests:**
- A read route that gives a City owner name to the General contractor or Crew, or an owner's mailing address or a contractor name to anyone but Owner/Admin, fails in CI.
- A Finaled row with no finalize date shows the issue date and a flag.
- An address with no permit shows "no City record since 2015".
- A permit point outside the City extent is flagged, never matched.

**LP3 tests:**
- No list holds an owner, phone, email or occupancy field.
- A removed address never returns.
- Every contact has an actor, a time and an outcome.

## Rules that always apply

- **Fields.** The permit store and the parcel store take every field the City's Building Permits layer and parcel layer publish, and keep the raw record. That includes contractor_name on a permit, and on a parcel the owner names (OWNNAME1, OWNNAME2), the owner's mailing address (OWNADDRESS, OWNCITY, OWNSTATE, OWNZIP, OWNZIP2) and the owner-occupied status (OWNEROCCSTATUS) (Carson, 2026-11-17). A permit's description comes from the export of the City's Building Permit Database page, joined by PERMITNUMBER. The City publishes no phone number or email address, and none is added from anywhere else. What a role is shown is set in [permissions.md](permissions.md).
- **Matching.**
  - The store holds every work class. Roof age reads only rows tagged "Roof" (WORKCLASS = 'Reshingle', or a description that says so), rows tagged "Roof related" that Owner/Admin has marked, and new-home rows as the original roof.
  - Issued, Cancelled, Withdrawn, Expired, Void and Denied rows never show as completed work.
  - Repair and Remodel rows are kept and tagged from their description: Roof, Roof related, Not roof or Unclear. A row with no description reads "Unclear" and never counts toward roof age until Owner/Admin marks it. Each tag change keeps who and when (Carson, 2026-11-17).
  - LP2 matches by normalized address, then checks that the permit point falls in the parcel (PostGIS); a mismatch is flagged.
- **Dates.**
  - When rows may be stored, keep the raw epochs and the layer's fixed UTC−6 reference. Never shift values to reconcile counts.
  - A value at exactly 00:00 UTC is a date-only value and shows as that date; other values show in UTC−6.
  - Year counts come from date predicates, which the layer reads in its UTC−6 reference.
  - A fixture covers both kinds of epoch.
- **Access.**
  - ArcGIS REST queries, and the export file a person downloads from the City's Building Permit Database page. Every view shows "data as of".
  - Rows are stored (Carson, 2026-11-17). The permit store holds every permit in the layer and the parcel store every parcel, each row with its read time, the layer's "data as of" date and a source line ([data-model.md](data-model.md), City permits and parcels). The stores live in the database and its backups, never in git or a fixture.
  - The job permit lookup reads the stored copy first and then asks the City for that one permit, on a person's request. Nothing is saved to the job without "Use these".
  - No automated monitoring of City web pages and no timer. A store is refreshed only when Owner/Admin presses "Refresh City permits" or "Refresh City parcels". A schedule is Carson's to add later.
- **Labels.** A roof age read from a permit is labeled *inferred*, so the print rule keeps it off customer documents (R8). No permit does not mean no work: the work may be unpermitted, pre-2015 or outside the City.
- **Outreach.**
  - Human-initiated and logged only, with no calls or texts to a contact taken from a permit or from a parcel's owner record.
  - Knocking needs a City peddler license for each canvasser (W6), and mail costs postage; both are spending.
  - A "No soliciting" sign or a do-not-contact request removes an address for good.
- **Privacy (G9).** The permit layer's contractor name and the parcel layer's owner names, owner mailing address and owner-occupied status are kept in the two stores, as public record for the company's own use (Carson, 2026-11-17). They are shown by role only: owner names and the owner-occupied status to Owner/Admin, the Project manager and Sales; the mailing address and the contractor name to Owner/Admin; none to the General contractor or Crew. They are never in git, a fixture or a customer document, and nothing is resold. No phone number or email address is collected.
- **Attribution.** City of Sioux Falls CC BY 4.0 credit plus a note of changes (§18).

## Questions in the one City inquiry (G4)

1. Is the international CC BY 4.0 the licence for Building Permits, as the hub lists?
2. Does "not intended for use in mapping products for resale" cover a contractor's own per-property lookups inside software sold to contractors?
3. May permit rows be stored per property, or only displayed? (Carson answered this for his own use on 2026-11-17: rows are stored. It is still asked of the City when the inquiry is sent.)
4. How often does the layer refresh?
5. Can the permit description be added to the data feed?

## Open items

| # | Item | Settled by | Owner |
|---|---|---|---|
| 1 | Send the one City inquiry, with these five questions and the four licence questions in §5 (W10/F5) | Deferred 2026-11-18 until the company sells to customers (Carson: "We dont need to worry about the city until selling to customers"). Carson's call; no build session contacts the City | Carson |
| 2 | Whether LP2 goes ahead (§2 row 29) | **Decided 2026-11-17: yes, from the permit store** (Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof.") | Carson |
| 3 | Whether LP3 goes ahead (§2 row 30), and its age threshold in years | **Threshold decided 2026-11-08: 10 years** (Carson: "roofs over 10 years old should be lead candidates"). The age comes only from the most recent matched Finaled re-shingle permit; no permit means unknown, not old ([reconciliation](../plan/map-storm-expansion.md#6-the-roof-age-candidate-rule-reconciled)). Whether LP3 goes live still waits on the City's permit rights | Carson |
| 4 | Whether Repair and Remodel rows show as "possible roof work, unreviewed" | **Decided 2026-11-17: they are kept and tagged** (Carson: "I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related."). One counts toward roof age only once it is tagged or marked as roof work | Carson |
| 5 | Which second signal LP3 uses | **Reconciled 2026-11-08:** with the age taken only from a matched completed permit, the second signal is an optional filter, not a gate ([map-storm-expansion.md §6](../plan/map-storm-expansion.md#6-the-roof-age-candidate-rule-reconciled)). Carson confirms | Carson |

## Montana sources (A60d, 2026-12-15)

Carson, 2026-12-14: the focus moves to Missoula, MT (Kalispell to Hamilton, Missoula first), and the Sioux Falls information stays. Each area names a data region (`area.data_region_key`, A60a), and each region names its sources (`server/public-sources.ts`, mirrored by the `data_source` table of migration 220). The Sioux Falls City stores above are unchanged: they alone are copied whole (`outFields=*`). Every other source is requested by named fields only.

| Region | Layer | Service | Fields requested | Filter |
|---|---|---|---|---|
| `us-mt-missoula` | Parcels | Montana State Library, Montana Cadastral Framework: `gisservice.mt.gov/ArcGIS/rest/services/msdi_cadastral_map_v1/MapServer/1` | OBJECTID, PARCELID, CountyName, AddressLine1, CityStateZip, OwnerName, outline | The region's box (about 197,000 parcels on 2026-12-14) |
| `us-mt-missoula` | Permits | City of Missoula, `AddressesWithPermits_mso` FeatureServer/0 (ArcGIS Online item owned by "City of Missoula") | OBJECTID, RecordID, B1_PER_TYPE, RecordStatus, RecordStatusDate, ApplicationDate, Address, point | `B1_PER_TYPE = 'Roofing'` (1,050 rows on 2026-12-14) |

- **Not requested:** the owner's mailing address (OwnerAddress1–3, OwnerCity, OwnerState, OwnerZipCode), CareOfTaxpayer, DbaName, assessed values and acreages; the permit's DescriptionOfWork (free text that may carry a phone number or email address). The Missoula layer has no contractor field. Mailing for Montana rows is therefore off by construction: the store writes no mailing or contractor columns for a named-field source, and refuses a raw key outside the field list.
- **Same rules as the City stores:** a person (Owner/Admin) presses Refresh on Settings → Areas, never a timer; owner names on record are shown to Owner/Admin, the Project manager and Sales only; no phone number or email address is taken; nothing is resold; no call, text or mail goes to a contact from these rows.
- **Roof age for Missoula (A60d; areas 6b).** Roof age counts only a "Finaled" permit tagged Roof; Missoula's statuses read "Final", "Closed", "Inspections Complete" and others, and a Missoula row has no work class or description, so it tags Unclear. Carson, 2026-12-15: only a status of exactly "Issued" or "Finaled" is read, so "Final" never counts and Missoula roof age stays unknown while the City layer reads "Final" (Carson, 2026-12-15: recommended answer approved; areas 6, [change note](../changes/2026-12-15-areas6-missoula-answers.md)). Open item 6 is closed. Superseded: Carson, 2026-12-15 (later the same day, relayed by the coordinator): roof age for Missoula also counts the City's "Final": "Final" and "Finaled" count toward roof age, "Issued" is read but does not set roof age, other words stay refused; Sioux Falls unchanged (recommended answer approved; this replaces the "Finaled only" line). Choices made for Carson (the A60d recommendation): such a row is dated by RecordStatusDate and a Roofing row tags Roof. The job permit lookup still maps "Final" to no state ([areas 6b change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).
- **Licence and attribution.** Montana parcels: "Montana State Library, Department of Revenue" (the layer's copyright text); the data are maintained by the Department of Revenue and, for Missoula, Ravalli and Flathead, by the counties. Missoula permits: "City of Missoula"; its licence text says it "is not a survey product … No reliance should be placed on the completeness or the accuracy of this information without first consulting original records".
- **Dates.** The Missoula layer's dates are read by the layer date rule above (UTC−6, Sioux Falls's reference); Missoula is UTC−7, so a time-of-day value near midnight could show one day off (open item 9).

## The job's permit lookup by region (A60e, 2026-12-15)

"Look up at the City" follows the job's own region (`area.data_region_key`), not Sioux Falls alone:
- **Stored copy first.** It reads that region's stored permits, then asks that region's permits source for the one permit, on a person's request. A region with no permits source asks nothing and says "no permit source".
- **Missoula's live ask.** The City of Missoula layer, named fields only, the source's own `where` (`B1_PER_TYPE = 'Roofing'`) and one clause for the job's permit number (letters, digits, space and `_ . / -`, up to 80) or street (house number and one name word, letters and digits), each checked against a whitelist and never passed raw.
- **Authority and source line** come from the region's source ("City of Missoula"), and the permit authority on the sheet reads the same. Sioux Falls reads as before.
- **"Data as of <day>"** is the wording for a row from any source but the Sioux Falls City stores (open item 10 asks whether it fits Montana State Library rows), with that source's credit. Sioux Falls rows keep "City data as of".
- **Dates** for a Missoula row are read in America/Denver (the area's IANA zone). The signed UTC−6 rule stays for Sioux Falls rows only (this settles the lookup's part of open item 9).
- **Extent.** A row is judged against its region's box, not the Sioux Falls one.
- **Status.** The lookup maps only "Issued" (Pulled) and "Finaled" (Completed). Missoula's words ("Final", "Closed", "Inspections Complete" and the rest) have no mapping, so a Missoula row with one of them reads "Enter it by hand" and cannot be saved with "Use these". Carson, 2026-12-15: they stay unmapped; only exactly "Issued" (Pulled) and "Finaled" (Completed) are read, letter case and surrounding spaces ignored (Carson, 2026-12-15: recommended answer approved; areas 6, [change note](../changes/2026-12-15-areas6-missoula-answers.md)). Superseded: Carson, 2026-12-15 (later the same day, relayed by the coordinator): roof age for Missoula also counts the City's "Final": "Final" and "Finaled" count toward roof age, "Issued" is read but does not set roof age, other words stay refused; Sioux Falls unchanged (recommended answer approved; this replaces the "Finaled only" line). Choices made for Carson (the A60d recommendation): such a row is dated by RecordStatusDate and a Roofing row tags Roof. The job permit lookup still maps "Final" to no state ([areas 6b change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).

## Missoula re-roof permits (research, 2026-12-15)

Carson, 2026-12-15: research whether the City of Missoula and Missoula County require a building permit for a residential re-roof, from public official sources, and record it; build nothing from it (recommended answer approved). This research changed no rule, clock or roof-age logic. Carson, 2026-12-15 (later the same day, relayed by the coordinator): "Permit required" defaults to Yes for a new job in the Missoula area (a Montana address in the us-mt-missoula region); the Owner can change it per job; saved records are not changed; Sioux Falls unchanged (recommended answer approved; [areas 6b change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)). Every source was read on 2026-12-15.

| Jurisdiction | Answer | Source (read 2026-12-15) and the text relied on |
|---|---|---|
| City of Missoula (inside city limits) | **Required.** The City has a "Roofing" permit type for re-roofs, applied for online, issued at application. | Missoula Municipal Code 15.32.010(A), the City's copy of Title 15 (https://www.missoula.gov/DocumentView.aspx?DID=1034): "No person shall erect, repair, alter, wreck or move any building or part thereof without first securing a building permit therefore", with one exemption (non-commercial work costing no more than one hundred dollars); 15.04.010(E) limits Title 15 to the city's corporate limits. City news item (https://www.missoula.gov/m/NewsFlash/Home/Detail/3441): "The new 'Roofing' permit type is for re-roofs and it will automatically issue the permit at the time of application." Permits page (https://www.missoula.gov/1364/Permits-Licenses) lists "Roofing Permit". |
| City of Missoula, small repairs | **Not required for a minor patch** (all of: a few shingles, no new underlayment, area under 10 ft by 10 ft); confirm with the City whether this applies beyond storm damage. | Storm damage page (https://www.missoula.gov/3364/Storm-Damage-and-Building-Permit-Informa): "A roofing permit is NOT required for damage that meets ALL of the following criteria …"; "A permit IS required for more extensive roof damage". |
| City of Missoula, fee | A flat residential re-roof fee; the amount changed on 2026-10-01 (Resolution 8970, https://www.missoula.gov/DocumentCenter/View/82561/Resolution-8970) and the fee table inside the Title 15 copy is older. Confirm with the City. | Not used by the app. |
| Missoula County (outside city limits) | **Required.** A re-roof-only permit exists. Confirm with the County whether any small-repair threshold applies (none found). | County building division (https://www.missoulacounty.gov/departments/public-works/building-permits-inspections/): it covers structures "within Missoula County but outside of Missoula city limits". County permit guide (https://missoulacounty.build/): "Building permits are required to construct, enlarge, repair, move, demolish or change the occupancy of a building or a structure"; under "Replacing a roof": "Permits you'll likely need: Building". Fee schedule, Exhibit B (https://missoulacounty.build/media/x2wnso0d/revised-bldg-permit-fee-schedule-final.pdf): "Re-Roofing Permits … for re-roof only". The County resolution adopting the code for one- and two-family houses was not read: confirm with the County. |
| State of Montana (no local jurisdiction) | **No state permit** for a house of fewer than five dwelling units; the state may not enforce its code on one. No state re-roof rule was found (the rule in force at rules.mt.gov did not load; confirm with the state program). | MCA 50-60-102(1)(a) and (2), 2025 (https://mca.legmt.gov/bills/mca/title_0500/chapter_0600/part_0010/section_0020/0500-0600-0010-0020.html): the state building code "does not apply to: (a) residential buildings containing less than five dwelling units …" and "the state may not enforce the state building code under 50-60-205" for them. State FAQ (https://bsd.dli.mt.gov/Building-Codes-Permits/permit-applications/building-permits/building-permit-faq): "A building permit is not required for a single family residence, unless you live inside a local government's jurisdiction, which requires the permit by ordinance or resolution." |

Not reached: the Municode and American Legal copies of the City code (both refused the request); the City's own copy was used. The City's roofing permits are the rows of the `AddressesWithPermits_mso` layer (`B1_PER_TYPE = 'Roofing'`, A60d), which corroborates that the City issues them but proves no requirement by itself.

## Montana open items

| # | Item | Settled by | Owner |
|---|---|---|---|
| 6 | Which Missoula permit statuses count as completed work (and, for the job lookup, map to a permit state), and whether RecordStatusDate stands as the finalize date. **Carson, 2026-12-15: only a status of exactly "Issued" or "Finaled" (what A60e built); "Final" and other words are refused (recommended answer approved).** The lookup maps Issued to Pulled and Finaled to Completed; roof age counts Finaled only (completed work), as for Sioux Falls. The earlier "Final counts" recommendation is withdrawn. Consequence: while the City of Missoula layer reads "Final", Missoula roof age stays unknown and a Missoula row is entered by hand. The RecordStatusDate and Roofing-tag parts are not used while no Missoula row counts **Carson, 2026-12-15 (later the same day, relayed by the coordinator): roof age for Missoula also counts the City's "Final": "Final" and "Finaled" count toward roof age, "Issued" is read but does not set roof age, other words stay refused; Sioux Falls unchanged (recommended answer approved; this replaces the "Finaled only" line). Choices made for Carson (the A60d recommendation): such a row is dated by RecordStatusDate and a Roofing row tags Roof. The job permit lookup still maps "Final" to no state ([areas 6b change note](../changes/2026-12-15-areas6b-missoula-final-permit.md)).** | Closed 2026-12-15 (Carson) | Carson |
| 7 | **LAWYER:** Montana MCA 2-6-1017 limits the commercial use of lists of persons obtained from public agencies. Owner names from the cadastral layer are stored for the Owner's own lookup only; any mailing or list use of Montana rows stays off until Carson and counsel answer | Needs Carson and counsel | Carson, counsel |
| 8 | The cadastral layer is rebuilt monthly and its OBJECTIDs may change: a resume across a rebuild can repeat or skip pages until the next full refresh (a finished run deletes the region's rows it did not see, so the store is right at the end) | Known limit | — |
| 9 | The UTC−6 layer date rule applied to Missoula (UTC−7) dates | Needs Carson decision | Carson |
| 10 | Whether "City data as of" wording fits Montana State Library rows | Open | Carson |
