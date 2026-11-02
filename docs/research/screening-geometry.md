# Screening geometry and measurement inputs (Decisions 5, 6, 7, 8)

## What this means for the plan

The City of Sioux Falls Building Footprints layer is the only free local source found that carries a per-building height, and it covers nearly every building [MR-01, MR-02]. Its CC BY 4.0 license reads clearly on its face. The same notice, however, says the data is not intended for use in mapping products for resale [MR-07]. A paid screening product cannot treat that conflict as settled, so the City layer stays out of production until the rights question is answered. No free source gives a validated roof pitch. Lidar from 2020 could support a MERK-derived height and pitch inference at compute cost, but it is not a measurement [MR-15, MR-16]. Footprint area times a pitch multiplier is a screening estimate. Footprint area is not roof area [MR-17]. Carson must choose the pitch policy, the range formula, the overhang rule and the footprint source before any range appears. Parcel area, owner fields and bare-earth terrain must be excluded by design [MR-05, MR-06].

## What is available today without a paid provider

Each status cell separates three questions: access, production rights and data quality. Retrieval dates are 2026-11-02 unless stated.

| Source | Geometry and attributes | License | Vintage | CRS | Status |
|---|---|---|---|---|---|
| City of Sioux Falls Building Footprints (Data/Property MapServer layer 5) | 100,308 polygons. 99,326 have capture method "Consultant Deliverable" [MR-03]. Fields include STRUCTURE, STATUS, NUMBERSTORIES, GROUNDELEVATION, BUILDINGTOPELEVATION, CAPTUREMETH and Shape.STArea() [MR-01, MR-02] | CC BY 4.0 in item metadata, with a resale sentence that conflicts with it [MR-07] | Consultant cycle of 2 to 4 years. Acquisition year not published. Item modified 2025-04-17 [MR-01, MR-07] | wkid 32164, NAD83 / BLM 14N (ftUS) [MR-04] | Access: public REST endpoint, no click-through gate seen [MR-07]. Rights: unresolved for resale [MR-07]. Quality: partial. Elevation units and datum undocumented [MR-02]. OCCUPIEDDATE has a minimum that decodes to year 223 and a maximum in 2026-12-18, so validation rules are needed [MR-03]. |
| Minnehaha County GIS | Parcel polygons with TOTAL_ACREAGE and a text SQFT field. No footprint or structure layer in the folders browsed [MR-05] | County terms page returned HTTP 403 [MR-22] | Not stated | wkid 32164 [MR-04] | Access: the agent observed the services. The skeptic got HTTP 403 on re-check [MR-05]. Rights: unresolved [MR-22]. Quality: no footprint data [MR-05]. |
| Microsoft US Building Footprints | 129,591,852 polygons. 661,311 in South Dakota. No heights [MR-08] | ODbL [MR-08] | 2019 to 2020 inside a highlighted region, about 2012 elsewhere. South Dakota membership not determined [MR-08] | EPSG:4326 [MR-08] | Access: open. Rights: ODbL share-alike and produced-work duties [MR-12]. Quality: page reports 98.5 percent precision and 92.4 percent recall [MR-08]. Archived 2026-10-08 per page banner [MR-08]. |
| Microsoft Global ML Building Footprints | Polygons with height estimates in metres, -1 where none [MR-09] | CDLA Permissive 2.0 [MR-09]. Overture labels the same source ODbL [MR-10] | Imagery 2014 to 2024 in the introduction, with a different end year in the FAQ. Refreshed 2026-08-13 [MR-09] | EPSG:4326 [MR-09] | Access: open. Rights: permissive per Microsoft, with the conflict recorded [MR-10]. Quality: Sioux Falls height coverage not checked [MR-09]. Archive flag not confirmed [MR-09]. |
| Overture buildings, release 2026-10-21.0 | Footprints with optional height, num_floors, roof_shape, roof_height and sources[] [MR-10] | ODbL for the theme, because it includes OSM [MR-10] | Per source [MR-10] | Longitude and latitude. CRS not stated on the schema page [MR-10] | Rights: ODbL. Quality: Sioux Falls field population not run [MR-10]. |
| OpenStreetMap | Building ways. roof:shape, roof:angle and roof:height tags documented [MR-11] | ODbL [MR-12]. The 2020-era City import was CC BY 4.0 with an OSM waiver [MR-11] | Import page last edited 2020-12-16. OSM had under 5,000 buildings before a 77,714-footprint import was staged. Completion not reported [MR-11] | EPSG:4326 [MR-11] | Access: Overpass count blocked today [MR-11]. Quality: not measured. Not a measurement source [MR-11]. |
| USGS 3DEP lidar, QL2, project SD_EasternSD_2020_B20 | Point cloud at 0.50 m nominal spacing, 4 points per square metre. No building class [MR-15] | Public domain. Credit requested [MR-16] | Collected 2020-04-10 to 2020-12-22. Published 2022-04-13 [MR-15] | EPSG:6343 horizontal and EPSG:5703 vertical, both metres, GEOID18 [MR-15] | Access: anonymous EPT and HTTPS LAZ [MR-16]. Requester Pays raw bucket needs an AWS account [MR-16]. Quality: meets 3DEP LPC per USGS record [MR-15]. 2020 vintage will not match later roofs [MR-15]. |

Not available free: a validated per-facet pitch, an overhang width, or a defined roof edge [MR-14]. Google Solar and paid aerial vendors are covered below.

## Footprint-to-roof-area math (screening only)

The multiplier is sqrt(rise^2 + 12^2) / 12, where rise is inches of rise per 12 inches of run. The values below come from the IKO Table 1 PDF, retrieved 2026-11-02 at 03:33 UTC, and the InterNACHI and roofobservations pages, retrieved at 03:32 and 03:34 UTC [MR-13]. They are reference values, not MERK defaults.

| Rise per 12 | Multiplier | Source note |
|---|---|---|
| 3 | 1.031 | InterNACHI and roofobservations. Not in IKO Table 1 [MR-13] |
| 4 | 1.054 | Agreed across sources [MR-13] |
| 5 | 1.083 | Agreed across sources [MR-13] |
| 6 | 1.118 | Agreed across sources [MR-13] |
| 7 | 1.157 (IKO), 1.158 (roofobservations) | Third-decimal rounding differs [MR-13] |
| 8 | 1.202 | Agreed across sources [MR-13] |
| 9 | 1.250 | Agreed across sources [MR-13] |
| 10 | 1.302 | Agreed across sources [MR-13] |
| 11 | 1.356 (IKO), 1.357 (roofobservations) | Third-decimal rounding differs. InterNACHI omits it [MR-13] |
| 12 | 1.414 | Agreed across sources [MR-13] |

IKO's hip and valley length factors run from 1.452 at 4 per 12 to 1.732 at 12 per 12 [MR-13]. They apply to hip and valley lengths, not to the screening area.

Footprint times multiplier is screening only, for four reasons:

1. It assumes one pitch over the whole footprint. IKO computes each slope group separately, and the plan requires per-facet pitch for mixed roofs [MR-14].
2. Where a higher roof eave projects over a lower roof, the horizontal projection does not show the overlap. IKO says to add it. Its example adds 3 1/16 to 4 2/3 sq ft per 4-inch eave crossing [MR-14].
3. IKO gives no explicit rule for perimeter overhang beyond the wall line. The Owens Corning overhang language could not be read [MR-14].
4. Whether City polygons trace the wall line or the roof drip edge is undocumented [MR-14]. Porches, flat sections, dormers and accessory structures are separate planes that a single multiplier does not capture [MR-14].

Recommendation: print the pitch assumption, multiplier, footprint source and retrieval date beside every footprint-based figure. Google Solar reports tilt-accounted roof area per segment, which is the quantity a footprint estimate approximates [MR-17].

## Height and pitch inference options

**City elevation fields.** Top elevation minus ground elevation gives a height. On the retrieval date, 100,120 polygons had BUILDINGTOPELEVATION, 100,187 had GROUNDELEVATION and 100,175 had NUMBERSTORIES, out of 100,308 [MR-02, MR-24]. A separate pass the same day (docs/research/map-imagery-terrain.md) counted 100,172 story values and 100,120 with both elevations; the two queries were run minutes apart with different predicates and were not reconciled. A five-record downtown check gave 14.92 ft for a one-story building and 131.21 ft for a nine-story building [MR-02]. The service states neither the unit nor the vertical datum. Feet and NAVD88 are inferences only [MR-02]. Recommendation: confirm units and datum before any scale or calculation uses these fields. The height bounds total rise. It gives pitch only if an eave or story height is assumed, and choosing that height is a policy decision [MR-02].

**USGS lidar.** A roof height and plane-fit pitch per footprint is technically feasible at compute cost only [MR-15]. Footprints must mask the points, because the data has no building class [MR-15]. At 4 points per square metre, small facets are hard to fit [MR-15]. The data needs no license fee or account [MR-16]. Any output is a MERK-derived inference that needs validation before use [MR-15].

**Google Solar.** The findClosest reference documents per-segment pitch in degrees, azimuth, tilt-accounted area, imagery date and imagery quality [MR-17]. The cited page does not state pricing, metering or the key method. The brief for this file describes the service as metered, and this research did not verify that [MR-17]. Terms are covered in docs/research/providers.md.

**Paid alternatives.** MR-18 states that Nearmap AI and EagleView are paid aerial measurement services. No vendor page was run, so no price or capability is asserted [MR-18]. The County's Pictometry service supports EagleView Connect Explorer viewing under the County's license, not MERK's [MR-18, MR-05].

## Units and coordinate systems

The City Property and County Parcels services both publish in EPSG:32164, NAD83 / BLM 14N, with US survey feet as the unit [MR-04]. A State Plane South Dakota South assumption would be wrong for these services; that system is a different Lambert projection, EPSG:3455 [MR-04]. USGS lidar uses metres, with EPSG:6343 horizontal and EPSG:5703 vertical [MR-15]. The legacy 2008 county lidar uses US feet vertically under EPSG:6360 and does not meet the 3DEP specification [MR-15]. Microsoft, Overture and OSM geometries are in degrees, so areas need projection first [MR-08, MR-10].

The international foot is exactly 0.3048 m. The US survey foot is 1200/3937 m. NIST says the survey foot was last used on 2022-12-31 and is obsolete from 2023-01-01 [MR-21]. The two differ by about 2 parts per million. That figure is computed from the two definitions. NIST does not state it [MR-21].

Recommendation for the data model:

- Store the EPSG code, unit and vertical datum with every geometry and height field.
- Convert City and County ftUS values to metres with 0.304800609601219 before combining them with lidar or other sources [MR-04].
- Compute areas in a projected metre CRS, and state the unit wherever square feet appear.
- Treat Shape.STArea() as square US survey feet. This is an inference from the layer CRS, not a documented service statement [MR-04].
- Use 0.3048 only for data the source itself defines in international feet.

## Package and waste conventions (reference, not defaults)

A roofing square is 100 sq ft of roof area. Most shingles pack three bundles to a square, but the count is product-specific [MR-19]. Owens Corning TruDefinition Duration covers 98.4 sq ft per square, with 64 shingles and 3 bundles per square [MR-19]. Owens Corning Supreme covers 100 sq ft per square, with 80 shingles and 3 bundles [MR-19]. IKO lists Crowne Slate at 4 bundles per square (25 sq ft per bundle) and Armourshake at 5 (20 sq ft per bundle) [MR-19]. The Menards product title gives Oakridge at 32.8 sq ft per bundle [MR-19].

IKO gives about 10 to 15 percent as a general waste range, and its worked example uses 10 percent [MR-20]. The Owens Corning range was seen only in a search snippet [MR-20]. GAF pages returned HTTP 403 and are unverified [MR-20]. Hip and ridge caps are counted in linear feet and fall outside an area screen [MR-20].

Recommendation: the contractor enters bundle coverage and waste per catalog product. MERK should not ship a default. Until a supplier catalog is checked, these values are contractor inputs, not facts.

## What must be excluded by design

- **Parcel SQFT and ACREAGE.** These are land-area fields on the parcel layers, not roof area [MR-05, MR-06].
- **Owner fields on the City Parcels layer.** OWNNAME1, OWNNAME2 and OWNADDRESS must never be requested. Every query names its output fields explicitly, and no query uses an open field list on that layer [MR-06].
- **Floor area.** The plan forbids it as a roof proxy. No input finding confirms a floor-area field, so this exclusion is a design rule, not a checked field.
- **Generic placeholder shapes.** Use them only where a City polygon is missing or a height field is null, and never as a screening input [MR-24].
- **Bare-earth elevation.** USGS class 2 is bare-earth ground, not roof [MR-15]. Terrain says nothing about roof slope or area (see docs/research/map-imagery-terrain.md).
- **Proposed footprints.** Polygons with STATUS Proposed must never feed a range. The value "Modified" is outside the published STATUS domain and needs its own rule [MR-03].
- **County imagery services.** Pictometry viewing is the County's license, not MERK's [MR-18].

## Decisions for Carson

Decision for Carson: **Pitch policy.** Choose one of three options. (a) One disclosed assumed pitch. (b) A low and high band, with the two pitches drawn from Carson's own job history. (c) No numeric range until a pitch source is validated [MR-13, MR-14, MR-15]. Recommendation: whichever option is chosen, print the pitch on every output and never label it as measured.

Decision for Carson: **Low and high formula shape.** Option one varies pitch, waste and rate together. Low = footprint x m_low x (1 + waste_low) / 100 x rate_low, and High is the same with the high values. Option two varies only the entered rate band at one assumed pitch. Every parameter is contractor-entered and labeled. The formula shapes come from the research summary, and no values are proposed here [MR-13, MR-20].

Decision for Carson: **Overhang handling.** Either ignore eave overhang and say so on every output, or add a contractor-entered eave allowance per linear foot of footprint perimeter. IKO's rule covers roof-over-roof overlaps only, so a perimeter allowance has no published basis here [MR-14].

Decision for Carson: **Footprint source.** The City layer is the only source with a per-building height, but its resale sentence is unresolved [MR-07]. Microsoft Global ML carries height estimates under CDLA Permissive 2.0, but Sioux Falls heights are unchecked [MR-09]. Microsoft US, Overture and OSM are ODbL, with share-alike and produced-work duties [MR-12]. Choose the pilot source, or pilot with no footprint source until the rights answer arrives.

Decision for Carson: **Which STRUCTURE codes join the collective roof automatically.** One option: principal codes such as 110, 121, 122, 210 and 220 join by default, accessory codes 190 and 290 are offered as add-ons, and STATUS Proposed is always excluded. Codes 130 (accessory housing unit) and 140 (manufactured housing) also exist and need a decision [MR-03, MR-23].

Decision for Carson: **Rights posture for customer outputs.** Is CC BY 4.0 attribution to the City of Sioux Falls acceptable in the UI and in customer-facing outputs? Should ODbL sources stay out of the pilot until legal review of share-alike and produced-work duties? This is a question for counsel, not a conclusion of this research [MR-07, MR-12].

Decision for Carson: **Lidar pitch feasibility test.** Fund a separately approved, compute-only test on one 2020 tile, with no provider fees [MR-15, MR-16]. Roofs built or replaced after 2020 will not match, so the test checks the method, not current roofs [MR-15]. The alternative is to wait for the Google Solar and paid-provider comparison in docs/research/providers.md.

## Questions only Carson can answer

1. Can you provide measured roof areas and pitches from a few past Sioux Falls jobs, from your own records and without customer data? Those would let the screening estimate be checked against real roofs without buying measurement reports. The research summary asks this, and no finding supplies it.
2. Below what footprint area, or above what story count, should screening show "no amount, reason shown" instead of a range? NUMBERSTORIES is populated on nearly every row [MR-02].
3. Do you authorize a question to the City's published contact on whether CC BY 4.0 permits display and storage of the footprint layer in a paid contractor app, given the resale sentence? The plan does not allow MERK to contact the publisher without that authorization (see docs/research/map-imagery-terrain.md, City GIS section) [MR-07].

## Decisions this informs

Decision numbers are listed with the findings they draw on; titles are in docs/decisions/decision-register.md.

- Decision 3: imagery and paid alternatives [MR-01, MR-05, MR-08, MR-09, MR-10, MR-12, MR-18].
- Decision 4: data rights and share-alike [MR-05, MR-06, MR-07, MR-12, MR-22].
- Decision 5: measurements and their sources [MR-01, MR-02, MR-04, MR-15, MR-16, MR-17, MR-24].
- Decision 6: STATUS and date validation [MR-03].
- Decision 7: how multiple structures are handled [MR-01, MR-03, MR-05, MR-06, MR-23].
- Decision 8: roof area and pitch method [MR-02, MR-04, MR-13, MR-14, MR-15, MR-16, MR-17, MR-21].
- Decision 9: roof age and history. The City inspection-date field is a building-age surrogate, not roof age [MR-23].
- Decision 11: bundles and waste [MR-13, MR-19, MR-20].
- Decision 13: product coverage and accessories [MR-19, MR-20].
- Decision 22: map and 3D footprint use [MR-01, MR-02, MR-09, MR-10, MR-23, MR-24].

## Evidence ledger

| Finding | Claim | Status | Evidence class | URL | Retrieved UTC | Verdict |
|---|---|---|---|---|---|---|
| MR-01 | City publishes authoritative footprint layer, 100,308 features | verified | observed schema; observed aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5?f=json | 2026-11-02T03:31:44Z | Not refuted; count re-run by skeptic |
| MR-02 | Elevation and story fields populated above 99.8 percent; units and datum undocumented | partial | observed aggregate; official documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query | 2026-11-02T03:33:51Z | Not refuted; feet and NAVD88 remain inference |
| MR-03 | Capture-method and STATUS counts; OCCUPIEDDATE anomalies | verified | observed aggregate | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query | 2026-11-02T03:33:52Z | Not refuted; all figures matched on re-run |
| MR-04 | Services use wkid 32164 (ftUS), not EPSG:3455 | verified | observed schema; official documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5?f=json | 2026-11-02T03:31:44Z | Not refuted; County half not re-fetched (HTTP 403); area-unit point is inference |
| MR-05 | County offers parcels only, no footprint layer | verified | observed schema | https://gis.minnehahacounty.gov/minnemap/rest/services?f=json | 2026-11-02T03:28:54Z | Not re-observed; County host returned HTTP 403 to skeptic; agent's saved files consistent |
| MR-06 | City Parcels layer exposes owner-name and owner-address fields | verified | observed schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/1?f=json | 2026-11-02T03:31:45Z | Not refuted |
| MR-07 | City license is CC BY 4.0, with an accuracy disclaimer | verified for license text; resale rights unresolved | official documentation | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/iteminfo?f=json | 2026-11-02T03:31:45Z | Refuted in part: resale sentence omitted from finding; implication weakened and correction applied |
| MR-08 | Microsoft US Building Footprints is ODbL; 661,311 South Dakota polygons | verified | official documentation | https://github.com/microsoft/USBuildingFootprints | 2026-11-02T03:29:00Z | Not refuted; archive status from page banner only |
| MR-09 | Microsoft Global ML footprints are CDLA Permissive 2.0, with height estimates | verified | official documentation | https://github.com/microsoft/GlobalMLBuildingFootprints | 2026-11-02T03:34:00Z | Not refuted; medium confidence; archive flag not confirmed |
| MR-10 | Overture buildings theme is ODbL; schema fields | verified | official documentation | https://docs.overturemaps.org/guides/buildings/ | 2026-11-02T03:29:00Z | Not refuted; Overture and Microsoft license labels conflict, recorded |
| MR-11 | OSM building count blocked; import history | blocked | blocked; official documentation | https://overpass-api.de/api/interpreter | 2026-11-02T03:30:07Z | Not re-verified (no verdict supplied) |
| MR-12 | ODbL attribution, share-alike and produced-work duties | verified | official documentation | https://opendatacommons.org/licenses/odbl/1-0/ | 2026-11-02T03:36:00Z | Not refuted |
| MR-13 | Pitch multiplier table from sqrt(rise^2 + 12^2) / 12 | verified | official documentation | https://www.iko.com/na/wp-content/uploads/sites/8/document-library/Estimating-How-Much-Roofing-Is-Required.pdf | 2026-11-02T03:33:55Z | Refuted in part: IKO table has no 3/12 row; 7/12 and 11/12 rounding differs; corrected |
| MR-14 | Overhang and overlap rules; footprint edge undocumented | partial | official documentation | https://www.iko.com/na/wp-content/uploads/sites/8/document-library/Estimating-How-Much-Roofing-Is-Required.pdf | 2026-11-02T03:33:55Z | Not refuted (medium); wording tightened; status stays partial |
| MR-15 | USGS 3DEP QL2 lidar covers downtown; specification and classes | verified | official documentation; observed record | https://index.nationalmap.gov/arcgis/rest/services/3DEPElevationIndex/MapServer/8/query | 2026-11-02T03:33:53Z | Not refuted; class list from vendor metadata, not point data |
| MR-16 | USGS data public domain; EPT anonymous access | verified | official documentation; observed schema | https://registry.opendata.aws/usgs-lidar/ | 2026-11-02T03:34:00Z | Not refuted |
| MR-17 | Google Solar per-segment pitch and area fields | verified for schema; metering and pricing unverified | official documentation | https://developers.google.com/maps/documentation/solar/reference/rest/v1/buildingInsights/findClosest | 2026-11-02T03:34:00Z | Refuted in part: cited page is silent on pricing and metering; commercial terms unverified |
| MR-18 | Nearmap AI and EagleView are paid alternatives | not run | official documentation; observed schema | https://www.iko.com/na/blog/how-many-shingles-in-a-bundle/ | 2026-11-02T03:34:00Z | Not re-verified; no vendor pages run |
| MR-19 | Square is 100 sq ft; bundle and coverage figures are product-specific | verified | official documentation; observed record | https://www.iko.com/na/blog/how-many-shingles-in-a-bundle/ | 2026-11-02T03:34:00Z | Not refuted; Owens Corning PDFs re-downloaded and matched |
| MR-20 | Waste ranges and hip and ridge counting | partial | official documentation; unavailable; blocked | https://www.iko.com/na/wp-content/uploads/sites/8/document-library/Estimating-How-Much-Roofing-Is-Required.pdf | 2026-11-02T03:33:55Z | Not refuted; Owens Corning and GAF unverified |
| MR-21 | NIST foot definitions and survey-foot retirement | verified | official documentation | https://www.nist.gov/pml/us-surveyfoot | 2026-11-02T03:34:00Z | Not refuted; 2 ppm figure is computed, not NIST's |
| MR-22 | County terms page unreadable | blocked | blocked | https://www.minnehahacounty.gov/termsConditions/termsConditions.php | 2026-11-02T03:37:18Z | Not re-verified (no verdict supplied) |
| MR-23 | Structure points and STRUCTURE code domain | verified | observed schema | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/3?f=json | 2026-11-02T03:31:44Z | Not refuted |
| MR-24 | Height fields usable for map context | partial | observed aggregate; inference | https://gis.siouxfalls.gov/arcgis/rest/services/Data/Property/MapServer/5/query | 2026-11-02T03:33:51Z | Refuted: downgraded from verified to partial |

_Drafted by a writer agent from research results on 2026-11-02; reviewed before commit._
