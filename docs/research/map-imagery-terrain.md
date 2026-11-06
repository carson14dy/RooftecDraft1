# Map, imagery and terrain: rights and feasibility

## What this means for the plan

OpenFreeMap and MapLibre can be shown in the app now, with attribution [MR-01, MR-02, MR-06]. The US terrain data from USGS 3DEP and Mapterhorn is public domain [MR-23, MR-24]. Esri World Imagery is a view layer at most. Its terms bar caching, offline export, scraping and extraction, and they grant no tracing, AI extraction or 3D derivatives [MR-18, MR-20]. The City of Sioux Falls footprint layers are the realistic building source, but their license contradicts itself, so they stay out of production until the City answers [MR-26]. Access is a separate question. Esri needs an ArcGIS Location Platform account and API key, which the plan does not authorize [MR-16]. No source here supports roof measurement. All checks ran on 2026-11-02 between 02:52 and 03:54 UTC, using public documents and endpoints. No account was created.

## OpenFreeMap and MapLibre

OpenFreeMap's public instance is free for commercial use. Its FAQ says there are no limits on map views or requests, and no registration or API key [MR-01]. The service gives no SLA, and the operator may discontinue it without notice. The terms are governed by Hungarian law, with arbitration in Budapest [MR-01]. Self-hosting a planet extract is the documented continuity path [MR-01].

Attribution is required. MapLibre adds the OpenMapTiles and OpenStreetMap credit automatically if its attribution control stays visible. Exports and PDFs need the credit added by hand [MR-02].

Only the Liberty style includes a fill-extrusion building layer. The other styles draw buildings flat [MR-03]. The MapLibre example adds a 3D layer to the Bright style [MR-07]. The 3D height is never a measurement. OpenMapTiles uses the OSM height when it is tagged, then levels times 3.66 m, and falls back to 5 m when neither is tagged [MR-04]. A 5 m extrusion usually means the height is unknown. Recommendation: label OpenFreeMap 3D heights as estimates, and keep them out of measurement, story count and quote inputs.

OpenFreeMap cannot supply real footprints for Sioux Falls. The downtown sample tile held 8 building features, and the southwest residential sample held 4 [MR-05]. A 2020 OSM import page said OSM had fewer than 5,000 buildings in the City, against 81,927 in the City dataset [MR-05]. The citywide gap is an inference from those two tiles and the 2020 page. Nobody counted it directly.

MapLibre GL JS is BSD-3-Clause. It is a renderer and carries no data license. The copyright notice must stay in distributed builds [MR-06].

## OpenStreetMap, ODbL and MERK's own records (inference)

OpenStreetMap data is under the ODbL. Rendered maps, screenshots and PDFs are Produced Works. They may carry any license, but they need the OpenStreetMap notice [MR-09, MR-12]. Vector tile files and offline caches are database extracts, not Produced Works, so they stay under the ODbL [MR-12].

A publicly used derivative database built from OSM must stay under the ODbL and be offered in machine-readable form [MR-09]. The OSM tile server is not for bulk pre-fetching or offline use. OSMF warns that commercial services may lose access at any time [MR-08].

Inference: MERK's job, lead and quote records are a separate feature type. OSMF guidance treats records keyed to OSM data by reference, such as an address or coordinates, as not carrying share-alike [MR-10, MR-11]. Share-alike would attach if MERK corrected or added features of the same type as OSM and published that database [MR-10]. Recommendation: keep each footprint source in its own table, and never patch one source with another.

Decision for Carson: confirm that MERK staff will not correct or add building or address features by comparing them with OSM or Overture data (Decision 4).

## Overture buildings

Overture's buildings theme is published under the ODbL because it includes OpenStreetMap data [MR-13]. The required credit is "© OpenStreetMap contributors" [MR-13]. Display with that credit is allowed. A stored, corrected or merged copy that is publicly used would be an ODbL derivative database [MR-13].

Overture's footprints combine OSM with Microsoft, Google and other sources. OSM has the highest conflation priority, and a match needs an IoU above 0.5 [MR-14]. Overture's attribution page lists the Microsoft source as ODbL. The Microsoft README for the same dataset names CDLA Permissive 2.0 [MR-13]. This conflict is unresolved, so source-level licenses must be checked before any stored copy.

Sioux Falls coverage is not documented. The docs claim global coverage and publish no city counts. Every height, floor and roof attribute is optional [MR-14]. An earlier Microsoft US release lists 661,311 South Dakota footprints under ODbL. Overture does not cite that release, so its vintage cannot be carried over [MR-14]. The buildings partition can be listed anonymously on S3, so a Sioux Falls extract is possible later [MR-15]. That extract is a separate, authorized step. Nothing was downloaded.

## Esri World Imagery: access, free tier, terms and capture dates

Access. The documented MapLibre path uses token-authenticated tile endpoints. It requires an ArcGIS Location Platform account and an API key. ArcGIS Online and Enterprise accounts are not supported for this path [MR-16]. The plan does not authorize an account, so this path is blocked on access alone. The public services endpoint is not the developer path. It was used only to read metadata [MR-21].

Free tier. The published pricing page lists 2 million basemap tiles free, then $0.15 per 1,000 tiles, retrieved 2026-11-02 at 02:55 UTC. The quoted text gives no period, though the research summary reads it as monthly [MR-17]. The page does not say whether a credit card is required [MR-17]. A free allowance is not a production right. The agreement governs paid-app use [MR-18].

Terms. The Location Platform agreement limits Resultant Output to "visualization purposes and only within Customer Applications" [MR-18]. It bars scraping, downloading or extracting output. It bars caching or storing output, except HTTP cache headers and static, unalterable final-form exports [MR-18]. It bars rebranding and redistribution, bars combining output with open-database terms such as ODbL, and requires clearing client-side caches on termination [MR-18]. The Master Agreement limits Esri Data to visualization. Section 3.2(c) says the customer "may not otherwise scrape, download, or store Data" [MR-19]. The product terms also bar programmatic export of basemap tiles through session tokens [MR-19].

Tracing, AI and 3D. Esri's "Uses Permitted" document allows tracing with World Imagery inside named ArcGIS applications, and for open-data or OSM output. All other uses stay under the master terms [MR-20]. The agreements never use the words trace or digitize [MR-18]. Tracing roofs in MERK's own app is therefore outside every documented grant. AI extraction and 3D derivatives fall outside the visualization grant as well [MR-18]. Only written confirmation from Esri could change that.

Attribution. Esri requires the words "Powered by Esri" and the provider names from the service's copyright text [MR-22]. Recommendation: read the copyright text at run time, because hardcoded names go stale. The current text names Vantor where older text named Maxar [MR-22]. This finding was not re-verified.

Capture dates. Layer 4 ("Citations") of the World Imagery service returns, for a point in downtown Sioux Falls, a record named "Sioux Falls Sanborn 2026." It shows SRC_DATE 20260421 and a 0.0762 m resolution, and its description reads "City of Sioux Falls" [MR-21]. Two caveats apply. The field alias is "DATE (YYYYMMDD)," and the service does not document the field as a capture date. Reading the City as rights holder is an inference from the description [MR-21]. Decision for Carson (G4): decide whether to ask Esri or the City what SRC_DATE means before any customer report shows it.

## Terrain: Mapterhorn and USGS 3DEP

USGS 3DEP covers both Minnehaha and Lincoln Counties. The current QL 2 lidar project is SD_EasternSD_2020_B20, collected 2020-04-10 to 2020-12-22 and published in April 2022. The 2008 county lidar is rated "Other" [MR-24]. USGS data is free and in the public domain, and credit is requested [MR-24]. Bare-earth 1 m DEM tiles are listed for both county bounding boxes [MR-24].

Mapterhorn serves terrain tiles without a key. Its attribution is "© Mapterhorn" [MR-23]. Its US 1 m and 10 m sources are public domain, and its Copernicus GLO-30 source has a free and open license [MR-23]. Mapterhorn publishes no separate terms or limits [MR-23]. Its Sioux Falls coverage tile lists the 1 m USGS source [MR-23]. Mapterhorn coverage in Lincoln County was not checked, so it is not yet confirmed.

Terrain is bare earth. It supports ground elevation and hillshade. It says nothing about roof slope, roof area or roof age [MR-24].

## City of Sioux Falls GIS layers (the realistic footprint stack)

The City publishes the strongest local footprint data. Building Footprints has 100,308 polygons, and 93,435 are marked Existing [MR-25]. Ground elevation and building-top elevation are both populated for 100,120 footprints. Story count is populated for 100,172 [MR-27]. Address points number 83,670, and Structures number 80,894. The 3D Building Wireframe is a multipatch layer of 95,901 features with an acquisition date of June 2023. The 1-foot contours are from April 2023 [MR-25].

Footprints are derived by consultants on a two-to-four-year cycle [MR-25]. Vintage therefore varies by record.

The license is unresolved. The layer metadata says the data is for internal City use and for public use under CC BY 4.0. It then ends: "This data is not intended for use in mapping products for resale" [MR-26]. For a paid contractor app, those two statements conflict. A data.gov record reportedly gives CC BY 4.0 for a DataWorks copy, but that record returned 404 [MR-26, MR-28]. The plan forbids contacting the publisher, so only Carson can authorize that question [MR-26].

Height is derivable. Building-top elevation minus ground elevation gives a height without OSM data [MR-27]. The units and datum of both fields are undocumented, so feet or meters must be checked before any display scale is set [MR-27]. Footprint area is not roof area, and the layer has no roof pitch or roof age [MR-27].

Recommendation: keep the City layers out of every production path until the rights answer arrives. Prototype display is low risk. Storage, caching, derivatives and customer display are the uses that depend on the answer [MR-26]. The layer caps results at 1,000 records per query [MR-25], so production use needs a supported query or export design.

## Blocked or unavailable sources

These sources were blocked or unavailable, and none was retried by another route [MR-28]. The Esri Wayback blog returned 403. The legacy Esri attribution URL returned 404. The developer pricing page was an empty shell. The DataWorks portal rendered only a heading, so its dataset license and export terms are unread [MR-26]. The OpenFreeMap "/styles/3d" URL returns 404 [MR-03]. None of these changes the rights answers. The hands-on Esri check needs an account the plan does not authorize [MR-16].

## Rights summary

Rights only. Access, coverage and data quality are separate and are not in this table.

| OK today with attribution | Unresolved | Prohibited by published terms |
|---|---|---|
| OpenFreeMap display and self-hosting, with OpenMapTiles and OpenStreetMap credit [MR-01, MR-02] | City footprints, addresses, wireframes and contours in a paid app: CC BY 4.0 versus the resale sentence [MR-26] | OpenFreeMap automated collection beyond offline downloads of 3,000 tiles or 50 MB per download [MR-01] |
| MapLibre GL JS, BSD-3, with copyright notice kept [MR-06] | MERK's own records against OSM: share-alike position (inference) [MR-10] | tile.openstreetmap.org for bulk pre-fetching or offline use [MR-08] |
| Rendered maps, screenshots and PDFs with the OSM notice [MR-12] | Overture buildings stored, corrected or merged; Microsoft source license conflict [MR-13] | Esri caching or storage beyond HTTP cache headers [MR-18] |
| Overture buildings displayed with ODbL credit [MR-13] | City elevation fields used as heights; units and datum unknown [MR-27] | Esri scraping, downloading or extracting output [MR-18] |
| Mapterhorn terrain with "© Mapterhorn" credit [MR-23] | Esri tracing, AI extraction and 3D derivatives: no documented grant [MR-18, MR-20] | Esri offline export of World Imagery tiles [MR-20] |
| USGS 3DEP lidar and DEM, public domain, credit requested [MR-24] | Esri imagery metadata used beyond viewing; public endpoint, no terms read [MR-21] | Esri redistribution and rebranding [MR-18] |
| Esri World Imagery as visualization inside a Customer Application, with "Powered by Esri" [MR-18, MR-22]. Rights only: an account and key are still needed. | Mapterhorn service terms (none published) [MR-23] | Esri programmatic export of basemap tiles through session tokens [MR-19] |
| | | Esri client-side caches kept after termination [MR-18] |

## Questions only Carson can answer

1. Do you authorize an ArcGIS Location Platform account, and in which legal entity as the Customer, so that Esri imagery can be tested against the free tier? Without it, the aerial view stays in the plan's labeled "unavailable" state [MR-16, MR-17].
2. Will you authorize a question to the City's Civic Analytics Division on whether CC BY 4.0 allows display and storage of Building Footprints, Address points and Building Wireframes in a paid contractor app, given the resale sentence? If not, the City layers stay out of production [MR-26].
3. Does MERK ever need Esri imagery for manual tracing or AI measurement, or is imagery a view layer only? If tracing, which licensed imagery would replace it, since Esri output is limited to visualization [MR-18, MR-20]?
4. Will any offline mode (Decision 20) store basemap or imagery tiles on devices? The public OpenFreeMap instance allows 3,000 tiles or 50 MB per offline download. Esri allows only HTTP caching. The research found no such limit on self-hosted copies [MR-01, MR-18].
5. Should MERK self-host OpenFreeMap and Mapterhorn for continuity? Neither public service gives an SLA, and OpenFreeMap may discontinue without notice [MR-01].
6. Will MERK staff ever correct or add building or address features by comparing them with OSM or Overture data? That pattern would trigger ODbL share-alike on the footprint database. A "no" lets the rights ledger record the collective database position [MR-10].
7. The Citations layer shows Sioux Falls imagery as City-contributed Sanborn aerial. Do you want to explore licensing that imagery directly from the City or Sanborn for measurement-grade use [MR-21]?

## Decisions this informs

- Decision 3, Where does map imagery come from? Most findings.
- Decision 4, What are we allowed to do with data? Source rights and share-alike.
- Decision 5, Where do measurements come from? Public heights are not measurements.
- Decision 7, How are multiple structures handled? City footprint and height fields.
- Decision 9, What establishes roof age and history? The City layers carry no roof age [MR-27].
- Decision 19, How do leads become projects? Storage of MERK's own records [MR-10, MR-11].
- Decision 20, What works offline? Tile storage limits [MR-01, MR-18].
- Decision 21, What belongs in each screen? Attribution placement [MR-02, MR-22].
- Decision 22, What does Project 3D do first? 3D derivatives and terrain [MR-04, MR-18, MR-24].
- Decision 24, What proves readiness and affordability? Public service continuity [MR-01].
- G4, Publisher and provider contact authorization. Needed for the City and Esri questions.
- G14, Address search and geocoder. Geocoding terms [MR-11]; a geocoder row is still needed.

## Evidence ledger

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| MR-01 | OpenFreeMap commercial use, no limits or key; ToS limits | verified | official documentation | https://openfreemap.org/ | 2026-11-02T02:52Z | Not refuted |
| MR-02 | OpenMapTiles and OpenStreetMap attribution required | verified | official documentation | https://openfreemap.org/ | 2026-11-02T02:53:51Z | Not refuted; wording precision on MapLibre credit |
| MR-03 | Only Liberty has a fill-extrusion layer; /styles/3d is 404 | verified | observed schema | https://tiles.openfreemap.org/styles/liberty | 2026-11-02T02:52:46Z | Not refuted; precision: the 3D demo loads Liberty |
| MR-04 | render_height defaults to 5 m without height or levels | verified | official documentation | https://raw.githubusercontent.com/openmaptiles/openmaptiles/master/layers/building/building.sql | 2026-11-02T03:01:05Z | Not refuted |
| MR-05 | Sparse OSM buildings in two sample tiles; 2020 import page | verified | observed aggregate | https://tiles.openfreemap.org/planet/20261025_080012_pt/14/3789/5986.pbf | 2026-11-02T02:58:46Z | Not refuted; weakened: "proposed" status removed, citywide gap is an inference |
| MR-06 | MapLibre is BSD-3-Clause; no data license | verified | official documentation | https://raw.githubusercontent.com/maplibre/maplibre-gl-js/main/LICENSE.txt | 2026-11-02T02:52:48Z | Not refuted |
| MR-07 | MapLibre 3D buildings example on Bright | verified | official documentation | https://maplibre.org/maplibre-gl-js/docs/examples/display-buildings-in-3d/ | 2026-11-02T02:52Z | Not refuted |
| MR-08 | OSM tile server: no bulk, no offline, access may be withdrawn | verified | official documentation | https://operations.osmfoundation.org/policies/tiles/ | 2026-11-02T02:59Z | Not refuted |
| MR-09 | ODbL definitions and sections 4.3 to 4.6 | verified | official documentation | https://opendatacommons.org/licenses/odbl/1-0/ | 2026-11-02T03:01Z | Not refuted |
| MR-10 | Collective database position for MERK records | partial | official documentation; inference | https://osmfoundation.org/wiki/Licence/Community_Guidelines/Collective_Database_Guideline_Guideline | 2026-11-02T02:55Z | Not refuted; weakened: share-alike scope narrowed to publicly used extracts |
| MR-11 | Geocoding results are insubstantial extracts | verified | official documentation | https://osmfoundation.org/wiki/Licence/Community_Guidelines/Geocoding_-_Guideline | 2026-11-02T02:55Z | Not refuted |
| MR-12 | Produced works need OSM notice; tiles are extracts | verified | official documentation | https://osmfoundation.org/wiki/Licence/Attribution_Guidelines | 2026-11-02T02:59Z | Not refuted; weakened: vector tiles and caches are not Produced Works |
| MR-13 | Overture buildings theme is ODbL | verified | official documentation | https://docs.overturemaps.org/attribution/ | 2026-11-02T02:54Z | Not refuted |
| MR-14 | Overture conflation and coverage; Microsoft source | partial | official documentation | https://docs.overturemaps.org/guides/buildings/ | 2026-11-02T02:54Z | Refuted in part; Microsoft link is the Global ML dataset, not the US release; status stays partial |
| MR-15 | Overture data reachable without an account | verified | official documentation | https://docs.overturemaps.org/getting-data/cloud-sources/ | 2026-11-02T02:59Z | Not refuted; anonymous S3 listing observed |
| MR-16 | Esri MapLibre path is token-authenticated; account required | verified | official documentation | https://developers.arcgis.com/maplibre-gl-js/maps/raster-tile-basemaps/display-multiple-basemap-layers/ | 2026-11-02T02:54Z | Not refuted |
| MR-17 | Esri free tier: 2M tiles, then $0.15 per 1,000 | verified | official documentation | https://location.arcgis.com/pricing/ | 2026-11-02T02:55:23Z | Not refuted |
| MR-18 | Location Platform Agreement limits on output | verified | official documentation | https://www.esri.com/content/dam/esrisites/en-us/media/legal/platform/platform-legal.pdf | 2026-11-02T02:52:48Z | Not refuted; wording precision: "measure" appears only as technological measure |
| MR-19 | Master Agreement and product terms on Data and tiles | verified | official documentation | https://www.esri.com/content/dam/esrisites/en-us/media/legal/ma-full/ma-full.pdf | 2026-11-02T02:58:40Z | Not refuted |
| MR-20 | Uses Permitted: tracing only in named ArcGIS applications | verified | official documentation | https://www.arcgis.com/sharing/rest/content/items/8e90a00a0a6845a49262e0b756f57a10/data | 2026-11-02T03:02:44Z | Not refuted |
| MR-21 | World Imagery Citations: Sioux Falls Sanborn 2026 record | verified | observed schema and record | https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer?f=json | 2026-11-02T02:58:41Z | Not refuted; caveats: SRC_DATE meaning and rights holder are inferences |
| MR-22 | "Powered by Esri" and provider attribution | verified | official documentation | https://developers.arcgis.com/documentation/esri-and-data-attribution/interactive-maps/ | 2026-11-02T03:02Z | Not re-verified (no verdict supplied) |
| MR-23 | Mapterhorn terrain tiles, licenses and coverage sample | partial | observed schema and aggregate | https://tiles.mapterhorn.com/tilejson.json | 2026-11-02T02:55:24Z | Not refuted; wording precision: the PMTiles file spans z13 to z17 |
| MR-24 | USGS 3DEP QL 2 lidar covers both counties; public domain | verified | observed record and official documentation | https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer/24/query?geometry=-96.7275,43.546&geometryType=esriGeometryPoint&inSR=4326&outFields=workunit,project,collect_start,collect_end,ql,lpc_pub_date,sourcedem_pub_date&returnGeometry=false&resultRecordCount=5&f=json | 2026-11-02T03:02:46Z | Not refuted |
| MR-25 | City GIS layers: fields, counts, copyright | verified | observed schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5?f=json | 2026-11-02T02:58:33Z | Not refuted; counts re-run |
| MR-26 | City license: CC BY 4.0 versus resale sentence | unresolved | official documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/iteminfo?f=json | 2026-11-02T02:58:33Z | Not re-verified (no verdict supplied) |
| MR-27 | Elevation fields populated; units and datum undocumented | verified | observed aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query?where=BUILDINGTOPELEVATION%20IS%20NOT%20NULL%20AND%20GROUNDELEVATION%20IS%20NOT%20NULL&returnCountOnly=true&f=json | 2026-11-02T03:01:05Z | Not refuted |
| MR-28 | Blocked and unavailable sources | blocked | blocked and unavailable | https://www.esri.com/arcgis-blog/products/arcgis-living-atlas/imagery/wayback-with-world-imagery-metadata | 2026-11-02T02:59Z | Not re-verified (no verdict supplied) |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
