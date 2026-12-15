# Rooftec map toolbar and map layers: build spec

| Field | Value |
|---|---|
| Date | Saturday 2026-11-28 |
| For | Carson, to confirm before the build ([map-toolbar.md](map-toolbar.md) §10.3, step 3) |
| Replaces | The reconciled spec of the same morning (session scratch). This version applies three verifier passes (design citations, plan and brain citations, completeness) and the engine research of 2026-11-28 (GeoLibre architecture and features, draw and measure libraries, data feasibility, the offline MapLibre spike, repo fit, the GeoLibre self-host build and run, and their size, compatibility and licence checks). It then applies a second round of three verifier passes (citations, rules, decisions); §12.2 records where a verifier was only partly right |
| Target | The Maps screen of the build plan (pinned `design/canvas/v1/Maps.dc.html`), shown first in the Maps section of the "Rooftec Draft 1" artifact, then on the AWS server as the fully live map |
| How to read it | Each item gives its wording, its behaviour, the source that governs it (file and line) and a status word. Section 13 lists the questions only Carson can answer |

---

## 0. How this spec decides

### 0.1 Carson's newest decisions (they win over every older source)

| Date | Decision | Carson's words | Source |
|---|---|---|---|
| 2026-11-25 | The tools are called the **map toolbar**, kept apart from "toolkit" (the background registry of outward tools) | "I still like that idea. But we will keep the wording separate. Like toolbar instead of toolkit." | map-toolbar.md l.5; brain `05 Decisions/2026-11-25 Map toolbar on a tool rail.md` l.14 |
| 2026-11-25 | **All four tool groups:** storm tools; draw and select; filters and heatmap; measure tools | (answer to "Which tools first") | map-toolbar.md §1 l.17; brain decision l.25–29 |
| 2026-11-25 | **A floating tool rail:** "a slim vertical bar of tool icons on the map's left edge, one tool active at a time, its options in a small panel" | (answer to "Where the tools sit on desktop") | map-toolbar.md §1 l.18; brain decision l.30 |
| 2026-11-25 | **Measure tools**, knowing they change a rule | "results would be rough and internal only" | map-toolbar.md §1 l.20, §4 l.73 |
| 2026-11-25 | Desktop first, the phone later | "a full toolkit integrated into the map on the desktop first then the mobile app when time comes" | map-toolbar.md l.5; brain decision l.19 |
| 2026-11-25 | Base: "The new layout first" (the three-toolbar branch) | — | map-toolbar.md §1 l.16. **Replaced on 2026-11-26** (next row) |
| 2026-11-26 | **Base:** the Maps screen from the build plan (the pinned design as the draft and the app plan build it), not the three-toolbar branch | "pull the maps we talked about earlier in our build plan" | map-toolbar.md §10.1 l.170; CHANGELOG.md l.26; brain decision l.35 ("This settles the open base question") |
| 2026-11-26 | **Where it shows first:** the Maps section of "Rooftec Draft 1" (the static draft build of A1b) | "Put it into our Rooftec draft 1 artifact maps section" | map-toolbar.md §10.1 l.171 |
| 2026-11-26 | **Wording and layers:** build to what the plan, the design and the brain already decided | "I think we decided on what everything would say in the map toolbar and how it would work and which base layers and other layers to have", "Or it's in our brain" | map-toolbar.md §10.1 l.172; brain decision l.36 |
| 2026-11-26 | **Engine:** GeoLibre | "I think we should use geolibre instead of maplibre", "Geolibre is better for what I want then just maplibre" | map-toolbar.md §10.1 l.173; brain decision l.37 |
| 2026-11-26 | GeoLibre is trusted: its code may be built and run | "You can trust geolibre", "It's mit licensed" | map-toolbar.md §10.1 l.174 |
| 2026-11-26 | **The fully live map** (current tiles, City records, live warnings) comes with the AWS server, and getting it there is the session's job | "Then we might have to wait until we push it to the AWS server", "But that's going to be your role" | map-toolbar.md §10.1 l.175; brain decision l.38 |

**How the engine decision is read here.** Carson's literal words are "use geolibre instead of maplibre". GeoLibre is itself a MapLibre app: in the 2026-11-28 self-host test its embed API's `getRenderer()` returned "maplibre". This spec reads the decision as **option 5** of the engine research: GeoLibre's MIT parts on Rooftec's own MapLibre map, with Rooftec's rail and the pinned wording (§11). Read literally, the words also touch G1 ("MapLibre with OpenFreeMap"). G1 holds until Carson approves a CLAUDE.md edit (§0.2); option 5 keeps MapLibre with OpenFreeMap, so it needs none. The reading is Carson's to confirm (§13, decision 1).

**Older Carson decisions that still bind the map:** 2026-11-08 (the MX request: canvassing in scope, storm layers, NOAA MRMS radar hail, a full screen button, the 10-year roof-age threshold; §6.4); 2026-11-16 (Q2, Sales may create leads); 2026-11-17 (Q12 the live map, Q19 the credits, STM-1 to STM-4, W30, W31, W28, "Keep canvassing", the City records rounds 20 to 24); 2026-11-18 (the City waits until selling to customers); 2026-11-21 (D112, peddler licences); 2026-11-22 (D113, "Recommend on all").

**Foreman defaults are not Carson's answers.** Register rows W1 to W20 of 2026-11-17 were applied by the canvas foreman under Carson's permission to rework past answers ("I also give you permission to rework past questions and answers based off of the competitor research"; decision-register.md l.2018–2020). W15 and W18 read "Applied (a default)" and W8 reads "Applied (a default; Carson's 'no prices on productivity' kept)"; W19 reads "Applied (the six were an accepted proposal)"; W20 reads "Applied (our own detail; foreman's check only)" (l.2037, 2044, 2047–2049). They rank as plan rows, below Carson's own dated choices. W28, W30 and W31 (fourteenth round, "Recommended on all", l.2098) and STM-1 to STM-4 are Carson's own answers.

### 0.2 Precedence, highest first

**Above the list:** CLAUDE.md's guardrails and fixed stack (§0.4, R9 to R12) are hard limits. They change only when Carson approves an edit to CLAUDE.md. A dated Carson decision that conflicts with one of them is read as a request for that edit, and the limit holds until he approves it.

1. **Dated Carson decisions.** The newest wins. Sources: §0.1, the decision register, constants.md, CLAUDE.md quoting Carson, map-toolbar.md §1 and §10.1, and the brain decision note of 2026-11-25 with its 2026-11-26 update.
2. **The pinned design**, `design/canvas/v1/` (pinned 2026-11-25, read-only, 28 boards). It is the wording and visual contract. The live map area is an allowed pixel difference (Q12), and its credit lines are allowed differences by Carson's dated line (Q19; decision-register.md l.1906, B20b).
3. **The active app plan**, `docs/plan/rooftec-app-plan.md`, chiefly A41, 1.4a, 1.4i, 1.5 and 2.2.
4. **Older plans and specs:** rev19, map-storm-expansion (MX), docs/spec, the MX and map task records, foreman default rows, the superseded MERK register rows, and code built inside approved tasks. Visual choices a build session made on its own (colours, placement) count as session choices.
5. **DYT Brain notes.**
6. **This session's own proposals:** map-toolbar.md §3–§5 detail, the words in `app/map/tools.ts`, the "Maps: tool rail" mock-up of 2026-11-25 (Maps-Toolkit), and the engine research. These only fill gaps and are marked **Proposed**.

### 0.3 Status words

- **Decided:** a source above the session governs.
- **Proposed:** a gap the session filled. Carson confirms.
- **Open:** no source decides.
- **Conflict:** sources disagree. A resolution is given and Carson confirms it.

### 0.4 Rules that always hold. No line below may break them.

- **R1 Unknown is not zero.**
  - A missing aerial date reads "unknown".
  - A missing hail size reads "size unknown".
  - Past 150 m the pin distance is "unknown".
  - Failed storm data reads "Storm data is unavailable right now. That is not the same as no storms."
  - Outside radar coverage reads "no estimate, not “no hail”".
  - A failed warnings feed reads unavailable, never none (wording in O16).
  - A wind report whose speed the source gives as "UNK" reads "speed unknown" and is still shown (O9).
  - Outside the stored storm area the map says the data is not stored, never "no hail" (§5.3).
  - A count that covers only part of a shape says so ("the first 2,000 of {n}", or "{n} or more"), never a part shown as the total (C1).
  - A missing permit never means no work (pinned Maps.dc.html l.1922; rev19 Dec. 9, l.420). Outside City limits a view says "no permit source", never "no permit" (app plan 1.4i l.649).
  - A roof age is never shown without the word "inferred" (app plan A41 l.1751).
- **R2 Three storm classes are never mixed:** reported (spotter or NWS report, preliminary), radar-estimated (MRMS) and forecast or warning (SPC outlook, NWS warning). Each value shows its source, valid time, resolution and freshness (MX §5 rule 1). A radar grid's valid time is not the hail time (rev19 l.753).
- **R3 A dot is never a lead.** The wording is "A map dot is not a lead and not a verified building match." and "A selection is a list to look at. It never creates leads." A storm hit never claims damage: "A reason to look, not proof that any roof was damaged."
- **R4 Credits as each licence requires.** The exact licence line appears word for word inside the live map area and on a credits page. No third-party name appears anywhere else, and Settings keeps the neutral words (Q19, Carson 2026-11-17). If a credit line cannot be shown, the map area shows the design's "unavailable" state (A41 l.1750).
- **R5 No paid service, account or charge without Carson's yes** (CLAUDE.md Money and Accounts). Esri needs an ArcGIS account that Carson creates, and may bring charges past the free tier.
- **R6 City data follows the Public data guardrail in CLAUDE.md:**
  - Permit and parcel layers are copied whole into two behind-the-scenes stores; every other public source is asked for by named fields only, never `outFields=*`.
  - A refresh happens only when Owner/Admin presses the button, never on a timer.
  - What each role sees is limited.
  - No phone or email is taken from a public source.
  - No call or text goes to a contact taken from a permit or a parcel.
  - Mail needs Carson's yes.
  - Nothing is resold.
  - None of it goes into git, a fixture, or the static draft.
  - The new tools are checked against these lines: the walking order and Directions send no name or contact, and no lasso hand-off or export carries an owner, phone or email.
- **R7 Only measured values reach a customer.** Storm data, radar estimates, inferred roof age, index matches and map estimates never print on a customer document (R8, invariant 3).
- **R8 The word list:** no third-party names outside the two exempt places, and nothing labelled unfinished.
- **R9 Copyleft (W9, CLAUDE.md l.49–52):** GPL and AGPL tools run unmodified as separate server processes. The crew web app and every shipped client contain only permissively licensed code, and the licence list is kept current with each build.
- **R10 Git holds code, specs and synthetic fixtures only** (CLAUDE.md): no secrets, customer records, private photos, supplier costs, owner names or contact data from public sources, or vendor outputs. Public data never goes into git or a fixture. Packed map data is built into a git-ignored folder (§11.6).
- **R11 Fixed stack (G1, CLAUDE.md l.63–70):** MapLibre with OpenFreeMap, settled. It changes only by a CLAUDE.md edit Carson approves (§0.2).
- **R12 Release freeze (W2/R7, CLAUDE.md):** while any pilot job is between Agreement and Closeout, layouts and workflows stay as they are. No pilot job is in that span now (§11.1).

### 0.5 What was read

- Repository: the pinned design `design/canvas/v1/` with its ported logic in `app/ui/legacy` and `app/ui/generated`; docs/plan (rooftec-app-plan.md, map-toolbar.md, map-storm-expansion.md, toolkit.md, open-items.md, rev19); docs/decisions/decision-register.md; docs/spec/constants.md and permits-lead-source.md; docs/tasks (mx2 to mx4, map-aerial, map-style, mt0); app/map, MapView.tsx, draft/, scripts/licenses.mjs; toolkit/sources.json; CLAUDE.md; docs/research/map-toolbar-2026-11-26.md and map-imagery-terrain.md.
- DYT Brain, through `brain_find.py` and `graphify section`: the 2026-11-25 decision note and its 2026-11-26 update (decided by Carson, reviewed 2026-11-26, not rated); the tool notes for GeoLibre (evaluating, partly confirmed, reviewed 2026-11-26), OpenFreeMap (confirmed), OpenStreetMap (partly, 1 unchecked), USA Structures (confirmed), NOAA MRMS (confirmed), NWS cloud GIS services (evaluating), Esri, SPC outlooks and NAIP; 07 Shared Core. No reviewed date is over 90 days old. Open loops is working memory and is not used as a settled fact.
- The engine research and self-host test of 2026-11-28 (scratch folders named in §11), measured on this container.
- No memory notes were used.

---

## 1. Base layers

| # | Item | Decided wording (verbatim) | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| B1 | Map picture switch | group `aria-label="Map picture"`; buttons "Street", "Aerial photo" | First segment of the map's tool cluster. The pressed button is filled ink with white text (`aria-pressed`). The map starts on Street every time it opens, and the choice is not remembered. | Maps.dc.html KIT:MAP l.1209, kitMapState l.8373 (pinned). map-aerial.md l.63 records the same as a session choice, so the pin carries it | Decided. The built aria-label "Map view" (MapView.tsx l.380) loses to the pin |
| B2 | Street = live street map | (credits row) "Public street map data" | MapLibre with OpenFreeMap (G1, settled), using Rooftec's vendored Liberty style, kept byte for byte (tests/unit/map-style.test.ts l.10–25) with Rooftec's changes in code (`app/map/rooftec-style.ts`), "tuned toward the design's drawn map" (A41). Buildings are flat with an outline; no 3D buildings; house numbers from z17. **Proposed tuning targets, taken from the drawn map** (Maps.dc.html l.1179–1194, 8500): well #F1F4F7, built-up #E9ECF0, parks #E4EBE3, minor streets #D3DAE2, arterials #C9D2DB, interstates #B6C1CC (#E9ECF0 over aerial), river #8FB6DA | CLAUDE.md G1; Q12 "yes" (Carson 2026-11-17); A41 l.1746 | Decided (source, goal). The colour mapping is Proposed. The pastel recolour in the brain's Liberty note is superseded |
| B3 | Aerial photo = federal aerial survey | (credits row) "Federal aerial survey, flown September 19, 2023" | USDA NAIP 2023 image service: no key, no account, no cost, to z17. It is drawn over every drawn shape, roads included, and under the street names and house numbers (map-aerial.md l.36, l.61). B11 proposes keeping road lines and the river over the photo. Nothing is fetched until Aerial photo is pressed. View only: nothing traced or stored, and the app keeps no copy (Dec. 3; aerial.ts l.7–11). The measure exception is in §7. **Measured 2026-11-28:** the NAIP catalog under the city box lists 17 photos: 12 flown 2023-09-19 and 3 flown 2023-10-02 at 0.6 m, and 2 flown 2023-08-29 at 0.3 m; aerial.ts l.10 says 0.6 m only. **F2** (NAIP 2023 as the only imagery for tracing checks and 3D textures) is still "Needs Carson decision" | map-aerial.md l.8 (Carson approved 2026-11-08) and l.35–36; aerial.ts; rev19 Dec. 3; F2: rev19 l.1258, map-aerial.md l.89, CHANGELOG.md l.264 | Decided (the view). F2 is Open (an existing plan row, outside this build) |
| B4 | Aerial caption | "Aerial photo flown September 19, 2023 (about 2 ft per pixel). Check the pin is on the right building: roofs changed since then will not show." While loading or offline: "Aerial photo flown: {date} (about 2 ft per pixel). Check the pin is on the right building: roofs changed since then will not show." with {date} = "checking" or "unknown" | On the live map the date is the NAIP flight date for the place in view, asked again after each move. With no answer in 8 s it reads "unknown" and is never guessed (MapView.tsx 8 s abort, l.350). **Proposed:** where the photo in view is a 0.3 m photo, the pin's words take that photo's size ("about 1 ft per pixel") | Maps.dc.html l.1213, l.1219, l.8661 (pinned); MapView.tsx AerialCaption (mechanism); R1 | Decided. The built caption words "(USDA NAIP, about N ft per pixel)" lose: the pin's words are neutral, and a caption is not a licence line. The per-photo size is Proposed |
| B5 | Three zoom levels | Town, District, Roof (status lines in T8) | Pinned: three levels, Town (bubbles), District (dots) and Roof (footprints). "+" is disabled at Roof and "−" at Town. A tap at Town zooms to District. The map opens at Town view (kitMapV z 0, l.8373). *Superseded 2026-11-30 by constants.md MAP-1 (Carson, decision register part G): the live map opens at zoom 15 around the device's location, or the company's.* **Proposed live bands:** Town ≤ z13 (counted clusters, matching the built clusters to z13), District z14–z16 (one dot per building, matching the built dots from z14), Roof ≥ z17 (footprints). Proposed limits: "+" disabled at z19, "−" disabled at z10 (the draft pack's minZoom, §11.6) | KIT:MAP l.8366, l.8391, l.8410 (pinned); layers.ts | Decided (levels, words). The band numbers are Proposed |
| B6 | Esri imagery and basemaps | (if ever shown) "Powered by Esri" plus the service copyright line | **Off; not a source.** It needs an ArcGIS Location Platform account and key that Carson creates. It is metered past 2M tiles or 1K sessions ($0.15 per 1,000 tiles, $4 per 1,000 sessions, checked 2026-11-17). It is view only: no caching, export, tracing, AI extraction or 3D | CLAUDE.md Money and Accounts; map-aerial.md open item 2 (MX decision 7); brain Esri World Imagery and Esri ArcGIS basemaps notes. The MERK "conditional Esri" row is superseded | Decided off. Turning it on is Carson's call at any time |
| B7 | City imagery | — | **Not offered now.** The pinned Map picture group has only "Street" and "Aerial photo" (l.1209). rev19 §5 l.287 rules out City Nearmap 2016–2025 only as a draft (tracing) source ("grants Rooftec no use … so it is not a draft source"). The brain note on the City's older orthoimagery (evaluating, reviewed 2026-11-17) suggests the CC BY 1998–2014 years for history views only and Nearmap years as display-only. Sanborn 2026 is seen only inside Esri | Pinned Maps.dc.html l.1209; rev19 l.287; brain `03 Tools/City of Sioux Falls GIS - Older orthoimagery and Nearmap tiles.md` How 3–4 | Decided (not in the pinned Map picture). A history view of the 1998–2014 years is Open |
| B8 | Other imagery and tile services | — | None is built. Nearmap, Vexcel and Google tiles are paid and need Carson's yes. Stadia and MapTiler are paid fallbacks whose free tiers are non-commercial. CARTO and Apple MapKit are rejected. USGS ImageryOnly, NAIP Plus and EOX are ideas only. EOX Sentinel-2 cloudless is CC BY-NC-SA 4.0 for non-commercial use and needs EOX's paid licence for commercial use (EOX licence page, read 2026-11-28; GeoLibre's code comment calling it CC BY 4.0 is wrong) | brain tool notes; Money guardrail; engine licence check 2026-11-28 | Decided: none |
| B9 | Street map down | (failure panel, T13) | OpenFreeMap has no SLA, and no fallback or self-hosting is built. Self-hosting a planet or regional extract is the documented continuity path | map-style.md open item 2; docs/research/map-imagery-terrain.md l.9; brain OpenFreeMap How 4 | Open (§13, decision 11) |
| B10 | Map labels | Drawn map: Town: "Sioux Falls", "East side", "Brandon", "Harrisburg"; Town to District: "Big Sioux River"; every level: "I-29", "I-90", "I-229"; District to Roof: "W 41st St", "E 12th St", "S Minnesota Ave", "S Cliff Ave", "S Sycamore Ave", "E 10th St" plus the east-side street labels; Roof: "S Sycamore Ave", "S Cypress Ave", "S Hawthorn Ave", "S Linden Ave", "S Aspen Ave", "S Willow Ave", "S Birch Ave" | A label cut by the box edge, the tool cluster, a pin or a bubble is left out. On the live map the labels come from the street style, inside the allowed map area. **Proposed:** MapLibre's own label collision, with padding that keeps labels clear of the cluster and the rail | Maps.dc.html l.8427–8434, l.8488–8493; _shell.logic.ts l.2268–2269 (pinned) | Decided (drawn map). Live label padding Proposed |
| B11 | Aerial mode drawing | — | Pinned: in Aerial the street fills hide, the road strokes turn #E9ECF0 (from #B6C1CC), and the river, hail bands and wind line draw over the photo. In pin mode the tool cluster stays above the pin overlay and the aerial caption moves up. Built (session choice): the photo covers the street map's buildings and roads, with names and house numbers on top. **Proposed live layer order, following the pin:** photo over land and building fills; road lines drawn #E9ECF0, the river, the storm layers and the labels over the photo | Maps.dc.html l.1193–1199, l.8499–8500, CSS l.866–870; _shell.logic.ts l.2306 (pinned); map-aerial.md l.61 (built) | Conflict, resolved for the pin (Proposed) |

---

## 2. Overlay layers and their defaults

### 2.1 The Layers menu (Maps only)

- **O1 Decided** (pinned Maps.dc.html heading l.1926, menu container l.1925, pageState l.8541, pageVals l.8659 and l.8707).
  - The heading is "Layers", with a close button `aria-label="Close layers"`.
  - It lists five `menuitemcheckbox` rows, in this order: **"Building dots", "My properties", "Canvass status colors", "Storm reports", "Radar estimates"**.
  - All five start on.
  - "Storm reports" and "Radar estimates" show unchecked and disabled, with "Pick a storm day first", until a storm day is on the map.
  - The built menu headed "Show on the map", with three rows and "Building dots (residential)" (MapView.tsx l.394), loses.

| # | Layer | Decided wording | Behaviour and default | Governs | Status |
|---|---|---|---|---|---|
| O2 | Building dots | Maps footer "90,313 residential buildings in the index, May 2025 release, incomplete and without addresses."; offline "The building index is not loaded. Properties and pins still work." | On. It shows the public building index: counted bubbles at Town, dots at District, and footprints sized by footprint at Roof. Off or offline hides the dots and the index bubbles. On the live map it uses the app's building vector tiles; the source is USA Structures, still MX decision 1. The canvass status is feature state set in the browser, never in shared tiles. **Measured 2026-11-28:** USA Structures counts 90,313 residential structures in the service area (the pinned figure) and 62,949 in the city box (returnCountOnly queries) | Maps.dc.html l.8596, l.8601, l.8730 (pgIndexLine); layers.ts; MX §9.1 | Decided. The source confirmation is Open (§13, decision 7) |
| O3 | Count bubbles | Set bubble "{set name}: {n} residential buildings. Zoom in"; Town index bubble "{area}: {n} residential buildings in the index. Zoom in"; District "{area}, part {i} of 4: {n} residential buildings. Zoom in"; Roof "{area}, part {i} of 4: {n} residential buildings, counted, not drawn one by one" (a fixed `role=img` bubble, not a button) | Set bubbles are blue and index bubbles gray. On a coarse pointer a bubble is at least 44 px. On the live map, clusters are counted from the index (built: 8 × 8 cells per tile) and drawn with the pin's bubble look and words; the cluster paint follows GeoLibre's recipe (G6, §11.3). The pin keeps bubbles drawn with the hail bands (Canvass), so the built rule that counts step aside on a storm day loses | _shell.logic.ts l.2245–2256 (pinned); Maps.dc.html l.1205, l.8446, l.8450 | Decided (look, words). The live counting grid is Proposed |
| O4 | My properties | key "Saved property: the pin shows its step"; aria `{id}, {step name}, {address or place}` then ", draft location" **only on a draft pin**, then ". Open its panel" (on Maps, which has the pin hook) or ". Open the job" (pages without it, such as the Dashboard) | On. Each pin shows its step icon and its P-number digits. A draft pin has a gray ring (#5C6673) and the selected pin a blue ring (#2E6BFF). Pressing a pin opens the Saved property drawer (T23). Enter or Space on a focused pin presses it (a gap A41 fixes, open-items l.82) | Maps.dc.html l.8601, l.8455; _shell.logic.ts l.2257–2262, aria l.2261 | Decided |
| O5 | Canvass status colors | "Canvass status colors are off: every building shows in one gray." | On. Dots are coloured by door status (K2). Off: every dot turns #7C8794, the status rows leave the Map key, and the note shows | Maps.dc.html l.1225, CSS l.877–878 | Decided |
| O6 | Storm reports (points) | aria "{Kind} report, {size or 'size unknown'}, {day}, {time}. Open the report"; off: "report points are off in Layers" | On, but only with a storm day on the map. Each point is a round white mark with a slate ring and the kind's first letter (H, W, T), and it opens the report popover (S0b). **The size tile filters by the day's largest size, not each report's size:** while the day passes the tile, every hail point shows, size-unknown points included; when it does not, no hail point shows ("hail points show only while the row prints the hail count", D113.13). The size tile filters the pins as well as the list (D113, Carson 2026-11-22) | Maps.dc.html l.8592–8594 (pgRepsOn), l.8598–8600, l.8676; decision-register.md D113 l.2346 | Decided. The look rests on the pin alone (D113 covers only the filter). The built kind-coloured circles (blue, olive, red) lose |
| O7 | Radar estimates | bands "Under 1 in", "1 in to under 2 in", "2 in and larger"; off: "Radar estimates are off in Layers." | On, but only with a storm day on. Three nested shaded bands: slate rgba(71,85,105) at .10, .20 and .36, with the outer band dashed #475569. The steps are STM-1 = 1 inch and STM-2 = 2 inches. On the live map, MRMS MESH cells above zero are binned into the three bands. −1 cells (no estimate computed) and zeros are not drawn as a band, but −1 cells are counted and never read as "no hail" or as missing coverage (MX §5 rule 2); at such a spot the building drawer reads the pinned "No radar hail estimate at this spot." −3 cells are O8 | constants.md STM-1/2 and W30 (Carson 2026-11-17); Maps.dc.html MAP_HAIL l.2322, CSS l.805–806; MX §5 rule 2 | Decided. The binning method is Proposed. The built single purple "above zero" shade (#5B3A8E) and its words are stale; so are map-toolbar.md l.90 (one shade "above zero" until the hail bins (WX-1) are set) and its §9 item 4 (l.159, without the bins the stack shows "above zero" only) |
| O8 | Outside radar coverage | the Storm key covers it (K4) | Drawn **hatched**, never as no hail | brain NOAA MRMS Rules ("Draw no-coverage as hatched, never as no hail"; the rule comes from Montana Hail Watch D28, archived, not a dated Rooftec decision); MX §5 item 2 | Conflict, resolved Proposed: the built gray fill (#8A8172, layers.ts l.145) was the build session's own paint choice |
| O9 | Wind line | key "Wind 58 mph and over" | A 3 px teal line (#0E7490) for wind of 58 mph and over (STM-3). On Maps it shows when the day on the map has wind and the Wind kind tile is on. It has no Layers row. On Canvass it follows hail. **No live data source is named:** the design draws the track by hand and SPC wind reports are points. **Proposed for the live map:** every wind report shows as a W point; where the source gives the speed as "UNK" the point reads "speed unknown" (storm.ts keeps UNK as null, l.46, l.69). The 58 mph rule (STM-3) only decides which points carry the "58 mph and over" mark; it never hides a report. No line is drawn on the live map. Until Carson answers, the pinned line stays on the drawn map only | constants.md STM-3; Maps.dc.html l.8601, MAP_WIND l.2325; kit l.2232; R1; §5.3 ("unknown wind stays unknown") | Decided (look, threshold). The live source is Open (§13, decision 9) |
| O10 | Office | aria "Office, Sioux Falls"; key "Office" | On, on Maps and Canvass: a small navy diamond (#0F1B2A) with a white edge | _Shell.dc.html l.1173, CSS l.797 | Decided |
| O11 | Your position | aria "Your position. Shown, never stored or sent"; toast "Your position is shown on this map only. It is never stored or sent." | Shows only after Locate me is allowed (*since 2026-11-30, MAP-1: also when the browser allows location at opening*): a 16 px blue dot (#2E6BFF) with a white ring and halo | Maps.dc.html l.8597; PAGE:STYLE .pg-me | Decided |
| O12 | Watched past customers | key "Watched past customer, ringed" | While the day on the map has hail reports, watched pins within 3 km get an amber ring (#B45309) and are listed first under Properties. The block, buttons and drawer lines are in §5.5 | Maps.dc.html l.8634, l.8685; W18 (foreman default, 2026-11-17) | Decided (pin) |
| O13 | Opportunity Lead dots | key "Opportunity Lead" | Off on Maps and on Canvass (`leads: false`). The Dashboard draws its own lead marks | Maps.dc.html l.8601; Canvass.dc.html l.8590 | Decided |
| O14 | Canvass page map | — | Always shows building dots, index bubbles, hail bands, the wind line and the office. It has no saved pins, no marks and no Layers, Full screen or Locate me. Door-result tiles hide other dots. Its source preset is "Canvass" | Canvass.logic.ts l.105 (pinned) | Decided |
| O15 | Dashboard leads card | heading "Opportunity leads", link "Open Maps"; chip list `aria-label="Show on the map"`: "Office", "Leads", "Opportunity", "Storm day Nov 13", "Referral or call", "Website", "Booking"; tips "Hide {thing}" / "Show {thing}"; "{n} referral calls: no address yet, not on the map."; storm link "Open in Maps" (to `Maps.dc.html#storms=2026-11-13`); mark popovers "Open on the map", "File as a lead", "Match to a job"; rule "Every Interested door is an Opportunity Lead until it is filed or its status changes. A door marked Interested during a walk adds one (12 → 13)." | The kit's Map key is hidden and the chips replace it. The card shows when the viewer's Maps access is not none. It draws no building dots and no index (`buildings: false, index: false`). A41 wires the card to the live map | Artboard-brj7.dc.html l.1436–1438, l.1490, l.1492, l.2247, l.2260, l.2554; Artboard-brj7.logic.ts l.63, l.209–213, l.315–317 (pinned); A41 | Decided |

### 2.2 Layers added by the map toolbar

Carson chose these groups on 2026-11-25. Their wording is Proposed (§13, decision 3). **Where their switches sit:** the pinned five-row Layers menu is a pinned region outside the live map area, so a new Layers row needs the dated allowed-differences line (§13, decision 2). Until that line, each new layer's switch sits in the rail's panel inside the map box, and the Layers menu stays as pinned.

| # | Layer | Proposed wording | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| O16 | Weather service warnings | Layers row "Weather service warnings" (replaces the mock-up's "Live NWS warnings"; the word list bans third-party names outside the map area and credits page) | Off by default. Needs no storm day. Class: warning or forecast, never a report. Shown as issued, with no AI delay (rev19 l.756). Drawn as polygons plus a list, with the issue time on screen. The source is api.weather.gov alerts for area=SD; NWS keeps about seven days, so an adapter stores what it shows (map-toolbar l.91). The User-Agent names the app and its address, no personal email (MX decision 9, l.176). **Proposed lines** (the rule "Warnings read unavailable, never none" is not itself screen wording): feed down: "Weather service warnings are unavailable right now. That is not the same as no warnings."; feed answered with none: "No weather service warnings in effect for the area, checked {time}." Live only on the AWS server; the draft shows the first line. **Storage:** the stored warnings form a new shared table, so it needs an entry in tests/integration/table-guard.test.ts and a rule on who writes it; the shared storm tables there are all "written by the import, read-only to requests" (l.19–21). Because warnings are fetched when a map asks (app plan 2.2 adds no background job), a viewer's request would cause the write. Proposed: the server adapter is the table's only writer, named so in the guard entry, and no request can write a row directly | Carson 2026-11-25 (brain decision l.26 "live NWS warnings"; map-toolbar.md §5.1); MX §3 l.64 ("Build now", 2026-11-08) **against** app plan 2.2 l.757 ("Not built, because the canvas plan leaves it out: … live weather layers, live team locations") | Conflict, resolved for Carson's newer choice (the layer is built; §13, for information). Label, default and lines Proposed (§13, decision 3) |
| O17 | Storm outlook | Layers row "Storm outlook" (replaces "SPC outlook, day 1"), tiles Day 1 / Day 2 / Day 3 | Off by default. The categorical and hail areas carry the label forecast and the valid time. "Don't market on forecasts." Down (Proposed): "The storm outlook is unavailable right now. That is not the same as no storm risk in the forecast." The draft may show a labelled, dated outlook sample (§11.6) | Carson 2026-11-25 (brain decision l.26 "SPC outlooks"); brain SPC convective outlooks rules; same conflict with app plan l.757 | Conflict, resolved as O16. Wording Proposed (§13, decision 3) |
| O18 | Tornado paths | key "Tornado path: a straight line from start to end, not a damage path" | A straight line from the stored SPC start point to the end point, with width from the database where given. Follows the Storm reports layer and the Tornado kind tile. Needs a storm day | Carson 2026-11-25; map-toolbar.md §5.1 l.93 | Decided (layer). Wording and default Proposed |
| O19 | Heatmap of door knocks | "Show door-knock activity"; periods "7 days", "30 days", "Season"; "Your company's own door knocks only, placed at the buildings. No live location of anyone." | Off by default. Shows only the company's own canvass events, never another company's activity, and no live team tracking. Drawn with MapLibre's heatmap layer (GeoLibre's paint recipe, G6). **Proposed:** company-wide only, never filtered by a person (W8 keeps door counts per person to counts, "no location"). The heatmap API returns unattributed points only. **Guard, Proposed:** company-wide is not enough when one person does most of the knocking, because the map is then that person's route. So the server leaves out the most recent 48 hours, and it drops any cell where fewer than two people knocked in the period; it checks this itself and still returns no names. A period that shows nothing for that reason reads "Not shown: too few people knocked here in this period to show activity without showing one person's route." The one-knocker case is Carson's (§13, decision 6) | Carson 2026-11-25 (brain decision l.28); MX decision 8; decision-register.md W8/D48 l.2037 (foreman default) | Decided (exists). Wording, the no-person rule and the guard Proposed |
| O20 | Note pins | key "Note pin" | The company's own pins, drawn in a palette colour distinct from saved-property pins. The mock-up's pink is not in the palette | Carson 2026-11-25 (brain decision l.27) | Decided (exists). Look Proposed |
| O21 | Not on the map | — | Not built: live weather radar layers, live team locations, a leaderboard, the NCEI footprint catalogue (out: "informational and research purposes only") and NWS cloud-GIS live radar (a brain note, evaluating). Carson's 2026-11-25 choice names warnings and outlooks only, so the rest of the app plan's "live weather layers" line stands | app plan 2.2 l.757 (quoted exactly in O16); MX decision 8 (§9 item 8); MX §4.2 l.110; brain `03 Tools/NWS cloud GIS services.md` | Decided |
| O22 | Door results not sent yet | chip " · on a phone, not sent yet" | A result still on a phone has not arrived: the map keeps the record it replaces (W28) | _shell.logic.ts l.2230, l.2072 (pinned); decision-register.md W28/D68 l.2115 (Carson 2026-11-17) | Decided |

---

## 3. Legend and keys

| # | Item | Decided wording | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| K1 | Map key | `aria-label="Map key"`; entries in order: the door statuses (K2, while building dots show; Do not knock left out for the GC), "Saved property: the pin shows its step", "Opportunity Lead", "Office", "Nov 13 radar hail: under 1 in", "Nov 13 radar hail: 1 in to under 2 in", "Nov 13 radar hail: 2 in and larger", "Wind 58 mph and over", then the page's own entries | Each entry shows only while its layer is in the map's setup. On the live map "Nov 13" becomes the short date of the day on the map (Proposed: "{Mon D} radar hail: …"). **Design note:** the saved-property key swatch (.kit-pinkey) is #7A1FC2, the same colour as the "Come back" dot, so the two entries read alike; changing it needs a new pinned version | _shell.logic.ts l.2302–2303 (pinned) | Decided. The date substitution is Proposed. The swatch clash is Open |
| K2 | Door-status colours (seven) | "Not visited" #9AA6B3; "No answer" #B45309; "Not interested" #5C6673; "Interested" #2E6BFF; "Inspection booked" #FF6800; "Do not knock" #0F1B2A with a white diagonal slash; "Come back" #7A1FC2 | The same colours on every map: Maps, Canvass and the phone strip | _Shell.dc.html CSS l.786–787; BUILDING_STATUSES (pinned); W19 "Come back" (foreman row of 2026-11-17, "the six were an accepted proposal", l.2048) | Decided (pin). The built MX4 six (ochre and others) and the mock-up's six lose |
| K3 | General contractor and Do not knock | — | For the GC, Do not knock is left out of the key and tiles, the dot is the plain gray door colour with no slash, and the history never names it. Whether this still holds if he is given Maps or Canvass "Full" is open (open-items l.210) | D113 l.2346 (Carson 2026-11-22, "Recommend on all"; the accepted row: the General contractor does not canvass, so "Do not knock" is not named to him); D113.2 (pinned); fixtures/canvas/registry.ts l.430–433 | Decided |
| K4 | Storm key | `aria-label="Storm key"`: "Hail report, from a spotter or the weather service"; "Radar estimate (not a hail report). Outside radar coverage: no estimate, not “no hail”"; "Watched past customer, ringed" | Shows while a storm day is on the map, each entry only with its marks shown. When no-coverage cells are in view, the radar entry also shows the hatch swatch (Proposed) | Maps.logic.ts l.170–172 (pinned) | Decided. The built legend words "(a spotter or the NWS)" and "(NOAA MRMS)" lose under R8 |
| K5 | Key entries for live data and the toolbar | "Wind report, from a spotter or the weather service"; "Tornado report, from a spotter or the weather service"; "Tornado path: a straight line from start to end, not a damage path"; "Warning from the weather service (a warning, not a report)"; "Storm outlook (a forecast, not a report)"; "Note pin"; "Door-knock activity, your company's only"; "Outside the stored storm area: no data, not “no hail”"; "Wind report, speed unknown"; for several days: "Radar hail estimate: the highest of the days shown, each spot marked with its day" and "No radar estimate for {day}" | The Map key and the Storm key sit below the map box in the pin, outside the live map area. New entries there need the dated allowed-differences line (§13, decision 2); until then they show in the rail's panel inside the map box | session, built on the pin's phrasing (Maps.logic.ts l.170) | Proposed (§13, decision 3) |
| K6 | Legend rules | — | The legend names a size or a speed, never damage (W30). The words "this roof was hit", "confirmed hail" and "hail damage confirmed" never appear (storm.ts NEVER_SAY l.35). Colour is never the only signal (map-toolbar §3.1 l.46). The NAIP capture year is labelled on screen (map-aerial task; B4) | W30 l.2117 (Carson 2026-11-17); storm.ts; map-toolbar.md l.46; map-aerial.md | Decided |
| K7 | Status line under the map | see T8 | `role="status"`, read to screen readers. On the Dashboard it is visually hidden | pinned | Decided |
| K8 | Screen-reader label and summary | Label: "Map of Sioux Falls, drawn. Drag to move it. " + ("Arrow keys step through the buildings in view and Enter opens one; " **only while building dots are on**) + "Shift and an arrow key move the map; plus and minus zoom." Summary: "The map shows {1}." with the parts "{n} residential buildings in four sets", "{n} saved properties", "the Opportunity Leads that have a place", and "the Nov 13 hail path in three size bands and the wind line" / "the Nov 13 hail path in three size bands" / "the wind line", or "the streets only" | The map box is `role="application"`, `aria-roledescription="map"`, `tabindex="0"`. On the live map the label drops "drawn" (Proposed: "Map of Sioux Falls. Drag to move it. …") and "Nov 13" becomes the day on the map | _shell.logic.ts l.2309–2310 (Maps.dc.html l.8503–8504); Maps.dc.html l.1174–1175; Q12 allowed difference | Decided. The live label is Proposed |
| K9 | Map footer lines | Maps: the index line (O2), "A map pin is not a verified building match.", and the "Map and data credits" button. Canvass: "90,313 residential buildings in the index, May 2025 release, incomplete and without addresses." and "A map dot is not a lead and not a verified building match." | Outside the map area, so they stay exactly as pinned | Maps.dc.html l.1229–1231; Canvass.dc.html l.1198–1199; MX l.142 (template 3) | Decided |
| K10 | Dot ring states | — | The keyboard-picked building gets an ink ring (`.kit-dot.is-cur`); the open or selected building a blue #2E6BFF ring (`.kit-dot.is-sel`). At Roof, dots become rounded footprints sized by footprint area | _Shell.dc.html CSS l.783–785; Maps.dc.html l.8437–8438 | Decided |
| K11 | Overlap spreading | — | Pins, bubbles and marks that overlap are pushed apart on screen (none move when nothing overlaps), kept inside the box and clear of the tool cluster. **Proposed live:** the same spreading for pins and marks, with the rail treated like the cluster. **Built in the draft (MT5, 2026-11-29):** a report mark under the controls takes the nearest exit, across every rectangle that holds it, that is clear of all of them, at every width. On the phone the stack (chip, panels, card, notes, open grid, aerial caption) is cover: a mark under it is hidden at its point, and a mark beside it moves out at most 2 radii (44 px) or is hidden. Beside the rail a mark moves at most 5 radii (60 px with a mouse); one that would go further is hidden at its point. On a coarse pointer a mark that would still sit partly under a control is hidden. Count bubbles are never moved | _shell.logic.ts l.2268–2269 (pinned); [MT5 record](../tasks/mt5-map-toolbar-phone.md) | Decided (drawn map). Live behaviour Proposed; the rail cap (5 radii): **Needs Carson decision** |

---

## 4. Toolbar controls

### 4.1 The kit's tool cluster (every kit map)

- **T1, Decided (pinned _Shell CSS l.773–777, l.808–809).**
  - The cluster floats at the map's **top-left**, 8 px in, and wraps.
  - Order: **Map picture, then Zoom, then the page's tools**, each in its own segment.
  - Segments are white pills at 96% with a 10 px radius.
  - Buttons are at least 32 px (44 px on a coarse pointer), 13 px semibold ink. Pressed is filled ink with white text; disabled is muted.
  - Pins, bubbles, marks and labels are kept clear of the cluster.
  - The built MapLibre controls at the bottom-right (NavigationControl, GeolocateControl) lose: the pin puts them in the cluster.

| # | Control | Decided wording | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| T2 | Map picture | B1 | B1 | pinned | Decided |
| T3 | Zoom | group "Zoom"; "+" (`aria-label="Zoom in"`), "−" (`aria-label="Zoom out"`) | "+" is disabled at the closest zoom and "−" at the farthest. The keys "+" and "=" zoom in; "-" and "_" zoom out | Maps.dc.html l.1210, l.8515–8516 | Decided |
| T4 | Layers (Maps only) | "Layers" (`aria-haspopup="menu"`) | Opens the anchored Layers menu (O1) | Maps.dc.html l.8602 | Decided |
| T5 | Full screen (Maps only) | "Full screen" / "Exit full screen"; status "The map fills the window. Esc or Exit full screen returns." | The map column fills the window (fixed, inset 0), and the map is 100vh − 110px tall, with 392 px right padding while a drawer is open. Esc returns. Carson asked for this button on 2026-11-08 ("a full screen button to switch from small screen to full screen and in reverse"); the pin's fill-the-window mechanism replaces the browser full-screen API | Maps.dc.html l.8603, l.1168, CSS l.881–884; mx2-map-screen.md l.8 (Carson 2026-11-08) | Decided |
| T6 | Locate me (Maps only) | "Locate me"; dialog "Show where you are" (close `aria-label="Close show where you are"`), "Your browser asks first. Your position is shown, never stored or sent.", "Not now", "Continue"; after: "The blue dot is your position. It is shown on this map only, never stored or sent."; off: "Location is off for this site. Allow it in your browser to use this." | The first press opens the dialog. Continue asks the browser, shows O11 and zooms to at least District. Not now closes the dialog and shows the off note; the next press asks again. Later presses show the position at once | Maps.dc.html l.1929–1933, l.1223–1224, l.8604–8611, l.8708 | Decided |
| T7 | Pan, tap and keys | label K8; "No building here. Tap a dot, or zoom out."; "Press an arrow key to pick a building first." | Drag pans, counting as a drag after 5 px. A tap at Town zooms in. At District or Roof a tap opens the nearest building within 22 px (30 px on touch). Arrow keys step through the buildings in view, north to south then west to east. Shift with an arrow pans 15%. Enter or Space opens the building. Enter or Space on a focused pin presses it (the gap A41 fixes) | Maps.dc.html l.8407–8416, l.8514–8522; open-items.md l.82 | Decided |
| T8 | Status line | "Town view. Zoom in to see buildings one by one." / "District view: {n} buildings drawn as dots. Tap a dot to open it." / "Roof view: footprints, {n} in view. The open building is ringed." / "Building near {street} and {cross}, {status}. Enter opens it." | Names the zoom band, or the picked building. ", {status}" is left out for the GC on a Do not knock building, and a page can append its own status (the storm line, S0c) | Maps.dc.html l.8495 | Decided |
| T9 | New lead (page header) | "New lead"; "Tap the roof to place the pin."; "Cancel"; overlay `aria-label="Place the pin here. Tap the roof of the building"`; "Pin at Building near {street} and {cross}" / "Pin you placed"; sheet lines "Distance to the nearest building: unknown." / "The pin is on the building." / "{n} ft from the building."; "This pin is {n} ft from the nearest building. Check that it is on the right house."; "A map pin is not a verified building match."; duplicate reason "A pin within 15 m" | Shown to people with leads "do". It toggles pin mode (`aria-pressed`). Started from Town view, it first zooms to District over the east-side set (the canvass territory), so the next tap is on a roof. The nearest building within a finger's width is named. Distance past 150 m reads unknown. Past the Pin warning distance (15 m, STM-4) it warns but never blocks. A duplicate warning names a pin within 15 m (DUP-2, provisional, warn never block). The storm day on the map passes to the sheet (D50) | Maps.dc.html l.1126, l.1220–1221, l.1549, l.7752, l.7755–7756, l.8734–8756 (Town jump l.8739–8740); constants.md STM-4 (Carson 2026-11-17) and DUP-2 l.156 (provisional); W17/W31 | Decided (DUP-2's value is provisional) |
| T10 | Search | "Find a property or address"; placeholder "Address or P-number"; hidden hint "Results appear under the field as you type."; results list `aria-label="Search results"`, each result "{id} · {step}"; "No match. Place a pin instead."; "Address search is unavailable right now. A pin still works."; "Place a pin" | Results from 2 characters, top 5. Enter opens the first result and flies to it; Esc clears the field. Each result names its kind: "City address match: shown, not stored" or "Approximate point: saved as a draft" | Maps.dc.html l.1129–1136, l.8642, l.8700 | Decided |
| T11 | List tabs | tablist "Map lists": "Properties", "Storms"; headings "Property results ({n})", "Storm days ({n})"; "As of 10:12 am" while offline | Arrows, Home and End move between tabs. The built third tab "Canvass" loses: Canvass is its own page | Maps.dc.html l.1138, l.1140, l.1150, l.8697 | Decided |
| T12 | Credits link | "Map and data credits" (popover of the same name; close "Close map and data credits") | §8 | Maps.dc.html l.1231, l.1945 | Decided |
| T13 | Map failure | "The map could not start on this device. Type the pin’s coordinates instead."; "Retry"; "Use the property list" | Replaces the map area. New lead opens without a pin. Proposed, kept from the built code inside the map area: "Some map tiles did not load. The pins and the property list still work." | Maps.dc.html l.1170; MapView.tsx l.418 | Decided. The tile note is Proposed. The built "Use property list" (l.432) loses |
| T14 | Esc order | — | Pinned: an open popup takes Esc first (it closes), then Esc cancels pin placing (focus returns to New lead), then leaves full screen. In the search field Esc clears the field first. Proposed toolbar order inside that: the half-drawn shape, then the tool, then pin mode, then full screen | Maps.dc.html l.8545–8547, l.8700; map-toolbar.md §3.2 | Decided. The toolbar order is Proposed |
| T15 | Canvass and Dashboard maps | — | Only Map picture and Zoom | Canvass.dc.html l.8590; Artboard-brj7.logic.ts l.63 | Decided |
| T23 | Saved property drawer (from a pin) | "Saved property"; close "Close the property"; "Back to the list"; "draft location" with "The pin was placed by hand. Check it is on the right building."; "Location source" with "Pin placed by hand" / "City address match"; card tag "Location is a draft"; sections Location source, Step, Accountable, Open jobs, Structures and sections, History; Directions toast "Directions open in your maps app at this property’s position. No name is sent."; "Measure" link to Project-Measure | Opens beside the map on a wide screen (P5). The City lines are in §6.3 | Maps.dc.html l.1142, l.1905–1923, l.8653, l.8709; Maps.tsx l.712–715 (Measure link) | Decided |
| T24 | Page address entry points | `#property=P-…` opens that property; `#storms=<date>` opens the Storms tab with that day on the map | Used by the storm-day notice and the Dashboard's "Open in Maps" link | Maps.dc.html l.8537, l.8542; _Shell.dc.html l.6415; Artboard-brj7.dc.html l.1490 | Decided |

### 4.2 The map toolbar (tool rail)

- **T16, Decided** (Carson 2026-11-25, map-toolbar.md §1; brain decision note):
  - **Name:** "map toolbar", kept apart from "toolkit".
  - **Layout:** "a floating tool rail: a slim vertical bar of tool icons on the map's left edge, one tool active at a time, its options in a small panel".
  - **Tools:** all four groups (storm tools; draw and select; filters and heatmap; measure tools).
  - **Order:** desktop first, the phone later.
- **Conflict** with the pin. The pinned cluster takes the top-left corner. The brain's "What would change our mind: if the new layout puts its own map controls in that spot" applies (brain decision l.52).
- **Proposed resolution:**
  - The rail sits on the left edge **below** the pinned cluster, inside the map box, so it goes into Full screen with the map.
  - The pinned cluster stays exactly where it is (map-toolbar §3.1 l.47: "Street / Aerial photo, zoom, Locate me and Full screen stay where they are").
  - The mock-up's move of Street, Aerial photo, zoom and Full screen to the top-right loses to the pin.
  - The rail is not in the pin (the pin holds 28 boards; map-toolbar.md l.34), and the pin is read-only. Carson's dated choices put the rail on the build-plan Maps screen in Draft 1, so the build goes ahead. What only he can give is the dated allowed-differences line for it, or pinned design v2 (app plan l.690, stop 4 l.2212; §13, decision 2). Without one, the app's Maps gate (A41) cannot pass.
  - **Until that line:** the rail and every new control sit inside the map box, and every pinned region outside the map box stays as drawn (plan Q25, "the design as drawn"). The items that change a pinned region outside the map box are marked "(outside the map area)" below: S1, S2, S4, O16, O17, K5, C1's hand-off, C2's count line, the status-line note on the stored storm area (§5.3) and, if decision 9 (a) is chosen, the wind wording.
  - In the draft the rail is mounted by a draft-only module beside the generated screen, never by editing generated files (§11.8).

| # | Item | Proposed wording (session, MT0 `tools.ts` unless noted) | Behaviour | Status |
|---|---|---|---|---|
| T17 | Tools group (one active) | "Select" ("Tap a dot, report or pin to open it."); "Measure distance" ("Tap points along the line. Double-tap or press Enter to finish."); "Measure area" ("Tap the corners. Double-tap or press Enter to close the shape."); "Lasso select" ("Drag around the buildings to select them, or tap corners and double-tap."); "Draw territory" ("Tap the territory's corners. Double-tap or press Enter to close it."); "Drop pin" ("Tap the map to drop a note pin.") | Select is the default and keeps today's tap behaviour. Choosing the active tool again goes back to Select. The tools a role may not use are not shown (§9). The lasso hint says "buildings", not the mock-up's and tools.ts's "homes": the index holds residential buildings by the source's class, and one may be a garage or a duplex (MX §5 rule 3) | Proposed (tools.ts TOOL_WORDS l.28–33, with "homes" changed) |
| T18 | Panels group | **Proposed restructure:** "Storms": the storm tools join the pinned Storms tab (§5.4) instead of a second Storms panel (outside the map area: needs the decision 2 line; until then a "Storms" panel in the rail holds them). "Filters": replaces the mock-up's "Layers and filters", so the pinned "Layers" stays the only Layers control. "Heatmap" | One panel open at a time, with any tool | Proposed. The mock-up's "Layers and filters" conflicts with the pinned "Layers" |
| T19 | Events | — | choose switches tool and drops a half-drawn shape. tap adds a corner (a pin finishes at once). drag is the lasso path, thinned to 2 m. undo removes the last corner and reopens a finished shape. finish is a double-tap or Enter. escape backs out one step, the shape first. consumed means the screen used the shape. Nothing drawn is stored until the screen saves it through its own API. With option 5, pointer input, shape drawing and corner editing come from terra-draw (§11.3), and the reducer keeps the state and the words | Proposed (map-toolbar §3.2) |
| T20 | Shape messages | "A distance needs at least two points."; "A shape needs at least three corners."; "The shape crosses itself. Undo a corner or draw it again." | Checked on finish (PostGIS checks again) | Proposed (tools.ts check() l.67–73) |
| T21 | Options panel | name, hint, "Undo corner", "Finish", "Cancel"; footnote "Double-tap or Enter finishes. Esc drops the shape, then the tool." | The plan says Undo, Finish and Cancel; the mock-up says "Undo corner", Finish and Done. Proposed pick: "Undo corner", "Finish", "Cancel" | Proposed |
| T22 | Size and access | — | Follow the pinned `.kit-mbtn`: 32 px with a mouse, 44 px on touch. `aria-pressed` on tools, `aria-label` on icon buttons, colour never the only signal, every tool reachable by keyboard. Tool keys ignore typing in inputs, text areas, selects and editable text (GeoLibre's isEditableTarget guard, G7). The 48 px in the plan and MX §7 loses to the pinned 44 px | Proposed (_Shell.dc.html CSS l.775, l.809) |

---

## 5. Storm tools and rules

### 5.1 The pinned Storms tab (Decided: pinned Maps.dc.html; Maps.logic.ts)

| # | Item | Decided wording | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| S0 | Storm day | info button "i" (`aria-label="What a storm day is"`); popover heading "Storm day", close "Close storm day": "A storm day runs from about 6 am to 6 am Sioux Falls time and is named for the day it starts." For an area outside Sioux Falls the sentence names the area's own zone at the hour 12:00 UTC is in standard time, e.g. Missoula "A storm day runs from about 5 am to 5 am Mountain time and is named for the day it starts."; a zone with no row reads "A storm day runs from 12:00 to 12:00 UTC and is named for the day it starts." (Carson, 2026-12-15: recommended answer approved; `app/pages/maps/day-words.ts`) | Equals 12:00–12:00 UTC | Maps.dc.html l.1150, l.1940–1943; MX §5 l.121 | Decided |
| S0a | Kind, Period, Reported hail size | "Kind": "Hail", "Wind", "Tornado", all on; "At least one kind stays on."; "Period": "30 days", "12 months" (default), "5 years"; "Reported hail size": "Any size" (default), "1 in or more", "1.75 in or more"; "A day whose largest hail size is unknown shows under Any size only." | The period also sets the drawer's storm-day count (D55). Three tile questions are open (open-items l.234–236; §13, decision 10) | Maps.dc.html l.1151–1153, l.8542, l.8692–8695, l.8720 | Decided |
| S0b | Day rows, the "On the map" box and the report popover | Row: title "Storm day {date}"; line "{n} hail (largest {size} reported)" or "{n} hail (size unknown)", "{n} wind", "{n} tornado", then the radar note, joined by " · " (a hail count shows only while the day passes the size tile). Action "Put it on the map" / "On the map. Press again to take it off."; messages "{day} is off the map." and "The storm day on the map is not in this filter, so it was taken off the map." Box "On the map: {day}": "Show them first on Properties" / "Show it first on Properties", "Select buildings near this day’s reports" (to `Canvass.dc.html#storm={day}&km=1`), "Place a pin for a lead on this day" (leads "do"), "Take it off the map". Report popover: title "{Kind} report"; line "{Kind} · {size or 'size unknown'} · {day}, {time} · {place parts} · {note}"; "Reported by a spotter or the weather service. A reason to look, not proof that any roof was damaged."; "Select buildings near this day’s reports"; close "Close the report" | In the pin the box's select link shows only for the Nov 13 day, whose reports lie in the drawn area; it also shows in the report popover. **Proposed live rule:** the box shows the link whenever the day has reports inside the service area | Maps.dc.html l.1160–1163, l.8576–8581, l.8666–8669, l.8687, l.1934–1939, l.8688–8690 | Decided. The live link rule is Proposed |
| S0c | Status line under the map | "{day}: " then, for a day with reports in the map area: "{n} hail report(s) shown as points" (or "report points are off in Layers"); "; {n} wind report, {speed note}, drawn as the wind line" while Wind is on; then **"Radar hail estimates are shaded in three size bands."** (WX-1 is Set) or "Radar estimates are off in Layers." For a day whose reports lie outside the map area: "{kinds} stored; none of this day’s reports lies in the map area." plus " Its radar estimate lies outside the map area too." unless its radar note reads "no …" | The WX-1 chip inside the line shows only while WX-1 is unset, so never now. On the live map "the map area" is the current view (Proposed) | Maps.dc.html l.8674–8680, l.1226, l.8725, SETTINGS l.2525; Maps.logic.ts l.161–167; constants.md STM-1/2 | Decided |
| S0d | Caution and unavailable lines, each only in its own state | "A reason to look, not proof that any roof was damaged." (while a day is on the map, l.8682; in the report popover, l.1937; in the Building drawer, _Shell l.1457); "No radar estimate is stored for this storm day." (only for a day whose radar note reads "no …", l.8681); "Loading the storm days…" (l.1158); "Storm data is unavailable right now. That is not the same as no storms." with "Retry" (unavailable state only, l.1159); empty list "No stored storm in this period for these kinds." (l.2769, l.8722) | The pinned empty text blames the kinds when the size tile hid the day; A41 fixes it (open-items l.83). **Proposed fix:** "No stored storm in this period for these kinds and this hail size." when the size tile is not Any size | as cited | Decided, except the empty text: its fix is Proposed |
| S0e | Sources block | heading "Sources", then a definition list: terms "Storm reports", "Report archive", "Radar estimates"; each value "checked {ago}" or "unavailable at the last check ({reason})" (sample values "checked 12 min ago", "checked today 5:00 am", "unavailable at the last check (no answer)") | No colon is written: term and value are separate. The built Storms-tab line "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA." moves to the map attribution and the credits page (R4, R8) | Maps.dc.html l.1164, l.8723, STORMS.freshness l.2286; decision-register.md l.1700 (Q19) | Decided |

### 5.2 Settings (S0f)

| Setting | Value | Governs |
|---|---|---|
| "WX-1 Radar hail sizes" | "1 in and 2 in" | constants.md STM-1, STM-2 (Carson 2026-11-17); Maps.dc.html SETTINGS l.2525 |
| "Wind line" | "58 mph" | STM-3 (Carson 2026-11-17); l.2526 |
| "Pin warning distance" | "15 m" | STM-4 (Carson 2026-11-17); l.2520 |
| "Duplicate distance" | "15 m" (DUP-2, provisional) | constants.md l.156; l.2519 |
| Watched-address alert | Distance: the pinned drawer line says **3 km** ("An alert comes when a storm report lands within 3 km.", l.8657). W18 makes the distance and a smallest hail size Settings lines but gives no value, and its own words keep the smallest size "unset, meaning no size filter, until WX-1 is set". **Neither line has a constants.md row**, and CLAUDE.md takes every rate and setting from constants.md, with unset lines left unset. So both need rows with Carson's dated line: the distance (3 km, from the pin) and the smallest size (unset, or a value). WX-1 is now set (STM-1, STM-2), so W18's condition has lapsed. Until Carson answers, the alert uses the pinned 3 km and no size filter, as drawn and as W18 last stated (§13, decision 10). The bell goes to the Owner and an Admin, and to the PM if he holds Maps. No homeowner is messaged | Maps.dc.html l.8657; decision-register.md W18 l.2047 (foreman default); CLAUDE.md "Values come from constants.md" |

Status: Decided for the STM rows (Carson's) and DUP-2 (provisional). The watched-address lines are Open: they need constants.md rows (§13, decision 10).

### 5.3 Rules (S0g, S0h)

- **One storm day on the map at a time** in the pin ("Press again to take it off") and W15 ("The map still shows one storm day", a foreman default). Carson's own 2026-11-25 choice of several days at once is newer and governs (S2).
- **S0g The building drawer counts storm days, never damage** (D55). Heading "Storms near here". Its lines, verbatim in form:
  - "Storm days at this building in the last {period}: {n}" + (when n > 0: " ({day labels joined by ', '})") + ". Days are counted, not damage."
  - Report rows "Fri Nov 13, 2026 · {kind}, {size} · within 1 km" or "… · within 3 km", or "No storm report within 3 km."
  - "Radar hail estimate at this spot on Fri Nov 13, 2026: {band}." or "No radar hail estimate at this spot."
  - "Radar history starts Oct 14, 2020; before that, reports only." and "A reason to look, not proof that any roof was damaged."
  - On the live map the date and band come from the day on the map (Proposed).
  - Governs: _shell.logic.ts l.2056–2071 (d55 l.2059, rows l.2070–2071); _Shell.dc.html l.1456–1457. Decided.
- **Gaps and outages:**
  - "No public radar hail grids exist for 2012 to October 2020; reports cover those years, radar estimates do not."
  - "Sioux Falls radar (KFSD) outage: estimates for these dates may miss hail" (storm.ts RADAR_OUTAGES l.249). June 24–30, 2026 carries a coverage flag (rev19 l.758).
- **Reports:** SPC daily reports are labelled preliminary ("All Reports Are Considered Preliminary", MX l.103), and unknown wind stays unknown. NWS data carries no implied endorsement; the NWS name and logo are protected (MX l.103). The storm day a lead starts from is kept on the lead (W10). Storm data never prints on a customer document.
- **Radar estimates:** −1 means no MESH and −3 means no coverage; a grid's valid time is not the hail time (rev19 l.753).
- **Storage area:** storm data is stored only for the service area (−97.05 to −96.45, 43.35 to 43.75; mx3-storm-data.md l.35), with MESH as a regional crop, never the national grid (rev19 l.773). **Outside that box nothing is stored, and blank would read like "no hail"** (MX §5 rule 2, R1). So the map draws the edge of the stored area and marks the outside with the no-coverage hatch, with the key line "Outside the stored storm area: no data, not “no hail”" (K5). While the view crosses the edge, the S0c status line adds "Part of the view is outside the stored storm area: no storm data there, not “no hail”." (Proposed. The status line sits under the map, outside the map area, so the addition needs the decision 2 line; until then the same note shows inside the map box.) The minZoom of 10 and free panning make the crossing easy.
- **S0h Who starts an import:**
  - City stores: a person starts every refresh (Owner/Admin button, never on a timer; CLAUDE.md).
  - Storm imports run by command today. mx3-storm-data.md l.81 says a daily job "waits for the pg-boss queue (CG16, T17) or a timer on the host (T10)", while the app plan says "No other background job is added" (l.757). The app plan ranks above the mx3 task record (§0.2, items 3 and 4), so imports stay person-started on the AWS server too: a command, or an Owner/Admin button. Decided by the plan; Carson is asked only if he wants a daily job (§13, for information).
- **Nothing paid is drawn:** no paid storm maps, address reports or tiles (register R10/D40, Q63).

### 5.4 The toolbar's storm tools

Carson chose these on 2026-11-25. Their wording and behaviour are Proposed (§13, decision 3). S1, S2 and S4 sit in the pinned Storms tab of the list column, outside the live map area, under Carson's dated allowed-differences line of 2026-11-28 (decisions 2 and 3, "Yes to both (Recommended)"), so no rail "Storms" panel is needed.

**Built in Draft 1 (2026-11-29, [record](../tasks/storm-days-s1-s2-s4.md)):** eight real storm days are packed, each under its own date, and S1, S2 and S4 are built as the rows below say. Every new word is Proposed and listed with its dated line in CHANGELOG.md (2026-11-29, storm days). None has a Spanish row yet.

| # | Tool | Proposed | Status |
|---|---|---|---|
| S1 | Storm-day date picker (outside the map area) | A "Pick a date…" calendar beside the pinned day list. It marks the days that have stored reports or radar estimates and puts the chosen day on the map through the pinned row behaviour. **Built (Draft 1):** "Pick a date…" and the several-days switch sit right after the tiles, at the top of the day list. The dialog "Pick a date" (close "Close the calendar") shows one month; only stored days are buttons, marked by shape, with the key "Storm reports stored", "Radar estimate only", "On the map" and "Not in this filter" (dashed; a pick does not put such a day on). The arrows step between months that hold a stored day. With one day on, picking that day keeps it and closes the calendar. On the desktop it opens under the button and moves up by its own height to show whole; on a phone, and a sideways phone, it is a bottom sheet. On the phone "Show on the map" sits beside the button while a day is on | Decided (exists; brain decision l.26; map-toolbar l.89). Proposed (place, wording, behaviour); built 2026-11-29 |
| S2 | Several storm days at once (outside the map area) | Opt-in through the picker, labelled "Storm days on the map (pick several)". Reports of each day are labelled by date. **Radar with several days on:** each cell shows its highest estimate and the day it came from, so every value keeps its valid time (MX §5 rule 1). A chosen day with no stored grid, and any cell with no coverage (−3) on a chosen day, is marked unknown ("No radar estimate for {day}"); no maximum silently drops an unknown day (R1). The building drawer lists each chosen day's band, or that day's "No radar estimate for {day}." line. One day stays the default. **Built (Draft 1):** −1 and 0 add no estimate and are not unknown (the decided rule of 2026-11-08); −3, any other non-estimate or a value that is not a number makes that day unknown at that cell, cross-hatched and named ("No radar estimate for {day} where the map is cross-hatched"); a chosen day with no stored grid is named once. Days that tie are all named, earliest first. Report marks carry a short date tag (above the mark where below would meet a control) and name the day in their label, title and popover; radar areas are labelled with their day where MapLibre finds room, with a thin edge between days. The day put on last sets the outlook, a lead's storm day ("A lead placed now gets the storm day {day}.") and the last date in the address, which reads `#storms=<d1>,<d2>`. The map summary (K8) and the box's sample line name only what each day holds | Decided (Carson 2026-11-25, his own choice, over the pin's single-day toggle and W15, a foreman default). The opt-in and the one-day default: decision 8 (a), 2026-11-28. The per-day radar rule and the words: Proposed; built 2026-11-29 |
| S3 | Warnings, outlook, tornado paths | O16–O18 | Decided (exist). Proposed (wording) |
| S4 | Filter by storm (outside the map area) | "Only near the chosen storm days". It uses the existing selection rule (0.5, 1 or 3 km of a day's reports). A reason to investigate, never proof (rev19 W11, l.764). **Built (Draft 1):** a switch with the tiles "0.5 km", "1 km" (default) and "3 km" under "Distance from the reports", and the count "Near the {days} reports, {km}: {n} residential buildings." It filters the building dots and bubbles, the status count, the arrow keys and the lasso count, and follows the Kind and size tiles; it does not filter a drawn territory's count, the report marks, the radar or the saved list. For the radar-only day: "{day}: no storm report is stored, so this filter keeps no building near it." | Proposed (map-toolbar §5.3 l.109); built 2026-11-29 |

### 5.5 Watched past customers (pinned)

- Block: "Two watched past-customer addresses lie within 3 km of a Nov 13 hail report: P-1029 and P-1024." ("One watched past-customer address lies …" when only one) (Maps.dc.html l.2284, l.8686).
- Buttons "Show them first on Properties" / "Show it first on Properties" (l.8687).
- Card tag "Watched since closeout" (l.1142, l.1913).
- Drawer: "An alert comes when a storm report lands within 3 km." and "Stop watching this address", shown to people with Maps "do" (l.8657, l.1913).
- Toast "{id} is no longer watched for storms." (l.8711).
- Storm-day notice "Storm day {1}: {2#} watched addresses within 3 km of a hail report" links to `Maps.dc.html#storms=<date>` (_Shell.dc.html l.3879, l.6415). A41 builds the server's watched ring and storm-day notice (app plan l.1746).
- Status: Decided.

---

## 6. Selection, territory and canvass tools

### 6.1 Pinned Canvass and the building drawer (Decided: pinned Canvass.dc.html, _Shell P-100/P-101)

- **C0 Select buildings:** "Select by" offers "This map view", "A territory" (default) and "Near a storm day" (Canvass.logic.ts l.21–86, l.159–164; Canvass.dc.html l.1097–1103).
  - "Territory" is a drop-down of "{name} · {n} · {assignee or 'Nobody'}".
  - "Storm day" lists every stored day, though in the pin only Nov 13 selects buildings. "Distance from the reports": "0.5 km", "1 km" (default), "3 km".
  - Status line: "Selecting…"; "No territory is active."; "{day}: the report points for this day are not on the map, so no building is selected."; "{name}: {n} residential buildings, the first 100 listed." / "…, all listed." / "…: no residential buildings."; storm selection name "Near the Nov 13 reports, {km} km"; "Zoom in to select the buildings in view." (Canvass.dc.html l.1099–1102, l.8559–8567, l.8600; Canvass.logic.ts l.76–85).
  - Fixed note: "A selection is a list to look at. It never creates leads."
  - The selection is kept in the page address (#territory= or #storm=&km=), and the map flies to it.
- **C0a Door results:** one tile per status with its count ("…" while loading, "unknown" when not ready). The tile group is "Filter the list and the map by door result", plus "Show all". **Any tile that is on hides the other dots.** List heading "Buildings · {n}" or "Buildings · {shown} of {n}", with ", first 100 listed"; each row "Building near {street} and {cross}" opens the drawer and keeps the view in This map view; "No building in this selection has that door result."; read-only "Read only. {names} record door results and notes."; "Your peddler license: {status}." (Canvass.dc.html l.1106–1109, l.1117–1120, l.8604–8616, l.8627–8654; CSS l.874, l.883–889).
- **C0b Owner tools,** Owner only and online only ("Owner changes need a connection. Nothing is saved while offline."; Canvass.dc.html l.1124–1144, l.1873–1919):
  - "Assign the {n} selected to" … "Assign" / "Assign the selection"; "Assigning covers the first 500 of {n}."
  - "Save this view as a territory": "Up to 80 characters. Each active territory has its own name.", "Name the territory.", "A territory with this name exists.", "Save territory". A territory saved from a storm selection keeps its storm day (Canvass.logic.ts l.190).
  - "Retire this territory", with "Door results and assignments in it stay as they are."
  - "Peddler licenses · {n} without one" or "… · all on file", with License number and Last day fields.
  - "Download the canvass CSV": the dialog lists "In the file" and "Never in the file"; "The download is recorded in Activity." The file carries no address, names, phones, emails or note text, and ends with the credit line "Building positions: public building index, May 2025 release" (Canvass.logic.ts l.207).
  - **Conflict:** the CSV hands out the building positions. If the index is CC BY 4.0 (the ArcGIS item, D5), a copy must name the creator and the licence; MX §3 l.77 says the CSV carries "its CC BY credit", and A41 says a licence term is never dropped to satisfy a wording rule (app plan l.1750). The word list exempts only the map area and the credits page. So either the CSV carries the exact CC BY line under a dated word-list exemption for that file, or Carson confirms the public-domain reading (data.gov) and the pinned neutral line stays. Until he answers, the CSV stays as pinned (§13, decision 7).
- **Door counts by person:** counts only, in roster order, with no ranking and no location (W8/D48, a foreman default).
- **C0c Building drawer** (_Shell.dc.html P-101 l.1448–1476, P-100 l.1822–1829, l.7870, l.8142–8143, l.8180; _shell.logic.ts l.2064–2072):
  - "Building from the public index"; close "Close the building"; "Back to the list".
  - Address "Not in the index"; Class "Single family (the source’s class)"; Footprint "{n} sq ft (not roof area)"; Imagery date "May 3, 2025".
  - "Owner on record: {owner} · {Owner occupied or Not owner occupied}" (by role, §6.3).
  - "Your properties here: {id}, filed from this building." / "None of your properties is at this building."
  - "Door result" tiles. "A door result needs your peddler license on file." "Not visited cannot be chosen once a door is recorded."
  - P-100: "Mark do not knock" / "Mark do not knock?" with "Sign posted" or "Asked not to return"; "Pick why: Sign posted or Asked not to return."; "This building is already marked Do not knock."; "Do not knock is permanent for this building. No later result can replace it." / "Do not knock is permanent."; "Reason: {why}. Only Carson or an Admin can clear it."
  - "Come back on (optional)", "Save the date".
  - "Note": "No names, phones or emails."; "Save note".
  - "Assigned to {name}. Carson assigns buildings."
  - "History"; "City permits"; "No City permit at this building in the stored City data."
  - "Start a lead here" / "Open your property".
  - "Directions": "Directions open in your maps app at this building’s position. No name or address is sent."
  - Storms near here: §5.3 S0g.
  - Fixed line: "Not a lead or a damage report. No address yet. The footprint is not a roof outline. The index is incomplete."
- **Licences and do-not-knock:** every person who knocks, the Owner and the PM included, needs a peddler licence row on file before a door result is saved (D112, Carson 2026-11-21, l.2344). Do not knock is permanent.

### 6.2 Toolbar draw and select, filters and heatmap

Carson chose these groups on 2026-11-25 (brain decision l.27–28). The pinned Canvass page has no lasso, territory drawing, assignee filter, heatmap or route tool; Carson's choice is newer and adds them. Their wording is Proposed.

| # | Tool | Proposed wording and behaviour | Status |
|---|---|---|---|
| C1 | Lasso select | Panel: "{n} residential buildings selected"; past the cap "the first 2,000 of {n} residential buildings"; while the total is still being counted "{n} or more residential buildings". The index holds residential buildings by the source's class, not verified homes or leads (MX §5 rule 3). Uses the pinned note "A selection is a list to look at. It never creates leads." (the mock-up's own sentence loses to the pin). Hand-off "Open in Canvass" works like the pinned storm selection; it adds a drawn shape to the pinned Canvass "Select by" (outside the map area: needs the decision 2 line, and until then the selection stays in the rail's panel). Shapes and modifiers from GeoLibre (G2, G3): polygon, freehand, rectangle and radius; Shift adds, Alt removes, Shift and Alt intersect. Dots in view are tested with Rooftec's pointsInRing for the drawing only. **The count always comes from the server:** the shape goes to the selection API as a GeoJSON polygon (`st_intersects`), which counts the whole shape and lists at most 2,000 buildings. Owner-only actions stay Owner only: "Assign to…" and "Canvass CSV". **The mock-up's "Set a status" is dropped.** A door result is per door and needs the licence (rev19 W6, l.340 and l.1273; D112), and Sales and the PM have "no assigning" | Proposed. "Set a status" conflicts with the door-result rules |
| C2 | Draw territory | Owner/Admin only. Reuses the pinned dialog words ("Name", "Assigned to", "Up to 80 characters. Each active territory has its own name.", "Save territory") and adds the count "{n} residential buildings inside" (the territory dialog is a pinned region outside the map area: the count line needs the decision 2 line, and until then it shows in the rail's panel). Side lengths show on the shape in feet (G1), on the live map only. A crossing ring is refused with T20. A drawn area stays as drawn. The API takes a polygon; no migration is needed (the table already stores any valid polygon up to 2,500 km², map-toolbar l.28) | Decided (Carson 2026-11-25 freehand territories, newer than the pin's selection-only territories). Wording Proposed |
| C3 | Drop pin (note pin) | "Note on this pin", "Save pin", "Cancel". Uses the pinned rule "No names, phones or emails.". Pins live in a company-scoped `map_pin` table under row-level security, with audit (migration 025). Kept distinct from the New lead pin. Drawn with terra-draw's point mode, never its marker mode (which loads an outside image; §11.7) | Decided (exists). Wording Proposed |
| C4 | Walking order | "Show a walking order"; "A suggested order in straight lines, about {len} on foot. Not the shortest route; each stop keeps its Directions link." The mock-up's and map-toolbar l.118's "Apple Maps and Google Maps links" are third-party names and lose to the pin's "your maps app". Nearest neighbour then 2-opt, in the browser, with no routing service | Decided (exists). Wording Proposed |
| C5 | Filter by canvass status | "Canvass status (tap to hide or show)". Hidden means **hidden**, as on pinned Canvass (opacity 0 through feature state, since MapLibre filters cannot read feature state). The mock-up's fade to .12 loses to the pin | Behaviour Decided by the pin. Wording Proposed |
| C6 | Filter by assignee | "Assigned to: Everyone / Me / Nobody". map-toolbar §5.3 l.108 says "Owner/Admin sees everyone's; an Estimator sees their own (permissions as MX4)"; the MX "Estimator" role is obsolete. W8/D48 (a foreman default) keeps per-person door counts to counts, with "no location". **Proposed:** the filter shows assignments, not anyone's knock history: Owner/Admin and the PM see Everyone, Me and Nobody; Sales see Me and Nobody; the GC is not offered it. Until Carson answers, the narrowest set: Owner/Admin only | Proposed. Open for Carson (§13, decision 6) |
| C7 | Heatmap | O19: company-wide only, never by person, unattributed points, with the guard against showing one person's route | Proposed (§13, decision 6) |
| C8 | Not built | Live team tracking and a leaderboard (MX decision 8; map-toolbar §9 item 5). Radar-area selection waited for WX-1, which is now set: build later, or open | Decided / Open |

### 6.3 City records on the map (A41; Carson 2026-11-17, rounds 20 to 24)

| # | Item | Decided wording | Behaviour | Governs | Status |
|---|---|---|---|---|---|
| CY1 | Permit history | each permit at that address from the permit store, with its tag, its description in quotes, "City permit record", "City data as of <date>" and the credit line; pinned meta "City permit record · finaled {date} · {credit}"; tags "Roof", "Roof related", "Not roof", "Unclear"; "Tag changed to {tag} by {who}, {when}" | "Change tag" and "Open on the City’s site" are offered to the Owner and an Admin | app plan A41 l.1751; Maps.dc.html l.8617–8618, l.8623 | Decided |
| CY2 | Contractor on the permit | "Contractor on the permit: {name}" | Owner and an Admin only | Maps.dc.html l.8618; CLAUDE.md Public data | Decided |
| CY3 | Roof age | Saved property drawer: "Roof age (inferred): unknown: no roof permit on record", with the source "From stored City data, as of {date} · {credit}. Never printed on a customer paper."; Building drawer: "{n} years, inferred, from a {tag} permit finaled {date}" or "unknown: no roof evidence on file"; A41's source words "from a re-shingle permit", "from a reviewed repair permit" or "original roof, built <year>" | Never without "inferred" (R1). Never on a customer document (R7) | Maps.dc.html l.8620, l.8627; _shell.logic.ts l.2064; app plan l.1751 | Decided |
| CY4 | No permit | Pinned: "No City permit on record for this address. A missing permit never means no work." A41 test: "an address with no permit reads 'no City record since 2015' and never 'no work'"; permits-lead-source.md l.38: "An address with no permit shows 'no City record since 2015'." | Outside City limits: "no permit source", never "no permit" (app plan l.649) | Maps.dc.html l.1922; app plan l.1751; permits-lead-source.md l.38; rev19 Dec. 9 l.420 | Conflict. Proposed: the pinned sentence stands (the drawer is outside the map area); A41's test reads "never 'no work'" as "never claims no work", since the pinned sentence itself contains the words. Until Carson answers, the pinned sentence shows and no session rewords A41's test; the clash stays an open item for A41 (§13, decision 8) |
| CY5 | Owner on record | "Owner on record: <names>" with "Owner occupied" or "Not owner occupied" | To the Owner, an Admin, the PM and Sales; the mailing address and a permit's contractor name to the Owner and an Admin only; none of the three to the GC. Never on a phone page (the pin's ownerOn). No drawer action calls or texts an owner | app plan l.1751, l.252; _shell.logic.ts l.2068; Maps.dc.html l.1501 | Decided |
| CY6 | Open on the City's site | Building drawer: "The City’s public permit search opens in a new tab with this permit’s number. Nothing is sent from the app." Saved property drawer: "The City’s public permit search opens in a new tab with this permit’s address. Nothing is sent from the app." | An outbound link; the port carries both versions | Building drawer: Canvass.dc.html l.8252, Maps.dc.html l.8280, _shell.logic.ts l.2086; Saved property: Maps.dc.html l.8713, Maps.logic.ts l.200 | Decided |
| CY7 | City items wait until selling | "We dont need to worry about the city until selling to customers" | The one City email (data licence, storing rows, refresh rate, the description field) and the "mapping products for resale" sentence wait for go-live. The build goes on using the City's public data as decided (the permit lookup, the permit and parcel stores, the map history). No City contact is made | decision-register.md l.648–652 (Carson 2026-11-18); app plan 1.4i l.653 | Decided |
| CY8 | Canvass tables | — | The canvass tables hold no owner, phone, email or occupancy column; what the canvass phone saves offline holds no owner name; no list is built from owner names | app plan A42 l.1758 | Decided |

### 6.4 Carson's canvassing decisions that bind the map

- **2026-11-08 (the MX request):** "Canvassing is in scope: statuses, notes, assignments, area selection and territories on the map. Still no contact data." Storm layers and a property's storm history are confirmed for contractor screens. Radar hail: "Yes for NOAA MRMS, labelled 'radar-estimated' and kept apart from reports. NCEI's Event Footprint Catalog stays out ('informational and research purposes only')." (MX §1 l.18–24; CHANGELOG.md l.234–238.)
- **2026-11-08, roof age:** "roofs over 10 years old should be lead candidates"; "Do not ask me to decide the threshold again". The age is estimated only from the most recent matched Finaled re-shingle permit; no permit means unknown; built inactive (MX §1 l.25, §6 l.131–138; CHANGELOG.md l.237).
- **2026-11-17, Keep canvassing:** "Sales still knock to set appointments and log door outcomes. Nobody sells, signs or takes a payment at the door. The Canvass map and the canvass phone stay as planned." (decision-register.md l.463; app plan l.2318.)
- **2026-11-17, W28 door results with no signal:** "Door results save on the phone and send later." The phone holds a result as "On this phone", sends it when back online, shows how old its Do-not-knock list is, and the licence is checked again on arrival (decision-register.md l.2115; app plan l.1934). The map keeps the record a pending result replaces (O22).
- **2026-11-21, D112:** every knocker needs a peddler licence row on file.

---

## 7. Measure tools

- **M1, Decided** (Carson 2026-11-25): measure tools on the map, "distance and area", "rough and internal only". They change the Dec. 3 rule ("Nothing is traced, measured or stored from it"; aerial.ts l.7–8), and they sit beside the app plan's "Not built … measuring from photos" (2.2, l.757); a flat map estimate is not a measurement from photos, and it never reaches Measurements (M3). **MT4 waits for Carson's yes on the wording** (map-toolbar §7 l.140; brain decision l.41–46).
- **M2, Decided** (pin): the pinned Maps toolbar has no measure tool. The Saved property drawer's "Measure" link (to Project-Measure) stays as it is (Maps.tsx l.712–715).
- **M3, Proposed** (map-toolbar §4 l.75–79, tools.ts MEASURE_CAVEAT l.37, geometry.ts l.206–221):
  - Labels: "Measure distance" and "Measure area".
  - Every reading shows the caveat "Map estimate, flat, from the map: not a roof measurement, and never on a customer document."
  - The readout is labelled "Distance" or "Area".
  - Units: feet under 0.1 mile, then miles to 2 places. Square feet, then acres from a quarter acre. **Never "squares".** GeoLibre's own unit lists (kilometres by default, "Nautical Miles", "Circle") are not used.
  - It works on Street and Aerial photo.
  - Accuracy is stated, not promised (NAIP is placed within about ±6 m).
  - It gives no pitch.
  - A reading is never stored. It never enters Measurements, the takeoff, pricing, a quote or any customer document. Roof area still comes only from measured or entered values (T11, R7).
  - If no reading can be computed, no number shows (R1). On the drawn map (D-A) the measure tools and side lengths show as unavailable, because a drawing has no true scale (§11.8).
  - No outside call: GeoLibre's "Terrain (3D)" measure add-on, which sends the line's points to an elevation service, is not used (§11.4).
- **M4, Open:** whether a map estimate may later be saved to a note (map-toolbar §9 item 2).
- **M5, Proposed (from GeoLibre):** side lengths on each side of a measured area and a drawn territory, in feet (G1); a heading on a measured distance (G4); Enter or double-click finishes and Esc cancels (G5). The self-host test read 4,119.24 ft for a 3-click line where Rooftec's haversine gives 4,127.9 ft (−0.21%, click rounding at about 9.8 m per pixel). Carson confirms with the M3 wording (map-toolbar.md §4) (§13, decision 5).

---

## 8. Data sources and the exact credit lines

### 8.1 Where each wording goes (D1, D2; Decided: Q19, Carson 2026-11-17; A41)

- **Inside the live map area** (the MapLibre attribution control) **and on a credits page:** the exact licence line, word for word.
  - **The attribution control.** MapView today uses MapLibre's default control (MapView.tsx l.139), which is compact by default and adds `customAttribution` `<a href="https://maplibre.org/">MapLibre</a>`. That puts a third-party name in the map area that no licence asks for, adds an outside link to the draft, and hides the credit lines behind a toggle. So the control is created with `compact: false` (or a tested layout that is always visible) and with `customAttribution` holding only the required licence lines plus a neutral "Full credits" link to the credits page (not "Map and data credits", which already names the pinned footer button and popover). MapLibre's BSD-3-Clause notice goes in THIRD_PARTY_NOTICES, not on screen (D12). The brain's OpenFreeMap note says to leave MapLibre's attribution on; that note loses to the Q19 word list (§0.2, items 1 and 5). A test checks that the map area holds no third-party name except the exact licence lines.
  - **The credits page** is a separate page, reached from the attribution control inside the map area, which is already an allowed difference (Q12, Q19). A41's file list names "a credits page", and A41 takes each line from its licence text, so neither the page nor its lines are a choice for Carson. The pinned "Map and data credits" popover (Maps.dc.html l.1944–1946, a plain list with no link) stays as drawn.
- A layer with nothing to show stays hidden, so its credit leaves the map corner: NOAA's credits show in the corner only while a storm day is on the map (MapView.tsx l.291; CHANGELOG.md l.192, MX2). Decided (built, consistent with Q19).
- **Everywhere else:**
  - The pin's neutral words. The "Map and data credits" popover rows are "Public street map data", "Federal aerial survey, flown September 19, 2023", "Public building index, May 2025 release", "National storm reports · {freshness}", "National radar mosaic · {freshness}" and "City permit records: City of Sioux Falls, CC BY 4.0" (Maps.dc.html pgCreditRows l.8732, popover l.1945; CITY_DATA.credit l.2172).
  - Settings keeps neutral words.
  - A41 writes the `docs/reference/` list of every source with the line taken from its licence text, and the dated line on `tests/visual/allowed-differences.md`: 2026-11-17, Carson: "recommended on everything". "The live map is switched on. The credit line each licence requires appears word for word inside the live map area and on a credits page, and no third-party name appears anywhere else." (decision-register.md l.1700; app plan l.1746–1750, l.2241.)
- Decided by Q19 and A41: the credits page is separate, linked from the map's credit corner; the popover is unchanged. The per-source lines in §8.2 are Proposed, and A41's check against each licence text settles them.

### 8.2 Sources and lines

The lines below come from the code, the registry and the licence checks of 2026-11-28. **A41 checks each against its licence text.**

| # | Source | Kind and state | Line inside the map area and on the credits page | Rules | Governs | Status |
|---|---|---|---|---|---|---|
| D3 | OpenFreeMap (OpenMapTiles, OpenStreetMap) | street map, in use, browser | Live (with links, as the TileJSON serves it): "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", linked to openfreemap.org, openmaptiles.org and the OSM copyright page. **Draft (no links allowed):** "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)" | OpenMapTiles asks to "visibly credit 'OpenMapTiles.org' or reference 'OpenMapTiles' with a link"; OSM asks that the data is credited as available under the ODbL, with the copyright URL where links are impossible; the brain's OSM note says show "OpenStreetMap contributors" on every rendered map. The brain's OpenFreeMap note gives the line only "for print or video" and says to leave MapLibre's attribution on. OSM data is used as the basemap only | toolkit/sources.json l.30; brain OpenFreeMap How 2, OpenStreetMap How 1; LICENSE-openfreemap-liberty.md l.94; openmaptiles LICENSE.md l.45–47; openstreetmap.org/copyright (read 2026-11-28) | Conflict (built line against the licence terms). The lines are Proposed; A41's check against each licence text settles them (§8.1) |
| D4 | USDA NAIP 2023 | aerial, in use, view only | "Aerial photo: USDA NAIP 2023" (aerial mode only) | Label the capture year; public domain ("Use Constraints: None", credit to USDA); measure only as M1 | aerial.ts l.5, l.24; map-aerial.md | Decided |
| D5 | USA Structures (ORNL / FEMA) | building index, in use (source still MX decision 1) | Proposed short line "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)"; registry long form "Buildings: USA Structures, Oak Ridge National Laboratory (ORNL); Federal Emergency Management Agency (FEMA) Geospatial Response Office (CC BY 4.0)." | **The licence fact differs by record:** the FEMA data.gov record lists U.S. Government Works, public domain (brain USA Structures l.7, l.97, verified 2026-11-17; 07 Shared Core/Building index); the ArcGIS item (0ec8512ad21e4bb987d7e848d14e7e24) lists "Creative Commons by Attribution (CC BY 4.0)" (licence check 2026-11-28). A CC BY credit with a note of changes meets either reading. City-derived address fields are left out | layers.ts l.54; sources.json; MX §9 item 1 | Conflict (licence fact). Proposed: the CC BY credit, with the exact words from the licence text through A41. The source and the canvass CSV's credit are Carson's (§13, decision 7) |
| D6 | NOAA/NWS SPC reports and database | storm reports, in use | Built: "Storm reports: NOAA/NWS SPC". MX §4.2 sets one line for every storm layer: "Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA." **Proposed:** in the map corner, each layer's own line while it shows; on the credits page, the MX combined line | Preliminary label; no implied endorsement; NWS name and logo protected | layers.ts l.143; MX l.112, l.103 | Conflict. Resolution Proposed |
| D7 | NOAA MRMS MESH | radar hail, in use | Two wordings: "Radar hail: derived from NOAA MRMS" (map, registry) and "Derived from NOAA MRMS. Not endorsed by NOAA." (storm API). Proposed single line: "Radar hail: derived from NOAA MRMS. Not endorsed by NOAA." | rev19 §18: "derived from NOAA MRMS," with no implied endorsement (l.926–933, l.753) | layers.ts l.142; server/storm/routes.ts l.138 | Conflict. Resolution Proposed |
| D8 | NWS alerts | planned (MT1) | "Source: NOAA/NWS. Not endorsed by NOAA." | Identifying User-Agent, no personal email | sources.json (nws-alerts) | Proposed |
| D8b | SPC outlooks | planned (MT1) | "Source: NOAA/NWS Storm Prediction Center. Not endorsed by NOAA." | Forecast label | sources.json (spc-outlooks) | Proposed |
| D9 | City of Sioux Falls permits and parcels | stored copies, planned (A15c, A15d) | "City of Sioux Falls, CC BY 4.0", with "City data as of {date}" and a note of changes on every view | R6. Server side only. Never in the static draft. The resale sentence is deferred to go-live (CY7) | app plan 1.4i l.629; CLAUDE.md | Decided |
| D10 | City address locator, then the Census Geocoder | search, in use | City: "City of Sioux Falls" (when the City answers). Census: "This product uses the Census Bureau Data API but is not endorsed or certified by the Census Bureau." (when Census answers) | City coordinates are display only and never stored. A manual pin always works. If the City is down, the Census Geocoder answers next | sources.json l.96 (city-address-locator), l.123 (census-geocoder) | Proposed |
| D11 | Esri | not used | (if ever) "Powered by Esri" plus "Esri, Vantor, Earthstar Geographics, and the GIS User Community" | B6 | brain Esri World Imagery | Decided off |
| D12 | MapLibre, GeoLibre parts, terra-draw | libraries | Not on screen: MapLibre's default "MapLibre" link is removed from the attribution control (§8.1) | MapLibre's BSD-3-Clause notice, GeoLibre's MIT notice (with commit and copied files) and terra-draw's MIT notice go in THIRD_PARTY_NOTICES and the draft's THIRD_PARTY_NOTICES.txt. MapLibre and terra-draw come from package-lock.json. The copied GeoLibre files reach THIRD_PARTY_NOTICES.md only through VENDORED entries in scripts/licenses.mjs, each with its licence text beside it (§11.3), then `npm run licenses` and `npm run licenses:check` | brain MapLibre; CLAUDE.md W9; scripts/licenses.mjs l.26–34 | Decided (W9); content Proposed |

The mock-up footer "Buildings: USA Structures, ORNL / FEMA (CC BY 4.0)" sits outside the map area, so it loses to the pinned "Public building index, May 2025 release".

### 8.3 Licences of data and fonts in a packed copy (draft only)

A packed draft redistributes data and fonts, so its notices also list, as plain facts (licence check 2026-11-28):
- Noto Sans glyphs: SIL OFL-1.1 (openfreemap-styles LICENSE.md l.25).
- OpenStreetMap data in the vector tiles: ODbL.
- OpenMapTiles schema and design: CC BY 4.0 (openmaptiles LICENSE.md l.38–47).
- Maki icons in the sprites: CC0 1.0.
- USA Structures points, if packed: D5.
- NAIP tiles, if packed: public domain, credit to USDA.
- `app/map/LICENSE-openfreemap-liberty.md` holds most of this text but does not name the ODbL; the draft notices add it.

---

## 9. Roles

All Decided, from the pinned ACCESS rows, app plan 1.4a and A41, and CLAUDE.md; the toolbar rows are Proposed.

| # | Role | Maps | Canvass | What they see and do |
|---|---|---|---|---|
| RO1 | Owner (and Admin) | do | do | Everything. They assign, save, draw and retire territories, keep peddler licences, download the CSV, use "Change tag" ("Roof", "Roof related", "Not roof", "Unclear") and "Open on the City’s site", and see the permit's contractor name and the owner's mailing address |
| RO1 | Sales | do | do | "Dots, storms, door results and notes, and starting a lead; no assigning, territories, licenses or CSV." They see the owner on record (never on a phone page). Sales may create leads (Q2, Carson 2026-11-16, app plan l.2177) |
| RO1 | Project manager | do | do | The same as Sales, plus everyone's door counts. Gets the storm bell if he holds Maps |
| RO1 | General contractor | read | read | "The map, properties, buildings and storms, read only." On Canvass: "Selections, statuses and lists, read only." No New lead, no watching, no Do not knock shown (D113), no owner on record, no canvass phone. Maps is read-only for him (A41 test, l.1748) |
| RO1 | Crew | none | none | No Maps access (mx4-canvass.md l.27; CLAUDE.md). The ACCESS table has no Crew column, so "none" comes from the MX4 record |

Governs: Maps.dc.html ACCESS l.2818–2819; app plan 1.4a l.294–295; mx4-canvass.md.

- **RO2 Public-record fields** (CLAUDE.md Public data, Carson 2026-11-17; app plan l.252, l.1751, l.1758): owner names on record go to Owner/Admin, the PM and Sales; an owner's mailing address and a permit's contractor name go to Owner/Admin only; the GC and the crew phone see none of the three. The owner line is never on a phone page: that rule is the pin's (`ownerOn: me.role !== 'gc' && !/phone$/i.test(PAGE.title)`, _shell.logic.ts l.2068); the app plan adds that what the canvass phone saves offline holds no owner name ("our reading: a phone keeps the least"). Decided.
- **RO3 Leads from the map:** New lead and Place a pin show only with leads "do" (Maps.dc.html l.8735; Q2). The MX "Only an Owner/Admin starts a lead" is superseded. Decided.
- **RO5 One server check:** "A search, a list filter, the board, the map and a list export match only what the viewer may read." One server check serves search, filters, board, map and CSV (decision-register.md W2/D42 l.2031; app plan l.1901; tests in A20b, A27a, A27b, A41, A45, A47). Decided.
- **RO4 Toolbar (Proposed):**
  - Select, the storm tools, Lasso (viewing) and Measure: every role with Maps access, because nothing is saved.
  - Drop pin: Maps "do" roles (Owner/Admin, Sales, PM). Who sees note pins: every Maps role (Proposed).
  - Draw territory: Owner/Admin.
  - Lasso actions: as the pinned Owner tools.
  - Assignee filter and heatmap: per C6 and O19.
  - **Until Carson answers (§13, decision 6), the narrowest set:** note pins dropped and seen by Owner/Admin only, the assignee filter for Owner/Admin only, and the heatmap for Owner/Admin only, with the O19 guard. MT2's note-pin table (migration 025) is built for the full proposed set, and the role check narrows it.
- The brain's per-tool role lists (for example, aerial for PM and Sales only) and the MX "Estimator" role lose to the pinned ACCESS table.
- **Open role rows already listed for Carson** (open-items.md): whether D113.2 still hides Do not knock if the GC is given Maps or Canvass "Full" (l.210; recommended there: hide only while he cannot record door results); whether assign lists that offer people whose licence is not on file should warn, block or leave as is (l.143); which fields move to the taker after a hand-over (l.188). §13, decision 10.

---

## 10. Phone

| # | Item | Decided wording or behaviour | Governs | Status |
|---|---|---|---|---|
| P1 | Narrow map | Under 600 px wide "the tool cluster takes a band across the top, and the drawing fills the box below it (2.1 rule 5)" | pinned kitMapGeo l.8389; _shell.logic.ts l.2195 | Decided |
| P2 | Heights | Base map box 480 px; 320 px at ≤600 px. On Maps above 600 px it is max(420px, 100vh − 260px), with a sticky map column; in full screen 100vh − 110px. Canvass above 600 px: max(420px, 100vh − 230px). The Maps page grid is a 320 px list column beside the map | _Shell.dc.html l.769; Maps.dc.html l.836, l.879, l.881–884; Canvass.dc.html l.868, l.875 | Decided |
| P3 | Touch | On a coarse pointer every map button, pin, bubble and mark is at least 44 × 44, as are the Layers rows and storm tiles. Tap reach is 30 px | pinned CSS l.809 | Decided |
| P4 | Stacking | Under 820 px: one column, the map first, the list below | pinned | Decided |
| P5 | Drawers | Beside the map on a wide screen, a full-height sheet under 480 px. At 1280 px and up the page makes room for the drawer | pinned | Decided |
| P6 | Pin bar | At ≤600 px the bar spans the map width and wraps | pinned | Decided |
| P7 | Canvass phone | Its own fixed 200 px strip of one street, with no toolbar, switch or zoom. Strip label "Map of {street}: 12 doors in street order, {selected} ringed." Offline list: "The door list, the map strip and history": "Show what this phone last received"; "Directions": "Open in your maps app at the building’s position". Door results with no signal follow W28 (§6.4) | Canvass-Phone.logic.ts l.111 (strip extent), l.139–140, l.178; Canvass-Phone.dc.html l.861–874; A42 l.1755; W28 | Decided |
| P8 | Owner on record | Never on a phone page | pinned ownerOn (_shell.logic.ts l.2068) | Decided |
| P9 | Pixel gate | 390 × 844 for phone frames; draft:smoke also runs 1440 × 900 | app plan 1.5; draft/smoke.mjs l.31–34 | Decided |
| P10 | Toolbar on the phone | Desktop first and phone later (Carson 2026-11-25); the phone started 2026-11-29. **Built in the draft (MT5), Proposed:** "At 600 px and narrower the rail is a tool sheet opened by a Tools button at the bottom left of the map; the options panel is a chip above the credit lines; on a coarse pointer the lasso is tap-the-corners only." The same layout applies to a coarse pointer in a window 500 px tall or less (a phone turned sideways). Filters, Heatmap and the building card stand above the chip, one sheet at a time. Choosing a drawing tool, a panel or a card on the phone enters the pinned full screen, and it is left when the last of them closes; leaving it by hand keeps the tool in the 320 px box. A coarse tablet taller than 500 px keeps the desktop rail, which scrolls inside the box when the box is short. The lasso decides per gesture: a finger takes tapped corners (terra-draw's freehand does not work on touch) and its one-finger drag pans, on every device; a mouse or a pen draws freehand, on a phone too. Its hint follows the pointer that last pressed the map. A coarse tablet's rail in a short window stops at its last whole button, with a shadow while more lies below. All of this stays Proposed until it is tested on a device | map-toolbar §3.3; terra-draw modes guide l.321; [MT5 record](../tasks/mt5-map-toolbar-phone.md) | Decided (order). Layout Proposed: **Needs Carson decision** |
| P11 | Offline packs | If tiles are ever packed: under 3,000 tiles or 50 MB per download, 4 parallel requests, unique User-Agent. Get tiles from OpenFreeMap, never from the OSM tile servers | brain OpenFreeMap How 5 (verified 2026-11-17); brain OpenStreetMap How 2; research map-imagery-terrain.md l.81 | Decided (brain) |
| P12 | Phone words (MT5) | **Proposed words:** the Tools button shows "Tools" (TOOLS_BUTTON) and is named "Map tools" (TOOLS_BUTTON_LABEL) for screen readers and speech, apart from the main navigation's Tools link and the shell's Tools landmark; on a coarse pointer the lasso hint is "Tap each corner around the buildings, then tap Finish." (LASSO_TAP_HINT), and the three drawing hints drop "or press Enter": "Tap points along the line. Double-tap to finish.", "Tap the corners. Double-tap to close the shape.", "Tap the territory's corners. Double-tap to close it." The keys footnote (T21) is not shown on a coarse pointer. The grid's cell names are T17's and the panels' names, unchanged | The shell's Spanish pass has no row for these yet, so they stay English in Spanish mode, as other draft-only words do | app/map/rail.ts, app/map/tools.ts | Proposed: **Needs Carson decision** |

---

## 11. The live map engine and the static private artifact

### 11.1 Decided

- **E1 G1:** "MapLibre with OpenFreeMap", the settled stack (CLAUDE.md l.63–70; rev19 §17 l.824 "do not reopen it"). The CLAUDE.md line has not been updated for GeoLibre. G1 holds until Carson approves a CLAUDE.md edit (§0.2, R11). Option 5 keeps MapLibre with OpenFreeMap, so it needs none.
- **E2 Q12** ("yes", Carson 2026-11-17, app plan l.2259): the live map replaces the drawn map, styled close to the drawing. The map area is an allowed difference on Maps, Canvass and the Dashboard leads card (app plan l.689–691). Each allowed difference needs Carson's dated line; nothing is added by default.
- **E3 A41** (app plan l.1744–1751): ports Maps with the live map on and "MapLibre code kept", retires map.tsx, property.tsx and the old panels, wires the Dashboard card, builds the credits page and writes the `docs/reference/` credit list. "Done when: `Maps` meets 'screen done' outside the map area." A7c parity needs 0-pixel copies in a test build (l.1272–1277).
- **E4 Carson 2026-11-26** (§0.1): the engine is GeoLibre; GeoLibre is trusted; the fully live map (current tiles, City records, live warnings) comes with the AWS server and is the session's job.
- **W9** (CLAUDE.md l.49–52; rev19 l.867): the crew web app and every shipped client contain only permissively licensed code. GPL and AGPL tools run unmodified as separate server processes. (The app plan reuses the ID W9 for an unrelated crew-overlap row, l.1908; this spec means the CLAUDE.md row.)
- **Esri:** off (B6, R5).
- **Release freeze (W2/R7):** no pilot job is between Agreement and Closeout, so the Maps layout may change (map-toolbar l.143).

### 11.2 The engine: option 5, GeoLibre's parts on Rooftec's MapLibre map (Proposed; Carson confirms)

GeoLibre (opengeos, MIT) is a full GIS app built on MapLibre GL JS, deck.gl and DuckDB-WASM. The clone read for this spec is v3.10.1 at commit 28c9a8a (2026-11-26). **GeoLibre 3.11.0** (`@geolibre/core`, `@geolibre/map` and `@geolibre/embed`) was published on 2026-11-28 at about 05:40 UTC; `@geolibre/map` 3.11.0 pins maplibre-gl 6.19.0 and mapbox-gl 3.35.2 exactly (3.10.1 pinned 6.18.0 and mapbox-gl 3.35.0). Rooftec declares ^6.16.0 (package.json l.57) and resolves 6.16.0 (package-lock.json l.2546); the newest maplibre-gl is 6.20.0 (2026-11-27). Since 2026-11-02 GeoLibre's releases come every 0–8 days, a mix of minor and patch versions.

| # | Option | Fits the pin and its wording | W9 | Draft artifact | AWS app | Effort (estimate, not measured) |
|---|---|---|---|---|---|---|
| 1 | MapLibre with Rooftec's own toolbar (the MT plan as written) | Yes | Clean | Yes (render proven on localhost) | Yes | Medium, 4–6 sessions |
| 2 | MapLibre plus GeoLibre's plugin packages (maplibre-gl-geo-editor on geoman, maplibre-gl-components' MeasureControl, layer and basemap controls) | No: their own buttons, panels and units; geo-editor binds document keys (Delete, Backspace, Ctrl+Z, Ctrl+C/V, Enter, Esc) | Top-level MIT (mapbox-gl-draw ISC); licences:check and the draft notices step would fail on legacy licence fields and packages with no LICENSE file | Not tested; default outside calls to turn off (corsproxy.io fallback in components) | Yes, with wrapping | Medium-high, 5–8 |
| 3 | Self-hosted GeoLibre app in an iframe over the map area | No: GeoLibre's look and units over the pinned design | **Breaks W9 as written** (R9): an app served to Owner/Admin browsers is a shipped client, and the built app bundles the LGPL-2.1-or-later gdal3.js loader and loads GPL-2.0-or-later pglite-postgis from unpkg or jsDelivr; the DuckDB Spatial extension from extensions.duckdb.org is likely built with GEOS (LGPL-2.1). Possible only as a trimmed build without those parts, or after a W9 change in CLAUDE.md that only Carson approves. Its Mapbox GL JS features (Mapbox terms, from api.mapbox.com) need a Mapbox account and token and can bring charges, which touches the Accounts and Money guardrails (R5) | No (below) | Only trimmed, on a same-origin sub-path with a hardened policy | High, 8–12 |
| 4 | The hosted web.geolibre.app in an iframe | No | No control | No | No: it loads Google Analytics, has no embed allowlist (cannot be driven or read back), and needs public data | Ruled out |
| 5 | **Rooftec's rail on its MapLibre map, built from GeoLibre's parts (recommended)** | Yes: the pinned chrome stays; Rooftec's code enforces the wording | MIT and BSD-3-Clause only | Yes: about 5–10 new files and 5.8–29.1 MB of data for the city box, about 2.5 MB more for the service area (§11.6) | Yes | Medium, 5–7 |

**Why the whole app cannot go into the artifact.** Against the artifact host's limits, size alone does not block it: the build is 217,395,480 B (207.3 MiB), and one artifact version may hold 256 MB sent over several publishes. What blocks it:
- **File count:** 1,533 files (lite build 1,529; with JupyterLite about 2,321), against 511 per version and 255 per publish.
- **Per-file size:** duckdb-mvp.wasm 41,325,187 B, duckdb-eh.wasm 35,913,747 B and geolibre-cli.wasm 24,417,970 B, each over the 15 MB binary-file limit. The lite build still carries geolibre-cli.wasm. The build with `GEOLIBRE_NO_EXTERNAL_CDN=1` is 1,540 files and 268,773,021 B with five files over 16 MB.
- **The repo's own check:** draft:check also caps the draft folder at 64 MB, 255 files and 16 MB per file (check-static.mjs l.41, l.93–94), which the app fails on all three.
- **Outside calls, copyleft and look:** below (§11.4) and in the table.

**What option 5 is.** The Maps map area keeps MapLibre 6.16.0 (G1) through MapView. The pinned chrome stays as it is: Map picture, Zoom, Layers, Full screen, Locate me, the Map key and the Storm key. The tool rail from the 2026-11-25 mock-up, corrected by §4.2, is mounted inside the map box. The parts:
- **`app/map/tools.ts` and `app/map/geometry.ts`** (MT0, 38 tests): the rail's state, the readings and the wording.
- **terra-draw 1.40.0 with terra-draw-maplibre-gl-adapter 1.5.0** (both MIT): pointer input, shape rendering and corner editing, replacing `drawingFeatures()`. Tools map to linestring, polygon, freehand (lasso) and point (note pins) modes.
- **GeoLibre's MIT source, copied in with its notice and pinned to commit 28c9a8a, not installed from npm** (§11.3).
- In the draft, a draft-only module run from `draft/main.ts` after `mountBoard()` mounts the component and serves the packs through `maplibregl.addProtocol('pack')`. The AWS app runs the same component with live sources.
- **The draft has its own style and aerial source.** MapView imports `app/map/rooftec-style.ts`, which imports the byte-pinned `app/map/openfreemap-liberty.json` (tiles.openfreemap.org URLs for tiles, glyphs, sprites and relief), and `app/map/aerial.ts` (the NAIP image-service URL and its flight-date query). Built into the draft, those strings fail draft:check, and unless every source is switched before the style loads, MapLibre really requests them. So the pack script writes a `pack://` style and a `pack://` aerial source for the draft, and the draft does not derive them at run time from the Liberty JSON. A build-time switch keeps the live style and aerial modules out of the draft bundle. The component takes its style and aerial source as inputs.

**Why not `@geolibre/map`.** It declares mapbox-gl (Mapbox's terms, tied to a Mapbox account) and Cesium as hard dependencies, so npm would install them even though its headless entry never imports them; `scripts/licenses.mjs` would not catch mapbox-gl's "SEE LICENSE IN LICENSE.txt". It also pins one exact maplibre-gl that moves with its releases. Its headless entry exports `createLayerSync`, `featuresIntersectingPolygon` and `selectionModeFromModifiers`, but not the edge-length labeller or `attachFeatureSelection`.

**Order of work.**
1. Spike (one day): terra-draw 1.40.0 with its adapter on MapLibre 6.16.0, together with the `pack://` mount in the draft. terra-draw's README lists MapLibre "v4/5"; `@watergis/maplibre-gl-terradraw` has declared MapLibre ^6 since 1.15.1, so there is downstream evidence it works. If it fails, `tools.ts` keeps its own taps.
2. MT1 to MT4 with the copied GeoLibre modules.
3. `draft:build`, `draft:check`, `draft:smoke`, then republish "Rooftec Draft 1" at the same link.
4. Later, and only if Carson wants it: a trimmed option 3 on the AWS host as a separate Owner/Admin "GIS workbench" page, not the Maps screen. W9 rules out the untrimmed build (R9), and its Mapbox features would need an account (§13, decision 12).

### 11.3 What is reused from GeoLibre, file by file (E6)

Source: `opengeos/geolibre`, commit 28c9a8a0d0a11a4ce624a21627156273c39254d9 (2026-11-26, v3.10.1), root LICENSE MIT. The files below carry no per-file licence header and are not in GeoLibre's sub-folders that have their own LICENSE.

| # | GeoLibre file (lines) | How | What it gives | Rooftec changes | Used in |
|---|---|---|---|---|---|
| G1 | `packages/map/src/edge-lengths.ts` (346) | Copy | The only code found that labels each polygon side on the map: sides grouped at corners of more than 12°, labels at `line-center`, skipped above 2,000 sides or 50,000 positions | Replace its import of `@geolibre/core/geodesic` with Rooftec's `distanceM` (or geographiclib-geodesic 2.2.0, MIT); drop its `MapScaleUnit` type; print through `geometry.ts` distance words (feet, miles) | Measure area, Draw territory |
| G2 | `packages/map/src/feature-selection.ts` (93) | Copy the logic | The shape type single, rectangle, polygon, freehand and radius (l.5); `selectionModeFromModifiers` (Shift adds, Alt removes, Shift+Alt intersects; l.65–73); `featuresIntersectingPolygon` (l.77, on `@turf/boolean-intersects`) | Test dots with Rooftec's `pointsInRing`, not `@turf/boolean-intersects` (Turf stays out; the brain marks Turf.js rejected, from the declined P2 stack). Turf counts a point on the edge as inside; Rooftec counts it as outside | Lasso select |
| G3 | `packages/map/src/map-feature-selection.ts` (467) | Adapt the pattern only | Screen points recorded, unprojected when the shape ends; camera handlers frozen while a shape is drawn; the radius shape as a 64-point screen-space ring (l.260); the 250,000-feature scan cap (`MAX_SELECTION_SCAN_FEATURES`, l.77) | Rewritten without GeoLibre's zustand store | Lasso select, Draw territory |
| G4 | `packages/plugins/src/plugins/terrain-measure.ts` (610) | Copy the heading part only | Heading and final heading (great-circle bearing, `bearingRows`) | Leave out "Terrain (3D)", which calls api.open-meteo.com | Measure distance |
| G5 | MeasureControl in `maplibre-gl-components` (MIT, opengeos) | Re-implement the rules; do not install | Enter or double-click finishes, Escape cancels; running total and segment list | Rooftec's wording and units | Measure tools |
| G6 | `packages/map/src/layer-sync-vector-render.ts` (938) | Copy the paint recipes | MapLibre's native heatmap layer with a colour ramp and optional weight; GeoJSON source clustering with count bubbles plus an unclustered circle layer | Pinned bubble look and words (O3) | Heatmap (MT3), count bubbles |
| G7 | `apps/geolibre-desktop/src/lib/commands.ts` (`isEditableTarget`, l.66–71; used by `hooks/useGlobalShortcuts.ts` l.57) | Copy the guard | Tool keys ignore inputs, text areas, selects and editable text | — | Rail keys |
| G8 | `packages/map/src/pmtiles-archive.ts` (215) | Pattern | One shared protocol registered once through `maplibregl.addProtocol` | Used for the draft's `pack://` protocol; kept as an option for PMTiles if Rooftec hosts its own tiles on AWS | Draft pack mount |
| G9 | `@geolibre/core` project JSON; `apps/geolibre-desktop/src/lib/offline-tiles.ts` (640) | Later, optional | An Owner/Admin export for a workbench, named in neutral words ("Open in the GIS workbench"), since a third-party name on a button breaks the word list (R8); a phone tile warmer, limited to the street-map host only, so aerial stays out | Drop the warmer's cartocdn.com entry: those are the CARTO basemaps B8 rejects | MT5, workbench |

**Not reused:** the `@geolibre/map` npm package; `maplibre-gl-components` (14 heavy runtime dependencies, 7.8 MB unpacked, its controls chunk 283,904 B gzipped, a corsproxy.io fallback); `maplibre-gl-geo-editor` with geoman (about 376 KB gzipped for geoman 0.9.2 plus geo-editor 0.11.2, before Turf; geo-editor declares geoman below 0.10.0 while GeoLibre itself drives it with geoman 0.10.10 through `setGeoman`); `maplibre-gl-basemap-control` (keyed providers, Google layers, EOX imagery it labels "non-commercial use"); `maplibre-gl-layer-control` (the Layers list is pinned); the ArcGIS FeatureServer loader (it asks for `outFields='*'`, which R6 allows only for the City's two layers); the full app.

**Other new packages:** terra-draw 1.40.0 (MIT, no dependencies, 47,041 B gzipped) and terra-draw-maplibre-gl-adapter 1.5.0 (MIT, 2,637 B gzipped, peer maplibre-gl ≥4). Their npm tarballs ship no LICENSE file, so the draft notices step needs their MIT text from the repo (Copyright 2022 James Milner). geographiclib-geodesic 2.2.0 (MIT) only if G1 uses it.

**How the notice reaches the licence list.** `scripts/licenses.mjs` writes THIRD_PARTY_NOTICES.md from package-lock.json and its VENDORED list (l.26–34). A file copied into the repository is covered only by a VENDORED entry with a licence text file beside it, as `app/map/openfreemap-liberty.json` is. A hand edit of THIRD_PARTY_NOTICES.md would fail `licenses:check` as stale. So the build adds `app/map/LICENSE-geolibre.md` holding the notice below, and one VENDORED entry with license "MIT" for each copied GeoLibre file, each pointing at that text. It then runs `npm run licenses` and `npm run licenses:check`.

**The notice, recorded as a plain licence fact** in THIRD_PARTY_NOTICES.md (through VENDORED), in the draft's THIRD_PARTY_NOTICES.txt, and as a header in each copied file (naming GeoLibre, the commit and the original path):

```
GeoLibre (opengeos/geolibre), commit 28c9a8a0d0a1 (v3.10.1, 2026-11-26)
Copied or adapted: packages/map/src/edge-lengths.ts; packages/map/src/feature-selection.ts;
packages/map/src/map-feature-selection.ts (pattern); packages/plugins/src/plugins/terrain-measure.ts
(heading only); packages/map/src/layer-sync-vector-render.ts (paint recipes);
apps/geolibre-desktop/src/lib/commands.ts (isEditableTarget)

MIT License

Copyright (c) 2026 Qiusheng Wu

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### 11.4 The GeoLibre self-host test (2026-11-28): why its app is not the Maps screen (E7)

Tested on localhost under a sub-path in Playwright Chromium, every outside request blocked and recorded, then re-checked by a second run.

- **It runs offline only with workarounds.**
  - The build as given (base "/") fails under a sub-path: 41 asset requests returned 404. The `GEOLIBRE_APP_BASE=./` build works.
  - On a fresh browser the app always asks for its default basemap style (tiles.openfreemap.org/styles/liberty). With that blocked the map never gets a style, so `?data=` is never fetched, the embed API never sends `ready`, and `loading=true` stays at "loading".
  - The only ways round it: a `?url=` project (absolute URLs only; relative and root-relative values are ignored silently) whose basemap is local or blank, or a same-origin launcher page that pre-sets the undocumented localStorage key `geolibre.lastBasemap`, plus a runtime `deployment.json` policy (no `plugins:install`, a local `registryUrl`, `shareUrl` "off", and so on). With all of them: 0 outside requests, ready in 4.8–8.0 s. Build flags alone changed nothing at start-up.
  - Without the policy every fresh start asks for plugins.geolibre.app (plugin-registry.json and blocklist.json) and the OpenFreeMap style: 3 outside requests (21, 21 and 18 times across the recorded runs).
- **Measure sends coordinates out without asking.** Its "Terrain (3D)" add-on sent sampled points along the measured line to api.open-meteo.com/v1/elevation with no consent prompt (2 times, blocked). Nothing in the docs turns it off. The distance still worked: 4,119.24 ft, heading 270° W.
- **Embed:** off by default (`connect()` timed out after 20 s); on with `sharing.embedOrigins`, where every command worked and `getRenderer()` returned "maplibre".
- **Offline after first visit:** the service worker precaches 976 entries, but project files, styles, tiles and `deployment.json` are not cached, so offline the policy is lost and the app falls back to its defaults.
- **Size:** 1,533 files in the default build (§11.2). The built JS, HTML and JSON files name 477 distinct https hosts.
- **Analytics:** a self-built copy has none unless an ID is supplied; the hosted sites load Google Analytics 4.

The full app is therefore not used for the Maps screen or the draft. Its MIT parts are (§11.3).

### 11.5 MapLibre pitfalls found in the offline spike, and their fixes (E9)

The spike (2026-11-28) drew a real Sioux Falls street map with MapLibre 6.16.0 (the repo's own files, byte-identical) under a sub-path, from one 2,147,549-byte pack through `addProtocol('pack')`: 0 outside requests, 0 errors, 1,038 features at z14 and 1,725 at z13, pixel-identical to the loose-file render. It ran on localhost, not on the artifact host and not through Rooftec's Vite and draft build.

| # | Pitfall | What happens | Fix | Proven |
|---|---|---|---|---|
| X1 | Worker URL | MapView.tsx l.4 imports the worker with Vite's `?url` and l.136 passes it to `setWorkerUrl`; the build emits a root-absolute `/assets/maplibre-gl-worker-*.mjs`, which fails under the artifact's sub-path ("Worker failed to load") | Do not call `setWorkerUrl`: MapLibre 6.16 loads the worker from beside `maplibre-gl.mjs` through `import.meta.url` (adding `?v=6.16.0`), so copy the worker next to the MapLibre chunk; or pass a page-relative path to the real folder (`./lib/maplibre-gl-worker.mjs` worked, `./maplibre-gl-worker.mjs` failed). A relative Vite base is unchecked | Yes |
| X2 | Sprite must be absolute | A relative sprite URL throws "Invalid sprite URL … must be absolute" and the map draws nothing | Make it absolute at run time (`new URL(u, document.baseURI)`) or use `pack://sprites/ofm`, which counts as absolute | Yes |
| X3 | Relative tile and glyph URLs resolve against the worker's folder | 404s with no MapLibre error event: a silently blank map | A `transformRequest` that makes each request absolute against `document.baseURI` on the main thread (not the template, because `new URL()` would encode `{z}/{x}/{y}`); or `pack://`, whose worker requests are relayed to the main-thread handler. Tests assert rendered features, never only "no errors" | Yes |
| X4 | Tiles arrive gzip-encoded | `addProtocol` must return an uncompressed pbf | Store tiles decompressed, or keep them gzipped and inflate each with fflate (already a dependency) | Yes |
| X5 | Glyph ranges | The city at z10–14 needs ranges 0–255 and 8192–8447 (en dash, em dash, curly apostrophe), plus one POI in 1024–1279; a missing range drops that glyph | Pack the needed ranges for Noto Sans Regular, Bold and Italic; z7–9 would also need 256–511 and 768–1023 (not packed) | Yes |
| X6 | Font folders with spaces | "Noto Sans Regular" folder names may be rejected or renamed by the host | Keep glyphs inside the pack | Avoided |
| X7 | CSP | Both variants rendered under a same-origin meta CSP that allows inline script and style. That is not strict, and the worker's own fetches were not covered by it | Test on the artifact host before relying on it | Partly |
| X8 | Aerial zoom | aerial.ts uses `tileSize: 256`, so MapLibre asks for about zoom Z+1 at map zoom Z | Set the packed aerial source's maxzoom to the zooms held | Unchecked in a browser |
| X9 | Style warnings | Liberty's shield filters warn "Expected value to be of type number, but found null" | Comes from the style, not the packing; leave it | Yes |

### 11.6 The offline map pack plan for the draft, with measured sizes (E8)

For the draft only; the AWS app uses live sources. Measured 2026-11-28.

**How a pack is made and loaded**
- The pack script lives in git under `scripts/` (for example `scripts/draft-pack.mjs`), not in `draft/`. It fetches from the street-map host, the building index, NAIP and SPC by https URL, and `tests/unit/draft-host.test.ts` (l.68–73) forbids any outside host in `draft/*.ts`, `.mjs`, `.html` or `.css`. The draft module reads only the relative pack files. The script's output goes to a git-ignored folder and is never committed (R10). It also writes the draft's `pack://` style and aerial source (§11.2).
- Each pack is one file: a JSON index followed by the blobs (the spike's format: 40 entries, a 1,519-byte index). The build ships each binary pack as one line of base64 text (`map/street.b64.txt`, `map/aerial.b64.txt`, `map/buildings.b64.txt`), because the artifact host serves only the file types it lists and refused `.pack` and `.bin` on 2026-11-29. The page decodes each one once and reads it with the unchanged `app/map/pack.ts`.
- The map reads packs through `maplibregl.addProtocol('pack')`. Each pack is fetched whole once. The aerial pack is fetched only when Aerial photo is pressed.
- Area: the measurements below are for the city box −96.85, 43.46, −96.60, 43.62. **Session choice for D-B: the service area** (−97.05, 43.35, −96.45, 43.75) for the street tiles and the building points. Then the dots match the pinned footer's 90,313, where the city box would pack 62,949, and every report of the sample day counted for the service area falls inside the packed area. It costs about 2.3 MB more raw street tiles (estimated) and about 0.22 MB more points (90,313 at 8 B is 722,504 B, computed). The map's minZoom is 10 and each source's bounds are the packed box. The aerial sample stays on the city box.
- Downloads stay within OpenFreeMap's offline caps (P11), with a unique User-Agent naming the app and no personal email. USA Structures is asked for by named fields only. No City data.

| Pack | Contents | Size (measured) | Files | Carson's yes needed |
|---|---|---|---|---|
| MapLibre 6.16.0 | maplibre-gl.mjs 1,108,049 B, worker 519,372 B, css 71,596 B | 1,699,017 B raw; about 0.45 MB gzipped for MapLibre alone (Rooftec's code on top, not measured) | 2–3 | No |
| street.pack | OpenFreeMap planet build 20261122_124456_pt, city box z10–14: 185 tiles, 4,399,115 B raw (3,042,849 B gzipped; average 16,448 B, largest 54,773 B); glyphs 342,192 B; sprites ofm and ofm@2x 223,885 B | 4,965,192 B plus the index (about 4.97 MB raw), or about 3.6 MB with gzipped tiles | 1 | Part of D-B |
| Wider street area (option) | The service area −97.05, 43.35, −96.45, 43.75 at z10–14: 1,020 tiles, about 6.69 MB raw or 4.73 MB gzipped (estimated from a sample of the rural ring) | About 2.3 MB more raw, or 1.7 MB more gzipped | 0 | Part of D-B (the session's choice inside it, above) |
| buildings.bin (building points) | USA Structures residential points in the city box: 62,949 points, LATITUDE and LONGITUDE only, as int32 microdegree pairs. No owner data. The service area holds 90,313 | 503,592 B for the city box (JSON rows would be 1.59 MB); 722,504 B for the service area (computed) | 1 | Part of D-B |
| aerial.pack, option A (optional NAIP sample) | NAIP z14 for the whole city (132 tiles of 512 px JPEG, 5.2–7.8 MB), z15–17 for one 1 km² neighbourhood (48 tiles, about 2.3 MB), and the flight-date index (17 photos, 3 dates) | 7.5–10.1 MB, one file of 15 MB or less | 1 | Yes (aerial.ts: "the app keeps no copy") |
| aerial.pack, option B | WebP quality 60 at z14–15 for the whole city (636 tiles) | 11.4–21.9 MB in 1–2 files; roof legibility not judged | 1–2 | Yes |
| storms.json (storm sample) | SPC reports for 2025-07-09 inside the service area: 4 hail, 1 wind, 0 tornado (1.3 KB as GeoJSON); the archived SPC day-1 1300Z outlook, categorical, hail, wind and tornado layers (18,024 B). Labelled as a dated sample with its valid time and "forecast" | About 20 KB | 1 | Yes (the sample day) |
| radar.bin (optional radar crop) | The MRMS MESH crop of the service area for 2025-07-09. On that day the whole city was above zero, and at the house MX measured it was the only 2025 day over 1 in (34.4 mm; MX §9 item 10), so the crop shows the three bands | Not measured; the service area is about 60 × 40 cells at the grid's 0.01° spacing (computed) | 1 | Yes (§13, decision 4) |
| Not packed | NWS alerts (SD had 0 at the check; the national feed is 1,700,117 B), so warnings show unavailable; the MRMS grid for the sample day, unless the radar crop above is packed, so its radar reads "No radar estimate is stored for this storm day."; vector z0–9 (11 tiles, 1.26 MB); the Natural Earth relief (1.16 MB); glyph range 256–511 (394 KB); citywide NAIP z16–17 (9,460 tiles, about 270–430 MB); footprint polygons (the vector tiles have building shapes from z13) | — | — | — |

**Totals**

| Draft contents | New data | New files |
|---|---|---|
| No aerial, real building points | About 7.2 MB raw (about 5.8 MB with gzipped tiles) | 5–7 |
| Plus aerial option A | About 14.7–17.3 MB | 6–8 |
| Plus aerial option B | About 18.6–29.1 MB | 7–9 |

With the service area (the session's choice for D-B), add about 2.5 MB raw (2.3 MB street tiles, estimated; 0.22 MB points, computed) to each row, or about 1.9 MB with gzipped tiles. The radar crop adds one file of a size not yet measured.

- **The host's limits** (`draft/artifact-host.ts`, enforced by draft:check since 2026-11-29):
  - a text file at most 16,000,000 B, and any other file at most 15,000,000 B;
  - a binary pack at most 12,000,000 B, so that its base64 copy fits the text limit;
  - only the file types the host lists, and no top-level name starting with "_".
- "Rooftec Draft 1" has 174 files, about 4.1 MB, in its live listing (2026-11-28). With the packs it becomes 179–184 files and at most about 36 MB (with the service area and the radar crop), within draft:check's 255 files and 64 MB and the host's 255 files and 64 MB per publish.
- **Answered 2026-11-29:** the host refuses `.pack` and `.bin` whatever the content type, and reserves top-level names that start with "_". So the shell template's draft page is `Shell.dc.html`. **Not checked:** the host's CSP for the module worker.
- **As built (2026-11-28, measured):**
  - street.pack 8,170,827 B (1,020 tiles, uncompressed);
  - buildings.bin 722,512 B;
  - aerial.pack 7,697,200 B (178 tiles);
  - storms.json 19,984 B;
  - radar.json 11,070 B (60 × 40 cells).

  As built on 2026-11-29, the draft holds these copies:
  - `street.b64.txt`: 10,894,436 B, decoding to street.pack exactly;
  - `aerial.b64.txt`: 10,262,232 B, decoding to 7,696,674 B with the photo index's source addresses removed;
  - `buildings.b64.txt`: 963,352 B.

  The built draft has 192 files and 28.43 MB (28,429,531 B) ([record](../tasks/mt1-map-toolbar-draft.md)).

### 11.7 draft:check, the notices step and the licence check (E10)

- **The outside-URL scan.** `draft/check-static.mjs` l.60–64 fails any http(s) string in a built .html, .css or .js file, except a short allow list. In Rooftec's Vite build the main MapLibre chunk keeps five such strings: `https://maplibre.org/` twice, `wiki.openstreetmap.org`, `maplibre.invalid`, and one github.com issue URL. The worker keeps two github.com URLs but is not scanned while it keeps its `.mjs` extension (l.42 matches only html, css and js). terra-draw 1.40.0 adds a default marker URL on raw.githubusercontent.com, used by its marker mode and as the selected-marker default. None of these is fetched as long as marker mode is not used (note pins use point mode, or a local `markerUrl`).
  - **These are not the only strings.** If the draft reused the live style and aerial modules, the Liberty JSON's tiles.openfreemap.org URLs and aerial.ts's NAIP URL would be built in too, and they are fetched (§11.2). So the draft gets its own `pack://` style and aerial source and a build-time switch keeps the live modules out.
  - **The scan has a gap, which the build closes rather than relies on.** l.42 skips `.mjs` files, so the worker and any `.mjs` chunk are never scanned. The build extends draft:check to scan `.mjs` files.
  - **The session's choice** (draft:check is A1b's own check, not a product rule, a golden fixture, a reference picture or an allowed difference, so it is not Carson's): run draft:check on a real D-B build, then add a dated allow list of exactly the library strings that remain, none of them fetched. The list is recorded with a dated line in the task record and CHANGELOG.md. Stripping the strings would edit library code and may break it (unchecked), so it is not used. terra-draw stays out of marker mode, or gets a local `markerUrl`.
- **Draft sources.** `tests/unit/draft-host.test.ts` l.68–73 forbids any outside host with a scheme in `draft/*.ts|mjs|html|css`. The pack-mount module names no outside URL, and the draft's credit lines are plain text without `http(s)://` (D3).
- **The notices step.** `draft/notices.ts` l.58–66 fails the build when a bundled package has no licence file or is not in THIRD_PARTY_NOTICES.md. terra-draw and its adapter ship no LICENSE file in their npm packages, so the step needs their MIT text supplied (§11.3).
- **The licence check.** `scripts/licenses.mjs` l.12 flags only `/\b(?:A?GPL|LGPL|SSPL|EUPL)\b/i` or a missing licence, so mapbox-gl's "SEE LICENSE IN LICENSE.txt" would pass. Proposed: also fail on "SEE LICENSE" unless the package is listed by hand. The script also turns a non-string licence into UNKNOWN and fails it (l.21, l.37); option 5 adds no such package. Copied files are listed only through its VENDORED entries (l.26–34), so the GeoLibre files need entries there (§11.3).
- **Data and font notices:** §8.3.
- **draft:smoke** (`draft/smoke.mjs`) opens every board at 1440 × 900 and 390 × 844, clicks every visible control inside `#dc-root` (MapLibre's own controls included), and fails on any page error or a missing or extra design link. A WebGL start-up failure must be caught and shown as the map failure panel (T13).
- **Where the component mounts.** `tests/unit/port-isolation.test.ts` stops production folders importing the draft, the generated screens or the design logic, but nothing stops `draft/` importing `app/map` or `app/components`. The Maps map box is `div#kit-map` in the generated KitMap block, which renders only while `kitMapShow` is set and is owned by React. So the draft module sits beside `#kit-map` or re-attaches when the block re-renders (for example with a MutationObserver). Generated files are not edited (map-toolbar §10.3 step 5).

### 11.8 The static private artifact page (Rooftec Draft 1) (E11)

**Facts:**
- The draft is the static build (`npm run draft:build`) on the design's sample data, with no server, sign-in or database (A1b, dated note 2026-11-26, app plan l.1223; the static-draft link is l.1228; Carson's own words in l.1223 are "Real app on sample data" of 2026-11-25 and "I thought that is what we have been building the last week"). Packing real data goes beyond that dated "design's sample data" line, which is why decision 4 is Carson's.
- `draft:check` requires every reference to be relative and allows no outside request, within the size and file-count limits (§11.7).
- No artifact capability serves map tiles. The page can be given a location capability for Locate me.
- Draft 1's Maps screen today is the generated pinned drawn map, with no MapLibre, OpenFreeMap, Esri or City code in its bundles.

**Options for Carson (§13, decision 4).** Carson chose D-B on 2026-11-28 ("Real map, no fake customers"). It is built ([record](../tasks/mt1-map-toolbar-draft.md)). Before his answer, the fallback was D-A, the design as drawn.
- **D-A, no data packing (matches the pin outside the rail):** the toolbar runs on the drawn kit map.
  - Select, lasso and draw territory work on the drawn dots in drawing units.
  - **Measure tools and side lengths show as unavailable on the drawn map:** a drawing has no true scale, so any reading would be an invented number (R1).
  - Warnings and outlook show the unavailable state: "Weather service warnings are unavailable right now. That is not the same as no warnings." and the same form for the outlook (O16, O17).
  - Credits stay the pin's neutral rows.
- **D-B, the live MapLibre map reading packed files** (map-toolbar §10.2; §11.6):
  - The packs: the street pack and building points for the service area (session choice, §11.6), the storm sample, and, if Carson says yes, a NAIP sample and the sample day's radar crop.
  - Each source's credit line shows inside the map area as plain text (R4, D3), in an attribution control that is always visible and holds no MapLibre link (§8.1). If a line cannot show, the map area shows the "unavailable" state.
  - **A credits page goes with D-B.** Q19 and R4 need the exact lines on a credits page as well as in the map area, so the draft adds one relative page reached from the attribution control's "Full credits" link. How draft:smoke's design-link check counts that link is unchecked.
  - City data stays out. Live warnings show unavailable; the outlook shows the dated sample.
  - **The sample day in the Storms tab.** The pinned list and words hold the design's Nov 13: the day rows, "Nov 13 radar hail" in the Map key, the watched-customer block and the drawer lines. The real sample day (2025-07-09) has different reports and is Carson's to place (§13, decision 4).
  - **Locate me, session choice:** the page is given the location capability, once it is checked that the position stays in the browser, so "never stored or sent" stays literally true. If that check fails, Locate me shows "Location is off for this site. Allow it in your browser to use this."
  - **Catches:**
    - The design's sample pins, buildings, hail path and wind line are in drawing units and would need placing on real coordinates.
    - Sample canvass statuses (Do not knock included) and sample saved properties would sit on real houses.
    - The design's sample storm day (Nov 13) is drawn by hand; the real sample day (2025-07-09) has different reports.
    - Development uses synthetic data, so Carson decides whether any of that is acceptable.

### 11.9 The fully live map on the AWS server (E12)

- The same component as the draft, with live sources: OpenFreeMap (street), NAIP (view only), `/api/buildings/tiles` (building dots), `server/storm` (reports, radar), the NWS alerts and SPC outlook adapters (MT1), and the City stores (server side, by role).
- Credit lines show with links in MapLibre's attribution control (D3 live form), set up as in §8.1: always visible, no MapLibre link, and a "Full credits" link to the credits page.
- Deploys run only from "Run workflow" on main, after a green merge (CLAUDE.md).
- OpenFreeMap has no SLA (B9).

### 11.10 The City (E13)

- The City's site serves data, not a basemap.
- Its ArcGIS REST layers are called by the Rooftec server, never the browser.
- Permits and parcels are stored whole by Owner/Admin button only (R6).
- "Open on the City’s site" is an outbound link (CY6).
- No City data goes into the static draft (R6). The City's footprints have no confirmed licence (map-toolbar l.182).
- City contact and the resale question wait for go-live (CY7).

---

## 12. Conflicts and verifier notes

### 12.1 Conflicts (resolution in brackets)

1. **Toolbar base:** the three-toolbar branch (Carson 2026-11-25) against the build plan's Maps screen in Rooftec Draft 1 (Carson 2026-11-26). [The newest decision wins: the build plan's Maps screen.]
2. **Engine:** G1 "MapLibre with OpenFreeMap" (settled, "do not reopen it") against Carson's 2026-11-26 "use geolibre instead of maplibre". [G1 holds until Carson approves a CLAUDE.md edit (§0.2, R11); option 5 keeps MapLibre with OpenFreeMap, as GeoLibre itself renders with MapLibre, so it needs none. Carson confirms the reading (§13, 1).]
3. **Rail placement:** the rail "on the map's left edge" against the pinned cluster at the top-left; the mock-up moves the cluster to the top-right. [Settled by the pin and Carson's words together: the cluster stays; the rail goes on the left edge below it (§13, for information). Its design status is decision 2.]
4. **The rail is not in the pin**, and the pin is read-only. [Open: the dated allowed-differences line or pinned design v2 (§13, 2). Until then, everything new sits inside the map box.]
5. **Several storm days** (Carson 2026-11-25) against W15 and the pinned single-day toggle. [Carson's own choice governs; W15 is a foreman default. One day stays the default, Proposed (§13, 8).]
6. **Radar bins:** the built code, map-toolbar l.90 and §9 item 4, and the mock-up treat WX-1 as unset; constants STM-1/2 (Carson 2026-11-17) and the pinned WX-1 "Set" say otherwise. [Three bands.]
7. **Layers menu:** built "Show on the map" with three rows against the pinned "Layers" with five. [The pin.]
8. **Map picture label:** built "Map view" against pinned "Map picture". [The pin.]
9. **Zoom and Locate me:** built MapLibre controls at the bottom-right against the pinned cluster buttons and dialog. [The pin.]
10. **Full screen:** the browser API against the pin's fill-the-window. [The pin; Carson's 2026-11-08 request was for the button.]
11. **Door-status colours:** built MX4 six, pinned seven, mock-up six. [The pin, with "Come back".]
12. **Status filter:** pinned hide against the mock-up's fade to .12. [Hide.]
13. **Storm report look:** built kind-coloured circles against pinned white marks with the kind's letter. [The pin; D113 covers only the size filter.]
14. **Radar shade:** built single purple against pinned slate bands. [The pin.]
15. **Outside radar coverage:** brain hatched against the built gray fill. [Settled: the brain rule ranks above a build session's own paint choice (§0.2); hatched (§13, for information).]
16. **Radar credit:** two wordings. [Proposed: one merged line; A41's licence check settles it (§8.1).]
17. **Storm reports credit:** the built per-layer line against MX §4.2's single line for every storm layer. [Proposed: per-layer lines in the map corner, the MX line on the credits page; A41's licence check settles it (§8.1).]
18. **Third-party names outside the map area and credits page** in the built Storms tab, legend and aerial caption, and in the mock-up ("Live NWS warnings", "SPC outlook, day 1", the footer's "USA Structures", "Apple Maps and Google Maps links"). [The pin's neutral words; exact lines only in the map attribution and the credits page.]
19. **Measure:** the Dec. 3 rule and the pin (no measure tool) against Carson's 2026-11-25 measure tools. [The tools are decided; MT4 waits for the wording (§13, 5).]
20. **Territories:** the pin saves territories only from a selection; Carson chose freehand territories. [Carson's newer choice, Owner/Admin only, with the pinned dialog words.]
21. **Lasso "Set a status"** against per-door, licence-gated results and Sales/PM "no assigning". [Dropped: settled by D112 (Carson 2026-11-21) and the pinned "no assigning" (§13, for information).]
22. **Rail panels** against pinned controls ("Layers and filters", a second Storms panel). [Proposed: a "Filters" panel; storm tools in the Storms tab.]
23. **Touch targets:** 48 px (map-toolbar §3.1, MX §7) against the pin's 32 px and 44 px on a coarse pointer. [The pin.]
24. **Live weather layers:** app plan 2.2 l.757 "live weather layers" not built, against Carson's 2026-11-25 warnings and outlooks. [Resolved by Carson's newer choice: warnings and outlooks are built; live radar stays out (§13, for information). Their labels and default are in decision 3.]
25. **City data:** brain notes say never request owner or contractor fields; CLAUDE.md (Carson 2026-11-17) copies the layers whole, limited by role. [CLAUDE.md; the brain notes are stale.]
26. **Map look:** the brain's pastel recolour and the built warm-neutral streets against the pin and A41's "tuned toward the design's drawn map". [The pin.]
27. **NAIP year:** the brain note's "2022 tile" against 2023 in the pin and the code. [2023, with the live flight date per place.]
28. **Count bubbles on a storm day:** built "step aside" against the pinned bubbles with hail bands. [The pin.]
29. **Roles:** MX's "Estimator", "Only an Owner/Admin starts a lead" and the brain's per-tool lists against the pinned ACCESS table, app plan 1.4a and Q2. [The app plan and the pin.]
30. **Building source and licence:** MX decision 1 (USA Structures) built but not confirmed; data.gov says public domain, the ArcGIS item says CC BY 4.0. [Proposed: confirm USA Structures with a CC BY credit (§13, 7).]
31. **Static draft against the live map:** packing real data would place sample pins and statuses on real houses, and goes beyond the dated "design's sample data" line. [Open (§13, 4). Until then, D-A.]
32. **NCEI Event Footprint Catalog:** the brain note has an evaluating and a rejected row. [Out, by MX §4.2 l.110 and Carson's 2026-11-08 decision.]
33. **The pinned credits popover** (neutral words) against A41's credits page (exact lines). [Settled by Q19 and A41: a separate credits page linked from the attribution control inside the map area; the popover stays as pinned (§8.1).]
34. **No-permit wording:** pinned "No City permit on record for this address. A missing permit never means no work." against A41's test and permits-lead-source "no City record since 2015". [Proposed: the pin's sentence; the test reads "never claims no work" (§13, 8). Until then, the pinned sentence, and A41's test is not reworded.]
35. **Roads over the aerial photo:** the pin keeps road lines and the river over the photo; the built layer covers roads. [Settled by the pin and A41's "tuned toward the design's drawn map" (B11; §13, for information).]
36. **Street credit line:** the built "OpenFreeMap © OpenMapTiles Data from OpenStreetMap" against the OpenMapTiles and OSM terms when no links are possible. [Proposed: the draft line in D3; A41's licence check settles it (§8.1).]
37. **Door-knock heatmap by person** (map-toolbar §5.3) against W8's "no location" for per-person counts. [Proposed: company-wide only, unattributed, with a guard against one person's route (§13, 6).]
38. **Storm import schedule:** mx3 l.81's waiting daily job against the app plan's "No other background job is added". [Settled by the app plan, which ranks above the task record: person-started imports (§13, for information).]
39. **Aerial copy in the draft** (pack plan) against aerial.ts "the app keeps no copy". [Open (§13, 4). Until then, no aerial copy.]
40. **The empty storm list text** blames the kinds when the size tile hid the day (open-items l.83). [Proposed fix wording in S0d; A41 fixes it.]
41. **MapLibre's on-screen link:** the default attribution control adds a "MapLibre" link and starts compact; the brain's OpenFreeMap note says to leave MapLibre's attribution on; Q19 allows no third-party name in the map area beyond the exact licence lines. [Q19 wins: `compact: false`, `customAttribution` with the licence lines only, MapLibre's notice in THIRD_PARTY_NOTICES (§8.1, D12).]
42. **Canvass CSV credit:** the pinned neutral line against a CC BY reading of the building index and MX §3's "its CC BY credit". [Open (§13, 7). Until then, the CSV as pinned.]
43. **Watched-address settings:** the pinned 3 km and W18's unset smallest size have no constants.md rows. [Open (§13, 10). Until then, 3 km as drawn and no size filter.]
44. **Option 3 and the workbench against W9:** a browser-served GeoLibre app is a shipped client that bundles or loads LGPL and GPL code, and its Mapbox features need an account. [W9 holds (R9): only a trimmed build, or a CLAUDE.md change Carson approves (§11.2; §13, 1 and 12).]
45. **Toolbar additions outside the map area** (Storms tab, Layers rows, key entries, Canvass "Select by", territory dialog, the status-line note on the stored storm area) against A41's "screen done outside the map area". [Open (§13, 2). Until then, every new control sits inside the map box.]
46. **Wind reports with an unknown speed:** a 58 mph filter would drop them, against R1 and "unknown wind stays unknown". [Every report is a W point; "speed unknown" where the source says UNK (O9).]
47. **Radar across several days:** a plain maximum has no valid time and hides an unknown day. [Each cell keeps the day of its highest value; unknown days are marked (S2).]

### 12.2 Verifier notes (appendix)

All three verifier passes and the engine checks were applied. Where a verifier was only partly right, the item was kept and the reason is given here.

- **B7 City imagery.** The plan-brain verifier is right that rev19 l.287 does not decide a view-only City imagery layer. The item stays "not offered now" because the pinned Map picture group (precedence 2) has only Street and Aerial photo. The 1998–2014 history view is marked Open instead of being ruled out.
- **O21 and O16/O17.** Both verifiers are right that the app plan line says "live weather layers", not "live weather radar"; the quote is fixed and O16/O17 are now Conflicts. The resolution is kept (warnings and outlooks are built; live radar is not), because Carson's 2026-11-25 words name only "live NWS warnings, SPC outlooks" and the rest of the app plan line still stands.
- **D5 building licence.** The completeness verifier says the brain's verified note lists USA Structures as public domain (data.gov). The licence check of 2026-11-28 found the ArcGIS item lists CC BY 4.0. Both are recorded; the CC BY credit line is kept as Proposed because it meets either reading.
- **Engine figures corrected:** option 5's data is 5.8–29.1 MB (not 6–17 MB), with each binary file at 15 MB or less (not 16); the GeoLibre builds measure 217 MB and 139 MB (not the 251 MB and 176 MB in GeoLibre's own comment); the wider street area costs about 2.3 MB raw (1.7 MB is the gzipped figure); geoman plus geo-editor is about 376 KB gzipped at geoman 0.9.2; 0.45 MB gzipped is MapLibre alone; the scanned MapLibre chunk holds one github.com URL, not two; "strict CSP" and "proven in the artifact" overstated a localhost test; GeoLibre's own lockfile drives geo-editor with geoman 0.10.10; `@geolibre/embed` now has 22 versions, the newest 3.11.0; release gaps include patch releases; the GeoLibre lockfile's 22 entries without a licence field are 11 workspaces and 11 permissive third-party packages; the self-host run's request totals are 21, 21 and 18 across 24 result files.
- **Size alone does not block the full GeoLibre app on the artifact host** (one version holds 256 MB over several publishes); the file count and per-file limits do. The repo's own draft:check still caps the folder at 64 MB, which the app also fails; both statements are in §11.2.
- **Stale research notes:** the claim that neither the repo nor the brain mentions GeoLibre (research notes l.634) is out of date; both have GeoLibre notes dated 2026-11-26. The run report's "dl-spike and work-spike do not exist" is stale: both were created during that run.
- **Turf:** not used (G2 uses Rooftec's pointsInRing), so the brain's "rejected" status for Turf.js needs no change and is not put to Carson.
- **W numbering:** C1's "W6" is rev19's W6 (the peddler licence, l.340, l.1273), and S4's "W11" is rev19's W11 (l.764), not the register rows of the same names.
- **Design note kept as Open:** the saved-property key swatch and the "Come back" dot share #7A1FC2 (K1).

**Second round (citations, rules, decisions), 2026-11-28.** Each refuted item was opened in its source. All nine citation findings were right and are fixed (B3, G2/G3, G7 and the notice, §11.8 l.1223, O7's quotes, W8's status, the D113 quote, licenses.mjs l.21, package.json against package-lock.json). The rules and decisions findings were applied, with these notes:
- **Watched-address smallest size (§5.2).** The rules verifier says the spec itself decided that an unset size means "no size filter". W18 says that, not the spec ("The smallest size stays unset, meaning no size filter, until WX-1 is set"). The verifier is still right that the line needs a constants.md row, and W18's condition lapsed when WX-1 was set. So the row is put to Carson (decision 10), and the W18 reading is only the fallback.
- **Decision 2, two verifiers combined.** The rules verifier would keep the storm tools in the rail until the dated line. The decisions verifier says the draft build need not wait. Both hold: the draft is built now with every new control inside the map box, and the dated line moves them to the pinned regions outside it. Option (b), pin v2, delays only those regions, not Draft 1.
- **Decision 4 (draft:check), two verifiers combined.** The decisions verifier is right that the allow list is the session's call, not Carson's. The rules verifier is right that an allow list could not cover the live style's and aerial module's URLs, because those are fetched. So §11.7 records the session's choice after giving the draft its own `pack://` style and aerial source and extending the scan to `.mjs` files.
- **Locate me in the draft.** Made a session choice (decisions verifier), on the condition the rules verifier raised: it is not yet checked that the artifact's location capability keeps the position in the browser.
- **Heatmap guard (O19).** The verifier asked for a guard without naming one. The 48-hour delay and the two-person minimum are the session's proposal, and the one-knocker case goes to Carson (decision 6).
- **Wind "UNK".** The rules verifier says SPC files often give the speed as UNK. Rooftec's own parser keeps UNK as null (storm.ts l.46, l.69), which bears this out; the frequency was not counted.
- **Not done here, because only this file was edited:** the constants.md rows (§5.2), the VENDORED entries and LICENSE-geolibre.md (§11.3), the tools.ts lasso hint (T17), and the draft:check `.mjs` scan (§11.7) are build steps. This spec states them, and the build makes them.

---

## 13. Decisions for Carson

**Answered 2026-11-28** (decision-register.md part F): decision 1, "GeoLibre's parts (Recommended)", option 5; decisions 2 and 3, "Yes to both (Recommended)", the Proposed wording and the dated allowed-differences line of 2 (a); decision 4, "Real map, no fake customers (Recommended)", option (c) with aerial option A, the radar crop packed and the real day listed under its own date as a labelled sample day; decision 5, "Yes, with side lengths (Recommended)", option (a) and no saving to a note. Decisions 6 to 12 take their recommended answers under Carson's permission of the same day ("You don't need to ask for my permission. I give you permission for everything right now"; decision-register.md part F). Wherever this spec says "Proposed" for an item those answers cover, read "Decided (Carson 2026-11-28)".

Only the questions that only Carson can answer, most important first. **Until Carson answers, the build uses the recorded rule and the design as drawn** (app plan Q25, l.2207; stop 4, l.2212: a session "never picks a value"). Where no rule exists, it uses the narrowest choice, and his answer then switches it. Each decision names that fallback. "Blocks" names the part that cannot start, or cannot pass its gate, until he answers.

1. **Engine: how GeoLibre is used.** *Blocks MT1 to MT4 (the toolbar code). MT0's tools.ts and geometry.ts stand meanwhile.*
   - (a) **Option 5.** MapLibre stays the map, so G1 needs no change. From GeoLibre come six copied or adapted MIT files (§11.3): side lengths on shapes, lasso shapes with the Shift and Alt modifiers, a heading on distances, heatmap and cluster paint, and the keyboard guard. It also reuses GeoLibre's pack-protocol pattern. terra-draw (MIT, not GeoLibre) does the drawing.
     - Left out: GeoLibre's layer list (the pinned Layers wins), its data formats and loaders, and its look and units. The brain's GeoLibre note lists the layer list and the data formats among the reasons for choosing GeoLibre.
     - It replaces the recommendation in map-toolbar.md §10.3 step 2(a) (the `maplibre-gl-*` plugins and possibly `@geolibre/map`). The plugins bring their own buttons, panels, units and document key bindings, and they fail the licence and notices checks. `@geolibre/map` installs mapbox-gl and Cesium and pins its own maplibre-gl (§11.2).
     - It works in the draft and on AWS, is W9 clean and is free. It takes about 5 to 7 sessions (estimate), against 4 to 6 for option 1.
   - (b) **Option 3,** GeoLibre's own app in an iframe on the AWS server. It conflicts with your 2026-11-26 choices (Draft 1 first; the decided wording) and with W9 as written, and its Mapbox features need a Mapbox account and token. It is possible only as the later workbench (decision 12), as a trimmed build.
   - (c) **Option 1,** MapLibre with Rooftec's own code only. It reverses your 2026-11-26 choice of GeoLibre.
   - Also: confirm that (a) meets "use geolibre instead of maplibre". G1 holds either way. If you want, it can gain a note ("MapLibre with OpenFreeMap, with GeoLibre's MIT parts on it"), an edit only you approve.
   - **Recommended: (a). The G1 note is optional.**
2. **The dated allowed-differences line for the toolbar.** *Blocks the app's Maps gate (A41: "screen done outside the map area"). The draft build does not wait.*
   - Fallback: the rail and every new control sit inside the map box, and every pinned region outside it stays as drawn.
   - (a) One dated line that names the rail and its panels inside the map box, plus each addition outside it:
     - the Storms-tab date picker, "Storm days on the map (pick several)" and the storm filter (S1, S2, S4);
     - the two new Layers rows (O16, O17);
     - the new Map key and Storm key entries (K5);
     - the drawn-shape hand-off into Canvass "Select by" (C1);
     - the count line in the territory dialog (C2);
     - the status-line note when the view crosses the edge of the stored storm area (§5.3);
     - the wind wording, if you choose 9 (a).
   - (b) Pinned design v2 first. It needs your `design-ref/` folder and new reference pictures, and the additions outside the map box wait for it.
   - **Recommended: (a) now, folded into v2 at the next design pin.**
3. **The toolbar's words.** *Does not block: the draft is built with these words and changed if you name others.*
   - Nothing decided the rail's words, so all of them are this session's. Your 2026-11-26 instruction was to build to what was already decided (map-toolbar.md §10.1 l.172), and §10.3 step 3 asks you to confirm the spec.
   - (a) Accept the Proposed wording as written:
     - §2.2 O16 to O20, with "Weather service warnings" and "Storm outlook" both off by default, and their unavailable lines;
     - §3 K5;
     - §4.2 T17 to T22;
     - §5.4 S1 to S4;
     - §6.2 C1 to C7.
   - (b) Name the changes.
   - **Recommended: (a).**
4. **What Draft 1's Maps section shows.** *Blocks the pack step only. Fallback: (a), the design as drawn.*
   - Why it is yours: A1b's dated line puts the draft on "the design's sample data" (your "Real app on sample data", 2026-11-25). On 2026-11-26 you also wrote "we might have to wait until we push it to the AWS server". Packing real data goes beyond that line.
   - (a) **D-A:** the toolbar on the drawn map, with no real data. It matches the pin outside the rail. Measure tools show as unavailable on the drawn map, and warnings and outlook show unavailable.
   - (b) **D-B with sample data on real houses:** the packed street map, real building points and the 2025-07-09 storm sample. The design's sample pins and door statuses are placed on real buildings and labelled as sample.
   - (c) **D-B without sample data on real houses:** the packed street map, real building points in one gray, and the storm sample. The sample properties stay in the list and drawers, with no pin on a real house.
   - With D-B only:
     - **Aerial photo.** (i) A packed NAIP sample, option A: one file of 15 MB or less (z14 for the city and one neighbourhood in detail, 7.5–10.1 MB), draft only, with its flight dates. (ii) Option B: WebP z14–15 for the whole city (11.4–21.9 MB, 1–2 files; roof legibility not judged). (iii) None, which keeps aerial.ts's "the app keeps no copy". Fallback: (iii).
     - **The sample day's radar.** Pack the MRMS crop for 2025-07-09, so the three bands show (size not measured; on that day the whole city was above zero, MX §9 item 10). Or show "No radar estimate is stored for this storm day." Fallback: no crop.
     - **The sample day in the Storms tab.** The pinned list and words hold Nov 13: the day rows, "Nov 13 radar hail" in the Map key, the watched-customer block and the drawer lines. Either the real day is listed under its own date as a labelled sample day, and the words that name the day on the map take its date. Or the pinned Nov 13 rows stay, and the real day is added beside them as a labelled sample row. Both change a pinned region, so both fall under the decision 2 line. Fallback: the second way.
   - Session choices for D-B, not questions (§11.6, §11.8):
     - the service area for streets and building points, so the dots match the pinned 90,313 and the sample day's reports fall inside the packed area;
     - the page's location capability for Locate me, once it is checked that the position stays in the browser.
   - **Recommended: (c), with aerial option A, the radar crop packed, and the real day listed under its own date as a labelled sample day.** It shows the toolbar on a real map without attaching sample customers or Do not knock marks to real homes.
5. **Measure tools wording.** *Blocks MT4 only (M1). Fallback: the rail shows no measure tools.*
   - (a) Confirm the wording in §7 M3 (map-toolbar.md §4) as written, with GeoLibre's side lengths on areas and territories and a heading on distances (M5). The wording is a flat map estimate in feet, square feet, miles or acres, never in squares, with the caveat line, never stored and never on a customer document.
   - (b) The same without side lengths or heading.
   - (c) Change the wording.
   - And: may a map estimate ever be saved to a note (M4)? Fallback: no.
   - **Recommended: (a), and no saving to a note for now.**
6. **Roles on the new tools.** *Does not block. Fallback: the narrowest set, with note pins, the assignee filter and the heatmap for Owner/Admin only.*
   - (a) As proposed:
     - note pins dropped by the Owner, Admins, Sales and the PM, and seen by every Maps role;
     - the assignee filter for Owner/Admin and the PM (Everyone, Me, Nobody) and for Sales (Me, Nobody), and not for the GC;
     - the door-knock heatmap company-wide only, from unattributed points.
   - (b) A narrower or wider set you name.
   - And the one-knocker case: when one person does most of the knocking, the company-wide heatmap shows that person's route. The proposed guard (O19) leaves out the latest 48 hours and shows a cell only where at least two people knocked in the period. Is that enough, or should the heatmap wait until the company has more knockers?
   - **Recommended: (a), with the guard.**
7. **The building index source, and the canvass CSV's credit.** *Does not block. Fallback: USA Structures as built (MX decision 1), and the CSV as pinned.*
   - (a) Confirm USA Structures. Its service-area residential count, 90,313 (measured 2026-11-28), is the pin's figure.
   - (b) Another source: Microsoft Global ML Building Footprints or Overture Maps (both have brain notes), or the City's footprints, which have no confirmed licence. That means a re-import and new counts.
   - The credit line follows the licence text through A41's check. The licence fact differs by record: data.gov lists public domain, and the ArcGIS item lists CC BY 4.0.
   - And the canvass CSV, which hands out the building positions. (i) It carries the exact CC BY line, under a dated word-list exemption for that file. Or (ii) you confirm the public-domain reading, and the pinned neutral line stays.
   - **Recommended: (a), and (i) for the CSV, which meets either reading.**
8. **Two open conflict choices.** *Does not block.*
   - **Several storm days.** (a) One day on the map by default, as drawn, with several as an opt-in (S2). (b) Several days whenever more than one is picked, with no opt-in. Fallback: the pinned one day; the opt-in waits for your answer and the decision 2 line.
   - **No-permit wording.** (a) The pinned sentence stays ("No City permit on record for this address. A missing permit never means no work."), and A41's test is read as "never claims no work". (b) The drawer uses A41's "no City record since 2015"; a pinned region changes and needs its own dated line. Fallback: the pinned sentence. A41's test is left as written, and the clash stays an A41 open item.
   - **Recommended: (a) for both.**
9. **The wind line's live source.** *Does not block. Fallback: the pinned line and words on the drawn map only. On a live map, every wind report shows as a W point, keyed inside the map box.*
   - (a) Every wind report shows as a W point, labelled "speed unknown" where the source gives no speed. Reports of 58 mph and over carry the "58 mph and over" mark (STM-3). The status line's "drawn as the wind line" and the Map key's line swatch then change, under the decision 2 line.
   - (b) Keep the line only on the drawn map, and leave wind reports off the live map until a source for a track exists.
   - **Recommended: (a).**
10. **Open rows and settings already listed for you, or missing a row.** *Does not block. Fallback: the drawn state, and unset settings stay unset.*
    - Under "1 in or more", should Nov 13 keep its 2 size-unknown points (the day passes on its largest)? Should a day the size tile took off the map come back by itself after "Any size"? At 1.75, should the watched line, the rings and "Select buildings near this day’s reports" hide when no hail point shows? (open-items l.234–236)
    - If the General contractor is given Maps or Canvass "Full", does D113.2 still hide Do not knock? (l.210; the row recommends hiding it only while he cannot record door results.)
    - Should assign lists that offer people whose licence is not on file warn, block, or stay as they are? (l.143)
    - After a hand-over, which fields move to the taker? The drawn state keeps accountable, strips, tasks, visits, booking type and territories with the removed person. (l.188)
    - **The watched-address alert has no constants.md rows** (§5.2). One is the distance, which the pin gives as 3 km. The other is the smallest hail size: W18 kept it unset "until WX-1 is set", and WX-1 is now set. Fallback: 3 km and no size filter.
    - **Recommended:**
      - keep the 2 size-unknown points;
      - let the day come back after "Any size";
      - hide the watched line, rings and link at 1.75 when no hail point shows;
      - hide Do not knock only while he cannot record door results;
      - warn, never block;
      - move the removed person's territories and building assignments to the taker, and leave the history as it was;
      - constants.md rows with the distance at 3 km and the smallest size unset (no size filter) until you give one.
11. **Street map continuity.** OpenFreeMap has no SLA. *Does not block. Fallback: (a).*
    - (a) Accept the map failure panel for now.
    - (b) Self-host a regional extract on the AWS host (a storage cost; needs your yes).
    - **Recommended: (a) now, (b) before go-live.**
12. **An optional "GIS workbench" on AWS for Owner/Admin, later.** *Does not block. Fallback: not built.*
    - (a) Not now.
    - (b) Build it as a separate page. W9 rules out GeoLibre's full build, because it bundles the LGPL gdal3.js loader and loads GPL pglite-postgis. So it is possible only as a trimmed build without those parts, or after a CLAUDE.md change you approve. Its Mapbox GL JS features would also need a Mapbox account and token.
    - **Recommended: (a).**

### For information: settled, not questions

- **Storm data refresh on the AWS server** is settled by the plan. App plan 2.2 (l.757) says "No other background job is added", and the plan ranks above mx3's waiting daily job. So storm imports stay person-started (a command, or an Owner/Admin button), and warnings and outlooks are fetched when a map asks. You are asked only if you want a daily import job.
- **Weather service warnings and the storm outlook** are built as you chose on 2026-11-25 ("live NWS warnings, SPC outlooks"), over the older app plan line. They are live only on the AWS server. Their labels and default are in decision 3.
- **The credits page** is a separate page reached from the map's credit corner, with each line taken from its licence text through A41's check. The pinned "Map and data credits" popover stays as drawn (§8.1).
- **draft:check's allow list** is the session's own check, recorded with a dated line (§11.7).
- **Settled by the pin and your rules:**
  - the rail on the left edge, below the pinned cluster;
  - door statuses hidden, not faded (C5);
  - the pinned 44 px touch targets;
  - road lines and the river over the aerial photo (B11);
  - outside radar coverage hatched (O8);
  - the lasso's "Set a status" dropped (D112 and the pinned "no assigning");
  - Esri off (Money and Accounts; turning it on is yours at any time).
