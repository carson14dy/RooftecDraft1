# Minnehaha and Lincoln County property and permit sources

## What this means for the plan

The county sources are only partly usable, and none carries a published reuse license. Minnehaha's ArcGIS server answered HTTP 200 once, at 03:14 UTC on 2026-11-02 [MR-01]. A re-check about 45 minutes later got a web application firewall block on the same host [MR-01, MR-08]. Read access is intermittent, and read access is not permission to reuse data. Two facts shape the pilot. First, the county's 23,121-parcel layer excludes Sioux Falls, so Sioux Falls parcels must come from the frozen Minnehaha-side City copy or from the City's own layer [MR-04, MR-05, MR-07]. Second, inside city limits the City appears to issue the building permits, including re-shingle permits [MR-20]. That is a strong inference, not a verbatim code citation. The county permit table carries owner, applicant and phone fields that MERK must never query [MR-10].

## Minnehaha County ArcGIS REST: parcels

At 03:14 UTC the root returned ArcGIS Server 11.5, with folders for Equalization, OpenData, Planning and others. The only rights text is the copyright line "Minnehaha County GIS" [MR-01]. Status: observed once, access intermittent.

The County Parcels layer (Parcels/MapServer/0) reports 23,121 parcels. Two OpenData copies report the same count. The Equalization copy, MCParcels_110625, reports 22,824 [MR-03]. These counts were observed between 03:14 and 03:21 UTC and were not re-run.

Key fields are typed as follows. MRRDID is String(26). TAG is String(15). MAP_ID is String(30). SQFT and FRONTFOOT are String(100). TOTAL_ACREAGE is Double. Assmnt_Year is String(4) [MR-02]. The layer has no municipality or county field. MRTCTY sits in the taxpayer block as a mailing city, so it must not decide jurisdiction [MR-02].

Data quality is weak in places. Assmnt_Year is dominated by "2012" (16,944 of 23,121). It has malformed values such as "201" and "227", and 83 nulls. It is not a current-assessment marker. Last-edit dates run from 2016-04-18 to 2026-10-27 [MR-27]. SQFT is not a roof measure, and the Equalization copy types it differently [MR-27].

## Minnehaha County building permit tables (access intermittent)

The schema was observed at 03:14 UTC. Table 1, "All Property Building Permits", has 50 fields. Table 2, "Bldg Inspection Dates", holds PermitNo with Footing, Framing and Final dates. The two tables have a one-to-one relationship, PrmtNo to PermitNo [MR-08]. Each table holds 21,962 rows. Permit dates run from 1973-05-23 to 2026-10-28 [MR-11]. The re-check at 04:00 UTC returned a firewall block to a single request [MR-08 verdict]. Footing, Framing and Final dates are the county's completion-type evidence. There is no finalize flag [MR-08].

Both join keys are fully populated. No key is null or zero in the 21,962 rows [MR-09]. No record-level match was run, so the crosswalk is untested.

### Key crosswalk

| Layer | Field | Type | Alias |
|---|---|---|---|
| Planning/AllBuildingPermits, table 1 | mrrdid | Integer | Parcel ID [MR-09] |
| Planning/AllBuildingPermits, layer 0 | MRRDID | String | not given [MR-09] |
| Parcels, layer 0 (County Parcels) | MRRDID | String(26) | Parcel ID [MR-02] |
| Planning/AllBuildingPermits, table 1 | mrmpid | String(255) | Map ID [MR-09] |
| Parcels, layer 0 (County Parcels) | TAG | String(15) | Map ID [MR-02] |
| Parcels, layer 0 (County Parcels) | MAP_ID | String(30) | Map ID 2 [MR-02] |
| Equalization/ParcelFreeze_110625, layer 1 (SFParcels_103125) | TAG | String(20) | not given [MR-05] |
| Equalization/ParcelFreeze_110625, layer 1 (SFParcels_103125) | COUNTYID | String(50) | not given [MR-05] |
| gis.siouxfalls.gov Data/Property, layer 1 (City Parcels) | COUNTYID | String(50) | not given [MR-07] |

The permit key is an integer and the parcel key is a string, so a cast is needed. The research did not validate whether mrmpid equals TAG or MAP_ID.

Roof-related rows exist in the county table. A count found 209 rows with "ROOF" in imprTyp, strct_type or bldType. The strings were not read [MR-13]. This sits against the plan's shingle exemption, which remains unverified [MR-24].

The county table is not purely unincorporated. twnshp_name includes SIOUX FALLS CITY (219 rows) and seven other city labels [MR-12]. The meaning of those labels is undocumented. A Sioux Falls label is not proof of City permit history [MR-12]. This finding is unresolved and was not re-verified. No retrieved source decodes the imprTyp codes [MR-11].

A separate operational service, Planning/BuildingPermits, is an editor for field inspectors. It holds 926 open-permit points [MR-14]. Its service description says inspectors can attach photos. Its saved layer metadata says hasAttachments is false [MR-14, MR-10 verdict]. The conflict is unresolved. Either way, attachments are out of bounds for MERK [MR-14].

## Sioux Falls parcels on the county server, and the Lincoln County gap

The county Parcels layer does not cover Sioux Falls. A count-only envelope over downtown Sioux Falls returned 0 in all four county parcel layers. A rural envelope returned 475 [MR-04]. The OpenData CITY codes cover 10 of the county's 11 municipalities and none for Sioux Falls. The code-to-city mapping is the research's inference [MR-04].

The Minnehaha-hosted Sioux Falls layer is SFParcels_103125, in Equalization/ParcelFreeze_110625. It has 53,152 polygons and the copyright "City of Sioux Falls". Its last edit is dated 2025-11-04 [MR-05]. Every polygon is coded to Minnehaha County, and none falls in the Lincoln-side envelopes tested [MR-06]. "Frozen at 10/31/25" is inferred from the layer name [MR-05 verdict].

The Lincoln County part of Sioux Falls appears only in the City's layer. gis.siouxfalls.gov Data/Property, layer 1, holds 67,163 parcels: 53,720 MINNEHAHA, 13,442 LINCOLN and one null [MR-07]. The 04:00 UTC re-check confirmed these counts. Among the sources reachable in this research, this is the only one that spans both counties. Lincoln County's own GIS was behind a Cloudflare challenge and was not surveyed [MR-16, MR-07 verdict].

data.gov lists the City dataset under CC BY 4.0, last updated 2026-07-29. The service carries a reference-only disclaimer [MR-07]. Attribution applies, and owner-name fields must be excluded. The plan's note of a conflicting City resale notice was not checked [MR-07].

The county's municipality layer records Sioux Falls as spanning both counties, effective 2026-10-08 [MR-15]. The county Equalization page says the office assesses "over 73,500 parcels," confirmed on a 04:02 UTC read. The GIS sum of 75,976 is consistent with it [MR-28]. A 77,900 figure has no cited source and stays unverified.

## Beacon and the county website (blocked)

Minnehaha's Beacon portal (AppID 1180) returned HTTP 403 to a single request at 03:15 UTC. The agreement gate could not be observed [MR-25]. Lincoln's property portal redirects to Beacon and returns a Cloudflare challenge [MR-17].

Schneider's Software Terms (HTTP 200 at 03:17 UTC, no stated date) prohibit "robots, screen scraping or other data mining tools". They describe site content as provided "by agreement of local government jurisdictions". They do not address bulk download or redistribution, and they do not mention county terms [MR-25]. Per the research, Carson's November 1 limited viewing does not cover integration [MR-25].

Decision for Carson: whether to ask the publishers for written reuse terms (see gaps G4 and G5). The agent may not make that request [MR-25].

The county website, www.minnehahacounty.gov, returned HTTP 403 for every page requested at 03:14 UTC. Those pages were the Beacon page, the terms page, the residential bulletin, the 2026 activity report and the fee schedule [MR-22]. The 2007-dated reuse-restriction page that the plan cites could not be verified. This finding is unresolved and the terms page was not re-checked [MR-26].

A later re-check at 04:00 to 04:02 UTC returned HTTP 200 for the 2026 activity report and the fee schedule, both on the original list. The Equalization office page also returned 200 [MR-11, MR-23, MR-28]. The residential bulletin URL now returns 404 [MR-24]. Access to the county site is mixed and changing.

Recommendation: re-run the county URLs later with the same plain request. If they clear, quote the bulletin and fee wording verbatim.

## County bulletin, 2026 activity aggregate and fee schedule (partial)

The GIS table for January to September 2026 has 485 rows and $35,356,743 in permit value. It includes 18 zoning-only rows valued at $0, and one voided row valued at $320,017 [MR-11].

The county's 2026 activity report, read directly at 04:00 UTC, gives 466 permits and $35,356,476.00 for the unincorporated area. It lists New Residential at 30 permits ($10,532,727), Residential additions, remodels, accessory and replacements at 348 ($14,269,233), Commercial and Industrial at 48 ($4,150,450), and Agricultural at 40 ($6,404,066) [MR-11 verdict].

The plan's reconciliation does not hold as first stated. Dropping the 18 zoning-only rows and the voided row gives the report's count of 466. Keeping the voided row gives the $267 value gap. Both cannot hold on one basis. Dropping the voided row gives $35,036,726 [MR-11 verdict]. The county's basis is undocumented. The two sources are approximately consistent. Status: partial.

The fee schedule is effective January 1, 2026. It lists finished habitable space at $103.19 per square foot, finished basements at $63.95, attached garages at $36.06, and detached garages, accessory structures and decks at $30.75 [MR-23 verdict]. A direct read at 04:02 UTC matched every figure. Status stays partial. These are valuation inputs for unincorporated county permits, not a roof quote basis [MR-23].

Planning Information Bulletin #101 is indexed as "last updated September 2022". Its search snippet lists "New shingles" with siding, flooring, window awnings and accessory structures under 120 square feet [MR-24]. The snippet does not show whether that list is exempt or requires a permit. The original PDF now returns 404. The plan's claim that new shingles are permit-exempt in unincorporated Minnehaha County stays a prior report, unverified [MR-24]. Any such exemption would apply only outside city limits [MR-20].

## Lincoln County sources

Lincoln's ArcGIS REST server and its property portal both returned Cloudflare challenges (HTTP 403) [MR-16, MR-17]. No parcel layer or field type could be observed. Neither finding was re-verified.

The public property maps, Parcel Browser and Property Sales, carry reference-only disclaimers and no acceptance gate. Their data is "in a continual state of update and correction." The Parcel Browser's config file returns 404, so its data sources are unknown [MR-18]. The county copyright page reads "All rights reserved" and gives no reuse license [MR-18].

Lincoln's permit information covers the unincorporated area only. Planning and Zoning says "the nine municipalities in the county are responsible for their own planning and zoning" [MR-19]. The permit page says a permit is required before new structures or alterations, and lists no exemptions [MR-19]. The fee schedule is effective June 1, 2021, with finished habitable space at $80.00 per square foot [MR-19].

The "2025 - 2026 Approved Permits" file is a 28-page list. Its header is: Approved, Permit #, Permit Type, Permit Workclass, Project Description, Property Owner, Property Address, Contractor, Contractor Address, Project Cost, Parcel ID #. It names owners and contractors. The file was not kept, and no rows were read [MR-19]. There is no online permit search. The research judges the list unusable for automated enrichment [MR-19].

Recommendation: check the ArcGIS Online item behind the Parcel Browser, and stop if it resolves to Lincoln's own server [research next checks].

## Who issues permits inside city limits

City Building Services "enforces City code and ordinances, issues permits and licenses" [MR-20]. The City's permit FAQ lists "Re-shingle and re-side" among projects that need a permit [MR-20, MR-21]. The City's current residential code amendment lists a $75 fee for residential reshingles [MR-20 verdict].

The City's joint-jurisdiction page routes land-use permits outside corporate limits to the county planning offices [MR-20]. Lincoln's planning office says municipalities handle their own zoning [MR-19]. Together these point to the City as the permit authority inside city limits, for both counties' portions. No official sentence says so in those words. The City code site returned 403 [MR-20]. Status: partial.

A 2014 trade-press article reported a council proposal to drop re-shingle permits after applications passed 6,000, against about 2,100 in a normal year. It gives no outcome, and the FAQ still requires the permit [MR-21].

The City's permit lookup at epldata.siouxfalls.gov has no acceptance gate. It searches permits by house number, street, month and year, for 2021 to 2026. Its results include a Contractor column [MR-29]. Its terms were not evaluated [MR-29]. For Sioux Falls addresses, this lookup, not the county tables, is where re-shingle permits would appear [MR-29].

## Fields that must never be collected

No individual permit or owner record was read or stored (research summary). The county permit table carries owner, applicant, phone, contractor and free-text note fields: owner, appName, appAddress, appCity, appZip, appPhone, genContract, sptcContract, plmbContract, issuedBy, recptNo, payMth and notes, which runs to 4,200 characters [MR-10]. None may be queried or stored.

Other personal fields sit in other sources. The Parcels layer carries owner names MRTNM1 and MRTNM2 and mailing fields MRTADR, MRTSTATE and MRTZPC [MR-02]. The Equalization and City parcel layers carry OWNNAME1 and OWNNAME2 [MR-05, MR-07]. The Lincoln approved-permit list carries owner and contractor columns [MR-19]. The City lookup has a Contractor column [MR-29]. The open-permit editor may hold inspector attachments [MR-14].

The research names these county permit fields as non-personal [MR-10]:

| Field | Field | Field | Field |
|---|---|---|---|
| PrmtNo | mrmpid | mrrdid | zoning |
| imprTyp | strct_type | prmtDate | value |
| fee | totsqft | finish | finBas |
| unFin | attGar | deGar | found |
| bldType | strctCode | use | occClss |
| ConstReq | lu_code | fldPln | voidRec |
| twnshp_name | twnshpPrmts | recNo | (27 fields) |

Nine fields sit in neither list: address, legalDesc, addition, cuprmt, varprmt, sewer, ElgID, spectPrmtNo and cndtLimit. Each needs classifying before any allowlist is adopted [MR-10 verdict].

Recommendation: any county query should use an explicit outFields allowlist. The table should never be mirrored whole [MR-10].

## Questions only Carson can answer

1. Which pilot properties sit in the Lincoln County part of Sioux Falls? The research places the county line near 57th Street, unconfirmed. Only the City's CC BY layer covers those parcels [MR-07].
2. Decision for Carson: keep the county AllBuildingPermits tables in scope, or use them as context only? They cover unincorporated work, carry personal fields and hold history back to 1973 [MR-10, MR-11].
3. Can you supply the exact Beacon agreement text you accepted on November 1? It could not be re-observed, and it sets what limited viewing permits [MR-25].
4. Would you, not the agent, ask Minnehaha and Lincoln County GIS in writing for reuse terms for their services and Beacon data? Without that, county data stays viewing-only [MR-01, MR-18, MR-25]. See gap G4.
5. Do your company's job records store the county Map ID (TAG) or Parcel ID (MRRDID) for past Minnehaha jobs? With your consent, the key crosswalk could be tested on your own properties instead of third-party rows [MR-09].
6. Decision for Carson: is the City permit lookup plus the City's CC BY parcel layer acceptable as the pilot's only parcel and permit source while county rights are pending? County aggregates would serve as market context only [MR-07, MR-29].

## Decisions this informs

- Decision 4, what we are allowed to do with data: every county and City source. Access is not rights [MR-01, MR-18, MR-25]. The Decision 4 note cites gap G4 for these rows.
- Decision 9, what establishes roof age and history: county permit tables, the City lookup and the ROOF rows [MR-08, MR-13, MR-20].
- Decision 17, what makes installation ready: the City permit requirement for re-shingles [MR-20, MR-21].
- Decision 18, which inspection and closeout records are mandatory: Footing, Framing and Final dates, and the open-permit editor [MR-08, MR-14].
- Decision 19, how leads become projects: personal-field exclusions [MR-02, MR-10].
- Decision 21, what belongs in each screen: the join keys for any parcel-permit crosswalk [MR-09].
- Decision 24, what proves readiness and affordability: county counts and fee figures as context [MR-03, MR-11, MR-23].
- Gap G5, Beacon limited-viewing policy, and gap G8, pilot jurisdiction scope. These two are matched by title, not by a finding id.

## Evidence ledger

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| MR-01 | Minnehaha ArcGIS REST directory readable with no gate; copyright text only | observed once; access intermittent | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services?f=json | 2026-11-02T03:14:45Z | Refuted (medium). Re-check at 03:58 to 04:01Z returned WAF 403 on four URLs. Status lowered. |
| MR-02 | Parcels layer 0 field types; no municipality field | verified (03:14Z) | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0?f=json | 2026-11-02T03:14:45Z | Not refuted (low). Live re-fetch blocked. |
| MR-03 | County parcel counts: 23,121; 22,824 in MCParcels_110625 | verified | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0/query?where=1%3D1&returnCountOnly=true&f=json | 2026-11-02T03:14:46Z | Not refuted (low). Saved counts match. Re-run blocked. |
| MR-04 | County parcel layers exclude Sioux Falls: 0 downtown, 475 rural | verified | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0/query | 2026-11-02T03:18:13Z | Not refuted (low). Saved results match. Re-run blocked. |
| MR-05 | SFParcels_103125: 53,152 polygons, City copyright, Minnehaha side | verified | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services/Equalization/ParcelFreeze_110625/MapServer/1?f=json | 2026-11-02T03:22:27Z | Not refuted (low). "Frozen 10/31/25" inferred from layer name. |
| MR-06 | No Minnehaha-hosted layer covers Lincoln-side Sioux Falls | verified | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Equalization/ParcelFreeze_110625/MapServer/1/query | 2026-11-02T03:23:46Z | Not refuted (low). Saved values match. |
| MR-07 | City layer holds Lincoln-side parcels: 67,163 total, 13,442 LINCOLN | verified; wording narrowed | observed_aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1/query | 2026-11-02T03:27:06Z | Refuted (high). Counts confirmed at 04:00 to 04:01Z. "Covered only by" narrowed to "among sources reachable". |
| MR-08 | Permit tables 1 and 2: schema and 1:1 relationship | verified at 03:14Z; access intermittent | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1?f=json | 2026-11-02T03:14:46Z | Refuted (high) on reachability. Schema confirmed in saved files. Re-check at 04:00Z returned WAF 403. |
| MR-09 | Join-key types differ; no null keys | verified (schema); record match not run | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1/query | 2026-11-02T03:21:11Z | Not refuted (low). Re-run blocked. |
| MR-10 | County permit table personal fields must be excluded | verified | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1?f=json | 2026-11-02T03:14:46Z | Not refuted (low). Field lists not exhaustive. Attachment note corrected (hasAttachments false). |
| MR-11 | Jan to Sep 2026: 485 rows, $35,356,743; reconciles to 466 and $267 | partial | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1/query | 2026-11-02T03:18:00Z | Refuted (high). Report read 200 at 04:00:58Z: 466 and $35,356,476. Reconciliation withdrawn as stated. |
| MR-12 | twnshp_name includes SIOUX FALLS CITY (219) and other city labels | unresolved | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1/query | 2026-11-02T03:25:14Z | Not re-verified. |
| MR-13 | 209 rows mention ROOF in type fields | verified | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/AllBuildingPermits/MapServer/1/query | 2026-11-02T03:21:10Z | Not refuted (low). Saved count matches. |
| MR-14 | Open-permit editor service, 926 points; photo attachments per description | verified (03:18Z capture) | observed_schema | https://gis.minnehahacounty.gov/minnemap/rest/services/Planning/BuildingPermits/MapServer?f=json | 2026-11-02T03:18:09Z | Not refuted (low). Conflicts with hasAttachments false; unresolved. |
| MR-15 | Municipalities layer: Sioux Falls spans both counties; effective 2026-10-08 | verified (03:19Z capture) | observed_individual_record | https://gis.minnehahacounty.gov/minnemap/rest/services/OpenData/Municipalities/MapServer/0/query | 2026-11-02T03:19:33Z | Not refuted (low). Re-check blocked. |
| MR-16 | Lincoln ArcGIS REST behind Cloudflare challenge | blocked | blocked | https://gis.lincolncountysd.gov/arcgis/rest/services?f=json | 2026-11-02T03:15:59Z | Not re-verified. |
| MR-17 | Lincoln property portal routes to Beacon; Cloudflare challenge | blocked | blocked | https://pip.lincolncountysd.gov/ | 2026-11-02T03:21:11Z | Not re-verified. |
| MR-18 | Lincoln public maps: disclaimers, no acceptance gate, rights reserved | verified | official_documentation | https://www.lincolncountysd.gov/161/Interactive-Property-Maps | 2026-11-02T03:19:40Z | Not refuted (high). Re-fetched. |
| MR-19 | Lincoln permits: unincorporated only; approved-permit columns | verified; column list corrected | official_documentation | https://www.lincolncountysd.gov/186/Planning-Zoning | 2026-11-02T03:21:30Z | Refuted (medium). Column list replaced with observed header. Status unchanged. |
| MR-20 | Inside city limits the City issues permits regardless of county | partial | official_documentation | https://www.siouxfalls.gov/business-permits/development-projects/building-services | 2026-11-02T03:25:30Z | Not refuted (high). Optional strengthening noted, not applied. |
| MR-21 | 2014 proposal to drop re-shingle permits; FAQ still requires permit | verified | official_documentation | https://www.probuilder.com/spike-roofing-demand-prompts-sioux-falls-sd-consider-dropping-building-permits | 2026-11-02T03:20:10Z | Not refuted (high). Outcome of 2014 proposal not stated. |
| MR-22 | minnehahacounty.gov returned 403 to five requested URLs | blocked | blocked | https://www.minnehahacounty.gov/termsConditions/termsConditions.php | 2026-11-02T03:14:48Z | Not re-verified. Later read returned 200 for three pages (see MR-11, MR-23, MR-28). |
| MR-23 | Fee schedule: $103.19 per sq ft, effective January 1, 2026 | partial | inference (snippet) | https://www.minnehahacounty.gov/dept/pl/buildingInfo/buildingpermitfees.pdf | 2026-11-02T03:14:48Z | Not refuted (high). Direct read at 04:02Z matched all figures. Status kept partial; upgrade optional. |
| MR-24 | Bulletin #101 snippet lists "New shingles"; heading not seen | partial | inference (snippet) | https://www.minnehahacounty.gov/dept/pl/appForms/Forms/ResidentialBuildingPermitInfo.pdf | 2026-11-02T03:14:47Z | Not refuted (low). Original PDF now 404. Alternate host not fetched. |
| MR-25 | Beacon 403; Schneider terms bar automated extraction | blocked (Beacon); terms text verified | official_documentation | https://beacon.schneidercorp.com/Application.aspx?AppID=1180&LayerID=35026&PageTypeID=2&PageID=13236 ; https://www.schneidergis.com/legal-information/software-terms | 2026-11-02T03:15:05Z | Not re-verified. |
| MR-26 | 2007-dated county reuse-restriction page | unresolved | inference | https://www.minnehahacounty.gov/termsConditions/termsConditions.php | 2026-11-02T03:14:48Z | Not re-verified. |
| MR-27 | Assmnt_Year quality; last-edit range; SQFT type mismatch | verified | observed_aggregate | https://gis.minnehahacounty.gov/minnemap/rest/services/Parcels/MapServer/0/query | 2026-11-02T03:18:15Z | Not refuted (low). Saved stats match. |
| MR-28 | Equalization "over 73,500 parcels"; 22,824 + 53,152 | partial | inference (snippet) | https://www.minnehahacounty.gov/dept/eq/eq.php | 2026-11-02T03:21:35Z | Not refuted (medium). Page read 200 at 04:02Z confirms 73,500. 77,900 figure unverified. Status kept partial. |
| MR-29 | City epldata lookup: no gate; five-year data; Contractor column | verified | official_documentation | https://epldata.siouxfalls.gov/Permits.aspx | 2026-11-02T03:26:40Z | Not refuted (high). Re-fetched. |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
