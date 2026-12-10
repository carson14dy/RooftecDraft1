# A42 Canvass: the key table (contract for A42b)

Read from `app/ui/generated/_pages/Canvass.tsx` (`Page`, `PageAfter`; 73 distinct `v.*` keys: 64 `pg*`, 9 frame) and the design logic `app/ui/legacy/Canvass.logic.ts` (`pageVals`, draft-only, not imported by production). The embedded `KitMap` and `KitPaper` read 13 more (`kitMap*`, `kitPaper*`). Types are in `app/pages/canvass/types.ts`; the builder is `values.ts` (a stub today).
Source words: **page state** = `CanvassState`; **frame** = the shell's `sh*` keys, passed through from the office layout; **off** = has-flag false (no sample rows). "Unknown shape" is what the design draws when the value is unknown, loading, unavailable or denied. Unknown is never zero (invariant 6). Every server read is a `CanvassLoad<T>`: idle, loading, ok, denied (403), unavailable (anything else).
Design order of the seven door results, kit dot class `kit-s0` to `kit-s6` and filter class `pg-f0` to `pg-f6`: not_visited, no_answer, not_interested, interested, inspection_booked, do_not_knock, come_back. The design's `BUILDING_STATUSES` already lists "Come back"; it equals `CANVASS_RESULTS` in `packages/domain/src/canvass.ts`.

## Frame (not built by the page)

| key | drives | live source | unknown/denied |
|---|---|---|---|
| shPageOk, shPageDenied, shPermTitle, shPermText, shPermLink, shPermHref | page body vs permission panel | frame. Crew never reach the office layout; the General contractor reads the page | denied: panel |
| shScrim, shCloseBtn | every popup's scrim and close button | frame (`app/shell/popups/values.ts`); the page's `closeTop` as Maps does | no-op |
| shp | which popup blocks draw: `shp.PGASSIGN`, `PGTERR`, `PGRETIRE`, `PGWD`, `PGCSV` | frame object plus `CanvassState.popup` | none open |

## Page keys (64 in the board today)

`pgDateLine`, `pgAsOfText`, `pgIndexLine` and `pgCsvCredit` are **proposed holes**: the board reads none of them yet (the literals sit at `Canvass.tsx:19, 160, 339, 577`); they join the 64 once T0 re-pins the design, as A41b's T0 did.

| key | drives | live source (A42b) | state to reproduce |
|---|---|---|---|
| pgDateLine (HOLE) | the `p.pg-date` line under "Canvass" (`Canvass.tsx:19`, "Saturday, November 14 · 10:12 am Central") | page clock after mount only, company zone (`viewer.timeZone`, America/Chicago fallback), `dateLine()` as Maps | "" before mount |
| pgAsOf | the "As of" stamp in the list header | off: no offline cache until A42c; `pn.offline` has no source | false |
| pgAsOfText (HOLE) | the stamp text (`Canvass.tsx:160`, "As of 10:12 am"), drawn only when `pgAsOf` | `As of <time>` when A42c adds the cache; "" until then | "" |
| pgWrapCls | wrapper classes ` is-drawer`, ` pg-f`, ` pg-f<i>` | page state: a building's panel open; status filters. The `pg-f` rules hide only the design's sample `.kit-dot`s under `.kit-mbox`, which `MapHost` covers, so the real dot filter is `CanvassHostExtras.statusFilter` | "" |
| pgModes | three tiles `{label, on, go}`: This map view, A territory, Near a storm day | page state `mode`; action `setMode` | "view" on |
| pgIsTer, pgTer, pgTerOpts, pgTerIn | territory select | `GET /api/territories` rows: `{v: id, label: name · buildings · assignedName}`; "Nobody" when `assignedName` is null; `chooseTerritory`. `pgIsTer` is false with no territory (the design draws no select) | loading/unavailable: no select, `pgLine` says so |
| pgIsStorm, pgDay, pgDayOpts, pgDayIn | storm day select | `GET /api/storms/days` (the Maps read); options are stored days only: `{v: day, label: dayLabel(day)}` (the old tab took any date) | unavailable or denied: the select has one option "Storm days are unavailable" and no selection is made |
| pgKms | 0.5 / 1 / 3 km tiles | page state `km`; the server takes 0 to 5 | 1 km |
| pgLine | the status line under the selector | built from `selection.label` and `total` / `shown`: "<source>: n residential buildings, the first 500 listed." `view` with no box or a box over 0.2 degrees: "Zoom in to select the buildings in view." No storm day chosen: "Choose a storm day." `selection` unavailable: "The selection cannot be read right now. That is not the same as none." While reading: "Selecting…" | never "0 buildings" for an unread selection |
| pgMyLic | the viewer's own licence line | Owner/Admin: `licences` row whose `id` equals `viewer.id`. Project manager and Sales: `GET /api/canvass/buildings/:id` `me.licence`, which exists only after a building is opened; before that "Your peddler license: unknown until you open a building." General contractor: "Read only. Owner, Admin, Project manager and Sales record door results and notes." (role words; no names, because no route gives a non-manager names) | "" for the Owner when no row |
| pgTiles | seven tiles `{label, dot, on, n, cls}` | `selection.byStatus` (the whole selection, not the 500 rows); `go` = `toggleFilter`, sent as `status=` so the server filters (a client filter breaks past 500). General contractor: no "Do not knock" tile (design `doorSeen`, D113.2) | `n`: "…" loading, "unknown" unavailable, never 0; `is-zero` only when read and 0 |
| pgFOn, pgFAll | "Show all" | page state `filters.size > 0`; `clearFilters` | false |
| pgDcOn, pgDc, pgDcNote | "Door counts by person" table | off: `selection` rows carry no recorder, and per-building history is one request per building. Owner/Admin and Project manager would see everyone's, Sales their own. No sample names | `pgDcOn` false |
| pgListH | the list heading | "Buildings · n of N, first 100 listed" from `total` and the filter | "Buildings" before ready |
| pgListOn, pgRows | row list (first 100 of at most 500) `{id, bid, label, status, extra, dot, foot, notes, who, cls, go}` | `selection.buildings`. `bid` `pg-row-<uuid>`. `id`: the short id (first 8 characters of the uuid; the design's "b-es-001" is sample text). `label`: "Residential building" (`primaryUse` when set) plus the point as "near 43.5xx, -96.7xx" rounded to 3 places; the design's "Building near <street> and <cross>" has no source (no street in the index). `foot`: `sqFeet` or "unknown" (the line then reads "unknown sq ft footprint": the literal " sq ft footprint · " around it is design text). `notes`: "n notes" or "no notes". `who`: "assigned to <name>" only when a name is known (`territories[].assignedName` for the territory source; the Owner's licences list), else "assigned" for a set `assignedTo`, "not assigned" for null. `extra`: "" (the design's "Recorded … arrived …" and "Held: …" lines are the phone's A42c). `cls`: ` is-cur` for the open building. `go`: `openBuilding`. General contractor: status "" and the neutral `kit-sp` dot for Do not knock | never a sample row |
| pgListNone, pgNoneText | empty text | selection ok and no rows: "No building in this selection has that door result." with a filter, else "No residential buildings in this selection." | false |
| pgLoading | skeleton | `selection.status === "loading"` | true |
| pgUnavailable, pgRetry | unavailable block with Retry | `selection.status` unavailable or denied; `retry` | true |
| pgOwner | the "Owner tools" section | `canvass.manage` (role `owner_admin`) | false: no section |
| pgOff | "needs a connection" lines and disabled buttons | frame `shOffline` (the office bag) | false |
| pgSelNone, pgSelOff | disabled Assign and Save territory | no rows in the selection, or offline; Save territory also needs `mode === "view"` and a box (see Territories) | |
| pgWhoOpts, pgAsg, pgAsgIn, pgAsgLab | assignee select and its label | `licences.canvassers` as `{v: membership id, label: name}` plus Nobody `{v: "", label: "Nobody"}`; state `assignee`; `setAssignee`; label "Assign the <shown> selected to" | loading/unavailable: Nobody only, Assign disabled |
| pgAsgGo | Assign button, opens PG-ASSIGN | `open("PG-ASSIGN")` | |
| pgAsgQ, pgAsgCap | PG-ASSIGN question and cap line | "Assign n buildings to X?" / "Clear who is assigned on n buildings?"; cap "Assigning covers the first 500 of N." when `total > shown` | |
| pgAsgDo | confirm | `assignSelection(ids of the shown rows, assignee or null)`: `POST /api/canvass/assign`, 500 per request, new idempotency key; toast "n buildings assigned to X." (no undo: a write is not undone here) | |
| pgTerOpen, pgTerWhat, pgTerF, pgTerE, pgTerBad, pgTerName, pgTerWho, pgTerSave | Save-as-territory popup | `createTerritory`: `POST /api/territories` with the view's **box** (at most 0.2 degrees), a name of 1 to 80, an assignee, and `stormDay` when `mode === "storm"`. The server stores a box, never a list of ids, so the button is enabled in "This map view" only (the old tab had it nowhere else); `pgTerWhat` says "This map view: the box on screen becomes the territory, n buildings in it now." Name taken: server 409 `name_taken` shown in `pgTerE` | |
| pgCanRetire, pgRetOpen, pgRetQ, pgRetDo | Retire territory | `mode === "territory"` and a territory chosen; `retireTerritory(id, revision)`: `PATCH /api/territories/:id {revision, retired: true}`; 409 `stale_revision` reads "This territory changed since you read it" and reloads | |
| pgLicX, pgLicOpen, pgLicTog, pgLicSum | licences disclosure and its summary | `licences` rows without a number or past `expiresOn`: "n without one" / "all on file"; "unknown" while loading or unavailable | |
| pgLics | one row per canvasser `{name, status, cls, nid, did, n, d, err, badN, badD, nIn, dIn, save, canWd, wd}` | `GET /api/canvass/licences`. `status`: "on file through <day>", "ended <day>" (`pg-bad`), "not on file". `d` is shown in the design's "Dec 31, 2026" form and **parsed to YYYY-MM-DD** before `POST /api/canvass/licences`; `number` 2 to 40 characters; "Enter the license number." / "Enter the last day, like Dec 31, 2026." stay as client words. `wd` opens PG-WD | roster is whoever the server lists (Owner/Admin, PM, Sales), not the design's four names |
| pgWdQ, pgWdDo | Withdraw popup | `saveLicence(id, null, null)`; question names the member by `name` | |
| pgCsvOpen, pgCsvWhat, pgCsvOff, pgCsvLabel, pgCsvDo | CSV popup | `exportCsv`: `GET /api/canvass/export.csv` (`canvass.manage`, `no-store`). **The file is the company's whole canvass record, not the selection**, so `pgCsvWhat` says "Every building your company has a canvass record on, one row each." (the design's "<selection>: n rows" has no source); `pgCsvOff` is offline only (the row count is unknown, not 0). `pgCsvLabel` "Download" | |

## Holes made by A42b T0 and T0s (2026-12-10, re-pin)

`design/canvas/v1/Canvass.dc.html` `8a03a5cb…` becomes `558013a2…`; `_Shell.dc.html` `e898bd1d…` becomes `497006d1…`. The shared KIT:SHEETS block is copied into every board (port:verify-canvas needs the 28 copies identical), so all 28 pins and the manifest's design hashes moved. Each design logic returns the old string, so the sample is unchanged.

Board (T1 fills them; each is a whole text node, drawn as `span.sc-interp`):

| key | the line | live value |
|---|---|---|
| `pgDateLine` | the date under "Canvass" | as Maps |
| `pgAsOfText` | the list header's "As of" stamp | "" until A42c |
| `pgLicHint` | the licence disclosure's hint (the sample date "Dec 31, 2026") | the format example and the company zone's name |
| `pgIndexLine` | "90,313 residential buildings in the index, May 2025 release, ..." | as the table above |
| `pgCsvResult` | CSV popup "Door result" | door result, the Do not knock reason and the time it was recorded |
| `pgCsvNotes` | CSV popup "How many notes it has" | how many notes it has and the last activity time |
| `pgCsvCredit` | the file's last line | `Building locations: <credit>`, the release or unknown |
| `pgCsvNever` | "No names, phones or emails" | "No owner names, phones or emails" (the file holds the canvasser's name) |

"The download is recorded in Activity." stays literal: T2 adds the export's audit row.

Shell, drawer P-101 (every page that mounts `Sheets`): `kitBdAddrLine` ("Not in the index"), `kitBdClass` (the class), `kitBdImagery` ("May 3, 2025"), `kitBdRadarLine` ("Radar history starts Oct 14, 2020; ..."), `kitBdAssignWho` (". Carson assigns buildings."; it follows the existing `kitBd.assignName` hole in the same paragraph), `kitBdNoAddr` ("No address yet... The index is incomplete."). They are top-level keys, beside `kitBdLead`. The hole audit has a shell entry and a Canvass entry, with no exemption.

## Kit keys for the map

| key | live source | state |
|---|---|---|
| kitMapShow | the map host mounted and not failed (`!mapFailure`) | false: the board's own failure panel is the shell's (the Canvass board has **no** `pgMapDown`; see Gaps) |
| kitMap | the minimal Maps object: no pins, labels, road paths, handlers | |
| kitMapAerial, kitMapCancel, kitMapDown, kitMapIn, kitMapKey, kitMapMove, kitMapOut, kitMapStreet, kitMapUp, kitPaper, kitPaperShow | unset (`kitPaperShow` false); the host covers the box | not set |

## Door results, notes and one-building assign: the kit's P-101 and P-100 (no `pg*` key)

The board's row `go` opens the shell's building drawer (`Sheets.tsx` `kit-p101`, "Canvassing" section) and Do not knock sheet (`kitOn.P100`). **No live page mounts `Sheets` today**, so none of this exists live. A42b either mounts those two blocks with a page-built `kitOn`/`kitBd` bag (the Pipeline's `sheets.ts` pattern, `app/pages/pipeline`) or builds its own drawer; the keys the sheets read are:
`kitOn.P101`, `kitOn.P100`, `kitBd` (`label, id, foot, age, ownerOn, owner, occ, props, hasProp, propHref, canLead, storms[], permits[], noPermit, cityLine, chip, dnk, dnkWhy, held, heldLine, tilesOn, tiles[{id, pressed, popup, off, go, dot, label}], why[{t}], back, write, canAssign, assign, assignOpts[], noAssign, assignName, histOn, hist[{t}]`), `kitBdBack`, `kitBdNote`, `kitBdAssign`, `kitBdLead`, `kitBdDir`, `kitBdCity`, `kitF.back`, `kitF.note`, `kitIn.back`, `kitIn.note`, `kitBad`, `kitErr.back`, `kitErr.note`, `kitErr.dnkWhy`, `kitDk` (`label, id, whys[], off, already`), `kitDkGo`, `kitOffline`.
Live sources: `GET /api/canvass/buildings/:id` (`BuildingCanvassBody`: chip, history, `statuses` with `needsLicence`/`locksBuilding`, `dnkReasons`, `me.licence`, `canvassers`, `directions`); writes `recordResult`, `addNote`, `assignOne`. The rules the tiles carry: a result with `needsLicence` is disabled without `me.licence.onFile` (the server answers 409 `peddler_licence_required` anyway); Do not knock opens the reason choice (`sign_posted` / `asked_not_to_return`, 400 `dnk_reason_required` without one) and a locked building takes nothing more (409 `do_not_knock_permanent`); the General contractor sees no tile, note box or assign select.
Parts of the design's drawer with **no source** (off in A42b): "Come back on (optional)" (the server holds no come-back date; `kitBd.back` false), "Open your property", "Storms near here", "City permits" and "Owner on record" (A41's `GET /api/maps/buildings/:id/drawer` has them; A42b may read it for those sections or leave them off), "Offline. Door results are saved on this phone" (A42c).

## Design literals the live page must change

Candidates for holes (re-pin `design/canvas/v1/Canvass.dc.html`, then the hole audit `tests/unit/repin-text-nodes.test.ts`), as A41b's `pgDateLine` and `pgAsOfText` were:

| literal | where | live value | proposed key |
|---|---|---|---|
| "Saturday, November 14 · 10:12 am Central" | `Canvass.tsx:19` | `dateLine(now, zone)` | `pgDateLine` |
| "As of 10:12 am" | `Canvass.tsx:160` | "" (A42c) | `pgAsOfText` |
| "90,313 residential buildings in the index, May 2025 release, incomplete and without addresses." | `Canvass.tsx:339` | `GET /api/buildings-source` (`residential`, `release`; needs `property.read`, **check the General contractor holds it**): "<n> residential buildings in the index, <release> release, incomplete and without addresses."; unread: "The building index: release unknown" | `pgIndexLine` |
| "A last line naming the public building index, May 2025 release" | `Canvass.tsx:577` | the file's last line is `Building locations: <USA_STRUCTURES_CREDIT>`; the release is `source.release` or unknown | `pgCsvCredit` |
| "Type the last day like Dec 31, 2026. A license counts through its last day, Central time." | `Canvass.tsx:321` | a format example plus the company's zone ("Central" is `viewer.timeZone`'s plain name) | optional `pgLicHint` |
| The "In the file" list (`Canvass.tsx:564-578`) and "No note text" | CSV popup | the real file also holds the Do-not-knock reason, the result's time and the last activity time | decide at A42b: a hole, or a one-line design edit |
| "The download is recorded in Activity." | `Canvass.tsx:594` | **unverified**: `grep audit` in `server/canvass/routes.ts` finds nothing for the export; check `server/audit` before keeping the sentence | |

Other design words that stay fixed: "A selection is a list to look at. It never creates leads." (equals `CANVASS_WORDS.selection` in meaning), "Door results already recorded stay as they are.", "Anyone who knocks needs a city peddler license on file first…".
In the kit's P-101 and the sample page: "May 3, 2025" (imagery date), "Mon Nov 16" (come-back placeholder), "Oct 14, 2020" (radar start), "Carson sets this.", ". Carson assigns buildings." (a person's name in a fixed sentence) are literals the live drawer must not draw as they are.

## CSS sentinel check (`tests/unit/client-bundle.test.ts`, `sampleSentinels`)

Run 2026-12-10: the sentinels (every `CUSTOMERS` name in `fixtures/canvas/registry.ts`, every `P-10xx` job number but P-1001, "Lindgren", "P-1039", "Larkspur") were searched in `app/styles/pages/Canvass.css` and in `app/ui/generated/_pages/Canvass.tsx`: **0 hits in both**. Unlike Maps, the Canvass sheet needs no exemption. The sample building ids ("b-es-001", "b-sx-…") are not sentinels and appear in neither file (the sheet has only `pg-*` and `kit-s<i>` class rules). A `Canvass-Phone` page does not exist in the repo yet (A42c), so it was not checked.

## Roles (server: `canvass.read`, `canvass.record`, `canvass.manage`; the store row `canvass`, migrations 037 and 038)

| role | reads the page and the selection | records a door result or note | assigns, territories, licences, CSV |
|---|---|---|---|
| Owner/Admin | yes | yes | yes (`pgOwner`) |
| Project manager | yes | yes | no |
| Sales (estimator) | yes | yes | no |
| General contractor | yes, read only (no Do not knock tile or status, no note box, no tiles) | no | no |
| Crew | no (the office layout sends them to `/crew`) | no | no |

A refused read (403) is "denied" and draws the board's own panel (`shPageDenied`) or hides the part, never an empty list.

## Inventory: what the old `/map` Canvass tab, `CanvassSection` and `map.tsx` do, and whether the board has a control

| old action | where | board control | verdict |
|---|---|---|---|
| Select by the map's view (box at most 0.2 degrees; "Zoom in") | CanvassPanel | `pgModes` "This map view" | covered, **needs the host to pass `onView`** (`MapHost` does not; types.ts `CanvassHostExtras`) |
| Select near a storm day's hail reports, 0.5/1/3 km | CanvassPanel | `pgIsStorm`, `pgDayOpts`, `pgKms` | covered; a date input becomes a stored-day list |
| Select a territory | CanvassPanel | `pgIsTer` | covered |
| Status tiles with counts, as a filter | CanvassPanel | `pgTiles`, `pgFAll` | covered |
| Count line, first 100 listed, "assigning covers all N" | CanvassPanel | `pgLine`, `pgListH`, `pgAsgCap` | covered (cap words change) |
| Open a building from the list | CanvassPanel | `pgRows[].go` | covered only if the drawer exists (see next) |
| Status dots on the map (`/api/canvass` box) and the legend | map.tsx, MapView `canvass` prop | none in the board | **gap: host extras**; the legend's "(permanent)" is on the tiles only in the drawer |
| Assign the selection (500 per request) | CanvassPanel | `pgAsg*`, `PGASSIGN` | covered |
| Save the view as a territory | CanvassPanel | `pgTer*`, `PGTERR` | covered; in "This map view" only |
| Retire a territory (confirm) | CanvassPanel | `pgRet*`, `PGRETIRE` | covered |
| Rename or re-assign a territory | server `PATCH` only | none | no loss (the old tab had none); contract keeps `renameTerritory` |
| Licences: list, save, withdraw | CanvassPanel | `pgLics`, `PGWD` | covered |
| Download the CSV | CanvassPanel | `pgCsv*`, `PGCSV` | covered; the dialog's file description changes |
| Saved / error notice line | CanvassPanel (`message`, `error`) | **no `pg*` key** | gap: use the kit toast (`app/kit/Toast.tsx`, `shToast`) |
| "Map could not start" panel | MapView | **no `pgMapDown` on this board** | gap: Maps has it, Canvass does not; with `kitMapShow` false the box is empty. A42b needs a page-side fallback line or a design edit |
| Door result tiles (7), the licence gate, the reason choice for Do not knock with its confirm | CanvassSection | kit P-101 / P-100, **not mounted live** | **gap: the main one** |
| Note on a building | CanvassSection | kit P-101 `write` | same gap |
| Assign one building | CanvassSection | kit P-101 `canAssign` | same gap |
| Directions (Apple, Google) | CanvassSection | kit P-101 `kitBdDir` | same gap; `directionsUrl` exists in `MapsPage.tsx` |
| History (10 most recent), status chip, "since", "assigned to" | CanvassSection | kit P-101 `hist`, `chip` | same gap |
| "Not a lead" and "no contacts" words | CanvassSection | kit P-101 `kit-fixedl`; the page's own line | covered once mounted |
| Start a lead from a door | BuildingPanel (`New lead at this building`) | kit P-101 `kitBdLead` | hand off to `/map?building=<id>` as Maps does until A29; W10 (a lead keeps the storm day) has no route |
| Storm walk list (A42a-2, new) | server only | none | no old control to lose; the board has no place for it. `pgRows.extra` in storm mode for Owner/Admin is the nearest slot: decide at the gate |

Retiring `CanvassPanel.tsx`, `CanvassSection.tsx` and the `/map` Canvass tab loses nothing **only when**: the drawer (door result, reason, note, assign, directions, history) is mounted live; the host passes `onView` and the status dots; the notice and map-failure lines have a home. Until then A42b must not retire them.
Other blockers to retiring `map.tsx` itself: `BuildingPanel.tsx` still imports `CanvassSection` (so does the old building view); `newLeadTarget()` in `app/pages/maps/values.ts` and Sales' front door (`_office.tsx`, `planned.tsx`) point at `/map`; the nav's Canvass link (`app/shell/links.ts:74-75`) is `/map?tab=canvass`; `tests/e2e/mx4-canvass.spec.ts` drives the old tab.

## Server facts the page must reflect

- `GET /api/territories` has **no `stormDay`** (only `POST` takes it); PATCH needs the `revision` read.
- A territory is a box, not an id list.
- `selection` rows: at most 500, ordered by id; `assignedTo` is an id; there is no street, recorder or owner field.
- `byStatus` ignores the status filter; `total` honours it.
- A new Do not knock needs `dnkReason`; `come_back` counts as a knock and needs a licence.
- `export.csv` is the whole company's file.
- `GET /api/canvass/buildings/:id` is the only read of the viewer's own licence for a non-manager.
- `GET /api/canvass/storm-walk-list` is `canvass.manage` only; `score`, `tier`, a part's `points` and `hailInches` are null when unknown.

## Counts

- Keys read by `Page`/`PageAfter`: 73 (64 pg, 9 frame), plus 13 `kitMap*`/`kitPaper*`.
- Live in A42b: 60 of the 64 pg keys. Off whole: `pgAsOf`, `pgDcOn`, `pgDc`, `pgDcNote` (4). Live with a changed source or words: `pgMyLic` (partly unknown), `pgCsvWhat`, `pgTerWhat`, `pgRows.label`/`who`/`extra`. Hole candidates: `pgDateLine`, `pgAsOfText`, `pgIndexLine`, `pgCsvCredit` (and optional `pgLicHint`).
