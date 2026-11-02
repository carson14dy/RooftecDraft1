# City of Sioux Falls permit and property sources

## What this means for the plan

The City's Building Permits layer is the main public candidate for Sioux Falls re-roof history, but it is not cleared for production use. The re-roof value is WORKCLASS = 'Reshingle' [MR-07]. The layer's description says history starts in September 2014, but the earliest issue date observed is January 2015 [MR-03]. The plan's November 1 counts all reproduce on November 2, but the layer had not refreshed between the checks, so the match shows little about stability [MR-06, MR-12]. Two City license statements conflict, and production rights remain unresolved [MR-04, MR-05]. Keep every City layer marked "not selected or cleared." The permits layer carries a contractor_name field that must never be collected [MR-01, MR-26]. The City address photos are a lead for the plan's front-of-house imagery goal, not a cleared source.

## Building Permits layer (Community/3): schema, time reference, history depth

The layer is a point feature layer with 13 fields and no coded-value domains [MR-01]. Its permit dates use a fixed UTC-6 reference that ignores daylight saving. Predicates are read as that fixed wall time, and returned values are UTC. Store the raw epochs and the declared reference [MR-02].

| Id | Point | Status |
|---|---|---|
| MR-01 | 13 fields, point geometry, maxRecordCount 1,000 | verified |
| MR-02 | Fixed UTC-6 date reference; query output is UTC | verified |
| MR-03 | History claim vs observed start; 6 APPLYDATE outliers before 2014-09-01 | partial |
| MR-07 | 27 WORKCLASS values; 2 PERMITTYPE values; 11 PERMITSTATUS values | verified |
| MR-08 | 21,367 Reshingle rows; 21,264 distinct PERMITNUMBER values | verified |
| MR-10 | Finaled Reshingle rows with no FINALIZEDATE | verified |
| MR-11 | Clock-time and midnight-UTC epochs; six-hour gap not reproduced | partial |

**History.** The description says history goes back to September 2014 [MR-03]. The earliest issue date observed is 2015-01-02 UTC, and the earliest re-shingle issue date is 2015-01-06 UTC. A roof last replaced before 2015 shows no City permit [MR-03]. 435 rows have APPLYDATE from September to December 2014. Six rows have APPLYDATE before September 2014, the earliest in 1978. Flag those six as data-quality outliers, not history [MR-03].

**Re-roof value.** Use WORKCLASS = 'Reshingle' exactly. Some WORKCLASS values use an en dash and others a hyphen, so exact matching matters [MR-07]. No value separates tile, metal or low-slope re-roofs. Repair and Remodel/Renovation may hold roof work that no filter isolates [MR-07].

**Status and dates.** Finaled status and a populated FINALIZEDATE are not the same thing. 78 finaled re-shingle rows lack a finalize date. Roof-event dating should fall back to ISSUEDATE, which is never null in this subset, with a date-source flag [MR-10]. The 335 Issued and 119 Cancelled re-shingle rows must not appear as completed roof work [MR-10].

**Duplicates.** 21,367 Reshingle rows hold 21,264 distinct permit numbers. The 103-row excess is unexplained. It may be several points per permit, so it is not proven duplication [MR-08]. Recommendation: use the returnDistinctValues count form in any adapter. The count_distinct statistic returned error 400 even though the service advertises it [MR-08].

**Date calibration.** In one January 2025 window, a row lookup and a minimum statistic returned the same epoch. The plan's six-hour row-versus-statistics gap was therefore not reproduced. One window and one layer do not refute it [MR-11]. Recommendation: keep raw epochs and do not shift values to reconcile counts [MR-11].

**Currency.** The latest APPLYDATE, ISSUEDATE and FINALIZEDATE were all 2026-10-27 at both checks. No refresh cadence is published in layer or service metadata [MR-12]. Recommendation: display "data as of" the latest ISSUEDATE and never assume same-day currency [MR-12].

## Count comparison with the plan's November 1 figures

Six predicates were compared, and each observed value matched the plan's value. Times are UTC on 2026-11-02.

| Predicate (exact) | Plan (Nov 1) | Observed (Nov 2, UTC) | Agreement | Finding |
|---|---|---|---|---|
| `1=1`, returnCountOnly | 182,916 | 182,916 (03:12:16Z) | Identical | MR-06 |
| `WORKCLASS='Reshingle'` | 21,367 | 21,367 (03:14:36Z) | Identical | MR-07, MR-08 |
| `WORKCLASS='Reshingle'`, returnDistinctValues on PERMITNUMBER, returnCountOnly | 21,264 | 21,264 (03:16:29Z) | Identical | MR-08 |
| `WORKCLASS='Reshingle' AND (PERMITNUMBER IS NULL OR PERMITNUMBER='')` | 0 | 0 (03:14:38Z) | Identical | MR-08 |
| `WORKCLASS='Reshingle' AND ISSUEDATE >= DATE '2025-01-01' AND ISSUEDATE < DATE '2026-01-01'` | 794 | 794 (03:14:37Z) | Identical; CSS figure of 792 not reproduced | MR-09 |
| `WORKCLASS='Reshingle' AND PERMITSTATUS='Finaled' AND FINALIZEDATE IS NULL` | 78 | 78 (03:14:37Z) | Identical | MR-10 |

Identity is not stability. The latest dates were the same at both checks, so both saw one unrefreshed snapshot [MR-06, MR-12]. Only a later refresh with changed counts can test stability. Recommendation: repeat the maximum-date and count checks on later dates to infer the refresh cadence.

The 794 figure does not reconcile with CSS's 792. A six-hour time-zone shift cannot explain the gap, because no rows fall in the year-boundary windows [MR-09]. The gap has to come from type, status or snapshot differences between CSS and GIS. The CSS figure itself has not been tested [MR-09].

## License statements and the resale notice

Two statements cover the same layers. The layer metadata cites CC BY 4.0 United States and says the data "is not intended for use in mapping products for resale," with a no-guarantee disclaimer [MR-04, MR-05]. The ArcGIS Online item cites CC BY 4.0 International [MR-04].

The opening sentence varies by layer. Community/3, Property/1 and Property/5 name only the Civic Analytics Division. Property/0 Address and Community/4 City Limits also name the Minnehaha County GIS Office [MR-04]. The service copyright text is only "City of Sioux Falls" [MR-04]. Either CC BY statement requires attribution to "City of Sioux Falls" [MR-04].

Access, rights and data quality are separate questions. Access: the public GIS endpoints answered without a login [MR-01, MR-17, MR-18]. Rights: unresolved. No City terms-of-use page was found, and the resale notice applies to the layers [MR-05]. Quality: history depth, duplicate keys and currency, covered above [MR-03, MR-08, MR-12].

Recommendation: keep the City layers marked "NOT selected or cleared" in planning and in the UI [MR-05]. Carson's decisions on redistribution and counsel are listed at the end of this document.

## FAQ, CSS portal and the epldata legacy report

**FAQ.** The City's building permit FAQ lists "Re-shingle and re-side" among projects that need a building permit. Re-roofing is not named separately, and roofing does not appear on the not-required list [MR-13]. Within City limits, a missing re-shingle permit is meaningful, though it does not prove no work was done. Jurisdiction must be confirmed first [MR-13].

**The Sunday sentence.** "This site is updated every Sunday" sits in the answer about checking a contractor's permit. That answer links only to the epldata report, and it says nothing about CSS or the GIS layer [MR-14]. Do not attribute the Sunday cadence to the GIS layer [MR-12, MR-14].

**Export cap.** The 1,000-record CSV export is stated on the Building Inspections page, which describes CSS. The FAQ has no export statement [MR-15, MR-16]. The export is documented, not reproduced [MR-16].

**CSS.** The https address redirects to a Tyler EnerGov self-service JavaScript shell with log-in and register options. The static HTML shows no terms text [MR-18]. The Building Inspections page documents search for unregistered users by keyword and by address [MR-16]. That search was not run. Any test needs explicit authorization, a rendered JavaScript session and non-personal fields only [MR-18]. The plain http address linked from the inspections page returned 404 on re-check, so use the https address [MR-18].

**epldata legacy report.** The report is reachable without login or a terms gate [MR-17]. It covers about five years. It has no work-class filter, and re-shingle work appears only in free-text descriptions [MR-17]. The grid shows contractor names and free-text descriptions. It is unsuitable for roof history or row-level use, and it must not be exported [MR-17, MR-26]. Its privacy-disclaimer link returns 404 [MR-17]. The raw HTML was deleted after a redacted summary was written [MR-17].

## Jurisdiction and property layers (City Limits, Address, Parcels, Building Footprints, geocoders)

| Layer | Scale observed | Status | Finding |
|---|---|---|---|
| City Limits (Community/4) | 16 polygons; one Sioux Falls record with EFFECTIVEDATE 2026-10-08 06:00Z | verified (schema and lookup) | MR-21 |
| Address (Property/0) | 83,670 points, all MUNICIPALITY 'SIOUX FALLS'; Minnehaha 67,630 and Lincoln 16,040 | verified | MR-19, MR-20 |
| Parcels (Property/1) | 67,163 polygons; Minnehaha 53,720, Lincoln 13,442, one null | verified | MR-22 |
| Building Footprints (Property/5) | 100,308 polygons; 99,326 from a consultant deliverable | verified | MR-23 |
| Geocoders (two services) | Candidate only; no geocode run | partial | MR-24 |

**City Limits.** The City maintains only the Sioux Falls polygon. Other community boundaries belong to Minnehaha County GIS [MR-21]. A point-in-polygon count against NAME = 'Sioux Falls' would test current jurisdiction across both counties. The test was suggested, not run [MR-21].

**Address.** Every point is a Sioux Falls address, so finding an address proves City membership. Not finding one does not prove the address is outside the City [MR-20]. About 19% of the points sit in Lincoln County, so county alone cannot identify the permitting authority [MR-20]. Each point carries a TAG parcel key that crosswalks to City Parcels [MR-19]. The session count-only query, 2026-11-02 02:55 UTC, observed_aggregate, returned the same totals, 83,670 points with 67,630 in Minnehaha County and 16,040 in Lincoln County, which agree with MR-20.

**Parcels.** The layer has 67,163 polygons [MR-22]. The research implication notes that this differs from the plan's County Parcels figure of 23,121 and from an Equalization figure above 73,500 [MR-22]. TAG and COUNTYID are crosswalk candidates, but matching must be explicit [MR-22]. Parcel area is not roof area [MR-22]. The layer holds owner fields, which must stay out of every query [MR-22, MR-26].

**Building Footprints.** The layer has 100,308 polygons. 99,326 come from a consultant deliverable, and consultants recapture on a two-to-four-year cycle. The layer has no per-feature capture date [MR-23]. The STRUCTURE code separates homes from accessory structures [MR-23]. Footprint area is plan area, not sloped roof area, and the layer carries no pitch [MR-23]. Structures (Property/3) has 80,894 points. The 3D wireframe in Community/66 has an acquisition date of June 2023. Structures and the wireframe carry the same CC BY 4.0 license template [MR-23]. Recommendation: use footprints for building context and per-structure screening, not as roof area [MR-23]. The footprint source is Carson's call under Decision 8.

**Geocoders.** The City publishes two public geocoding services. Both advertise geocode, suggest and reverse geocode. Neither shows copyright text. Their license and coverage are undocumented, and no geocode was run [MR-24]. Treat them as candidates only.

## City address photos (lead for front-of-house imagery)

The session count-only query, 2026-11-02 02:55 UTC, observed_aggregate, found that each Address point has a DISPLAY field holding a City-hosted photo URL of the form `https://gis.siouxfalls.gov/data/addressphotos/<TAG>_tag.jpg`. The DISPLAY field is a String(130) in the layer schema [MR-19]. Each point also carries PHOTOACQUISITIONYEAR. The STREETVIEW field is a Google Maps search link, not a City photo. HYPERLINK, STREETVIEW and PHOTOARCHIVELINK are URL-type fields [MR-26].

| Acquisition year | Points |
|---|---|
| 2006 | 24,580 |
| 2007 | 14,723 |
| 2008 | 5,015 |
| 2009 | 483 |
| 2010 | 7,176 |
| 2011 | 2,834 |
| 2012 | 100 |
| 2013 | 225 |
| 2015 | 2,748 |
| 2016 | 2,098 |
| 2017 | 863 |
| 2018 | 758 |
| 2019 | 2,816 |
| 2020 | 1,005 |
| 2021 | 954 |
| 2022 | 3,261 |
| 2023 | 405 |
| 2024 | 558 |
| 2025 | 515 |
| 2026 | 105 |
| No year | 12,448 |
| Total | 83,670 |

The buckets sum to 83,670, the same total as the Address layer. The acquisition year describes the photo, not the roof. Recommendation: show the year next to any photo, and never read it as roof age. YEARBUILT is building age, never roof age [MR-19].

Rights to the City address photos are unresolved. They fall under the same license conflict as the other City layers [MR-04, MR-05]. Treat them as a lead for the front-of-house imagery goal, not a cleared source. Recommendation: run a HEAD-only existence check on sample photo URLs, and put a terms question to the City before any use.

## Fields that must never be collected

- contractor_name on the permits layer (String 50). It must never be collected [MR-01, MR-26].
- Owner fields on Parcels: OWNNAME1, OWNNAME2, OWNADDRESS, OWNCITY, OWNSTATE, OWNZIP and OWNZIP2 [MR-22, MR-26].
- The FORM_SIGNEDBY staff-name domain on Parcels [MR-22, MR-26].
- The epldata Contractor and Description columns [MR-17, MR-26].
- Free-text fields: COMMENTS on Footprints and Structures, and NOTES on Annexations [MR-26].

Recommendation: also exclude FORM_COMMENTS (String 300), LEGAL (String 2000) and OWNEROCCSTATUS from Parcels [MR-26]. Keep every outFields list an explicit allowlist. An outFields=* request on Community/3 or Property/1 would pull names [MR-26].

Permitted reference fields: PERMITNUMBER, PERMITTYPE, PERMITSTATUS, WORKCLASS, APPLYDATE, ISSUEDATE, FINALIZEDATE, VALUATION, DwellingUnits and MAINADDRESS. The Address layer adds TAG, MUNICIPALITY, COUNTY, STATUS, POINTTYPE, ADDRCLASS and YEARBUILT [MR-26]. MAINADDRESS is a property reference, not a person. Whether it may serve as a join key is Carson's call.

## Blocked or unavailable

- **Blocked:** www.siouxfalls.gov pages return 403 to plain scripted requests. Content was read only through WebFetch. Under the no-evasion rule, no automated monitoring of City web pages is in scope [MR-13, MR-16, MR-25].
- **Blocked:** Layer-level /metadata returns 403 ("The administrator has disabled the Services Directory"), so full lineage metadata is unavailable [MR-25]. License text rests on the layer iteminfo and the ArcGIS Online item.
- **Blocked:** The privacy disclaimer linked from epldata returns 404 [MR-17, MR-25]. The catalog.data.gov dataset page returns 404 [MR-25].
- **Unresolved:** Production and commercial-use rights. This needs counsel, not more web research [MR-05].
- **Not run:** CSS public search. The CSS figure of 792 remains unreconciled [MR-09, MR-16, MR-18].
- **Not run:** Geocoding of sample addresses [MR-24].
- **Error:** The count_distinct statistic returns error 400 on Community/3 [MR-08].

## Questions only Carson can answer

Each item below is a Decision for Carson.

1. Are all pilot jobs inside City limits, including the Lincoln County portion, or do some fall in Harrisburg, Tea, Brandon or unincorporated areas with no City coverage? The research question list cites a 2022 County bulletin that exempts shingles from permits [MR-20, MR-21].
2. Will MERK redistribute or export City-derived permit or footprint data to customers, or only display per-job lookups inside a contractor's workspace? This sets the scope of Decision 4 [MR-05].
3. Do you authorize engaging counsel to interpret the conflicting CC BY statements and the resale notice before any City layer is marked selected [MR-04, MR-05]?
4. Do you authorize a bounded, read-only CSS public search test to reconcile 792 with 794? It would need no registration, rendered JavaScript and non-personal fields only. If not, CSS stays out of scope and GIS is the only candidate [MR-09, MR-16, MR-18].
5. Should the five-property sample be checked against the City Limits polygon first, so that a "no permit found" result can be read? May MAINADDRESS serve as the join key [MR-21, MR-26]?
6. Should re-roof history be limited to WORKCLASS = 'Reshingle', or should Repair and Remodel/Renovation permits show as possible roof-related events pending review [MR-07]?

## Decisions this informs

- **Decision 2, Which roofing jobs come first:** MR-07.
- **Decision 3, Where map imagery comes from:** MR-04, MR-23, MR-24.
- **Decision 4, What we are allowed to do with data:** MR-04, MR-05, MR-16, MR-17, MR-18, MR-25, MR-26.
- **Decision 7, How multiple structures are handled:** MR-19, MR-22, MR-23.
- **Decision 8, Assumptions behind the screening range:** MR-23.
- **Decision 9, What establishes roof age and history:** the core source question; see MR-03, MR-07, MR-08, MR-10.
- **Decision 10, Corrections and conflicting measurements:** MR-08, MR-11.
- **Decision 17, What makes installation ready:** MR-13, MR-19, MR-20, MR-21, MR-24.
- **Decision 18, Mandatory inspection and closeout records:** MR-10.
- **Decision 19, How leads become projects:** MR-17, MR-22, MR-26.
- **Decision 21, What belongs in each screen:** MR-01, MR-02, MR-03, MR-07, MR-10, MR-19.
- **Decision 22, What Project 3D does first:** MR-04, MR-23.
- **Decision 23, What completes each solar workflow:** MR-13, MR-20, MR-21. The research cites it for jurisdiction tests only.
- **Decision 24, What proves readiness and affordability:** MR-03, MR-06, MR-08, MR-09, MR-12, MR-20, MR-22, MR-25.
- **G4, Publisher and provider contact authorization:** the CSS test and any question to the City [MR-05, MR-18].
- **G8, Pilot company identity and service area:** question 1 above [MR-20, MR-21].
- **G14, Address search and geocoder:** MR-24.

## Evidence ledger

Verdicts come from the skeptic pass. "Not refuted" means the verifier re-checked the claim and agreed. "Refuted" means a correction was applied. "Not re-verified" means no verdict was returned.

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| MR-01 | Permits layer: point layer, 13 fields, no coded-value domains, unique OBJECTID key only | verified | observed_schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3?f=json | 2026-11-02T03:09:27Z | Not refuted |
| MR-02 | Permit dates use fixed UTC-6 reference; queries return UTC; Property dates have no reference (UTC assumed) | verified | observed_schema; official_documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0?f=json<br>https://developers.arcgis.com/rest/services-reference/enterprise/query-map-service-layer/ | 2026-11-02T03:09:27Z; 2026-11-02T03:09:28Z; 2026-11-02T03:16:40Z | Not refuted |
| MR-03 | History described from Sept 2014; earliest ISSUEDATE 2015-01-02 UTC; 6 APPLYDATE rows before 2014-09-01; 435 rows Sept-Dec 2014 | partial | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22min_apply%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22max_apply%22%7D%2C%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22min_issue%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22max_issue%22%7D%5D&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=APPLYDATE%20%3C%20DATE%20%272014-09-01%27&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=APPLYDATE%20%3E%3D%20DATE%20%272014-09-01%27%20AND%20APPLYDATE%20%3C%20DATE%20%272015-01-01%27&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27&outStatistics=%5B%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22min_issue%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22max_issue%22%7D%2C%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22min_apply%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22max_apply%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22FINALIZEDATE%22%2C%22outStatisticFieldName%22%3A%22max_final%22%7D%5D&returnGeometry=false&f=json | 2026-11-02T03:14:41Z; 2026-11-02T03:16:32Z; 2026-11-02T03:19:04Z; 2026-11-02T03:14:40Z | Not refuted |
| MR-04 | Two City license statements: CC BY 4.0 US with resale notice (layer iteminfo); CC BY 4.0 International (ArcGIS Online item) | verified | official_documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/iteminfo?f=json<br>https://www.arcgis.com/sharing/rest/content/items/73b11d64ccc44fdd84d4ac7446676813?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0/iteminfo?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/iteminfo?f=json<br>https://www.arcgis.com/sharing/rest/search?q=owner%3Acityofsiouxfallsgis%20(title%3A%22Building%20Footprints%22%20OR%20title%3A%22Address%22%20OR%20title%3A%22City%20Limits%22%20OR%20title%3A%22Parcels%22%20OR%20title%3A%22Structures%22)&f=json&num=10<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer?f=json | 2026-11-02T03:18:13Z; 2026-11-02T03:18:13Z; 2026-11-02T03:18:13Z; 2026-11-02T03:18:14Z; 2026-11-02T03:18:15Z; 2026-11-02T03:09:27Z | Refuted in wording: opening sentence varies by layer (Minnehaha County GIS Office on Property/0 and Community/4); status kept |
| MR-05 | Production-use rights unresolved; no City terms-of-use page located | unresolved | observed_individual_record; blocked; inference | https://dataworks.siouxfalls.gov/<br>https://www.siouxfalls.gov/contactus/privacy_disclaimer.aspx<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/iteminfo?f=json | 2026-11-02T03:17:45Z; 2026-11-02T03:17:30Z; 2026-11-02T03:18:13Z | Not re-verified |
| MR-06 | Community/3 total row count 182,916 | verified | observed_aggregate; prior_report | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&returnCountOnly=true&f=json<br>/tmp/claude-0/-home-user-SiouxFallsApp/cfaa8560-b632-5ac9-97bf-baff86396299/scratchpad/slack-input/merk-plan-v16.txt (local plan file) | 2026-11-02T03:12:16Z; not applicable | Not refuted |
| MR-07 | 27 WORKCLASS values (Reshingle 21,367); 2 PERMITTYPE values; 11 PERMITSTATUS values | verified | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=WORKCLASS&orderByFields=n%20DESC&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=PERMITTYPE&orderByFields=n%20DESC&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=PERMITSTATUS&orderByFields=n%20DESC&returnGeometry=false&f=json | 2026-11-02T03:12:17Z; 2026-11-02T03:12:17Z; 2026-11-02T03:12:18Z | Not refuted |
| MR-08 | Reshingle: 21,367 rows, 21,264 distinct PERMITNUMBER, 0 null; count_distinct returns error 400 | verified | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27&outFields=PERMITNUMBER&returnDistinctValues=true&returnCountOnly=true&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22PERMITNUMBER%22%2C%22outStatisticFieldName%22%3A%22nonnull_permitnumber%22%7D%5D&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20(PERMITNUMBER%20IS%20NULL%20OR%20PERMITNUMBER%3D%27%27)&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27&outStatistics=%5B%7B%22statisticType%22%3A%22count_distinct%22%2C%22onStatisticField%22%3A%22PERMITNUMBER%22%2C%22outStatisticFieldName%22%3A%22distinct_permitnumber%22%7D%5D&returnGeometry=false&f=json | 2026-11-02T03:16:29Z; 2026-11-02T03:16:29Z; 2026-11-02T03:14:38Z; 2026-11-02T03:16:28Z | Not refuted |
| MR-09 | Reshingle issued in 2025: 794 (CSS reports 792, not tested); all Residential Building; year-boundary windows empty | verified | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272026-01-01%27&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272026-01-01%27&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=PERMITTYPE%2CPERMITSTATUS&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272026-01-01%27&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=EXTRACT(MONTH%20FROM%20ISSUEDATE)&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20TIMESTAMP%20%272025-01-01%2000%3A00%3A00%27%20AND%20ISSUEDATE%20%3C%20TIMESTAMP%20%272025-01-01%2006%3A00%3A00%27&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272026-01-01%27&returnCountOnly=true&f=json | 2026-11-02T03:14:37Z; 2026-11-02T03:14:41Z; 2026-11-02T03:16:32Z; 2026-11-02T03:16:30Z; 2026-11-02T03:14:39Z | Not refuted; verifier also checked the 2024-12-31 18:00 to 2025-01-01 window (0 rows) |
| MR-10 | Finaled Reshingle with null FINALIZEDATE: 78; all Reshingle with null FINALIZEDATE: 499; null ISSUEDATE: 0 | verified | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20PERMITSTATUS%3D%27Finaled%27%20AND%20FINALIZEDATE%20IS%20NULL&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20FINALIZEDATE%20IS%20NULL&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20IS%20NULL&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=PERMITSTATUS&orderByFields=n%20DESC&returnGeometry=false&f=json | 2026-11-02T03:14:37Z; 2026-11-02T03:14:43Z; 2026-11-02T03:14:42Z; 2026-11-02T03:14:39Z | Not refuted |
| MR-11 | Returned ISSUEDATE epochs mix clock-time and midnight-UTC values; midnight-UTC meaning unresolved; six-hour gap not reproduced in one window | partial | observed_individual_record; observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272025-02-01%27&outFields=ISSUEDATE%2CPERMITTYPE%2CPERMITSTATUS&returnGeometry=false&resultRecordCount=2&orderByFields=ISSUEDATE%20ASC&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=WORKCLASS%3D%27Reshingle%27%20AND%20ISSUEDATE%20%3E%3D%20DATE%20%272025-01-01%27%20AND%20ISSUEDATE%20%3C%20DATE%20%272025-02-01%27&outStatistics=%5B%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22min_issue%22%7D%2C%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/4/query?where=NAME%3D%27Sioux%20Falls%27&outFields=NAME%2CTYPE%2CCOUNTY%2CLOCALFIPS%2CSOURCE%2CEFFECTIVEDATE&returnGeometry=false&resultRecordCount=5&f=json | 2026-11-02T03:19:25Z; 2026-11-02T03:19:25Z; 2026-11-02T03:14:46Z | Refuted in wording: only the layer-wide MIN statistics fall on 00:00:00Z; MAX statistics are clock-time; status kept |
| MR-12 | Layer currency: latest APPLYDATE, ISSUEDATE and FINALIZEDATE all 2026-10-27; no refresh cadence published | partial | observed_aggregate; official_documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22min_apply%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22APPLYDATE%22%2C%22outStatisticFieldName%22%3A%22max_apply%22%7D%2C%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22min_issue%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22ISSUEDATE%22%2C%22outStatisticFieldName%22%3A%22max_issue%22%7D%5D&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/info/metadata | 2026-11-02T03:14:41Z; 2026-11-02T03:12:15Z | Not refuted |
| MR-13 | FAQ: "Re-shingle and re-side" needs a building permit; roofing absent from the not-required list | verified | official_documentation | https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs | 2026-11-02T03:09:40Z | Not refuted |
| MR-14 | FAQ "updated every Sunday" sentence sits in the contractor-permit answer, which links only to epldata | verified | official_documentation; observed_aggregate | https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs<br>https://epldata.siouxfalls.gov/Permits.aspx | 2026-11-02T03:09:40Z; 2026-11-02T03:09:29Z | Not refuted; wording note applied (the answer's only web link; a tel: link also appears) |
| MR-15 | FAQ names CSS as the entry point; no export statement on the FAQ | verified | official_documentation; observed_individual_record | https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs<br>https://www.siouxfalls.gov/business-permits/customer-self-service | 2026-11-02T03:13:10Z; 2026-11-02T03:10:40Z | Not refuted |
| MR-16 | Building Inspections page: unregistered CSS search documented; 1,000-record CSV export stated | verified | official_documentation | https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/inspections/building-inspections | 2026-11-02T03:14:55Z | Not refuted; documented, not reproduced |
| MR-17 | epldata legacy report reachable without login; five-year window; no work-class filter; contractor and description columns shown | verified | observed_aggregate; blocked | https://epldata.siouxfalls.gov/Permits.aspx<br>http://www.siouxfalls.org/contactus/privacy_disclaimer.aspx | 2026-11-02T03:09:29Z; 2026-11-02T03:17:00Z | Not refuted |
| MR-18 | CSS self-service shell reachable; no gate text in static HTML; public search not run | partial | observed_individual_record | https://css.siouxfalls.gov/energov_prod/selfservice/<br>https://css.siouxfalls.gov/<br>https://css.siouxfalls.gov/energov_prod/selfservice/#/home | 2026-11-02T03:10:33Z; 2026-11-02T03:16:33Z; 2026-11-02T03:13:20Z | Refuted in part: the https root redirects (302) but plain http returned 404 on re-check; status kept |
| MR-19 | Address layer (Property/0): TAG, MUNICIPALITY, COUNTY, STATUS, DISPLAY, PHOTOACQUISITIONYEAR, YEARBUILT and others | verified | observed_schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0?f=json | 2026-11-02T03:09:28Z | Refuted in count: 39 fields (38 attributes plus Shape), not 40; status kept |
| MR-20 | Address aggregates: 83,670 points, all SIOUX FALLS; Lincoln 16,040; Minnehaha current 64,253 | verified | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=MUNICIPALITY&orderByFields=n%20DESC&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=COUNTY%2CSTATUS&orderByFields=n%20DESC&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/0/query?where=MUNICIPALITY%3D%27SIOUX%20FALLS%27%20AND%20COUNTY%3D%27Lincoln%27&returnCountOnly=true&f=json | 2026-11-02T03:14:44Z; 2026-11-02T03:14:45Z; 2026-11-02T03:14:45Z | Not refuted |
| MR-21 | City Limits: 16 polygons; Sioux Falls record (EFFECTIVEDATE 2026-10-08 06:00Z); Annexations and Joint Jurisdiction layers | verified | observed_schema; observed_individual_record; observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/4?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/4/query?where=NAME%3D%27Sioux%20Falls%27&outFields=NAME%2CTYPE%2CCOUNTY%2CLOCALFIPS%2CSOURCE%2CEFFECTIVEDATE&returnGeometry=false&resultRecordCount=5&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/4/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=COUNTY%2CSOURCE&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/0?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/14?f=json | 2026-11-02T03:12:19Z; 2026-11-02T03:14:46Z; 2026-11-02T03:14:46Z; 2026-11-02T03:12:20Z; 2026-11-02T03:12:20Z | Not refuted |
| MR-22 | Parcels: 67,163 polygons (Minnehaha 53,720; Lincoln 13,442; one null); owner fields in schema | verified | observed_schema; observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1/query?where=1%3D1&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=COUNTY&returnGeometry=false&f=json | 2026-11-02T03:12:21Z; 2026-11-02T03:14:47Z; 2026-11-02T03:14:47Z | Refuted in part: the "AGOL item modified 2026-07-29" date was unsourced and is removed; schema and counts verified |
| MR-23 | Footprints: 100,308 polygons; 99,326 consultant deliverable; Structures 80,894 points; wireframe acquisition June 2023 | verified | observed_schema; observed_aggregate; official_documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query?where=1%3D1&returnCountOnly=true&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OBJECTID%22%2C%22outStatisticFieldName%22%3A%22n%22%7D%5D&groupByFieldsForStatistics=CAPTUREMETH&orderByFields=n%20DESC&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query?where=1%3D1&outStatistics=%5B%7B%22statisticType%22%3A%22min%22%2C%22onStatisticField%22%3A%22OCCUPIEDDATE%22%2C%22outStatisticFieldName%22%3A%22min_occ%22%7D%2C%7B%22statisticType%22%3A%22max%22%2C%22onStatisticField%22%3A%22OCCUPIEDDATE%22%2C%22outStatisticFieldName%22%3A%22max_occ%22%7D%2C%7B%22statisticType%22%3A%22count%22%2C%22onStatisticField%22%3A%22OCCUPIEDDATE%22%2C%22outStatisticFieldName%22%3A%22nonnull_occ%22%7D%5D&returnGeometry=false&f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/3?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/66?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/iteminfo?f=json | 2026-11-02T03:12:20Z; 2026-11-02T03:14:48Z; 2026-11-02T03:14:49Z; 2026-11-02T03:14:49Z; 2026-11-02T03:12:21Z; 2026-11-02T03:12:22Z; 2026-11-02T03:18:14Z | Not refuted; verifier also read the /3 and /66 iteminfo and found the same CC BY 4.0 template |
| MR-24 | Two public City GeocodeServer services; capabilities listed; no copyright text; no geocode run | partial | observed_schema; not_run | https://gis.siouxfalls.gov/arcgis/rest/services/AddressLocators?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/AddressLocators/cityofsf_addresspointlocator/GeocodeServer?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/AddressLocators/cityofsf_addresslocator/GeocodeServer?f=json | 2026-11-02T03:14:50Z; 2026-11-02T03:16:35Z; 2026-11-02T03:16:36Z (not run) | Not refuted |
| MR-25 | Access denials and dead ends (403, 404, 400) recorded; none circumvented | blocked | blocked | https://www.siouxfalls.gov/business-permits/permits-licenses-inspections/permits/building-permits/building-permit-faqs<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3/metadata<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/iteminfo?f=json<br>https://catalog.data.gov/api/3/action/package_show?id=building-permits-a7b01<br>https://dataworks.siouxfalls.gov/api/v3/datasets?q=building%20permits&fields%5Bdatasets%5D=name,slug,url,licenseInfo,modified,itemModified,orgName,owner&page%5Bsize%5D=5 | 2026-11-02T03:10:33Z; 2026-11-02T03:12:14Z; 2026-11-02T03:09:28Z; 2026-11-02T03:16:34Z; 2026-11-02T03:17:37Z | Not re-verified |
| MR-26 | Personal and free-text fields to exclude; permitted non-personal reference fields listed | verified | observed_schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Community/MapServer/3?f=json<br>https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1?f=json<br>https://epldata.siouxfalls.gov/Permits.aspx | 2026-11-02T03:09:27Z; 2026-11-02T03:12:21Z; 2026-11-02T03:09:29Z | Not refuted; exclusion-list additions suggested and applied as a recommendation |

Note on the session facts: the Address totals, the PHOTOACQUISITIONYEAR distribution and the DISPLAY photo-URL pattern come from a session count-only query, 2026-11-02 02:55 UTC, observed_aggregate. They are not research findings and carry no finding id. The inputs give no fetch URL for them. They came from the reviewer's own non-personal queries.

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
