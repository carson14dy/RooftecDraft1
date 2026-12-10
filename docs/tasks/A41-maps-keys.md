# A41 Maps: the key table (contract for A41b, T5)

Read from `app/ui/generated/_pages/Maps.tsx` (`Page`, `PageAfter`; 89 distinct `v.*` keys since the T0 re-pin) and the design logic `app/ui/legacy/Maps.logic.ts` (`pageVals`, draft-only, not imported by production). Types are in `app/pages/maps/types.ts`; the builder is `values.ts`.
Source words: **page state** = `MapsState`; **frame** = the shell's `sh*`/`kitAnch` keys, passed through from the office layout; **off** = has-flag false, A41c (no sample rows).
"Unknown shape" column: what the design draws when the value is unknown, loading, unavailable or denied. Unknown is never zero (invariant 6).

## Frame (not built by the page)

| key | drives | live source | unknown/denied |
|---|---|---|---|
| shPageOk, shPageDenied | page body vs permission panel | frame | denied: panel |
| shPermTitle, shPermText, shPermLink, shPermHref | permission panel text and link | frame | as the frame has them |
| shp | which popup blocks draw (`shp.PGPROP`, `PGLAYERS`, `PGLOCATE`, `PGREPORT`, `PGDAYDEF`, `PGCREDITS`) | frame object, set from `MapsState.popup` / `selectedBuildingId` | none open |
| shMenuKey | arrow keys in the Layers menu | frame | no-op |
| shCloseBtn | every popup's close button | frame | no-op |
| kitAnch | popup anchor position | frame | "" |
| kitChips | `kitChips.WX1` chip (`cls`, `aria`, `label`, `open`) on the radar-sizes-unset line | frame (settings chip for WX-1) | omitted: the chip draws empty |

## Header, search, Properties tab

T0 re-pin (2026-12-10, `design/canvas/v1/Maps.dc.html` sha256 `07ba49ad...` to `cd95366f...`): the design's only sample-text literals on the board were made holes, and the design logic returns the same strings (`NOW.line`, `NOW.asOf`), so the sample renders pixel-identical. Every other literal is a fixed word of the design. The "14"s at `_pages/Maps.tsx:475` on are svg `width`/`height` attributes, not text, and the shell's own "As of" lines are in the shell, not this page: no holes for them.

| key | drives | live source (A41b) | state to reproduce |
|---|---|---|---|
| pgDateLine (hole) | the `p.pg-date` line under "Maps" | the page's clock, read after mount only (the A25a rule): "Thursday, December 10 · 10:12 am Central" in the company's zone (viewer record, America/Chicago fallback) | "" before mount |
| pgAsOfText (hole) | the two "As of" stamps (Properties and Storms headers), drawn only when `pgAsOf` | not drawn in A41b (`pgAsOf` false); when A41c adds an offline cache: "As of <time>" | "" |
| pgCanLead | New lead and the board's Place a pin buttons | `viewer`: role holds lead.create (Owner/Admin, PM, Sales) | false: no buttons |
| pgNewLead | New lead button (also in the empty state) | action `newLead`: hands off to `/map`, or `/map?building=<id>` when a building's drawer is open (2026-12-10, until the A29 sheet lands; no pin is placed on /maps) | no-op when not pgCanLead |
| pgPinP | `aria-pressed` of New lead | always "false": no pin mode on /maps | "false" |
| pgPlacePin | "Place a pin" in the search-down / no-match / storms empty text | action `newLead` (same hand-off to `/map`) | hidden without pgCanLead |
| pgQ | search box value | page state `query` | "" |
| pgQIn | typing | action `search(text)` | |
| pgQKey | Enter picks the first result; Escape clears | page (calls `openProperty`/`search("")`) | |
| pgSearchDown | "Address search is unavailable" + Place a pin | `properties` is unavailable and query >= 2 chars (also `/api/geocode` failing) | true |
| pgHasRes | results list shows | results.length > 0 and not down | false |
| pgRes | result rows `{id, addr, step, kind, pick}` | `/api/properties` rows filtered by query (address, 2+ chars, max 5); `step` is the label of the job's step from `/api/pipeline` (STEP_LABELS) when exactly one open job matches the row by address line, unit and city and `open_projects` is 1; otherwise "" (unknown, never guessed) | `[]` |
| pgNoRes | "No match. Place a pin instead." | query >= 2, ready, no rows | false |
| pgTabP, pgTabS | `aria-selected` of the two tabs ("true"/"false") | page state `tab` | props selected |
| pgTabPi, pgTabSi | tab `tabIndex` ("0"/"-1") | page state `tab` | |
| pgTabProps, pgTabStorms | tab clicks | action `selectTab` | |
| pgTabKey | Left/Right/Home/End between tabs | page (`selectTab`) | |
| pgHideP, pgHideS | hide a tab's panel | page state `tab` | |
| pgCount | " (n)" after "Property results" | rows.length once ok | "" while loading/unavailable (no count) |
| pgAsOf | the "As of" stamps (text: `pgAsOfText`) | off: the design's offline cache; no server source | false (an As-of time is not invented) |
| pgReady | the list draws | `properties.status === "ok"` and rows > 0 | false |
| pgCards | card rows `{id, bid, addr, step, stepName, draft, watch, sel, cls, open, aria, href, openLabel, openAria, pick}` | `/api/properties` (`address_line`, `city`, `open_projects`); `draft` = `location_source` is a manual pin; `watch` = id in `watched.addresses` for the chosen day; `href` = `/projects/<open project>` from the property route, else the property id link; `step`/`stepName` from `/api/pipeline` the same way as `pgRes` (exact one-job match by address line, unit and city), else "none"/"" (the card then reads "unknown", not a step); `/api/pipeline` has no property id | `[]` |
| pgFirst | first-use text (no properties) | properties ok and empty | false |
| pgFirstT | first-use sentence | static words (design's: "No properties yet. New lead adds the first one." / "No properties yet." without lead.create) | |
| pgLoading | loading status | `properties.status === "loading"` | true |
| pgUnavailable | unavailable block with Retry | `properties.status === "unavailable"` (the design always sets false here and uses pgMapDown; A41b sets it true for a failed list read) | true |
| pgRetry | Retry buttons (list, storms, map) | action `retry` | |
| pgMsg | notice under the storm tiles | page state `message` | "" |

## Storms tab

| key | drives | live source | state |
|---|---|---|---|
| pgDayCount | " (n)" after "Storm days" | `stormDays` rows after the kind/size filters | "" until ok |
| pgDefX, pgDayDef | "What is a storm day?" popup button and its `aria-expanded` | page state `popup === "PG-DAYDEF"`; action `open` | "false" |
| pgKindT | Hail/Wind/Tornado tiles `{label,on,go}` | page state `kinds`, action `toggleKind` (at least one stays on, sets `message`) | all on |
| pgPerT | 30 days / 12 months / 5 years tiles | page state `period`, action `setPeriod`; sets the `from` of `/api/storms/days` | "12 months" |
| pgSizeT | Any size / 1 in or more / 1.75 in or more | page state `size`, action `setSize`; filters on `largestHail` | "Any size" |
| pgSizeNote | note: unknown-size days show under Any size only | days with `largestHail === null` exist and size != Any size | "" |
| pgSReady | day list draws | `stormDays` ok and rows > 0 | false |
| pgDayRows | rows `{bid,title,line,on,act,go}` | `/api/storms/days`: counts per kind, `largestHail` ("size unknown" when null), radar from `radarMaxMm` ("no radar estimate stored" when null) | `[]` |
| pgSEmpty | empty text | `stormDays` ok and zero rows (the design also ties it to `pn.first`) | false |
| pgSEmptyT | empty sentence | static: "No stored storm in this period for these kinds." | |
| pgSLoading | loading | `stormDays.status === "loading"` | true |
| pgSDown | unavailable + Retry | `stormDays.status === "unavailable"` | true |
| pgFresh | freshness table `{k,v}` (source, last checked) | `/api/storms/sources` (`checkedAt`, `holdsTo`); a source with no check reads "unknown" | `[]` while loading/unavailable |
| pgOn | the chosen day's block `{label, stat, lines, key, watch, watchBtn, select}` | page state `stormDay` + `stormReports` + `watched` ring: `stat` counts reports shown and the radar line; `key` lists report/radar/watched swatches; `watch` is the ring sentence (n watched addresses within STM-5 km); `select`: "off: A41c" (design links to Canvass) | null when no day chosen or its reads are not ok |
| pgDayOff | "Take it off the map" | action `chooseDay(null)` | |
| pgShowWatched | "Show them first on Properties" | action `selectTab("props")` | hidden with no watched |
| pgWatchIds | `data-watch` ids of the ringed addresses | `watched.addresses[].propertyId` joined by space | "" |
| pgWx | line "radar hail estimates ... until WX-1 is set" and the chip | radar on, a day chosen, and the WX-1 setting unset (from the frame's settings chip; true when `kitChips.WX1` is present) | false |
| pgRepV | report popover `{title,line,href}` | `stormReports.reports` row by `reportId`: kind, size ("size unknown" when `magnitude` null), day, place; `href`: "off: A41c" (Canvass) -> "" | `{title:"",line:"",href:""}` |
| pgUseList | "Use the property list" in the map-failure panel | action `selectTab("props")` | |

## Map area, tools, pin, layers

| key | drives | live source | state |
|---|---|---|---|
| kitMapShow (read by `KitMap`) | map block vs failure panel | the map host mounted and not failed | false: failure panel |
| kitMap, kitMapAerial, kitMapCancel, kitMapDown, kitMapIn, kitMapKey, kitMapMove, kitMapOut, kitMapStreet, kitMapUp, kitPaper, kitPaperShow | the design's KitMap/KitPaper (rail tools, zoom, street/aerial, paper) | replaced by `MapHost` in production; KitPaper: off | not set |
| pgMapDown | "map could not start" panel | page state `mapFailure !== null` | true |
| pgFull | full-screen note | page state `fullScreen` | false |
| pgWrapCls | wrapper classes (` is-drawer`, ` is-full`, ` is-pin`, ` is-nocol`, ` is-aerq`, ` is-watch`) | page state: drawer open, fullScreen, pinMode, colour layer off, aerial question, a watched ring shown | "" |
| pgAerQ | "Aerial photo flown: <date>" | the aerial credit line when aerial is on (`/api/maps/credits`); "unknown" when the date is not in the credits; "" on Street | "" |
| pgPin | pin-mode overlay | page state `pinMode` | false |
| pgPinTap | tap on the pin overlay | action `placePin` (the host resolves the tap point and nearest building) | |
| pgPinCancel | Cancel | action `cancelPin` | |
| pgMe | "blue dot is your position" line | page state `me === "shown"` | false |
| pgMeOff | "Location is off for this site" | page state `me === "refused"` | false |
| pgNoCol | "Canvass status colors are off" | page state `layers.colour === false`; off: has-flag false, A41c (canvass status colors have no server source) -> false | false |
| pgLayers | Layers menu `{label,on,off,dis,why,tog}` | page state `layers`; reports/radar need a chosen day ("Pick a storm day first"); filtered by `/api/maps/layers` | five rows; the two day layers disabled with no day |
| pgLocYes, pgLocNo | Locate me dialog | actions `locate` (browser position, shown only, never sent) / `open(null)` with `me = "refused"` | |
| pgDir | "Directions" button in the drawer | opens the maps app at the property's lat/lng; no name sent (page-side link) | hidden when no point |
| pgIndexLine | footer line | "The building index is not loaded. Properties and pins still work." when tiles fail; else building count and release from `drawer.building.words`/`release`, or "The building index: release unknown" before any drawer is read (the design's fixed "90,313 ..." line is not copied) | the failure sentence |
| pgCredits, pgCredX | "Map and data credits" button and `aria-expanded` | page state `popup === "PG-CREDITS"` | "false" |
| pgCreditRows | credits popup rows `{t}` | `/api/maps/credits` (`credit` per line, the combined storm line) | `[]` while loading; "Credits are unavailable. See /maps/credits." row when unavailable |

## Property panel (the drawer: `pgP`, `pgSel`-style keys)

`pgP` is one object; the board reads these fields. Source: `GET /api/maps/buildings/:id/drawer` (building tap) and `GET /api/properties/:id` (card pick). An unread or denied drawer field reads "unknown", never "none" or 0.

| key | drives | live source | state |
|---|---|---|---|
| pgP.id, pgP.addr | panel title and address | drawer `properties[0]` (`id`, `addressLine`) or the property row; "Address unknown" with none | |
| pgP.draft | "location is a draft" | property `location_source` is a manual pin | false |
| pgP.stepName | the step | live: `/api/pipeline` row whose `id` equals the drawer job's `id` (exact; the first open job), `STEP_LABELS[step]`; "unknown" when the pipeline read is denied or unavailable | "unknown" |
| pgP.who | accountable person | off: the pipeline row has only `accountableUserId`, and `/api/members` gives no names, so no name source: "unknown" (never invented, never the id) | "unknown" |
| pgP.source | "Pin placed by hand" / "City address match" | `properties[0].matchWords` / `location_source` | "" |
| pgP.jobs | job lines `{t}` | `drawer.jobs` (number, status, work type); empty -> "No open job" line only when the read is ok | `[]`; loading shows nothing |
| pgP.work, pgP.openLabel, pgP.href, pgP.measure, pgP.quote | Open job / Open the last job, Measure, Quote links | `drawer.jobs[0].id` -> `/projects/<id>`, `/projects/<id>/measure`, `/projects/<id>/quote` (route names to confirm in A41b) | `work` false: link hidden |
| pgP.secs | structure lines `{t,lab,labT}` | `GET /api/properties/:id` `structures` -> sections; draft/inferred sections labelled "draft · internal only" | "No structures measured yet." only when the read is ok |
| pgP.age, pgP.ageSrc | roof age line (inferred) and its source line | `drawer.history.roofAgeLine`; source from `history` provenance (`as of`, credit) | "Roof age (inferred): unknown, ..." |
| pgP.permits | History rows `{tag,desc,meta,contractor,review,canTag}` | `drawer.history.permits` (`descriptionQuoted`, `record`, `flags`); `contractor` only with Owner/Admin (key present); `canTag` = `drawer.actions` holds `change_tag` | `[]` |
| pgP.noPermit | "no City record" line | `history.state === "no_record"`; "unverified" shows `history.message`, never "no record" | false |
| pgP.watched, pgP.watchLine, pgP.canWatch | "Watched since" spot and Stop | `drawer.watched` (`since`, `by`); `canWatch` = `pgCanLead`; the sentence is the STM-5 distance | false |
| pgUnwatch | Stop watching | action `unwatch` (POST `/api/maps/watched/:id/stop`) | |
| pgTagOpen, pgTagX, pgTagTog, pgTags | permit-tag menu | page state `tagOpen`; tags Roof / Roof related / Not roof / Unclear; `changeTag` for Owner/Admin: **off: A41b has no tag write route** | hidden |
| pgCitySite | "Open on the City's site" | `drawer.actions` holds `open_city_site` (Owner/Admin); opens the City search in a new tab | hidden |

## Building versus property (T0)

The board's drawer is keyed by property, the server's by building. A tap on a building reads the building drawer (`selectedBuildingId`):
- With a company property at it (`drawer.properties` not empty): `pgP` is the first property's card (address, step, source, jobs from every property there) plus the building's sections (history, owner, storm, watched); "Open property" links the old `/properties/:id`.
- With none: no property card. The title is the City parcel's address (`drawer.parcel.address`) or "Address unknown"; the building sections still draw; the board has no "New lead here"; the header New lead (`lead.create`) opens `/map?building=<id>`, where the old panel offers "New lead at this building". The General contractor sees no write.
- A tap on a card or result selects the property (`selectedPropertyId`), reads `GET /api/properties/:id`, and opens the building drawer only if the property has a building the page can read; else the property card draws alone and the building sections read "unknown".

## Map mount (T0)

`kitMapShow` draws the board's `#kit-map` box; `MapHost` is portalled into it (opaque, inset 0, inline styles) and covers the design's sample svg; no other `kitMap*` key is set. Full spec: `app/pages/maps/types.ts`, section MapHostMount; props: `MapHostProps`.

## Counts

- Page keys read by `Page`/`PageAfter`: 89 (78 pg*, 11 frame: shPageOk, shPageDenied, shPermTitle, shPermText, shPermLink, shPermHref, shp, shMenuKey, shCloseBtn, kitAnch, kitChips). Plus the 12 `kitMap*`/`kitPaper*` keys the embedded KitMap and KitPaper read.
- Live in A41b: 76 of the 78 pg* keys (`pgDateLine`, `pgAsOfText` added). Off whole: pgAsOf, pgNoCol. Off in part (a field of a live key): the pgP step/who fields, the tag write (pgTags/pgTagOpen draw, the change does not), `pgOn.select`, `pgRepV.href`, KitPaper, the rail's drawing tools, territories, note pins, the several-day calendar and opportunity leads (the last five have no pg* key: they live in KitMap's rail, which `MapHost` replaces).
