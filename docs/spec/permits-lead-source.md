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
- **Licence.**
  - The layer's text names "Creative Commons Attribution 4.0 United States" but links to the international CC BY 4.0, and the City's hub lists the international version.
  - Two sentences still need the City's answer: "should not be solely relied upon for any decision making" and "not intended for use in mapping products for resale".

## Steps

| ID | Step | Stage | Needs | Acceptance |
|---|---|---|---|---|
| LP1 | Two lead-source values, "City permit record" and "Neighbor of a Rooftec job". Carson looks permits up on the City's public site; the app stores only what Carson types. The job's own permit stays in the permit record (S2/P12) | Pilot (T7) | Nothing new for tagging; fits G9 and Dec. 9. In the pilot, a permit-sourced address is contacted only by a licensed knock (§2 row 26), and nothing is mailed before §20 step 0b | The pilot report counts leads and jobs per source, including both values |
| LP2 | Permit-history panel per property, owner use only. Shows re-shingle permits at the matched address: number, status, applied, issued and finaled dates, and valuation. Shows "data as of" the latest issue date, and City credit with a note of changes | B2a (T16), once the City answers; Dec. 9 holds until then | §2 row 29; the permit questions in the one City inquiry (G4). With no answer by Stage C exit, Carson decides on counsel's advice; going ahead would change recorded Dec. 9 | See the LP2 tests below |
| LP3 | Aging-roof address list. Addresses inside City limits with no re-shingle permit since 2015, or a last permit older than a number of years Carson sets. Each list needs a second signal: a recent wave nearby, a hail date, or building age, which is never read as roof age. Addresses only; the Owner reviews every list | Post-pilot | §2 row 30; LP2; a peddler license for each canvasser (W6); counsel before any version is offered to other contractors | See the LP3 tests below |
| LP4 | Storm overlay: permit waves and LP3 candidates against NOAA hail dates | Post-pilot, with the weather increment | LP2; plan §15 | The 2015 and 2022 waves are matched to storm dates or flagged as unexplained |
| LP5 | Coverage outside the City: Harrisburg, Tea, Brandon, and unincorporated Minnehaha and Lincoln counties | Later | A public permit source for each; none found yet | Outside City limits the panel says "no permit source", not "no permit" |

**LP2 tests:**
- A request for any field outside the allowlist fails in CI.
- A Finaled row with no finalize date shows the issue date and a flag.
- An address with no permit shows "no City record since 2015".
- A permit point outside the City extent is flagged, never matched.

**LP3 tests:**
- No list holds an owner, phone, email or occupancy field.
- A removed address never returns.
- Every contact has an actor, a time and an outcome.

## Rules that always apply

- **Fields.** Request only these ten: PERMITNUMBER, PERMITTYPE, PERMITSTATUS, WORKCLASS, APPLYDATE, ISSUEDATE, FINALIZEDATE, VALUATION, DwellingUnits and MAINADDRESS. Never contractor_name, never `outFields=*`, never a parcel owner field.
- **Matching.**
  - WORKCLASS = 'Reshingle' exactly.
  - Issued, Cancelled, Withdrawn, Expired, Void and Denied rows never show as completed work.
  - Repair and Remodel rows show as "possible roof work, unreviewed" only if Carson chooses.
  - LP2 matches by normalized address, then checks that the permit point falls in the parcel (PostGIS); a mismatch is flagged.
- **Dates.**
  - When rows may be stored, keep the raw epochs and the layer's fixed UTC−6 reference. Never shift values to reconcile counts.
  - A value at exactly 00:00 UTC is a date-only value and shows as that date; other values show in UTC−6.
  - Year counts come from date predicates, which the layer reads in its UTC−6 reference.
  - A fixture covers both kinds of epoch.
- **Access.**
  - ArcGIS REST queries only, displayed per request with "data as of".
  - Rows are stored per property only if the City's answer to question 3 allows it. Otherwise only the permit number and query time are kept, as a source record ([data-model.md](data-model.md), Permits).
  - No automated monitoring of City web pages.
- **Labels.** A roof age read from a permit is labeled *inferred*, so the print rule keeps it off customer documents (R8). No permit does not mean no work: the work may be unpermitted, pre-2015 or outside the City.
- **Outreach.**
  - Human-initiated and logged only, with no calls or texts to permit-derived addresses.
  - Knocking needs a City peddler license for each canvasser (W6), and mail costs postage; both are spending.
  - A "No soliciting" sign or a do-not-contact request removes an address for good.
- **Privacy (G9).** The permit layer carries a contractor name and the parcel layer carries owner names; neither is ever requested.
- **Attribution.** City of Sioux Falls CC BY 4.0 credit plus a note of changes (§18).

## Questions in the one City inquiry (G4)

1. Is the international CC BY 4.0 the licence for Building Permits, as the hub lists?
2. Does "not intended for use in mapping products for resale" cover a contractor's own per-property lookups inside software sold to contractors?
3. May permit rows be stored per property, or only displayed?
4. How often does the layer refresh?

## Open items

| # | Item | Settled by | Owner |
|---|---|---|---|
| 1 | Send the one City inquiry, with these four questions and the four licence questions in §5 (W10/F5) | Carson's call; no build session contacts the City | Carson |
| 2 | Whether LP2 goes ahead (§2 row 29) | After the City answers, or at Stage C exit on counsel's advice | Carson |
| 3 | Whether LP3 goes ahead (§2 row 30), and its age threshold in years | **Threshold decided 2026-11-08: 10 years** (Carson: "roofs over 10 years old should be lead candidates"). The age comes only from the most recent matched Finaled re-shingle permit; no permit means unknown, not old ([reconciliation](../plan/map-storm-expansion.md#6-the-roof-age-candidate-rule-reconciled)). Whether LP3 goes live still waits on the City's permit rights | Carson |
| 4 | Whether Repair and Remodel rows show as "possible roof work, unreviewed" | Before LP2 | Carson |
| 5 | Which second signal LP3 uses | **Reconciled 2026-11-08:** with the age taken only from a matched completed permit, the second signal is an optional filter, not a gate ([map-storm-expansion.md §6](../plan/map-storm-expansion.md#6-the-roof-age-candidate-rule-reconciled)). Carson confirms | Carson |
