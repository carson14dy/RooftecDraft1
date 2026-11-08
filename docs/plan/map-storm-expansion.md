# Map and storm expansion (MX): feature matrix, sources and sequencing

| Field | Value |
|---|---|
| Asked by | Carson DeYoung, 2026-11-08, in session https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS ("Build the Rooftec storm and property map") |
| Status | Addendum to [plan revision 19](rooftec-plan-rev19.md). Revision 19 stays the active plan; this file records what Carson's request changes, in what order, and what still needs his decision |
| Research | Three read-only passes on 2026-11-08: the repository's rules; building and address sources; weather sources and the two competitors' public pages. Every source fact below was read from a primary page or a live query on that date |

## 1. What Carson asked for, and what it changes

Carson asked for a storm-and-property map that matches the useful parts of HailTrace and Hail Recon, built as Rooftec's own code on permitted data, starting with Sioux Falls:
- a selectable dot for every identifiable residential building, from a shared, source-backed index kept apart from each company's private records;
- storm layers (hail, wind, tornado) with reported events kept apart from radar estimates and forecasts;
- canvassing: statuses, notes, assignments, area selection, map and list together;
- a property drawer that links to the shared property record, and create-or-open of a lead from a dot;
- a roof-age candidate signal from permits.

**Revision 19 rules this request changes** (Carson's decision of 2026-11-08, recorded here and in CHANGELOG.md):

| Rule in revision 19 | Where | Now |
|---|---|---|
| "Leave alone: … storm-to-contact lead lists and canvassing kits" | plan §3, line 176 | Canvassing is in scope: statuses, notes, assignments, area selection and territories on the map. Still no contact data (next row) |
| Weather is post-pilot (§15, milestone P08); the five-year hail list ships in T16 only "if Carson confirms" | plan §15, lines 730–774; T16, line 758 | Storm layers and a property's storm history are confirmed for contractor screens, labelled as below. They are built on the MX track (§8), which never delays the pilot's tasks |
| Weather research question 4: radar-estimated hail in contractor screens? | docs/research/weather.md | Yes for NOAA MRMS, labelled "radar-estimated" and kept apart from reports. NCEI's Event Footprint Catalog stays out ("informational and research purposes only") |
| LP3's "number of years Carson sets" | plan line 373; docs/spec/permits-lead-source.md open item 3 | 10 years (Carson: "roofs over 10 years old should be lead candidates"; "Do not ask me to decide the threshold again"). Reconciled in §6 |

**Rules this request keeps** (Carson's message repeats each):
- No owner enrichment, owner-occupancy targeting, private contact data on public maps, or autonomous prospect outreach (plan §6, line 323). No homeowner names, phone numbers or emails are added.
- A dot never creates a lead and never says a house is damaged. A storm intersection is a reason to investigate, never proof (W11: "radar-estimated hail likely near here on this date", never "this roof was hit").
- Unknown is not zero. Missing coverage is never shown as "no storm" or "safe".
- Only measured or entered values reach a customer document (R8, invariant 3): radar estimates, inferred roof ages and index matches stay internal.
- Named fields only, never `outFields=*`; no owner, contractor or contact fields (§5, §6).
- City of Sioux Falls address, footprint, parcel and permit data are not bulk-stored or republished until the City answers (W10, G14; the inquiry is still unsent).
- Nothing that costs money, no new accounts, no personal data sent to a new provider, without Carson's approval.
- The release freeze (W2/R7): once a pilot job is between Agreement and Closeout, layouts and workflows stay as they are.

## 2. What works today (verified 2026-11-08 on main at d3968ef)

- **Map:** MapLibre with Rooftec's own street style on OpenFreeMap tiles (PR 22), and a Street / Aerial photo switch showing USDA NAIP 2023 with its flight date and a building check (PR 23).
- **Address search:** City locator first (display only, its coordinates never stored), Census Geocoder as the stored fallback, and a manual pin (T6, F1).
- **Company properties:** one dot per company property, as one DOM marker each (`app/components/MapView.tsx`); this does not scale to a citywide layer and is replaced for the index (§8, MX2).
- **Create-or-open:** `POST /api/projects` is idempotent, with duplicate warnings (DUP-1, DUP-2 within 15 m, same phone or email); Owner/Admin only (T7).
- **Property record:** structures, sections, roof history with sources, and projects (T6).
- **The Cream restyle** of every screen to Carson's templates (PR 24) merged on 2026-11-08 at 16:30 UTC. MX's screens are built on it (§8).

## 3. Feature matrix

Status: **Working** (in the app now) · **Build now** (permitted data, no money, no new account) · **Needs decision** (a licence, a provider, spending, or Carson's choice) · **Not feasible yet**. Competitor columns are what each advertises on its public pages (2026-11-08); accuracy was not judged.

| Ability | HailTrace | Hail Recon | Rooftec plan before today | Status | Notes |
|---|---|---|---|---|---|
| Street map and address search | Yes | Yes | T6 | **Working** | City first (display only), Census fallback, manual pin |
| Aerial view with imagery date | Yes | Yes | T16 (NAIP) | **Working** | NAIP 2023 (flown 2023-09-19 over Sioux Falls), view only. Sharper Esri imagery: **Needs decision** (ArcGIS account, possible charges) |
| Locate me | Yes (apps) | Yes (apps) | — | **Built (MX2)** | Browser location, only after the user allows it; never stored |
| Full-screen map, and back (Carson, 2026-11-08) | Apps | Apps | — | **Built (MX2)** | The browser's full screen where it allows one; iPhone Safari has no full screen for a page element, so there the map fills the window. The same button, or Esc, returns to the normal screen |
| A dot for every residential building | Property data from Cole (licensed) | Address markers | T16 footprints (internal) | **Built (MX1, MX2)** | USA Structures: 90,313 residential buildings in the service area (62,939 in the city box), without addresses (the free address sources are the City's data). 89.2% confirmed by Microsoft's footprints; 6,813 residential without one are candidates to check; manual pin stays |
| Property drawer from a dot | Yes | Yes | T6 panel | **Built (MX2)** | Shows what is known and says what is unknown |
| Create or open a lead from a dot, no duplicates | Lead lists | — | T7 | **Built (MX2)** | Through the existing T7 path and its duplicate checks, plus one property per building per company |
| Hail and wind spotter reports | Ground-truth reports | Spotter reports | §15 (P08) | **Built (MX3)** | NOAA SPC daily reports (raw from 2004), SPC database 1955–2025; preliminary until NCEI publishes |
| Radar hail estimate (swath) | Meteorologist-drawn maps | 10-level radar swaths | §15 (P08) | **Partial (MX3)** | NOAA MRMS MESH daily maximum from 2020-10-14, ~1 km cells; −1 and −3 carried as such. One shade, "above zero", until the hail bins (WX-1) are set |
| Meteorologist-drawn swaths, star ratings, certified reports | Yes ($150 reviewed, $1,000 certified) | Forensic-level claims | Plan leaves meteorologist QC alone | **Not feasible yet** | Needs a meteorologist; never claimed |
| Hail history before Oct 2020 as grids | To 2010 | "Over four years" | — | **Partial** | Reports go back to 1955. Gridded MESH: MYRORSS 1998–2011 only; 2012 to Oct 2020 has no public NOAA grid archive (W11's disclosed gap) |
| Tornado paths | Yes | — | §15 | **Partial (MX3)**: start points shown as reports; end points stored, path lines not yet drawn | NCEI Storm Events tracks: **Needs decision** (ledger row unresolved; NCEI asks for a citation) |
| Live warnings and forecast outlooks | Live forecast | Push alerts | §15 | **Build now** | NWS alerts with polygons (kept only seven days by NWS, so Rooftec stores what it shows); SPC day-1 outlooks |
| Storm date and severity filters; several storms at once | Yes | "Storm Stack" | §15 | **Partial (MX2)** | Kind, period and reported hail size on the stored events; one storm day at a time (several at once not built) |
| A property's storm history | Impacted assets | Hail impact | T16 (five-year list), §15 | **Built (MX2)** | Reports within a set distance, and the MESH cell value, each labelled |
| Select properties inside a storm footprint or drawn area | Canvassing regions | Find hail in map | — | **Built (MX4)** | Selection only; it never creates leads. By the map's view, a territory, or within 0.5 to 3 km of a storm day's reports; a radar-area selection waits for the hail bins (WX-1) |
| Canvassing statuses, notes, activity | Custom pins, pipeline | Status filters, leaderboard | "Leave alone" (§3) | **Built (MX4)** | Company-scoped; "Do not knock" and no-soliciting are permanent (LP3); a door-knock outcome needs a peddler licence on file (W6) |
| Assignments and territories | Regions | Sales territories | — | **Built (MX4)** | Owner/Admin assigns; territories are a map view's box for now (no free drawing); no live location tracking |
| Live team tracking, leaderboard | — | Leaderboard | — | **Needs decision** | Employee location tracking raises privacy questions |
| Navigation to an address | Apps | Apps | — | **Built (MX4)** | Apple Maps and Google Maps links with the building's position only; no paid routing |
| Address monitoring alerts (email or push) | Yes | "Within 15 minutes" | W12, P08, owner's own addresses only | **Foundation only** | Email needs a sender service (**Needs decision**: account and cost); browser push needs no paid service but is not built until Carson asks |
| Branded storm report for a property | $40–$1,000 reports | Hail impact reports | W5/W11 | **Foundation only** | Never called expert or certified; radar values never print on a customer document |
| Homeowner names, phones, emails | Via OneClick Code | "Contact data on-demand" | Ruled out (§6) | **Not built** | Rule kept; would need a licensed provider, money and Carson's decision |
| Year built, owner, roof age from vendors | Cole data | — | YEARBUILT is never roof age | **Not built** | Owner fields never requested |
| Roof age from permits | — | — | LP2/LP3 (City permits) | **Rule built, inactive** | City permit rights unresolved (§6) |
| Bulk export of lists | Lead lists | — | — | **Built (MX4)** for company records | The canvass CSV: positions from the index with its CC BY credit, no address or contact |
| Native phone apps | iOS, Android | iOS, Android, Mac | Web app (PWA) | **Not planned** | The web app works on phones |
| Roof measurement or pricing from imagery | RoofTrace | — | §16, licensed only | **Not feasible yet** | NAIP can check an outline, never a pitch (plan §5) |

## 4. Sources reviewed

### 4.1 Buildings and addresses

**Main finding:** the City of Sioux Falls' own address and building data has already been republished under other names. Most "alternative" sources are the City's data, so revision 19's rule (no City data stored until the City answers) keeps them out too.

| Source | What it gives in Sioux Falls (bbox −96.85, 43.46, −96.60, 43.62) | Licence (verified 2026-11-08) | Use in MX |
|---|---|---|---|
| **FEMA / ORNL USA Structures**, Phase 3, data current to 2026-09-13 (FEMA S3 `SD_Structures_20260913.zip`; Esri Living Atlas item 0ec8512a…, `USA_Structures_View/FeatureServer/0`) | **71,896 structures**, of which **62,949 Residential** (55,316 single family, 4,015 multi-family, 1,921 manufactured homes), 6,160 commercial, 1,046 industrial, 638 unclassified. Footprints with `UUID`, `BUILD_ID`, `OCC_CLS`, `PRIM_OCC`, `SEC_OCC`, `OUTBLDG`, `SQFEET`, `IMAGE_DATE` (2025-05-03 for 70,121), `PROD_DATE`, `VAL_METHOD`. `HEIGHT` is empty | Item: "Creative Commons by Attribution (CC BY 4.0)", credit "Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office"; the FGDC metadata says "Use constraints: None". Treated as CC BY 4.0: no share-alike | **The dot layer's source.** Its address fields (`PROP_ADDR`, `PROP_CITY`, `PROP_ZIP`) are not requested: the metadata says they come from the NAD, which is the City's data (next row). Population estimates are not requested. Occupancy was assigned partly from a commercial parcel set, so the class is shown as the source's, not a fact |
| USDOT National Address Database, release 2026-09-30 | 78,495 address points; every one has address authority "City of Sioux Falls South Dakota" | Public domain (17 U.S.C. § 105), "not intended for use as a mailing list" | **Out**: the City's data |
| Microsoft Global ML Building Footprints, release 2026-08-13 | 69,929 footprints, with height and confidence only (no id, class or address) | CDLA-Permissive-2.0 (no share-alike). The older US release was ODbL and is not used | **The independent coverage check** for USA Structures (§8, MX1), not shown to users |
| Overture Maps, 2026-10-21.0 | Addresses: the same 78,495 NAD points. Buildings: 96,478, of which 42,336 come from Esri Community Maps, which are the City's footprints ("shared by the City as open data") | Buildings ODbL; addresses per source | **Out**: City data and ODbL share-alike |
| OpenAddresses | `us/sd/city_of_sioux_falls` pulls straight from `gis.siouxfalls.gov` | No licence stated | **Out** |
| OpenStreetMap | 51,644 buildings (3,290 tagged residential), about 9,700 addresses | ODbL: storing it beside Rooftec's own records makes a derivative database used "publicly" by paying customers (share-alike) | **Basemap only** (the street style already shows it as a produced work) |
| US Census TIGER/Line 2026 ADDRFEAT (Minnehaha 46099, Lincoln 46083) | House-number ranges along street segments, not points | Not copyrighted; credit the Census Bureau | A later **inferred** address for a dot (interpolated along the street), labelled inferred and never printed on a customer document. Not in MX1 |

**What this means for the dots:** each dot is a building from USA Structures with its class, size, imagery date and source id, and **no address**, until either the City clears its data or a contractor enters one. Creating a lead from a dot keeps the existing address search (City display-only match, Census fallback) and the manual pin. The City inquiry (unsent) settles whether its addresses can be stored. The research found the City's addresses already published as public domain in the NAD and as CC BY 4.0 through Esri, which may favour reuse, but only the City can confirm that.

### 4.2 Storms

| Source | What it gives | Rights (verified 2026-11-08) | Use in MX |
|---|---|---|---|
| NOAA SPC daily storm reports (`spc.noaa.gov/climo/reports/YYMMDD_rpts_{hail,wind,torn}.csv`) | Spotter and NWS reports: UTC time, hail in 1/100 in, wind mph, F-scale, location, county, lat/lon to 0.01°; raw from 2004, filtered from late 2011; "All Reports Are Considered Preliminary" | NWS disclaimer: public domain, "may be used without charge for any lawful purpose"; no implied endorsement; NWS name and logo protected | Reported events, labelled preliminary |
| NOAA SPC severe weather database 1955–2025 (`spc.noaa.gov/wcm/data/`) | Hail (in), wind (kt), tornado start and end points, width and length; times in CST | As above (NWS) | Long history of reports; tornado paths as straight start–end lines |
| NOAA MRMS MESH on AWS (`noaa-mrms-pds`, `CONUS/MESH_Max_1440min_00.50/`) | Rolling 24-hour maximum estimated hail size, mm, 0.01° grid, every 30 minutes, from 2020-10-14; −1 missing, −3 no coverage | NOAA Open Data Dissemination: "can be used as desired"; credit "derived from NOAA MRMS", no implied endorsement | Radar estimate, cropped to the service area (plan line 766). Decoded in plain TypeScript on 2026-11-08: the 24 h ending 2025-07-10 12Z peaks at 34.4 mm (1.35 in) at 43.545, −96.805, matching an independent read and the spotter's 1.00 in that night |
| NWS API alerts (`api.weather.gov/alerts`) | Live warnings with polygons, `maxHailSize`, `maxWindGust`; only seven days kept | Open data, any purpose; a User-Agent is required | Live warnings, stored by Rooftec while shown |
| SPC convective outlooks (`products/outlook/day1otlk_*.lyr.geojson`, archive) | Forecast areas | NWS | Forecast layer, labelled forecast |
| NCEI Storm Events (`ncei.noaa.gov/pub/data/swdi/stormevents/csvfiles/`) | Event ids, begin and end points, magnitudes, sources; about three months behind | Ledger: unresolved (licence text not readable); the page asks to "cite dataset" | Adapter boundary only until the ledger row is settled |
| NCEI SWDI (nx3hail) | Radar hail-signature cell centres from 1992 | NOAA | Not used first: centre points, not swaths; a city-only box missed two confirmed hail days |
| NCEI Event Footprint Catalog | Hail footprints | "Informational and research purposes only" | Out (weather.md line 57) |

Attribution line for every storm layer: "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA."

## 5. Rules for every MX screen

1. **Three kinds of storm data, never mixed:**
   - *reported*: a spotter or NWS report, preliminary until NCEI publishes;
   - *radar-estimated*: an MRMS grid value, "radar-estimated hail likely near here on this date";
   - *forecast*: an SPC outlook or NWS warning.
   Each value shows its source, valid time, resolution and freshness.
   A storm day runs 12:00 to 12:00 UTC (6 or 7 a.m. in Sioux Falls), as SPC's report files and MRMS's daily grids do, and is named by the day it starts.
2. **Missing is shown as missing:** a cell outside radar coverage (MRMS −3), a date outside a source's archive, or a fetch that failed reads "no data" with the reason, never "no hail". MRMS −1 means no estimate was computed there (no qualifying radar echo); it is counted, and never read as "no hail" or as missing coverage (found on the real grids, MX3).
3. **A dot is an index entry, not a lead:** it shows its source, source id, release date and match confidence. A building footprint may be a garage or a duplex, and an address may have several buildings. The drawer says so, and nothing is inferred to fill a gap.
4. **Nothing reaches a customer document** from MX except entered or measured values.
5. **Company isolation:** the building and storm indexes are shared reference tables that any signed-in member may read. Canvass statuses, notes, assignments and leads are company rows under row-level security.

## 6. The roof-age candidate rule, reconciled

**Before today:** LP3 (plan line 373; permits-lead-source.md line 30) flags addresses "with no re-shingle permit since 2015, or a last permit older than a number of years Carson sets, plus a second signal (a recent wave nearby, a hail date, or building age, which is never read as roof age)". The second signal was required because "no permit since 2015" alone fits about three addresses in four (line 365).

**Carson's decision (2026-11-08):** roofs over 10 years old are lead candidates. The repository held no record of a 10-year decision, so this addendum and CHANGELOG.md record it from his message.

**The reconciled rule (built inactive):**
1. A roof's age is estimated only from the most recent matched permit that is a completed re-shingle: WORKCLASS = 'Reshingle' and status Finaled (plan line 380). An issued permit that never finaled is not completed work.
2. A property is an **age candidate** when that permit's completion date is more than 10 years before today. The age is labelled *inferred*: it never prints on a customer document and never reads as a confirmed roof age (LP2, R8).
3. **No matched permit means the age is unknown, not old.** "A missing permit never means no work, no damage or a known roof age" (Dec. 9, line 414). This replaces "no re-shingle permit since 2015" as a trigger. That trigger was the reason a second signal was required, so the second signal becomes an optional filter (a hail date nearby, a permit wave) rather than a gate.
4. An unmatched or conflicting permit goes to a review list. YEARBUILT is building age and is never used as roof age.
5. **Not active.** The City's permit layer is not cleared for storage or display in a paid product (ledger line 21; the inquiry is unsent). The rule ships as tested domain code with the City adapter switched off, and the screen says "Roof age: unknown (permit source not yet cleared)".

## 7. Design

- **Visual foundation:** Carson's template 9 (Productivity, Cream): ivory ground, ochre fills with charcoal text, icon-tile cards, compact progress and count tiles. Template 3 (Maps): search row, results list beside the map, Layers / Satellite / Street chips, a summary bar with "+ Project", and the line "A map pin is not a verified building match."
- **Navigation:** the nine items of PR 24 (Dashboard, Pipeline, Maps, Calendar, Planner, Aerial Imagery, Documents, Productivity, Settings). MX lives under Maps.
- **Controls:** compact visible tiles and chips for filters (storm type, date range, size bins, status), not scroll wheels; 48 px touch targets; keyboard reachable; desktop first, usable at 390 px.

## 8. Sequencing

The five-job pilot and its milestones stay as they are: T15, T10, T16 and T17 before job 1 (CURRENT_STATE "Next"; the Cream restyle, PR 24, is merged). MX runs beside them, as bounded tasks, one pull request each:

| Task | What | Depends on | Pilot effect |
|---|---|---|---|
| MX0 | This addendum, the ledger rows and the decisions record | — | None |
| MX1 | Shared building index: source adapter, import, coverage audit, viewport query, tests at city scale | MX0 | Feeds T16's footprint step |
| MX2 | Dot layer, property drawer, create-or-open from a dot, manual pin fallback, the full-screen button | MX1 (PR 24, the Cream Maps screen, is merged) | Changes the Maps screen |
| MX3 | Storm adapters (SPC reports and database, MRMS MESH, NWS alerts, SPC outlooks), storm layers, filters, property storm history | MX0 | Feeds T16's hail list |
| MX4 | Canvassing: statuses, notes, activity, assignments, territories, area and storm selection, map and list, navigation link, export of company rows | MX2 | Changes the Maps screen |
| MX5 | Roof-age candidate rule (inactive until permit rights clear); alert and report foundations | MX3 | None |

**Release freeze:** MX2 and MX4 change a layout and a workflow. They must merge before the first pilot job reaches Agreement, or wait until every pilot job is closed out. Neither may delay T15, T10, T16 or T17.

## 9. Decisions for Carson

Each is built around and listed; none blocks the rest.

1. **Building source:** USA Structures as the dot layer, treated as CC BY 4.0 with the ORNL/FEMA credit, its City-derived address fields left out; Microsoft's footprints as the coverage check only. This replaces T16's "Microsoft footprint stored" with USA Structures, which carries ids and building classes. Carson confirms.
2. **City addresses:** the NAD and Esri already publish the City's addresses and footprints openly. A question added to the unsent City letter asks whether that settles storage and display in a paid app.
3. **Who may canvass:** built as proposed:
   - Owner/Admin: everything;
   - Estimator: sees dots and storms and records canvass statuses and notes, but cannot create leads (T7 keeps creation Owner/Admin);
   - Crew: no Maps access.
4. **Canvass statuses:** proposed defaults are Not visited, No answer, Not interested, Interested, Inspection booked and Do not knock. Do not knock and a no-soliciting sign are permanent for that company (LP3).
5. **NCEI Storm Events:** the ledger row stays unresolved until Carson accepts NOAA's "cite dataset" terms as sufficient.
6. **Alerts by email:** need a sender service (an account and possible cost).
7. **Esri imagery:** needs an ArcGIS account and approval of possible charges.
8. **Live team tracking and a leaderboard:** not built until Carson decides.
9. **The NWS User-Agent:** NWS asks for contact details. Rooftec sends its name and app address, with no personal email, unless Carson chooses one.
10. **Radar hail bins (WX-1):** coarse edges for radar estimates, proposed at 1 in and 2 in. They are provisional until Carson confirms, and no bin is drawn while they are unset. **Found on real data (MX2):** without bins, a radar value can only say "above zero", and that is most storm days. One Sioux Falls house had 12 storm days above zero in 2025: 0.9 to 17.2 mm on eleven of them, and only July 9 (34.4 mm, about 1.35 in) over 1 in. On July 9 the whole city is above zero, so a single shade covers every house. Until the bins are set, the screens say "radar estimate above zero: any size, even a trace" and never "hail likely".
