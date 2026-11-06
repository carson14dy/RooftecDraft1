# Weather and storm-history sources

## What this means for the plan

The NWS API covers live forecasts, current alerts and recent observations. It keeps only seven days of observations and alerts, so it cannot supply five-year history [MR-03]. Storm history comes from IEM archives, NCEI Storm Events, and radar estimates from the NCEI Event Footprint Catalog (EFC) and NOAA's MRMS archive. The 2026 Storm Events file runs through July 2026 and no later, which matches the plan [MR-12]. The plan's word "finalized" overstates this. The sources describe the file as updated monthly, with corrections to prior years, so "published" is the accurate word [MR-11]. A warning, report or radar footprint over a parcel shows weather exposure, not property damage. The window below is a recommendation for Carson to decide.

## NWS API (live only)

The API needs no account, but every request must carry a User-Agent header. It is free open data. Its rate limit "is not public information, but allows a generous amount for typical use" [MR-01].

Recommendation: use the API for a live conditions screen only. Retry after errors, cache within the documented lifetimes, and never store its results as storm history [MR-01, MR-05].

The API is not an archive. Observations are kept for seven days, and the alerts endpoint covers the past seven days. For an official CAP alert archive, the documentation points to NCEI [MR-03].

For Sioux Falls, a point lookup resolves to forecast office FSD, grid FSD 98,64, county zone SDC099, forecast zone SDZ062, radar station KFSD and time zone America/Chicago [MR-04]. These values can change, so the lookup should be repeated [MR-04]. The point had zero active alerts at the check time. That is a live observation, not a risk assessment [MR-05].

Radar endpoints return station status, not imagery. The OpenAPI spec (version 3.12.2) lists 69 paths. Use the spec's path forms, such as /points/{latitude},{longitude} [MR-02].

The NWS disclaimer permits use "without charge for any lawful purpose" but bars implied endorsement. The NWS name and logo are trademark-protected [MR-01]. Recommendation: the UI must not imply NWS endorsement.

## IEM archives (warnings, local storm reports, MRMS)

IEM (Iowa Environmental Mesonet) states that its materials are public domain and usable "for any lawful purpose," with attribution appreciated [MR-06]. The API page permits commercial use and says the services are "provided as-is and without warranty." It states no service level, rate limit or uptime figure. Its CGI services are "heavily trafficked" and "not as scalable" [MR-06]. Access and rights are clear. Production reliance is a separate question.

Recommendation: treat IEM as a research and backfill source, or mirror its archives into MERK's own store with attribution. Do not call IEM live on each user action [MR-06].

Warnings: The VTEC archive holds county-based Tornado and Severe Thunderstorm warnings from 1986, storm-based polygons from 2002, and all VTEC products from 12 November 2005. Unfiltered requests are capped at one year [MR-07]. A bounded test for forecast office FSD on 2025-06-15 returned 15 rows describing five Severe Thunderstorm Warning events [MR-08]. A hail or wind tag on a warning row describes what the warning named. It is not an observed size. Recommendation: drop the forecaster signature field at ingest, and map columns from the CSV headers, not the shapefile names [MR-07, MR-08].

Reports: IEM says its local storm report archive is "certainly not complete or official" [MR-09]. A bounded FSD test for 2025-06-15 returned five reports: two hail, two wind gust and one other type [MR-09]. Report coordinates have 0.01 degree precision, so they show a neighborhood, not a roof [MR-10]. Recommendation: strip the free-text REMARK and SOURCE fields at ingest [MR-09].

The by-point endpoints, /nws/lsrs_by_point and /vtec/events_status, appear in the API spec, but no live call was made [MR-10]. All bounded tests used office and time filters [MR-08, MR-09].

MRMS mirror: IEM's mrms.agron.iastate.edu says its hourly service is likely to be discontinued. A 6 August 2026 notice cut retention to a rolling 30-day cache, and a 16 September 2026 notice says archive changes are being implemented [MR-21]. The 2025-06-15 path returns 404, although the mtarchive tree still lists MESH directories for 2021-11-02 and 2025-06-15 [MR-21]. Recommendation: do not use IEM's MRMS mirror as a historical MESH source.

## NCEI Storm Events Database (finalized history)

Here "finalized" means published by NCEI and still open to revision. NCEI updates the current-year file monthly, and a changed file date signals new data. Prior years can be corrected [MR-11]. The 2025 file was rewritten on 2026-08-19 [MR-11]. NWS office pages call local Storm Data preliminary and uncertified, and say it becomes available about 60 days after the month ends [MR-15]. NCEI's own licence and lag text were not readable [MR-15].

Coverage: the 2026 bulk file, created 2026-10-26, has 50,488 events. Begin months run from January through July 2026, with none after [MR-12]. The plan's "through July 2026" is correct as of 2026-11-02. The observed lag is about three months [MR-12, MR-15]. Recommendation: quote that lag as observed, not as a fixed figure.

From April to July 2026, Minnehaha and Lincoln counties had 27 hail, 32 thunderstorm wind and 4 tornado events [MR-13]. These are compiled Storm Data reports. Each has a begin point, not a swath [MR-13].

Hail is in inches to the hundredth. Wind is in knots, with a measured or estimated flag. Begin times are usually local standard time, with a timezone column [MR-14]. Recommendation: do not ingest event narratives or the fatalities file [MR-14].

## NCEI Event Footprint Catalog (radar-estimated hail footprints)

These hail footprints are radar estimates derived from MRMS at about 1 km. They are not observed hail. Recommendation: label them "radar-estimated hail footprint (NOAA EFC/MRMS)," never "confirmed hail" [MR-16].

The product page lists hail from 0.5 inch up. Observed day files use seven size classes: 0.5-0.99, 1.0-1.49, 1.5-1.99, 2.0-2.49, 2.5-2.99, 3.0-3.99 and 4.0-10.0 inches. The README lists eight bins, which the data do not match. Key ingest on hail_min and hail_max [MR-16]. Tornado footprints from DAT and SED are yearly files from 2010. Wind footprints are not provided [MR-16, MR-17].

Hail files are keyed by UTC calendar date, not by convective day. The 2025-06-15 file held 5,905 polygons, and 3,338 of them had convective day 2025-06-14 [MR-19]. Filter on one definition and keep the other as an attribute [MR-19, MR-24].

Hail day files exist for every day of 2025 and for 2021 except 2021-11-20 [MR-18]. File presence is not local validity. All 2025 files were rewritten on 2026-09-14, and the catalog keeps no archive of prior updates [MR-16, MR-18]. Each day's file appears about 06:05 UTC the next day. The 2026-11-01 file was not present at 03:44Z on 2026-11-02 [MR-17].

On 2025-06-15, 36 polygons touched an approximate Minnehaha and Lincoln box. The SPC report file for 250615 lists eight South Dakota hail reports. Those two day definitions overlap only from 12Z to 24Z on 15 June [MR-19]. One date does not establish five-year accuracy. A footprint over a roof shows estimated hail at that place, not roof damage.

Access: anonymous HTTPS works. The bucket's DOWNLOAD.md assumes a Google account, which this work did not use [MR-17]. Rights: the product is "provided for informational and research purposes only," and no licence or citation text was found. The Data Information Sheet returns 404 [MR-16]. Usage rights are unresolved. Recommendation: keep footprints out of contractor-facing and customer-facing screens until the usage statement is resolved.

## NOAA MRMS archive on AWS

This is raw radar-derived MESH data, a radar estimate. The public bucket lists anonymously over HTTPS [MR-20]. The daily maximum product, MESH_Max_1440min, has date prefixes from 2020-10-14, before the window start of 2021-11-02 [MR-20]. On 2025-06-15 the files came at 30-minute steps [MR-20].

Object existence is not grid validity. No grid value was decoded at Sioux Falls, so coverage here means only that files exist for the dates checked [MR-20].

Rights: the AWS registry licence field reads "NOAA data disseminated through NODD are open to the public and can be used as desired." The University of Oklahoma's commercial licensing note covers the MRMS software, not the data [MR-20]. The verification batch retrieved this text between 03:38Z and 03:46Z on 2026-11-02. The ledger status stays partial. Recommendation: capture the registry text in MERK's own source record before production use.

## NWS cloud GIS and SPC reports

NWS cloud GIS: The radar ImageServer has a four-hour moving window, updated every five minutes. The warnings FeatureServer has CurrentWarnings and WatchesWarnings layers with hasArchivedData set to false [MR-22]. These services are real-time only, as far as the two inspected show. The catalog page gives no cost, rate-limit or terms statement [MR-22]. Recommendation: use them for a live map layer only.

SPC reports (preliminary): Daily CSVs go back to 1 June 1999. Each report day runs from 1200 UTC to 1159 UTC the next day. Hail is in hundredths of an inch and wind in mph. Every report is considered preliminary [MR-23]. Recommendation: use SPC daily files for same-day preliminary reports, and keep the report day separate from local dates.

SPC severe weather database: quality-controlled annual files cover 1950 to 2025, with 2025 files updated 23 April 2026 [MR-23]. The format description PDF is image only, so field definitions were not read. Do not rely on these files until they are.

## Five-year window: recommendation and the window used this session

### Recommendation

Recommendation: define the window as the five years ending the day before the investigation date, in America/Chicago local dates. For a run on 2026-11-02, that is 2021-11-02 through 2026-11-01 inclusive [MR-24]. Compute the UTC bounds at run time with a time-zone library. For this run they are [2021-11-02T05:00Z, 2026-11-02T06:00Z). The start is on daylight time, and the end falls after America/Chicago returned to standard time on 2026-11-01. A fixed offset gives the wrong end [MR-24, corrected by verification].

Recommendation: store each event time in UTC with its source timestamp, and derive the local date for window membership. Keep convective_day as a separate attribute for SPC, EFC and IEM products. Never mix the two day definitions in one filter [MR-19, MR-24].

Recommendation: use three labels.
- Published (NCEI Storm Events): window start through the last month in the current NCEI yearly file, today 2026-07-31. Re-read the file date each run [MR-11, MR-12].
- Preliminary (not yet in NCEI): the day after the last published day through the day before the investigation date. Today that is 2026-08-01 through 2026-11-01. Sources are SPC preliminary reports, IEM LSR and VTEC, and EFC and MRMS radar estimates [MR-24].
- Pending: the latest day or days not yet written by EFC or NCEI. A day can be both Preliminary and Pending [MR-17].

Add a footnote: even published months can be revised, and the EFC regenerates its whole archive without versioning [MR-11, MR-18].

Decision for Carson: accept or change this convention (question 1 below). Research does not make this decision.

### Window used this session

For the Section 3 coverage work, this session used America/Chicago local dates from 2021-11-02 through 2026-11-01 inclusive. Months after July 2026 are labeled preliminary. This is the window actually used, not a recommendation.

## Rights and terms by source

Access means a source could be read in this session. Rights are the published terms for production use. Coverage means the data exists and is valid for a place and date. The table keeps these apart.

| Source | License or terms as published | Commercial use | SLA or rate limit statement | Status |
|---|---|---|---|---|
| NWS API, api.weather.gov [MR-01] | Open data, "free to use for any purpose"; NWS disclaimer: public domain, no implied endorsement, NWS name and logo protected | Permitted under "any purpose" | Rate limit "not public information, but allows a generous amount for typical use"; User-Agent required; no SLA statement found | Access verified; rights verified as documented; live data only |
| IEM archives and APIs [MR-06] | Public domain, "for any lawful purpose"; attribution appreciated; "as-is and without warranty" | Permitted, "including commercial" | Rate limits and uptime not documented; CGI services "not as scalable" | Access verified; rights verified for quoted terms; rate limit and uptime not documented |
| NCEI Storm Events bulk files [MR-11, MR-15] | Licence text not readable; README: monthly update, corrections to prior years | Not confirmed | No readable lag or SLA statement; NWS office page cites about 60 days | Access verified; rights unresolved; 2026 file verified through July 2026 [MR-12] |
| NCEI Event Footprint Catalog [MR-16, MR-17] | "Informational and research purposes only"; README: "intended for public use"; no licence text found | Not stated | No SLA or rate-limit statement; updated every 24 hours; no archive kept | Access verified (anonymous); rights unresolved; Data Information Sheet blocked (404) |
| NOAA MRMS on AWS [MR-20] | Registry: "NOAA data disseminated through NODD are open to the public and can be used as desired"; MRMS software licensing is separate | Registry wording "can be used as desired" | No SLA or rate-limit statement found | Access verified; rights partial; grid values not decoded |
| IEM MRMS mirror [MR-21] | IEM public domain [MR-06]; notices of likely discontinuation and a rolling 30-day cache | Permitted under IEM terms | No retention assurance | Not a historical MESH source; 2025-06-15 path returns 404 |
| NWS cloud GIS [MR-22] | NOAA/NWS copyright text; no cost, rate-limit or terms text on the catalog page | Not stated | No rate-limit statement; updated every 5 minutes | Access verified for two services; real-time only; no archive |
| SPC storm reports [MR-23] | NWS disclaimer; "All Reports Are Considered Preliminary" | Not stated | No rate-limit or SLA statement found | Access verified; reports preliminary |
| SPC severe weather database [MR-23] | Not readable: format description is image only | Not stated | Not stated | Blocked; field definitions not read |

## Questions only Carson can answer

1. Do you accept the window convention above (America/Chicago local dates; start five years before the investigation date; end the day before it), or do you prefer UTC dates or a month-aligned window?
2. Should the UI label the period after the last NCEI-published month (now 2026-08-01 onward) as Preliminary? Are you comfortable that it covers about three months of the hail season?
3. Which hail-size thresholds matter? EFC bins start at 0.5 inch, NCEI records hail to the hundredth of an inch, and SPC keeps 0.75 inch legacy reports [MR-14, MR-16, MR-23]. The research assumed none.
4. Is radar-estimated hail (MRMS and EFC) acceptable in contractor-facing screens if it is labeled as radar-estimated and kept apart from observed reports? NOAA's wording is "informational and research purposes only," and no licence text was found [MR-16].
5. Will you depend on IEM for warning and report history in production? IEM permits commercial use but gives no service level and calls its CGI services "not as scalable." Or should MERK mirror the archives with attribution? [MR-06]
6. Is the pilot scope Minnehaha and Lincoln counties only, or the full Sioux Falls forecast area? The one-day tests returned Iowa and South Dakota counties [MR-08, MR-09].
7. For bulk EFC retrieval, is anonymous HTTPS acceptable, or would you later authorize an authenticated Google Cloud path? The investigation did not use one [MR-17].

## Decisions this informs

- Decision 4, "What are we allowed to do with data?" Source rights for IEM, NCEI, EFC and NOAA MRMS [MR-01, MR-06, MR-16, MR-20].
- Decision 9, "What establishes roof age and history?" Weather sources show exposure. They do not establish roof age or damage [MR-03, MR-13, MR-19].
- Decision 21, "What belongs in each screen?" Live alerts and storm history need separate screens and labels [MR-02, MR-05, MR-24].
- Decision 24, "What proves readiness and affordability?" Coverage, lag and terms gaps limit production use of some feeds [MR-06, MR-12, MR-17, MR-18].

## Evidence ledger

b1 and b2 are the two skeptic verification batches. "Not refuted" means the verifier re-checked the claim and did not refute it. Any wording correction is noted.

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| MR-01 | Free open data; User-Agent required; rate limit not public | verified | official_documentation | https://www.weather.gov/documentation/services-web-api; https://www.weather.gov/disclaimer | 2026-11-02T02:53Z; 02:55:32Z | Not refuted (b1 confirmed) |
| MR-02 | OpenAPI 3.12.2, 69 paths; radar endpoints return status, not imagery | verified | observed_schema | https://api.weather.gov/openapi.json | 2026-11-02T02:55:32Z | Not refuted (b1); path forms corrected |
| MR-03 | Not an archive: 7 days of observations; alerts cover past 7 days | verified | official_documentation | https://www.weather.gov/documentation/services-web-api | 2026-11-02T02:53Z | Not refuted (b1) |
| MR-04 | Sioux Falls point resolves to FSD, 98,64, SDC099, SDZ062, KFSD, America/Chicago | verified | observed_individual_record | https://api.weather.gov/points/43.5446,-96.7311 | 2026-11-02T02:53:01Z | Not refuted (b1 re-requested) |
| MR-05 | Active-alert point query: HTTP 200, zero alerts, max-age 5 | verified | observed_aggregate | https://api.weather.gov/alerts/active?point=43.5446,-96.7311 | 2026-11-02T02:53:01Z | Not refuted (b1 reproduced the response at 03:35Z; original time not re-checked) |
| MR-06 | IEM public domain; commercial use permitted; as-is; no rate limit or uptime stated | verified, narrowed | official_documentation | https://mesonet.agron.iastate.edu/disclaimer.php; https://mesonet.agron.iastate.edu/api/ | 2026-11-02T02:53Z; 03:00Z | Refuted (b1): page is silent on rate limits and uptime; it does not say none exist |
| MR-07 | VTEC archive: county from 1986, polygons from 2002, all VTEC from 2005-11-12; one-year cap | verified | official_documentation | https://mesonet.agron.iastate.edu/request/gis/watchwarn.phtml; https://mesonet.agron.iastate.edu/info/datasets/vtec.html | 2026-11-02T02:55Z; 02:57Z | Not refuted (b1); daily zip covers current year only; 1986 and 2002 rows include other phenomena |
| MR-08 | Bounded VTEC test, FSD 2025-06-15: 15 rows, 5 SVR events | verified | observed_aggregate | https://mesonet.agron.iastate.edu/cgi-bin/request/gis/watchwarn.py?accept=csv&sts=2025-06-15T00:00Z&ets=2025-06-16T00:00Z&wfo[]=FSD&limitps=1&phenomena=SV,TO&significance=W,W | 2026-11-02T03:00:04Z | Not refuted (b1 reproduced counts) |
| MR-09 | LSR archive "not complete or official"; FSD 2025-06-15 test: 5 reports | verified | official_documentation; observed_aggregate | https://mesonet.agron.iastate.edu/request/gis/lsrs.phtml; https://mesonet.agron.iastate.edu/cgi-bin/request/gis/lsr.py?wfo=FSD&sts=2025-06-15T00:00Z&ets=2025-06-16T00:00Z&fmt=csv | 2026-11-02T02:55Z; 03:00:05Z | Not refuted (b1 reproduced) |
| MR-10 | IEM API 1: by-point LSR and events endpoints; 0.01 degree precision; spec read only | verified | observed_schema | https://mesonet.agron.iastate.edu/api/1/openapi.json | 2026-11-02T02:55:22Z | Not refuted (b1); no live calls made |
| MR-11 | NCEI file dates: 2026 file 2026-10-26; 2025 file rewritten 2026-08-19; monthly update and corrections | verified | observed_schema; official_documentation | https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/; https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/README | 2026-11-02T02:53:17Z; 02:55:08Z | Not refuted (b1 reproduced) |
| MR-12 | 2026 Storm Events file: January to July 2026 only; 50,488 events | verified | observed_aggregate | https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/StormEvents_details-ftp_v1.0_d2026_c20261026.csv.gz | 2026-11-02T02:59:56Z | Not refuted (b1 recounted); "finalized" wording corrected to "published" |
| MR-13 | Minnehaha and Lincoln, April to July 2026: 27 hail, 32 wind, 4 tornado events | verified | observed_aggregate | https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/StormEvents_details-ftp_v1.0_d2026_c20261026.csv.gz | 2026-11-02T02:59:56Z | Not refuted (b2 re-aggregated) |
| MR-14 | Storm Events format: magnitude units; MAGNITUDE_TYPE; local standard time with CZ_TIMEZONE | verified | official_documentation | https://www.ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/Storm-Data-Bulk-csv-Format.pdf | 2026-11-02T02:55:08Z | Not refuted (b2): "usually in LST"; not every column is defined in the PDF text |
| MR-15 | NCEI page and licence not readable; NWS office: about 60 days; 75-90 days unconfirmed | partial | blocked; official_documentation; inference | https://www.ncei.noaa.gov/access/storm-events-database/; https://www.weather.gov/lub/climate-stormdata | 2026-11-02T02:57:19Z; 03:01Z | Not refuted (b2); CSV README monthly cadence added; status stays partial |
| MR-16 | EFC: MRMS hail footprints from 0.5 inch; tornado footprints; no wind; 24-hour updates; no archive; informational only; Data Information Sheet 404 | partial | official_documentation; blocked | https://www.ncei.noaa.gov/products/event-footprint-catalog; https://storage.googleapis.com/noaa-ncei-ipg/datasets/event-catalog/EFC_Dataset_README.md | 2026-11-02T02:53Z; 02:57:47Z | Refuted (b2): README lists eight bins; observed data show seven; status lowered |
| MR-17 | EFC bucket readable anonymously; daily hail files by UTC date from 2020-10-14 to 2026-10-31 | verified | observed_schema | https://storage.googleapis.com/storage/v1/b/noaa-ncei-ipg/o?prefix=datasets/event-catalog/&delimiter=/&maxResults=50 | 2026-11-02T02:55:34Z | Not refuted (b2 confirmed; no 2026-11 file at 03:44Z) |
| MR-18 | EFC day files near-continuous; 2025: 365; 2021: 364 (2021-11-20 missing); rewritten 2026-09-14 | verified | observed_aggregate | https://storage.googleapis.com/storage/v1/b/noaa-ncei-ipg/o?prefix=datasets/event-catalog/hail/mrms_hail_data_2025-&maxResults=400 | 2026-11-02T03:01:42Z | Not refuted (b2) |
| MR-19 | EFC keyed by UTC date; 2025-06-15 convective-day split; 36 polygons in Minnehaha and Lincoln box; SPC 8 SD hail reports | verified | observed_aggregate | https://storage.googleapis.com/noaa-ncei-ipg/datasets/event-catalog/hail/mrms_hail_data_2025-06-15.geojson; https://www.spc.noaa.gov/climo/reports/250615_rpts.csv | 2026-11-02T03:02:18Z; 02:55:34Z | Not refuted (b2); day overlap is 12Z to 24Z on 15 June only; wording corrected |
| MR-20 | AWS noaa-mrms-pds: MESH products; daily MESH from 2020-10-14; grid values not decoded | partial | observed_schema; not_run | https://noaa-mrms-pds.s3.amazonaws.com/?list-type=2&prefix=CONUS/MESH_Max_1440min_00.50/&delimiter=/&max-keys=5; https://registry.opendata.aws/noaa-mrms-pds/ | 2026-11-02T02:57:45Z; registry between 03:38Z and 03:46Z (verification batch) | Not refuted (b2); registry licence text added; status stays partial |
| MR-21 | IEM MRMS mirror: discontinuation notices; 30-day cache; 2025/06/15 path 404; mtarchive still lists 2021-11-02 and 2025-06-15 | verified | official_documentation; observed_schema | https://mrms.agron.iastate.edu/; https://mesonet.agron.iastate.edu/archive/mrms.php; https://mtarchive.geol.iastate.edu/2021/11/02/mrms/ncep/MESH_Max_1440min/ | 2026-11-02T02:55Z; 02:57Z; 03:01:43Z | Not refuted (b2); adds 16 September 2026 notice |
| MR-22 | NWS cloud GIS: radar ImageServer with 4-hour window; WWA layers with no archive | verified | official_documentation; observed_schema | https://mapservices.weather.noaa.gov/eventdriven/rest/services/radar/radar_base_reflectivity_time/ImageServer?f=pjson; https://mapservices.weather.noaa.gov/eventdriven/rest/services/WWA/watch_warn_adv/FeatureServer?f=pjson | 2026-11-02T03:00:16Z; 03:01:42Z | Not refuted (b2); "real-time only" limited to the two services inspected |
| MR-23 | SPC reports back to 1999-06-01; 1200 to 1159 UTC report day; preliminary; database format PDF unreadable | verified | official_documentation; observed_schema; blocked | https://www.spc.noaa.gov/climo/reports/; https://www.spc.noaa.gov/climo/reports/250615_rpts.csv | 2026-11-02T02:53Z; 02:55:34Z | Not refuted (b2); database field definitions not read |
| MR-24 | Recommended rolling window in America/Chicago local dates | proposal (underlying facts verified) | inference; official_documentation; observed_individual_record | https://api.weather.gov/points/43.5446,-96.7311; https://storage.googleapis.com/noaa-ncei-ipg/datasets/event-catalog/EFC_Dataset_README.md | 2026-11-02T02:53:01Z; 02:57:47Z | Refuted (b2): end instant is 2026-11-02T06:00Z, not 05:00Z; corrected |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
