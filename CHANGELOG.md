# Changelog

Newest first, with one dated entry per session or change. A change to a golden fixture's expected value needs Carson's sign-off on its line (N18-3).

## 2026-11-29: real storm days, the date picker, several days and the storm filter (S1, S2, S4) in Draft 1

- **Carson's order:** "Go ahead with your whole plan. I give you all permissions to push and commit for improvements and updates" (2026-11-29). The place is his 2026-11-28 answer to decisions 2 and 3, and one day by default is decision 8 (a). See the [record](docs/tasks/storm-days-s1-s2-s4.md).
- **Changed:**
  - `scripts/draft-pack.mjs`;
  - in `draft/`: `pack-load.ts`, `pack-check.mjs`, `live-maps.ts`, `live-maps-view.ts`, `live-maps.css` and `smoke.mjs`;
  - in `app/map/`: `storm-day.ts`, `pack.ts` and `live-map.ts`;
  - tests: `live-map` and `live-maps-logic`.
- **New:** `draft/storm-tools.ts`, `draft/storm-tools-view.ts`, and the tests `storm-days` and `storm-tools` (synthetic values only).

  No generated, legacy or canvas file, constant, golden fixture, production route, migration or dependency changes. The desktop at 1440 × 900 is pixel-identical with no storm tool open. The packed data stays in the git-ignored `.draft-pack/`.
- 2026-11-29 (session choice): Draft 1 packs eight real storm days:
  - 2025: Sep 16, Aug 5, Jul 28, Jul 23, Jul 9 and Apr 28 (radar only);
  - 2024: Jul 29 and May 6.

  Jul 9, 2025 stays the default day, in `storms.json` and `radar.json`. The other days are `storms-YYYY-MM-DD.json` and `radar-YYYY-MM-DD.json`, and the manifest lists all of them in `stormDays`. Each day comes from:
  - the SPC preliminary daily reports;
  - the archived 1300 UTC day-1 outlook;
  - the MRMS MESH 24-hour maximum valid at 12:00 UTC the next day.
- 2026-11-29 (session choice): in the pack's radar files:
  - `maxMm` is the largest estimate above zero, or null when there is none;
  - the radar note reads −1 as "no estimate; not a gap in coverage";
  - `radarBandCells` counts a value that is not a number as "other", not as zero (invariant 6).
- 2026-11-29 (session choice): draft:check refuses a packed day whose radar grid does not line up with the default day's. Several days are never resampled.
- 2026-11-29 (Proposed, S2): with several storm days on the map:
  - Each radar cell shows its highest estimate above zero and the day it came from. Days that tie are all named, earliest first.
  - A −1 or 0 on a chosen day adds no estimate, is not unknown and is not drawn (the decided rule of 2026-11-08).
  - A −3, any other negative value, or a value that is not a number makes that day unknown at that cell. The cell is cross-hatched for that day even where another day gives it an estimate, and the card says "No radar estimate for {day}."
  - A chosen day with no stored grid is unknown everywhere and is named once.
  - No maximum drops an unknown day. One day goes through the same rule.
- 2026-11-29 (Proposed, S2): one storm day is on the map by default.
  - The switch "Storm days on the map (pick several)" sits under "Pick a date…". Off, a pick replaces the day; on, a pick adds or removes one. Turning it off keeps the day put on last.
  - The day put on last sets the outlook shown, a lead's storm day ("A lead placed now gets the storm day {day}.") and the last date in the address.
  - The address reads `#storms=<d1>,<d2>` in the order the days went on, and an address naming several days turns the switch on.
  - With several days on, the pinned "Take it off the map" takes every chosen day off. Its words stay as pinned.
- 2026-11-29 (Proposed, S2): with several days on:
  - each report mark carries a visible short-date tag, above the mark where below would meet a control;
  - each mark names its storm day in its label, title and popover;
  - radar areas are labelled with their day where the map has room, with a thin edge between days;
  - the building card names every chosen day's band at a spot.
- 2026-11-29 (Proposed, S2): the map's summary (K8) and the box's sample line name only what each chosen day holds on the map. Each unknown day is said with "No radar estimate for {day}.".
- 2026-11-29 (Proposed, S1): the calendar.
  - "Pick a date…" and the switch sit right after the tiles, at the top of the day list, and the switch is repeated inside the calendar.
  - Only stored days are buttons, marked by shape; the arrows step between months that hold a stored day.
  - A day the tiles hide is dashed; a pick does not put it on the map and does not change the tiles.
  - With one day on, picking that day keeps it and closes the calendar.
  - On a desktop window it opens under the button and moves up by its own height, so it always shows whole 8 px from the window's edges.
  - On a phone, and a phone turned sideways, it is the bottom sheet. On the phone, "Show on the map" sits beside the button while a day is on.
  - The several-days switch inside the calendar says its message in the calendar's own line.
- 2026-11-29 (Proposed, S4): "Only near the chosen storm days", with "0.5 km", "1 km" (the default) and "3 km".
  - It filters the building dots and bubbles, the status count, the arrow keys and the lasso count.
  - It does not filter a drawn territory's count, the report marks, the radar or the saved list.
  - It follows the Kind and size tiles.
- 2026-11-29 (Proposed): Draft 1 lists every packed sample day under its own date and does not apply the Period tile to them. The sample clock stays Nov 14, 2026. A note under the Period tiles says "Period does not filter these sample days: each is listed under its own date." The draft's building card leaves out the D55 period count for the same reason.
- 2026-11-29 (Proposed): the radar-only day (no report stored) lists while Hail is on, under Any size only.
  - Its row reads "no storm report stored · radar estimate stored".
  - Its box line is "No storm report is stored for this storm day. That is not the same as no storms or no hail."
  - Nothing ever says there was no storm or no hail.
- 2026-11-29 (Proposed): a packed day with no report stored and no radar grid that reads is unavailable, with no row and no calendar mark. It is never a day with no storms.
- 2026-11-29 (Proposed): the pinned links to `#storms=2026-11-13` (Dashboard, bell notices, Settings, the lead) open Draft 1's default packed day. The line reads "Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead.", and the address is rewritten.
  - A link followed while Maps is open puts its days on the map in place of the chosen set.
  - Asked days the draft does not hold are named: "{day} is not packed in this draft."
  - A packed day whose files did not read uses S0d's "unavailable" words, never "not packed".
  - The line ends when the person changes the days on the map.
- 2026-11-29 (Proposed): when the drawer names the day, a −1 or 0 cell reads "No radar hail estimate at this spot on {day}.".
- 2026-11-29 (Proposed): on the phone, the building card's caution stays in view at the card's foot.
- 2026-11-29 (session choice): the storm-day comments in `storm-day.ts` say 12:00 UTC is 6 am CST and 7 am CDT; the code was already right.
- 2026-11-29 (session choice): draft:smoke checks the storm tools:
  - the calendar, links followed in the page, several days with their tags, the filter at the three distances, and a day with no radar grid;
  - the calendar whole at 1440 × 900 and 1280 × 640, and as a sheet at 844, 390 and 360 px.

  It fails when the pack cannot exercise them.
- **Reviews:** a code review (8 findings), a UX review (16) and an adversarial check (6). All are fixed except:
  - two partly fixed: the lead's day with several days on; tags on count bubbles;
  - one left unchanged: "0 hail reports shown as points" on a wind-only day, the pinned S0c form, **Needs Carson decision**.
- **Needs Carson decision:** "Take it off the map" says "it" with several days on, which is pinned wording. Also open: Carson's yes to the Proposed words above, and their Spanish rows.

## 2026-11-29: CI budget, four lanes, tiered review (Carson)

- **Scope:** records only ([CURRENT_STATE.md](CURRENT_STATE.md), the CI minutes paragraph; decision register Q26(c)). No code, fixture, constant or design file changes.
  - 2026-11-29. Question 26(c) changes from no to yes (Carson: "I am willing to spend money"). A $75 a month GitHub Actions budget replaces the minute stop line, set by Carson in GitHub's billing settings. It is estimated at about $30 to $60 for the whole build.
  - 2026-11-29. Up to four tasks run at once. Tasks with money, legal wording, clocks, roles or payments get three review rounds; the others get one review round and one fix round (Carson's choices of 2026-11-29).

## 2026-11-29: the map toolbar on the phone (MT5) in Draft 1

- **Carson's order:** "Go ahead, start with the phone layout" (2026-11-29). See the [record](docs/tasks/mt5-map-toolbar-phone.md). Three layouts were measured at 360, 390 and 430 px; "one Tools button" won.
- **Changed:**
  - in `draft/`: `live-maps.ts`, `live-maps-view.ts`, `live-maps.css` and `smoke.mjs`;
  - in `app/map/`: `live-map.ts`, `rail.ts` and `tools.ts`;
  - tests: `live-map`, `live-maps-logic`, `map-rail` and `map-tools`.

  No generated, legacy or canvas file, constant, golden fixture, production route or migration changes. The desktop above 600 px is pixel-identical at 1440 × 900.
- 2026-11-29 (session choice, MT5; P10 layout Proposed, **needs Carson's yes**):
  - At 600 px and narrower the rail is a tool grid opened by a Tools button at the bottom left of the map box.
  - The options panel is a chip above the credit lines.
  - On a coarse pointer the lasso takes tapped corners only, and a one-finger drag pans.
  - The same layout applies to a coarse pointer in a window 500 px tall or less (a phone turned sideways).
  - A taller coarse tablet keeps the rail, which scrolls inside a short box and hides in pin mode.
- 2026-11-29 (session choice, MT5; Proposed, needs Carson's yes with P10): on the phone, choosing a drawing tool, Filters, Heatmap or a card enters the pinned full screen, as does a tool grid the box cannot hold whole.
  - It is left when the last of them closes.
  - Leaving it by hand keeps the tool in the 320 px box.
- 2026-11-29 (session choice, MT5): one sheet at a time on the phone.
  - Filters or Heatmap stands over the tool's chip, which keeps its state.
  - A card and a panel replace each other.
  - Esc closes the panel first.
  - The chip keeps its name, reading and buttons in view; only the hint, caveat and notes scroll.
  - In the 320 px box with a sheet showing, the aerial caption gives way and the notes strip shows one note on one line.
  - The open grid hides the aerial caption until it closes.
- 2026-11-29 (session choice, MT5; Proposed words, spec P12):
  - The Tools button reads "Tools".
  - On a coarse pointer the lasso hint is "Tap each corner around the buildings, then tap Finish."
  - On a coarse pointer the three drawing hints drop "or press Enter".
  - On a coarse pointer the keys footnote is not shown.
- 2026-11-29 (session choice, MT5; a defect at every width): Undo corner on a finished measure or territory reopens it, and the next tap adds a corner. Before, every corner was lost.
- 2026-11-29 (session choice, MT5): on a coarse pointer:
  - note pins are drawn at radius 10 and open within 30 px;
  - Full credits answers within a 44 px-tall area and never wraps;
  - the phone's credit lines are 11 px.
- 2026-11-29 (session choice, MT5):
  - The phone's ghost-tap guard counts only a tap on the map, not a pan.
  - The focus moves on after Finish, Undo corner, Save pin, Cancel and Esc on a panel.
  - Arrow keys, Home and End move along the map toolbar.
- 2026-11-29 (session choice, MT5; K11, every width): a report mark under the controls takes the nearest exit clear of every padded keep-clear rectangle. Before, two touching controls could bounce it under one of them. The 1440 screenshots did not change.
- 2026-11-29 (session choice, MT5): draft:smoke adds a phone touch check at 390 × 844 and a sideways 844 × 390 check:
  - the Tools button and grid stay inside the box at 44 px and up;
  - a tool enters full screen and Cancel leaves it;
  - Measure area reads three tapped corners;
  - the credit lines stay clear, and Full credits stays a link, with the chip open and in pin mode.

### MT5 fix round 2 (commit 8e3d98d)

The code review's findings, which the first fix round only partly received, then an adversarial check and a third pass. Same files as above; the desktop at 1440 × 900 is still pixel-identical.

- 2026-11-29 (session choice, MT5 fix 2; K11): a report mark under the controls takes the nearest exit, across every rectangle that holds it, that is clear of all of them, at every width. A desktop-geometry unit test pins it (the cluster above the rail, 8 px apart, a 12 px mark).
- 2026-11-29 (session choice, MT5 fix 2; K11 on the phone): the stack (the chip and panels, the card, the notes strip, the open tool grid and the aerial caption) is cover for report marks, not a fence.
  - A mark whose point is under it stays at that point, hidden: not drawn, out of the tab order and hidden from screen readers.
  - A mark whose point is just beside it moves out from under its edge, at most 2 radii (44 px). If no clear place is that close, it is hidden at its point. A mark never shows partly under the stack.
  - Only the pinned band, the Tools button and the credit lines still move marks. Count bubbles under any of them are left out, as before.
- 2026-11-29 (session choice, MT5 fix 2; **Needs Carson decision**): the furthest a report mark is moved depends on the layout: 2 radii on the phone, 5 radii (60 px with a mouse) beside the rail on the desktop and tablet.
  - At 5 radii every mark whose nearest way out of a control is clear moves as K11 always moved it (92.5% of sampled desktop positions are placed exactly as before MT5).
  - Hidden instead (5.7%): marks the old rule carried further (302 px round both controls, up to 512 px along the band), marks it bounced back under a control, and marks at the corner where the band meets the rail.
  - This replaces round two's first choice, 2 radii at every width, which hid 59% of those positions on the desktop.
- 2026-11-29 (session choice, MT5 fix 2): on the phone and on any coarse pointer (P3), a report mark that finds no clear place and would still lie partly under a control is hidden at its point. With a mouse above 600 px such a mark still shows as K11 had it.
- 2026-11-29 (session choice, MT5 fix 2): the lasso decides per gesture. A finger taps the corners, and its one-finger drag pans the map on every device, a touchscreen laptop included. A mouse or a pen keeps the freehand drag, on a phone or tablet too.
  - The lasso's hint follows the pointer that last pressed the map: a finger gets LASSO_TAP_HINT, a mouse or a pen gets T17's hint. No new words.
  - The lasso loads the drawing library when chosen on a coarse pointer, so a pen can draw at once.
- 2026-11-29 (session choice, MT5 fix 2): the map's coarse-pointer sizes follow changes of (pointer: coarse), as the stylesheet does: 44 px bubbles and marks, the 30 px finger reach, the lasso's start, the note pins and the tap words.
- 2026-11-29 (session choice, MT5 fix 2): the phone's tapped-point pan tests each part of the stack on its own. A building tapped beside the chip and above the Tools button no longer pans the map.
- 2026-11-29 (session choice, MT5 fix 2): when the tool grid closes from a press on the map with the focus in it, the focus goes to the Tools button. When pin mode starts with the focus on a control it hides, the focus goes to the map box if the pin overlay did not take it.
- 2026-11-29 (session choice, MT5 fix 2; Proposed words, spec P12): the Tools button still shows "Tools" and is named "Map tools" for screen readers and speech, apart from the main navigation's Tools link and the shell's Tools landmark.
- 2026-11-29 (session choice, MT5 fix 2): a coarse tablet's rail in a short window (such as 1024 × 600) stops at its last whole button, so no button shows cut at rest. A shadow at its foot shows while more tools lie below.
- 2026-11-29 (session choice, MT5 fix 2; checks only): the smoke's phone check adds:
  - a one-finger lasso drag (it must pan and draw nothing), then tapped corners;
  - a building's card, Filters over a chip, the aerial photo with a chip, and pin mode with the aerial photo;
  - the storm day with a chip: a report's point 8 px above the chip must show its mark whole within 44 px; every shown mark must be whole and on top, and every hidden one out of the tab order;
  - 360 × 780 and 844 × 390 with the grid open;
  - a failure for any button a non-scrolling ancestor cuts, and for a tool grid that scrolls;
  - credits checked by rectangle against every part of the map's layer, the pin bar and the caption, inside try/catch/finally.

## 2026-11-29: Draft 1's files fit the artifact host

- **Cause:** the first publish of Draft 1 with the live map was refused, and nothing was published ([record](docs/tasks/mt1-map-toolbar-draft.md), "Publish fix").
  - The artifact host serves only the file types it lists, and refused `map/street.pack`, `map/aerial.pack` and `map/buildings.bin` whatever the content type.
  - It reserves top-level names that start with "_", which refused `_Shell.dc.html`.
- **New:**
  - `draft/artifact-host.ts`: the host's rules;
  - `draft/pack-check.mjs`: draft:check's map pack checks;
  - `tests/unit/draft-pack-check.test.ts`.
- **Changed:**
  - in `draft/`: `map-assets.ts`, `pack-load.ts`, `check-static.mjs`, `notices.ts`, `pages.mjs`, `vite.config.ts`, `index.ts`, `smoke.mjs` and `serve.mjs`;
  - `scripts/draft-pack.mjs`;
  - `tests/unit/draft-host.test.ts` and `draft-map-assets.test.ts`.

  No app, generated, legacy or canvas file, constant or golden fixture changes.
- 2026-11-29 (session choice): the draft build writes the three binary map packs as base64 text: `map/street.b64.txt`, `map/aerial.b64.txt` and `map/buildings.b64.txt` (standard base64, one line).
  - The `.draft-pack/map` sources stay binary and unchanged.
  - A pack is copied byte for byte unless one of its JSON entries names an outside source address. Only aerial.pack's photo index is rewritten.
  - The copied manifest gives each copy's bytes and sha256, with the decoded size and sha256.
  - The page decodes each file once (with `Uint8Array.fromBase64`, or `atob` where that is missing) and reads it with the unchanged `app/map/pack.ts`.
- 2026-11-29 (session choice): the shell template board's draft page is `Shell.dc.html`, not `_Shell.dc.html`. `pageFile` drops one leading underscore from the page file name only. The board id, the page's `dc-file` meta and the generated code keep `_Shell`, and no design link targets the shell page.
- 2026-11-29 (session choice): draft:check has a host guard (`hostProblems`, with the host's served types as a dated constant). It fails the build on:
  - a type the host does not serve;
  - a top-level name that starts with "_";
  - a text file over 16,000,000 B, or another file over 15,000,000 B;
  - more than 255 files, or more than 64,000,000 B in all.

  Its map pack checks decode each copy and check:
  - the base64 form, and the decoded size and sha256 against the manifest;
  - the pack index and its entry count;
  - the buildings header "RTB1" and its point count;
  - no live map host, with JSON entries read with their escapes resolved;
  - no map file missing from the manifest.

  It reports sizes in decimal MB, as the host reads its limits.
- 2026-11-29 (session choice): draft:pack holds each `.pack` and `.bin` to 12,000,000 B (`BASE64_SOURCE_MAX_BYTES`), the largest binary file whose base64 copy fits the host's 16,000,000 B text limit. The aerial JPEG quality step-down uses the same budget. It was not re-run: the current packs fit.
- **Checks:** all on the committed files.
  - typecheck;
  - unit tests: 1,166 passed, 5 skipped;
  - port:check, licences and constants;
  - `draft:build` with draft:check: 192 files, 28.43 MB;
  - the full `draft:smoke`: 28 boards × 2 sizes, 0 page errors, 0 outside requests, 788 of 788 design links.

  CI did not run. November's minutes reached 2,081 by the repository's count (CURRENT_STATE.md, dated note of 2026-11-29).

## 2026-11-28: the live map and the map toolbar in Draft 1's Maps board

- **Scope:** the map toolbar's draft step: the front ends of MT1 to MT4, on packed data, with nothing stored. It was built under Carson's answers of 2026-11-28 (decision register part F) ([record](docs/tasks/mt1-map-toolbar-draft.md)). Spec: [map-toolbar-spec.md](docs/plan/map-toolbar-spec.md).
  - **GeoLibre's MIT parts** are copied with their notice into `app/map/geolibre/`: side lengths, selection modes, heading, key guard and heatmap paint. The notice is `app/map/LICENSE-geolibre.md`, with five VENDORED entries in `scripts/licenses.mjs`.
  - **Shared map code** for the draft now and the AWS app later: `app/map/pack.ts`, `zoom-bands.ts`, `storm-day.ts`, `credits.ts`, `credits-live.ts`, `rail.ts`, `live-map.ts` and `flight.ts` (moved out of `aerial.ts`, which re-exports it).
  - **The pack script:** `scripts/draft-pack.mjs` (`npm run draft:pack`) writes the git-ignored `.draft-pack/map/`.
  - **The draft mount:** `draft/live-maps.ts`, `live-maps-view.ts`, `pack-load.ts`, `live-maps.css`, `map-assets.ts`, and the credits page `map-credits.html` with `map-credits.ts`.
  - **Changed:** `draft/main.ts`, `vite.config.ts`, `check-static.mjs`, `notices.ts`, `serve.mjs`, `smoke.mjs`, `scripts/licenses.mjs`, `.gitignore`, `.dockerignore` and THIRD_PARTY_NOTICES.md (156 packages, no copyleft).
  - **Dependencies:** terra-draw 1.40.0 and terra-draw-maplibre-gl-adapter 1.5.0 (MIT). Their licence texts are in `licenses/`, because neither npm package ships one.
  - **Tests:** 11 new or changed unit files.
  - **Unchanged:** no generated, legacy or canvas file, constant, golden fixture, reference picture or production route.
- **What the draft shows** (Carson, 2026-11-28, decision 4, "Real map, no fake customers"):
  - the live MapLibre map from packed street tiles of the service area;
  - the 90,313 index buildings in one gray;
  - the 2025-07-09 sample day with its reports and radar bands;
  - the aerial option A sample;
  - the archived day-1 outlook, labelled as a forecast.

  Sample customers stay in the list and drawers, with no pin on a real house. Without the packs, the pinned drawn board is unchanged.
- **The toolbar** has eight buttons: Select, Measure distance, Measure area, Lasso select, Draw territory, Drop pin, Filters and Heatmap.
  - Measure readings carry the caveat, side lengths in feet and the heading (decision 5).
  - Nothing drawn is stored.
  - The rail is hidden at 600 px and narrower until MT5.
- 2026-11-28 (session choice, spec §11.7): draft:check now scans `.mjs` and `.json` files too.
  - **Allowed library strings,** each with its count, read from a real build. None is fetched.
    - `assets/maplibre-gl-*.js`: `maplibre.org/` ×2, `maplibre.invalid/` ×1, `wiki.openstreetmap.org/wiki/This_map_requires_WebGL` ×1, `github.com/mapbox/mapbox-gl-js/issues/2907` ×1.
    - `assets/maplibre-gl-worker.mjs`: `github.com/mapbox/mapbox-gl-js/issues/2907` ×1, `github.com/maplibre/maplibre-gl-js/blob/v6.16.0/LICENSE.txt` ×1.
    - `assets/terra-draw.modern-*.js`: `raw.githubusercontent.com/JamesLMilner/terra-draw/refs/heads/main/assets/markers/marker-blue.png` ×1. Marker mode is never used.
  - **Host sentinels:** these hosts must appear in no built file except THIRD_PARTY_NOTICES.txt: tiles.openfreemap.org, imagery.geoplatform.gov, api.weather.gov, services2.arcgis.com, spc.noaa.gov and noaa-mrms-pds.s3.amazonaws.com.
- 2026-11-28, Carson (decision 4): draft:smoke's dated `LIVE_MAP_DROPS` list drops five Maps saved-property pin links from the recorded design ends at both widths: `Project-Lead.dc.html#job=P-1001`, `-P-1045`, `-P-1046`, `-P-1044` and `Survey2-Quote.dc.html#job=P-1043`. It applies only when `.draft-dist/map/manifest.json` exists.
- 2026-11-28 (session choice): the built copies of `map/*.json`, and the photo index inside `aerial.pack`, leave out every outside source address and every key that is a host name. The copied manifest leaves out the pack run's `run` block and gives the copies' own bytes and sha256.
- 2026-11-28 (session choice): the pack's data and font notices go in THIRD_PARTY_NOTICES.txt as PART 2. The repository notices become PART 3 and stay last, so draft:check's ends-with rule holds.
- 2026-11-28 (session choices):
  - The 2025-07-09 sample day is exempt from the Period tile, and its row title carries " (sample day)".
  - Sample saved properties stay in the list and drawers, with no pin on the live map.
  - A tap on a real building opens a small in-box card, never the sample P-101 drawer.
  - Nothing drawn is stored, and the panel says so in one plain line.
  - The door-knock heatmap has no data in the draft, and says so in one line.
  - Weather service warnings show their O16 unavailable line.
  - Locate me calls the browser's location only after the pinned dialog's Continue. The position is never stored or sent.
- 2026-11-28 (session choice): two pinned "Select buildings near this day's reports" links are hidden on the live map, because they lead to the drawn Canvass board, which does not hold the packed day. One is in the report popover; the other is in the On-the-map box.
- 2026-11-28 (session choice): the aerial sample uses two raster sources, the city at z14 and the neighbourhood at z15–17.
  - Caption dates come per place from the pack's photo index, and read "unknown" where the sample holds no photo.
  - Where the sample holds a coarser copy than the flight, the caption gives that copy's size, for example "about 11 ft per pixel in this sample".
  - Where the sample holds no photo, the caption gives no size.
- 2026-11-28 (session choice, S0e on the draft): the Sources values and the credits popover's freshness rows read "packed for this draft on Nov 28, 2026", not "checked …". "Checked" would clash with the sample clock of Nov 14, 2026. "Report archive" reads "unavailable at the last check (not in the pack)".
- 2026-11-28 (session choice, O5 and K1): real buildings are drawn as K2 "Not visited" #9AA6B3 while Canvass status colors are on, and #7C8794 while they are off: one gray either way. The Map key shows the K1 door statuses while building dots show.
- 2026-11-28 (session choice, K11's Proposed live rule):
  - Count bubbles are left out from under the pinned cluster, the rail and the credit lines.
  - Report marks are spread apart, and kept clear of those inside the box.
  - Marks outside the box get no Tab stop.
- 2026-11-28 (session choice, R4 and §8.1, live map only): in pin mode, the pinned pin bar sits just above the credit lines, and the pin overlay leaves their corner free. The lines stay readable, and Full credits stays a link.
- 2026-11-28 (session choice, O17): outlook labels carry the valid time with its year, and give way to the count bubbles. While the layer is on, the box also says the outlook is a sample, with its class and valid time.
- 2026-11-28 (session choice): until Spanish rows exist, the K8 summary stays wholly English rather than half translated. It is marked `data-sh-nw` and `lang="en"`.
- **Report times:** a report is now named by its own local date. A report after midnight reads "Thu Jul 10, 12:42 am", where it had read one day early. Preliminary reports add the pinned note "early report".
- **New words for Carson to confirm** are listed in the record's "Words" section. Among them: " (sample day)"; "Nothing drawn is stored. It is gone when the page reloads."; and the heatmap's no-data line.
- **Checks:** typecheck; unit tests (1,131 passed, 5 skipped); port:check; licences; secrets; constants; draft:build with draft:check (191 files, 21.82 MB); and draft:smoke (28 boards × 2 sizes, 0 page errors, 0 outside requests).

## 2026-11-28: the map toolbar build spec

- **New:** [docs/plan/map-toolbar-spec.md](docs/plan/map-toolbar-spec.md), the build spec for the map toolbar and map layers (plan §10.3, steps 1 and 3). It brings together, item by item with each governing source, what the pinned design, the app plan, the decision register, constants.md and the brain already decide for the Maps screen's base layers, overlay layers, keys, tool cluster, storm tools, selection and canvass tools, measure tools, credit lines, roles and phone. It adds the engine research of 2026-11-28: GeoLibre's architecture and features, the draw and measure libraries, the data sizes, an offline MapLibre test that drew a Sioux Falls street map from one packed file with no outside request, and a self-host test of GeoLibre's full app (1,533 files, offline only with workarounds, its measure add-on sending coordinates to an outside elevation service). It was checked by two rounds of three independent verifiers. §13 lists the 12 questions only Carson can answer; until he answers, the build uses each one's stated fallback.
- **Recommended engine reading (Carson to confirm, §13 decision 1):** option 5, GeoLibre's MIT parts copied with their notice onto Rooftec's MapLibre map, with Rooftec's rail and the pinned wording. G1 needs no change under it.
- **Carson answered** (2026-11-28; decision register part F): the engine is option 5 ("GeoLibre's parts (Recommended)"); the toolbar's Proposed words stand, with his dated allowed-differences line for the rail and its named additions outside the map box ("Yes to both (Recommended)"); Draft 1's Maps section shows the real map, with no sample customers on real houses, the aerial sample and the 2025-07-09 radar crop ("Real map, no fake customers (Recommended)"); the measure wording stands, with side lengths and heading, and nothing is saved to a note ("Yes, with side lengths (Recommended)"). Then Carson: "You don't need to ask for my permission. I give you permission for everything right now", so decisions 6 to 12 take the spec's recommended answers (register part F).
- The spec itself changed no code, product rule, golden fixture, constant or dependency. The build is the draft-step entry above.

## 2026-11-28: A5, popups, rail mini popups, toasts and Motion

- **Scope:** A5 of the app plan ([record](docs/tasks/A5.md)). New: `app/shell/popups/` (the popup manager `manager.ts`, its store `state.ts`, the frame's popup values `values.ts`, the React wiring `usePopups.ts`, the popups block `Popups.tsx`, what the office layout's popups show before their data exists `live.ts`), `app/kit/Toast.tsx`, `app/kit/Sheet.tsx`, `app/kit/Menu.tsx`, `app/motion/bounce.ts`, `app/shell/signout.ts`, `tests/unit/motion-numbers.test.ts`, `tests/unit/popups.test.ts`, `tests/unit/shell-signout.test.ts`, `tests/e2e/canvas-gate/a5-popups.spec.ts`, 33 reference pictures. Changed: `app/shell/bag.ts` (takes the popup manager), `app/shell/Frame.tsx` (draws the popups), `app/shell/hooks.ts` (the shortcuts' switch; focus stays on the hide button when the sidebar collapses), `app/routes/_office.tsx`, `app/sample/office.tsx` (the design logic's popup methods hand their work to the frame's manager; the merge keeps only the design's data values), `app/sample/screen.tsx` (no `window.Motion` on office pages), the pixel gate's cases (`steps`), the canvas checks' configuration, `scripts/ci-changes.mjs`, `docs/plan/open-items.md` (A5's line removed), and the tests named in the record. `motion` was already pinned at 14.14.0 (A1b) and is in `THIRD_PARTY_NOTICES.md`; no package is added. `design/canvas/v1/`, `constants.md` and every golden fixture are unchanged.
  - 2026-11-28. The shell's popups, P-01 to P-14, the company and team sheets, Settings from the profile menu, the discard question, a mini popup dragged free and the toast equal the pinned design with 0 different pixels in 33 new popup pictures on the Dashboard (30 at 1440 x 900, among them five as Gabe or the General contractor, and 3 at 390 x 844). They are added, not changed (plan 1.5); the five pictures of A3 and A4 are unchanged. `allowed-differences.md` has no line.
  - 2026-11-28. Motion's numbers are the pinned design's (`tests/unit/motion-numbers.test.ts` reads them from `_Shell.dc.html`). `motion` is in the office layout's chunk only; the crew phone, the link page and the sign-in pages load none of it (`tests/unit/client-bundle.test.ts`). Under reduced motion no spring is bound and the mini popup only fades in, as the design has it.
  - 2026-11-29. Review fixes, pixel gate. Each picture's first screen is now an ordinary viewport picture laid over the full-page picture (`tests/visual/capture.ts`): the full-page capture alone moved a dotted underline by one pixel now and then (main's run 46198311245 failed `dashboard-390x844` by 38 pixels). Each popup case names what it must show (`shows`), and `shoot()` fails the case by name, on either side, unless that is wholly on screen in the viewport picture. Four of A5's own pictures, not yet on main, showed their menu closed, because the full-page capture's resize closes the New menu and the Dashboard's period and leaderboard menus on both sides: `popup-p09-new`, `popup-p09-new-gc`, `popup-p21-period` and the leaderboard menu. They were made again with the menus open, at 0 different pixels against the design; the leaderboard menu's case is now 1440 x 1200 (`popup-p22-board-1440x1200`), so the whole menu is in the first screen. No picture on main changed. The re-make keeps a picture whose pixels are unchanged byte for byte, reports every case instead of stopping at the first, and mounts a linked `design-ref/`.
  - 2026-11-29. Review fixes, popups. A click outside the search results (P-01) closes them for good: focus no longer goes back into the search field, which opened them again (the design's own code does the same; the frame's manager no longer does). A rail tool opened within the 120 ms of another one's closing is drawn whole: the closing animation is called off, where before the new mini popup stayed transparent and shrunk while it held focus. The office layout binds the springs again on each page as well as for each person (`useOfficePopups` is keyed by the address), so a move between office pages lifts the new page's cards. The office layout's popups (`app/shell/popups/live.ts`, `officeBag`): every control drawn does something true now (the search filter's places, Notes and Tasks keep what is typed with Save note and Add off until their records exist, this week's days in Central time, Activity's filter and Tasks' "My tasks / Team", English in the language list, a heading for the held settings); the notice list names the Owner by role, not the design's sample owner; Help's support contact and the "Alerts on this device" switch, which the pinned markup cannot switch off, are left undrawn by `app/shell/popups/live.css` until A20c and A20a. `tests/unit/live-popups.test.ts` walks every popup for both office roles: no control that does nothing, no unnamed button, no empty heading, menu or group, and no sample person's name. The task record no longer spells the old company name `a1a-records.test.ts` keeps out.
  - 2026-11-29. Second review fixes. Motion in Español: the springs' list picks the nav card and the rail by id and class (`nav#sv-side`, `aside.sv-rail`) instead of their English names, which the Español words change, so the nav tabs and the rail buttons lift in Español too (in the frame they were lost on every load). `tests/unit/motion-numbers.test.ts` requires the list to pick the same elements as the design's on `_Shell.dc.html`'s English markup, and all of them still with the labels in Español; `a5-popups.spec.ts` picks Español, reloads and hovers a nav tab, a rail button and a header button. The open-items line "`_Shell.dc.html`, hover motion: … lost in Español after a re-bind. Fixed by A5." (row C8) is removed from `docs/plan/open-items.md`. "Sign out" in the office layout's profile menu now ends the session (POST `/api/auth/sign-out`) and then opens the sign-in page (`app/shell/signout.ts`, `tests/unit/shell-signout.test.ts`); before, it was a plain link to the sign-in page, which ends no session. The two unit tests that decode every full-page picture have a 30 s limit (one timed out once at the 5 s default). The task record's CI estimate is corrected: the pull request runs every job, the database job among them (about 38 billed minutes; main about 52 to 59).
  - 2026-11-29. Main is red on `95bffb9` (A4's merge): run 46198311245 failed the visual job on `dashboard-390x844` by 38 pixels, the full-page capture's one-pixel underline flake. The viewport-first capture that ends it (`tests/visual/capture.ts`, `shoot()`) reaches main with A5; until then main's visual job can fail the same way.
  - 2026-11-29. Third review fixes. The pixel gate is not flake-free: on about 1 page load in 100 (4 in 100 on a busy machine; measured 2026-11-29 in the pinned image on 2 cores) Chromium rasters the Dashboard schedule's sticky rows differently for the life of the page (913 to 1,206 pixels), and A5 has 36 Dashboard cases. A case that differs is now taken again on a fresh page load, at most twice, in the gate and in the re-make (`FRESH_RETRIES`, `freshTries()` in `capture.ts`), and every try that differed is printed and annotated with its pixel count; a real difference still fails every try (`tests/unit/visual-gate.test.ts`). With it, the gate `--repeat-each=5` twice passed 400 of 400 (3 first-try differences in 360 Dashboard shots, each passed on the next load (the fourth review found it is not always; below); the gate can still fail when a case is bad on three loads running, and a red visual job is then re-run alone. The browser flags are unchanged and no picture changed. A docked rail mini popup stays beside the rail after the window changes width (`PopupManager.resized()` measures its button again; it was thrown off the screen on the next render). Offline, the office layout no longer shows the design's sample time "As of 10:12 am" in the connection popup and the Notifications header (`live.css`; `live-popups.test.ts` walks every popup offline and fails on a clock time). A shortcut that opens a popup over another gives focus back on Esc to the first popup's button, not the page body. "Sign out" opens the sign-in page only when the server answers OK; otherwise the page stays and the toast says "Could not sign out. Check the connection and try again." (the old shell went to the sign-in page either way). The task record's CI estimate allows a red visual job re-run alone, about 8 to 10 billed minutes (on main about 19 to 21; fifth review).
  - 2026-11-29. Fourth review fixes. The records no longer say a fresh page load is always good: of 10 loads taken again, 9 were good and 1 was bad again with the identical picture (`popup-p09-new-gc`, passed on try 3), and `popup-p09-new-gc` flakes more often (6 first-try differences in 155 shots, the other Dashboard cases 3 in 565); `FRESH_RETRIES` stays 2. A rail mini popup dragged free and docked again after the window changed width is placed beside its rail button (it was thrown off the screen or left away from the rail): `PopupManager.resized()` measures the open rail tool's button free or docked, and docking measures it again. A sign-out that fails late closes only the profile menu, if it is still open, and shows the toast; it no longer force-closes the popup the person moved on to (`signOutFailed()`).
  - 2026-11-29. Fifth review fixes. A rail mini popup dragged free is brought back inside the window, 8 px clear as a drag keeps it, when the window gets narrower or shorter (above 600 px wide); it was left partly or wholly outside, with focus inside it. A docked one is drawn again on a change of the window's height alone (it kept its old top). `PopupManager.resized()`; tests in `popups.test.ts` and `a5-popups.spec.ts`, both failing on the old code. The task record's `npm test` line for the fourth review gives totals and passed counts apart; the pull request's visual job is about 8 to 10 billed minutes throughout, and a red visual job re-run on main (about 19 to 21) is priced too: with one re-run on each run the estimate is about 1,887 to 1,898 of November's 1,900.
  - 2026-11-29. Sixth review fixes. Three unit tests that draw every office page or several whole boards had the 5 s default limit and took 2.5 to 4.8 s alone in the pinned image on 2 cores; one (`shell-bag.test.ts`, the office pages inside the real office frame) timed out at 5.6 s with another job beside it. They now have a 30 s limit of their own (`SLOW_MS` in `shell-bag.test.ts` and `popups.test.ts`, as in `visual-gate.test.ts`). Tests only; no app change.
  - 2026-11-29. A5's last fix before its pull request: the office popups keep the window's height on every resize, so a docked rail mini popup is drawn again at the right top after a height change made while no rail tool was open. Test in `popups.test.ts`, failing on the earlier code.

## 2026-11-28: A4, the office frame as one shared layout

- **Scope:** A4 of the app plan ([record](docs/tasks/A4.md)). New: `app/shell/` (the office frame: `Header.tsx`, `ViewAsBar.tsx`, `Nav.tsx`, `Foot.tsx`, `Rail.tsx`, each the generated block of the pinned shell; `Frame.tsx`; `bag.ts`, the frame's values; `hooks.ts`, the sidebar, the phone width and the connection; `links.ts`, the address map), `app/routes/_office.tsx` (the office layout), `app/lib/viewer.ts` and `server/viewer.ts` (the viewer, read once on the server), `app/sample/office.tsx` (the sample build draws every office page inside the real frame), `tests/unit/shell-bag.test.ts`, `tests/unit/shell-links.test.ts`, `tests/integration/a4-viewer.test.ts`, `tests/e2e/a4-office-links.spec.ts`, three reference pictures. Changed: the port tool (the header block in two parts, the header bar and the view-as bar; a shell block's design links through `hr()`; each office board's page in two parts, `Page` and `PageAfter`, with every board's markup unchanged), `app/routes.ts` (three layout trees), `server/app.ts` (the router context), `app/ui/runtime.ts` and `app/ui/dc.ts` (the link helper), `app/sample/screen.tsx`, the pixel gate's cases and the canvas checks' pages, `scripts/ci-changes.mjs`, and the tests named in the record. No package is added; `design/canvas/v1/`, `constants.md` and every golden fixture are unchanged.
  - 2026-11-28. The Dashboard artboard inside the real office frame on sample data equals the pinned design with 0 different pixels at 1440 x 900, with the sidebar collapsed at 1440 x 900, and at 390 x 844 (the phone header); the shell template's two cases, now drawn through the same frame, stay at 0. These three reference pictures are added, not changed (plan 1.5); the two of A3 are unchanged. `allowed-differences.md` has no line.
  - 2026-11-28. While no office page is replaced (A7a: no production address changes), every link of the frame leads to the old screen that does that job today (`app/shell/links.ts`; plan 4.1). Where no old screen exists, the nearest one: Dashboard to the old Planned Dashboard page, Tools to the old Planned Calendar page, Team Hub to the old Planned Team page, Index to the old Settings page's backup and export section. Carson may move any of them (open question in the record).
  - 2026-11-28. The notifications button of the pinned shell header (S7, P-06) is let into the app's scan of template words (`tests/unit/design-leftovers.test.ts`) for the three files that wire it, and only for that word: the Cream rule kept the templates' bell out while the app had no notifications; the pinned design draws it and the plan adds notifications (section 0, "Added"). It shows no count until notices exist. To confirm (open question in the record).
  - 2026-11-28, third review. The office layout's signed-out redirect takes the page address from the loader's normalized `url`, so a client navigation's `.data` request no longer becomes the page to return to after sign-in (it showed 404); a unit case covers it. A test checks every old Planned item the frame links to.
  - 2026-11-28, review. Main's visual job: the canvas checks' pages move to `tests/e2e/canvas-gate/pages.ts`, each with the deepest it is crawled; the Dashboard crawls at depth top on main until A7a, so one full-depth crawl fits the job's 30-minute cap (main's setting measured at 16.2 minutes locally), and a unit test fails if a second page crawls at full on main. The `ci.yml` comment, the spec comment and `tests/visual/README.md` describe two pages. The client-bundle test's chunk set walks each route's parent layouts (`parentId`), so the crew, link and sign-in checks scan the layout chunk where a shell leak into a tree would land; a new in-memory case proves it.
  - 2026-11-28, second review. `tests/unit/client-bundle.test.ts` builds with `NODE_ENV=production` (Vitest's `NODE_ENV=test` had made it a development build with other chunks, which `npm test` also left in `build/`), and a new check fails unless the build read is production React. `docs/tasks/A4.md` records the second full local end-to-end run (144 passed, 1 failed on the old `t11-review` F9, a timing flake; 30 of 30 when that file was repeated three times).

## 2026-11-28: the database image moves to PostgreSQL 18.7 with PostGIS 3.7.0

- **Cause:** CI on draft PR 38 failed at the database image build. The PostgreSQL apt repository no longer lists PostGIS `3.6.4+dfsg-2.pgdg13+1`, only 3.7.0 builds, so every fresh build of `ops/postgis` failed, on main too. PR 38's A3 change did not touch `ops/`.
- **Change:** `ops/postgis/Dockerfile` moves the base and the pin together: `postgres:18.7-trixie` by its multi-arch digest, with `POSTGIS_VERSION=3.7.0+dfsg-2.pgdg13+1`. 18.6 to 18.7 is a minor release, so data directories stay compatible; no production database exists yet ([record](docs/tasks/postgis-pin.md)).
- **Checks:** the image builds here (amd64) and `create extension postgis` gives `POSTGIS="3.7.0 1fdbb1c"` on PostgreSQL 18.7. CI's database, end-to-end and (on main) arm64 stack jobs are the full check.

## 2026-11-28: A3 resumed, the checks run again

- **Scope:** A3's paused fix round, resumed on `claude/a3-pixel-gate` at `bda1e84` ([record](docs/tasks/A3.md)). No app code, picture, design file, constant or golden fixture changes; the record, this file and `CURRENT_STATE.md` are brought up to date. Measured in the pinned image: the gate gives 0 different pixels on both full-page cases and the self-test 75,683; `render-canvas.mjs --check` gives 0 for both committed pictures against the design; without `design-ref/` the re-make refuses and writes nothing. On the host: `npm test`, typecheck, `port:check`, `licenses:check`, `secrets:check` and `constants:check` pass, and `npm run test:e2e` gives 149 passed on a new empty local database.
- **Review fix, the full crawl's time:** two runs of the committed code at depth full (main's depth in CI) in the pinned image on 2 cores took 13.3 and 14.1 minutes, not the 9.4 recorded on 2026-11-26 before the code was last changed, and used 793 and 840 of the crawl's 900 seconds. The crawl's cap goes from 15 to 25 minutes (`CRAWL_TIMEOUT_MS` in `tests/e2e/canvas-gate/canvas-gate.spec.ts`) and the `visual` job's from 20 to 30 minutes in `ci.yml`; `tests/unit/ci-workflow.test.ts` checks both. A cap bills nothing unless the time is used; main's visual job is budgeted at about 16 to 18 billed minutes. No picture, design file, constant or golden fixture changes.

## 2026-11-26: A3, the first pixel-matched render and the visual gate

- **Scope:** A3 of the app plan ([record](docs/tasks/A3.md)). New: the pixel gate in `tests/visual/` (`npm run visual`: the capture, the zero-tolerance comparator, the gate and its self-test, the reference pictures `goldens/shell-1440x900.png` and `goldens/shell-390x844.png` with `goldens/manifest.json`, the 40 MB size check, `allowed-differences.md` with no line, and `README.md`); the re-make `tools/port/render-canvas.mjs` (`npm run visual:remake`); the canvas checks pointed at the app in `tests/e2e/canvas-gate/` (`npm run canvas-gate`: the ten checks and the word list); `tests/unit/visual-gate.test.ts`. Changed: `.github/workflows/ci.yml` (the `visual` job in the pinned browser image), `scripts/ci-changes.mjs` (the `visual` group), `tests/unit/ci-workflow.test.ts`, `tests/unit/client-bundle.test.ts` (the sample-name sentinel), `playwright.config.ts`, `package.json` (three scripts, no package), `.gitignore` and `.dockerignore` (`design-ref/`). `design/canvas/v1/`, `constants.md` and every golden fixture are unchanged.
  - 2026-11-26. The whole shell template renders in the app (the sample build's `/shell`) with 0 different pixels at 1440 x 900 and 390 x 844 against reference pictures rendered from the pinned design with the design tool's own runtime, both made and compared in the pinned image `mcr.microsoft.com/playwright:v1.63.0-noble` (by digest; Chromium 153.0.8010.12). The pictures are full-page, top to bottom: 1440 x 4,876 and 390 x 7,236 pixels. A one-step colour change (`--ink` `#0F1B2A` to `#0F1B2B`) differs by 75,683 pixels and fails the gate.
  - 2026-11-26. The first reference pictures are added, not changed: no earlier picture exists. From here a changed picture needs Carson's dated line here first (plan 1.5).
  - 2026-11-26. The design tool's runtime stays out of git, builds and the app: it lives in the untracked, ignored `design-ref/` that Carson holds. The re-make refuses without it and writes nothing; CI compares with the committed pictures only.
  - 2026-11-26. CI's `visual` job: on a pull request only when a screen, design, port-tool or style file changed; always on main. To keep its minutes down under the November stop line, the canvas crawl goes one level into each popup on main (measured 13.3 and 14.1 minutes on 2 cores for the shell template on 2026-11-28; the job's cap is 30 minutes and the crawl's own 25) and stops at the page's own controls and popups on a pull request (2.3 minutes). The design detector (canvas checks 1 and 2) is an outside tool and is not run in the repository or in CI.

## 2026-11-26: A2, tokens, fonts, base styles, stage badges

- **Scope:** A2 of the app plan ([record](docs/tasks/A2.md)). Work stays local on `claude/a2-tokens`: November is at the CI stop line, so no pull request is opened. New: `tools/port/styles.mjs`; the port now writes `app/styles/tokens.css`, `shell.css` and `kit.css` (the pin's shared style blocks, text for text, in place of `canvas-shared.css`), `app/styles/tokens-added.css` and `app/ui/StageSprite.tsx`; `app/styles/fonts.css` (IBM Plex Sans 400 to 700 and Mono 400 to 600 from `@fontsource`, no outside font host); `app/routes/_old-screens.tsx` and `app/routes/not-found.tsx`; `app/styles/old/` (the old screens' sheets, moved unchanged); `docs/design/tokens.json` (the pinned design's tokens) and `docs/design/cream/` (the Cream tokens, moved); `tests/unit/design-tokens.test.ts` (rewritten), `design-tokens-cream.test.ts`, `font-host.test.ts`, `tests/e2e/a2-fonts.spec.ts`. Changed: `app/root.tsx`, `app/routes.ts`, `app/ui/runtime.ts` (the stage list and badge helpers), the sample root and the draft entry, `docs/design/README.md`, `docs/plan/open-items.md`. No package is added; no golden fixture, constant or design file changes.
  - 2026-11-26. The CI minutes stop line for November 2026 moves from 1,500 to 1,900 billed minutes (Carson, 2026-11-26: "Go up to 1,900"), a 100-minute buffer under the free 2,000. Nothing is bought; the account has no payment method. The 1,500 line returns in December unless Carson says otherwise.
  - 2026-11-26. The old screens sit under an old-screens layout with their own styles; the root loads only the design's font faces and tokens. Full-page screenshots of 21 old addresses at 1440 x 900 and 390 x 844, before and after, differ by 0 pixels in all 42 pictures.
  - 2026-11-26. Three open-items lines closed in the real app, the design unedited (plan 4.1, "Screen done"): `--warn`, which `DESIGN.md` lists and no pinned token block declares, is declared from `DESIGN.md` in `tokens-added.css` (Index, Settings); and the breakpoints follow the design files' own styles, with `DESIGN.md`'s three recorded beside them in `docs/design/tokens.json` (`_Shell`). The sample and draft builds leave `tokens-added.css` out, so they still show the pin as it is.

## 2026-11-26: A1c, CI minutes: measure, trim, stop line

- **Scope:** A1c of the app plan ([record](docs/tasks/A1c.md)). New: `scripts/ci-changes.mjs` (which files belong to which CI job) and `tests/unit/ci-workflow.test.ts` (workflow lint and the change-detection tests); the `yaml` parser 2.9.1 (ISC) as a development package, for the lint. Changed: `.github/workflows/ci.yml` (the change job, the job conditions, the arm64 stack run on main, the end-to-end cap of 25 minutes), the CI paragraph of `CLAUDE.md` (question 21(d)), `CURRENT_STATE.md` (the stop line). No app code, golden fixture value or constant changes. The licence list is unchanged: 154 production packages, no copyleft. The dated lines:
  - 2026-11-26. CI skips untouched files (question 26(b), Carson 2026-11-16: "CI can skip untouched files"; kept by question 36 on 2026-11-17). A first job lists the changed files, and a pull request skips each job whose files did not change; the Node 24 check and the stack check run on main only; main runs every job. A pull request that changes only documents runs the Node 26 steps that read documents (constants, unit tests, secret scan, licence list) and nothing else. On main the stack also runs on the `ubuntu-24.04-arm` runner when a database-image, app-image or package file changed. A `draft/` change runs the end-to-end job, where the sample build and its smoke run; a change to the logo runs the port steps; the change job lists the files with `core.quotePath=false`, and a path in git's quoted form runs every job. The CI paragraph of `CLAUDE.md` says so (question 21(d), answered yes on 2026-11-16).
  - 2026-11-26. No CI minutes are bought (question 26(c), answered on 2026-11-17: "recommended on everything"). The stop line stays: when the build's own count reaches 1,500 billed minutes in a month, no new pull request is opened and Carson is told. Measured on 2026-11-26: 1,434 billed minutes in November over 92 completed runs at about 07:30 UTC, with runs 92 and 93 final and none in progress; 66 minutes remain, about what A1c's own two runs need, so any re-run in November crosses the line.
  - 2026-11-26. The end-to-end job's time cap goes from 15 to 25 minutes in `ci.yml`. Since A1b's sample build and smoke the job takes 14 to 15 minutes, and main's run 92 for the A1b merge (head 389ec1c) was cancelled when the job ran 916 seconds against the 15-minute cap, so main is not green on 389ec1c until A1c's merge run. A cap bills nothing unless the time is used.

## 2026-11-26: the map toolbar, Carson's decisions and the research (paused)

- **Carson decided** (2026-11-26): the map toolbar goes on the Maps screen of the build plan ("pull the maps we talked about earlier in our build plan"), first in the "Rooftec Draft 1" artifact's Maps section; it is built to what the plan, the design and the brain already decided; it uses GeoLibre ("Geolibre is better for what I want then just maplibre"; "You can trust geolibre", "It's mit licensed"); the fully live map comes with the AWS server, and getting it there is the session's job. Then: "Do the research and setup and plan but we will do the build on Saturday" and "Pause this at a good spot". Recorded in [docs/plan/map-toolbar.md](docs/plan/map-toolbar.md) §10.
- **Research saved:** [docs/research/map-toolbar-2026-11-26.md](docs/research/map-toolbar-2026-11-26.md) (the finished readers' reports) and the three research scripts in `docs/research/map-toolbar-runs/`. Main findings: the full GeoLibre web build (1,533 files, 207 MiB, three files over 16 MB, with GPL, LGPL and proprietary parts) does not fit the artifact or W9 as built; its MIT parts (`@geolibre/map`, the `maplibre-gl-*` plugins) can run inside Rooftec's own map.
- No code, product rule, golden fixture, constant or dependency changed.

## 2026-11-26: A1b, the port tool and the sample test build

- **Scope:** A1b of the app plan ([record](docs/tasks/A1b.md)). New: the port tool in `tools/port/` (`npm run port`, `port:check`, `port:verify-canvas`, `port:report`); the 29 generated screens with their styles, the design logic and the pinned sample registry (test builds only); the bridge in `app/ui/`; the static copy in `draft/`; the sample test build in `app/sample/` and `scripts/sample.mjs`; the [port report](docs/tasks/A1b-port-report.md). Changed: `react-router.config.ts` (the `ROOFTEC_TEST_BUILD=sample` switch, to the app directory `app/sample/` and the output folder `.sample-build/`), `server/index.js` (`--build-dir`, default `build`), the CI workflow (the regeneration check, the production-bundle sentinel check, the sample build and its smoke), the licence list (154 production packages, no copyleft) and the plan (two dated notes). The production build, the old screens, every golden fixture value and `docs/spec/constants.md` are unchanged. The dated lines:
  - 2026-11-26. Carson chose "Real app on sample data" (2026-11-25) for the noon goal of 2026-11-26: all 28 screens running clickable in a test build of the real app on the design's sample data, at a private link, with the 0-pixel gates A3 to A8 after noon. When the first draft was a separate static site, Carson wrote: "I thought that is what we have been building the last week" (2026-11-26, UTC). The sample test build therefore serves the 28 screens at the plan 1.2 addresses through the app's own server (`server/index.js`, `server/app.ts`) and router, Stage 1 of plan 1.3, with sign-in and saved data not yet wired to them. Recorded under A1b in the plan.
  - 2026-11-26. The noon private link is the static draft build (`npm run draft:build`): the app's own generated screens and bridge, on the design's sample data. It is not the app's server, sign-in or database, because a private artifact link serves static files only. The sample mode (`npm run sample:start`) runs the same screens at the app's own addresses, locally and in CI. Wiring the screens to sign-in and real data is tasks A13 onward.
  - 2026-11-26. The static draft build carries its third-party notices: `npm run draft:build` writes `THIRD_PARTY_NOTICES.txt` (the bundled packages, their own licence files, then `THIRD_PARTY_NOTICES.md` unchanged) into `.draft-dist/`, the draft index links to it, and `draft:check` fails without it.
  - 2026-11-26. A1b measured the page logic of the 28 design files at the pin and recorded the table in plan 4.1. Under the size rule it forces splits of A28, A29, A30, A33, A34, A35, A36a and A36b, A42, A45 and A46; the document logic shared by three files has no task yet. Each split task names its parts before it starts.

## 2026-11-25: TK0, the toolkit: every outward tool in a registry and a graph

- **Carson asked** (2026-11-25): "When I said toolkit. I meant a database like a brain to fit all our outward tools in the background for maximum efficiency. Using /graphify". His answers: everything across all products; used by both sessions and the app; kept in both the DYT Brain and this repository, linked.
- **Built:** `toolkit/registry.json` (291 tool notes and 84 skill, connector and repo notes from the DYT Brain, generated by `scripts/toolkit-build.mjs`), `toolkit/sources.json` (the 12 outside services the app calls or will, in the order it tries them, each linked to its brain note), `server/toolkit/registry.ts` (the app's reader: sources by kind, the first one up, credit lines), and `scripts/toolkit_graph.py` (a graphify graph of all of it plus the map's code and the public-apis catalogue: 2,955 nodes, 0 model tokens). `tests/unit/toolkit-sources.test.ts` (23 tests) proves each source in use against the constant the code calls. Plan: [docs/plan/toolkit.md](docs/plan/toolkit.md); [record](docs/tasks/tk0-toolkit.md).
- **No app behaviour changes:** nothing reads the registry yet (TK1). No product rule, golden fixture, constant, migration or dependency changed; `toolkit/graphify-out/` stays out of git.

## 2026-11-25: MT0, the map toolbar plan and its first modules

- **Carson asked** (2026-11-25): tools integrated into the map, desktop first and the phone later, designed and built in one main session; "We will work on it on Saturday. But you can do all the setup leading up to it now."
- **Carson's choices** (asked in the session): build on the new three-toolbar layout once he pushes it; all four tool groups first (storm tools, draw and select, filters and heatmap, measure tools); a floating tool rail on the map's left edge. Recorded in [docs/plan/map-toolbar.md](docs/plan/map-toolbar.md) §1. Renamed the same day from "map toolkit" (Carson: "we will keep the wording separate. Like toolbar instead of toolkit"); the toolkit is the registry of outward tools (entry above).
- **Rule to confirm:** the measure tools change the Dec. 3 rule that nothing is measured from the aerial view. Carson chose them as "rough and internal only"; the proposed wording (plan §4: a flat map estimate, never in squares, never stored as a measurement, never on a customer document) waits for his confirmation before MT4.
- **Built:** `app/map/geometry.ts` and `app/map/tools.ts`, pure modules with 38 new unit tests; nothing on a screen changes yet. No product rule, golden fixture, constant, migration or dependency changed ([record](docs/tasks/mt0-map-toolbar.md)).

## 2026-11-25: A1a, the canvas pin

- **Scope:** the last step of A1a, the canvas pin, made without the canvas sweep (I1) by Carson's decision of the same day. The pinned files are new under `design/canvas/v1/`; the records are `docs/tasks/A1a.md`, `CURRENT_STATE.md`, this entry, the decision register (part A, thirty-eighth round; part E) and dated notes in `docs/plan/rooftec-app-plan.md`. The tests: `tests/unit/a1a-pin.test.ts` (new, the tests over the pinned files) and `tests/unit/a1a-records.test.ts` (round 38, and the form of the open-items list in place of its 0-byte check). No app code, golden fixture value or constant changes. The dated lines:
  - 2026-11-25. Carson chose "Pin now, build app". The design is pinned today as it stands after the second pass, without the canvas sweep I1, and the open canvas gaps the sweep would have closed are listed in `docs/plan/open-items.md`. Pull request 33 merges when CI is green on its head, and Stage 1 of the app plan starts the same day. Each gap is fixed in the real screen, by the task that builds that screen. Recorded in the decision register, part A, thirty-eighth round.
  - 2026-11-25. The canvas pin. `design/canvas/v1/` holds the 28 boards, the shell template and `canvas.json` from the canvas, the canvas's design tokens `DESIGN.md` copied byte for byte, the pin note `README.md`, `sample-figures.json` and `SHA256SUMS`, which gives the SHA-256 of each of the other 33 files. Every supplier price field, and every figure worked out from one, holds its sample figure from `sample-figures.json`, put in place by key (app plan 1.3, rule 2): 30 figures changed in each of the 29 design files, 870 in all, and the shared sample block is byte-identical in all 29 after the swap. The Pricebook's import preview (`pgImpFile`, in that page's own logic) holds sample figures too, by key from the `importPreview` rows of `sample-figures.json`: 6 figures changed, 876 in all (fix of the same day; the first run had left the canvas's six). The real figures stay out of git: the search at pin time, run from outside the repository, found no figure of the price map or the import file and no store, brand or product name in the 34 pinned files, the store price file's catalogue prices (added on review) match no sample figure of its own kind and store; any match with a catalogue figure of another kind is by chance and is not described, and an invented sample figure that equalled one was replaced on review by a new invented figure that equals none, and with a near-match tolerance (within 5 percent of the real price of the figure's own line and store) it finds none next to a product id. The Pricebook's prices note and price label in the shared block (`PRICEBOOK.entered` and `PRICEBOOK.captured`), which named the stores' online listings and a capture date, hold the sample note and label of `sample-figures.json` (`pricebookNotes`), put in place by key (fix of the same day), and two code comments that called the prices store listings now say they are sample figures. The open canvas gaps include four lines on the words in the pages' own logic and markup that still call a sample price a store listing, which the pin leaves as the canvas has them, and six known design faults from before A1a. Two makers' hashes that are brands of the store price file left the maker list of `tests/unit/a1a-records.test.ts` (fix of the same day). Pull request 33 keeps the pin, over the size rule's "about 30" hand-written files (41) by Carson's choice of the same day. The design tool's own runtime script is not copied.

## 2026-11-22: A1a, the app plan's first task

- **Scope:** every part of A1a except the canvas pin. Canvas pin: next step, after I1. (2026-11-25: the pin is made, without I1; see the entry above.)
- **Rule-file edits 1 to 34** (`CLAUDE.md`, `docs/spec/permits-lead-source.md`, `docs/spec/data-model.md`, `docs/spec/permissions.md`, `docs/spec/constants.md` and `docs/spec/acceptance-pack.md`), one dated line each. The machine-readable block of `docs/spec/constants.md` and constants version 0.5 are unchanged, and no golden fixture value changes:
  - 2026-11-17. Public data guardrail. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The City's permit and parcel layers are kept whole in two stores in the app's database. What each role is shown is limited instead: owner names to Owner/Admin, the Project manager and Sales; an owner's mailing address and a permit's contractor name to Owner/Admin; none to the General contractor or Crew. Git and fixtures still hold none of it. No calls or texts go to these contacts, mail needs Carson's yes, and nothing is resold.
  - 2026-11-16. Carson: "Yes to all four, and CI can skip untouched files". Edits (a) to (d) of question 21 are approved, each made by the task that owns it: the active-plan pointer and the task-record field here, the CI paragraph in A1c, the hosting words here and in A52.
  - 2026-11-17. Carson: "Let's keep all of it in my local tool that the app searches from" The permit store keeps every permit the City publishes, 183,341 rows on that day, and takes each permit's description from the export of the City's Building Permit Database page.
  - 2026-11-17. LP1, the job's own permit. Carson: "yes, add the look up button" The app no longer stores only what is typed: a job's permit can be looked up in the City's public data, and the result is saved only when Owner/Admin or the General contractor confirms it. Inspections are still typed.
  - 2026-11-17. LP2. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." The permit history of a property is read from the permit store and no longer waits for the City's answer. Carson answered City question 3 for his own use: "Permits may be stored locally within the website and app."
  - 2026-11-17. LP2 tests. Carson: "We don't need to be careful about the information into the tools. Just the information being put out on the app" The field allowlist on the way in is gone, so its test is replaced by a test of what each role is shown.
  - 2026-11-17. Fields. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The ten-field limit and "never contractor_name, never outFields=*, never a parcel owner field" are replaced for the City's permit and parcel layers. The care is on what the app shows.
  - 2026-11-17. Matching. Carson: "Let's keep all of it in my local tool that the app searches from" The store is no longer limited to WORKCLASS 'Reshingle'. Roof age still counts only roof work, and stays labelled inferred.
  - 2026-11-17. Repair and remodel permits. Carson: "I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related." This settles open item 4: they are kept, and one counts toward roof age only once it is tagged or marked as roof work.
  - 2026-11-17. Access, the export. Carson: "Let's keep all of it in my local tool that the app searches from" The description comes from the City page's own export, uploaded by Owner/Admin.
  - 2026-11-17. Access, storing rows. Carson: "Permits may be stored locally within the website and app." Then: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." Carson answered City question 3 for his own use. Rows are stored in the app's own database, never in git.
  - 2026-11-17. Access, the refresh. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." The signed rule "no automated monitoring" stands: a person presses the button, and nothing runs on a schedule.
  - 2026-11-17. Outreach. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The owner on record is kept, so the no-calls and no-texts rule now names owner-derived contacts too. Mail still needs Carson's yes.
  - 2026-11-17. Privacy (G9). Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The contractor name and the owner on record are kept in the stores and shown by role. This replaces "neither is ever requested".
  - 2026-11-17. City question 3. Carson: "Permits may be stored locally within the website and app." He answered it for his own use. It is still asked of the City when the inquiry is sent.
  - 2026-11-17. A fifth City question. Carson: "Let's keep all of it in my local tool that the app searches from" The data feed has no description, so the inquiry, when it is sent, asks for one.
  - 2026-11-18. The City inquiry. Carson: "We dont need to worry about the city until selling to customers" The inquiry waits until the company sells to customers. No session contacts the City.
  - 2026-11-17. Open item 2. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." LP2 goes ahead, read from the permit store.
  - 2026-11-17. Open item 4. Carson: "I want the repair and remodel permits if it has anything to do with the roof, gutters, solar, anything roof related." Repair and remodel permits are kept and tagged.
  - 2026-11-18. The company's legal form. Carson: "defaults on all. Company is LLC" The company record holds the business form, the legal name, the signer and the signer's title. The legal name "DeYoung Contracting LLC" is generated until Carson confirms it, and it is development test data.
  - 2026-11-17. Spanish. Carson: "The Spanish words should just be able to be change through setting or found in docs for paperwork. It shouldn't be hard. Everything stays the same just translated." Each person has a language, any word can be changed in Settings with its history, and Spanish paperwork is kept as versions.
  - 2026-11-17. Payments and commission. Carson: "Let's go with Square then" and "No door to door, only me or admin take payments". And on commission: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." On 2026-11-18, "defaults on all": the excise tax does not come off before profit, a job that loses money pays $0, and the rep's line shows no clearing day. This reverses the signed plan's "Excluded: sales commissions".
  - 2026-11-17. The permit record. Carson: "Yes, it will need a permit." and "yes, add the look up button" On 2026-11-18, "defaults on all": both permit gates are the rule, the fee is a job cost and not a quote line, and the expiry days stay unset.
  - 2026-11-17. The data model's Permits part is renamed, because it now holds the parcel store as well. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. The permit store and the parcel store. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." And: "Let's keep all of it in my local tool that the app searches from" And: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" And: "We don't need to be careful about the information into the tools. Just the information being put out on the app"
  - 2026-11-17. Storage. Carson: "Permits may be stored locally within the website and app." Rows are stored in the app's database. A person starts each refresh.
  - 2026-11-17. Contractor and owner fields. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" The schema now holds them, in the two stores only, and a role reads them only where the permission rules allow.
  - 2026-11-17. Role rules. Carson: "yes to both, they can see the amounts"; "No door to door, only me or admin take payments"; "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" On 2026-11-18, "defaults on all": Owner/Admin and the General contractor record and look up permits, and the Project manager reads them. Each rule is enforced by the server and tested by the task that builds it.
  - 2026-11-18. Constants page. New lines are added to the tables from Carson's answers of 2026-11-17 and 2026-11-18, each quoted on its own line below. The machine-readable block and version 0.5 are unchanged, so no golden fixture is stamped again.
  - 2026-11-17. CLK-10, price-hold days. Carson: "Recommended on all", to the recommendation that "Good for 30 days" is the starting value at quote approval and can be changed each time. Counsel's mark on the line is not cleared.
  - 2026-11-17. MNY-8, live payment links. Carson: "Let's go with Square then". And: "No door to door, only me or admin take payments". The service and its fees are chosen. The switch stays off until Carson opens the account himself.
  - 2026-11-17. Commission. Carson: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." The two rates, the basis and the earned moment are set. On 2026-11-18, "defaults on all": no excise deduction before profit, and $0 on a job that loses money. The true-up at closeout is the plan's reading and is marked provisional.
  - 2026-11-18. Permits. Carson: "defaults on all". The two permit gates are the rule, and the permit expiry days and warning days stay unset, so an expiry reads "unknown". The City data is refreshed by a person's button only (Carson, 2026-11-17: "I still want all the permits kept in a tool behind the scenes.").
  - 2026-11-17. Language. Carson: "Yeah we can add a Spanish version." and "Everything stays the same just translated." English and Español, per person. On 2026-11-18, "defaults on all": no checker is named, so the Spanish words stay a draft.
  - 2026-11-17. Storm map and pins. Carson: "Recommended on all", to the recommendations that hail steps are 1 inch and 2 inches plus a wind line at 58 mph, and that the pin warning distance is 15 metres.
  - 2026-11-17. FX14, one case line. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". The case no longer fails a permit query for asking for those fields; it fails a read that shows them to a role that may not see them. No expected value of any fixture changes.
- **Signed plan, ledger and spec edits 35 to 57** (`docs/plan/rooftec-plan-rev19.md`, `docs/research/source-rights-ledger.md`, `docs/spec/photo-contract.md`, `docs/spec/permissions.md`, `docs/spec/c-asphalt.md`, `docs/spec/data-model.md` and `docs/spec/b1-slice.md`), one dated line each; edits 45 and 46, 49 to 51 and 52 to 57 share one line. The signed rows that keep their text are named in the plan's two dated notes. No code, golden fixture or constant changes:
  - 2026-11-17. Sales commissions. Carson: "Salesman earn commission." And: "For my company commission will be paid as a percentage of each payment that comes through like the deposit or other payments. Commission rates will be 12% of profit for a lead assigned to them or company lead and 20% of profit for leads they find." and "Commission will count towards profits, not costs." This reverses the signed plan's line "Excluded: sales commissions". Lender financing stays excluded. The app keeps the record only: no payroll, no money sent, no tax.
  - 2026-11-17. Signed plan, the LP2 rule row. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app".
  - 2026-11-17. Signed plan, section 5. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool" "No owner enrichment" is replaced: the owner on record is kept and shown by role. No targeting by owner occupancy, no private contact data and no autonomous outreach, as before.
  - 2026-11-17. Signed plan, section 6, privacy. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. Signed plan, LP1. Carson: "yes, add the look up button"
  - 2026-11-17. Signed plan, section 6, fields. Carson: "We don't need to be careful about the information into the tools. Just the information being put out on the app"
  - 2026-11-17. Signed plan, section 6, access. Carson: "Permits may be stored locally within the website and app." And: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof."
  - 2026-11-17. Signed plan, section 6, a dated note. Carson: "I still want all the permits kept in a tool behind the scenes. So we can pull the data of history for each roof." LP2 is read from the app's permit store. The signed rows on §2 row 29, Dec. 9 and LP2 keep their text, and the note says which holds. On 2026-11-18, Carson: "We dont need to worry about the city until selling to customers"
  - 2026-11-17. Source-rights ledger, City property layers. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. Source-rights ledger, City permits. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool"
  - 2026-11-17. The offline matrix, three dated rows. Carson: "Recommended on all", to these two points as they were put to him: "Door results save on the phone with no signal and send later." and "The sales phone shows today's appointments, addresses, contacts and notes offline, with no price stored." And the same day, to the point that an approved quote the salesman has opened stays readable offline with its price: "6. yes." Offline is no longer crew-only for these three uses. Offline writes stay append-only, and every crew row is unchanged.
  - 2026-11-17. Role rules for offline use, claim details and job files. Carson: "Recommended on all", and on the approved quote offline: "6. yes." Who opens a Supplier file is the planning session's reading (Owner/Admin, and the General contractor only for a file he added), because the money rule shows the Project manager no cost.
  - 2026-11-17. Signed plan, a dated note on offline use. Carson: "Recommended on all" and "6. yes." The signed lines that say offline is crew-only keep their text, and the note says which holds.
  - 2026-11-17. Claim details and job files. Carson: "Recommended on all", to these two points as they were put to him: "Insurance jobs also get the date of loss, the adjuster's name and phone, and the insurer's papers." and "A plain "Add file" on a job for Permit, Insurance, Supplier and Other. The outside measurement report kind waits until the providers' terms are checked." A17's four minimum fields stay the signed minimum. Supplements and check tracking are still not included, and the rule that brings A17's full scope in at three insurance-funded jobs of five is unchanged.
  - 2026-11-17. Owner and contractor fields, six more signed lines. Carson: "We can keep the contractor and owner in the tool. Because it is information that isn't commercialized. It's public record in my local tool", and: "We don't need to be careful about the information into the tools. Just the information being put out on the app". Four lines of the signed plan and two of the B1 slice said that owner names are never requested or kept, that only ten permit fields are kept, or that owner enrichment is excluded. They now say what Carson decided. Contact enrichment, owner-occupancy targeting and autonomous outreach stay excluded.
- **The domain and the hosting words, edits 58 to 83** (two server files, one unit test, `deploy/docker-compose.yml`, `deploy/.env.example`, `CLAUDE.md`, `CURRENT_STATE.md`, `docs/spec/b1-slice.md`, `docs/spec/photo-contract.md`, `docs/spec/backup-restore.md`, `docs/plan/rooftec-plan-rev19.md`, `docs/reference/live-dependency-checklist.md` and `infra/oracle/README.md`). Edits 58 to 69 share the first line and edits 70 to 83 the second. The only code changes are two label strings and one test input, and the app behaves as before. Three history lines keep the old address. No golden fixture or constant changes:
  - 2026-11-18. The domain. Carson (relayed from his other chat, with his Allow): "Domain: Rooftec uses rooftecstudio.com only. Carson no longer owns therooftec.com. Switch every app.therooftec.com reference in the code and config to rooftecstudio.com (pick the subdomain layout, e.g. app.rooftecstudio.com, and say which). DNS is the existing Route 53 hosted zone for rooftecstudio.com, which has no records yet." The app's one address is app.rooftecstudio.com, for the office, the phones and customer links. The bare domain and www are left unused. It replaces app.therooftec.com, recorded on 2026-11-06 in a line below that keeps its text. No crew had used the app, so no phone's offline storage was tied to the old name. The two User-Agent strings the server sends to public data services now end "(app.rooftecstudio.com)". `BETTER_AUTH_URL` on the server must read https://app.rooftecstudio.com. No DNS record was made.
  - 2026-11-18. Hosting words. Carson, 2026-11-16: "Yes to all four, and CI can skip untouched files" (question 21, edit (a)). 2026-11-17: "I approve." and "We can also have a second outside copy." 2026-11-18 (relayed from his other chat, with his Allow): "Hosting: AWS, not Oracle. Pick is one EC2 t4g.small (ARM, us-east-1) running Rooftec plus its own PostgreSQL + PostGIS via Docker Compose, with Caddy for HTTPS and OpenTofu for infra. Use an instance role for S3 photo upload links instead of stored AWS keys." And his correction the same day: "Correction on region: keep us-east-2 (Ohio), as the plan originally approved. The us-east-1 in my earlier message was a mistake." The lines that named an Oracle Cloud server now name one AWS EC2 server in us-east-2. Photos are kept in a private AWS S3 bucket. The first backup copy goes to an S3 backup bucket through the server's role, and the second goes to a storage account outside AWS. No rule of the photo contract or the backup spec changes: a photo is durable only inside a completed backup. The folder `infra/oracle/` and the lines that name it change in task A52. Nothing was created in AWS, no DNS record was made and nothing was spent.
- **Money rule and companies, edits 84 to 87** (`CLAUDE.md` and `docs/plan/rooftec-plan-rev19.md`), one shared line. The signed plan's Identity line keeps its text under a dated note. No code, golden fixture or constant changes:
  - 2026-11-22. Money rule and companies. Carson: "Go ahead and commit, correct, DeYoung Technologies LLC is my company name for the software, DeYoung Contracting is the subsidiary company for the contracting part." The `CLAUDE.md` "$0 rule" sentence is corrected to the $1,000 cap Carson set on 2026-11-17 ("It is not a rule to keep at $0. If there is an option better that costs money and is worth the value comparably. I will do it. Let's cap costs to $1000 but try to stay around $0"). Rooftec belongs to DeYoung Technologies LLC; DeYoung Contracting is its contracting subsidiary.
- **Records: the app plan, the decision register, the state files and the reference copies.** The app plan is recorded at `docs/plan/rooftec-app-plan.md`, with `docs/plan/open-items.md` empty. Carson's answers of 2026-11-16 to 2026-11-24 (rounds 1 to 37, word for word), the decisions record with the T15 decisions, the mapping of "recommended on everything" and the canvas design decisions are recorded in `docs/decisions/decision-register.md`, under "The app plan". The working files of 2026-11-17 are copied to `docs/reference/fixture-signoff-2026-11-17.md`, `docs/reference/legal/` and `docs/research/labor-warranty.md`. No code, golden fixture value or constant changes. The dated lines:
  - 2026-11-16. Working through the app plan. Carson asked for one final check of the app plan and wrote: "And say whether sessions may work through the 72 tasks without stopping, like the rule I approved." The check approved the plan and answered yes. Sessions work through the tasks of docs/plan/rooftec-app-plan.md in order without stopping for approval between them, as under the rule of 2026-11-06. Each task is still bounded: one pull request, its named stop and its task record. A session stops and asks Carson before anything that costs money; before anything is created, changed or deleted in AWS or in any other account; before a product rule, a golden fixture value, a reference picture or an allowed difference changes without his dated line; when CI is not green on the current head; when the build has used 1,500 billed CI minutes in a billing month; when a session-start check fails; and while the release freeze applies. A51 does not start while docs/plan/open-items.md has a line. A53b, A54 and A55 start only on Carson's word. CLAUDE.md is edited only on Carson's own yes.
  - 2026-11-16 and 2026-11-17. Question 18, first part: the six recorded values and real prices. Carson, 2026-11-16: "yes, keep those as a default". 2026-11-17: "pull real prices from the artifact Roof Studio lab and roof layer Studio that we have already organized and pulled into." And on the options put to him: "Option 1 for the prices". The six recorded values the design shows (PRC-1, PRC-2, LAB-1, LAB-2, LAB-3 and MAT-2) stay the defaults, and in the pinned design each figure that carries a constant ID equals its value in `docs/spec/constants.md` exactly. Every other figure in the pinned design is sample data: a rate, cost or price without a constant ID never equals a value in `constants.md`. The design shows real store prices under neutral names. Git holds no supplier cost: the pinned copy carries sample figures in their place, and real prices live only on the canvas and in the live app's database, through the price import, whose file is never committed. The rule in `CLAUDE.md` that git holds no supplier cost stands unchanged.
  - 2026-11-16, Carson: "Yes to all four, and CI can skip untouched files." Edits (a) to (d) of question 21 are approved, each made by the task that owns it, and CI may skip a job on a pull request when none of that job's files changed (question 26(b)).
  - 2026-11-16. Carson's answers of that day are recorded in the decision register: his first message word for word with its mapping (part A), his answers to the final check's questions with their mapping (part A), his later messages of the same day on the staff emails, the domain and AWS (part A), and the decisions record with the role table and the T15 decisions and their dated lines (part B). Each T15 line is written to `CHANGELOG.md` by the task that lands its fixture (A9 to A12a).
  - 2026-11-17. Carson's answers to the list of 38 questions are recorded word for word in the decision register, with the mapping line for each (part A) and the decisions and dated lines they cause (part B, section 11). Among them, three lines A1a writes:
    - Carson: "23.yes  24. Yes. 25. Yes. 26.yes 27.yes" Yes to the live map (question 12), the four symbols as read (13), the reference pictures (20), the canvas plan's 14 questions (22), and companies and teams (23).
    - Carson: "28.yes. We are working on it with the artifacts." The 3D model (question 27): the app shows the design's first-use state until a real model exists.
    - Carson: "30. I understand" Question 1: the new screens are built on the existing engine.
    - Quoting (question 24): the decision register quotes Carson's messages word for word, as his answer to item 29 allows. Every other repository file names no model and says "the advisor Carson named" and "the final check Carson asked for".
  - 2026-11-17, Carson: "recommended on everything". The mapping of this answer to each open question is recorded in the decision register (part C, with part A's mapping lines). No line is added to the layout list of `CLAUDE.md` (question 37, default); an edit to that file needs Carson's own yes. His phone and email stay in the pinned design as the company's printed contact and can be changed in Settings (question 50, default). A recommended answer gives no permission to spend money and supplies no fact only Carson knows.
  - 2026-11-17 to 2026-11-22. Carson's rounds 5 to 35 are recorded word for word in the decision register, each with its reading (part A). Rows W1 to W62 and the rows of the thirty-first round are in part C. Each rule-file edit these rounds need has its own dated line in the A1a entry of `CHANGELOG.md` (edits 1 to 87). The canvas-only rounds, 33 (2026-11-21) and 34 (2026-11-22), are recorded briefly as design decisions (part D).
  - 2026-11-22. Carson: "I confirm all 3 are correct." The three points of the A1a part 1 report are confirmed: "correct" in round 35 was his yes to changing the `CLAUDE.md` "$0 rule" sentence to the $1,000 cap, so edits 85 and 86 stay; the $1,000 cap is a total until there are testers and revenue, not a monthly figure; and his phone, Gmail address and street address stay in the private repository, inside his quoted messages in the decision register and in the recorded plan, where they print as the company's contact (question 50). Recorded in the decision register, part A, thirty-sixth round.
  - 2026-11-24. Carson: "Go ahead and push" and "And go ahead and merge whatever you think needs to be merged". The A1a branch is pushed to GitHub unmerged, and draft pull request 33 runs CI on it; later A1a commits go to the same branch. Merging is left to the session's judgment, inside the rule that a session merges its own pull request only when CI is green on the current head. Nothing was merged on 2026-11-24: A1a still had part 2 and the canvas pin to do, and the only other open pull request (31) is marked "WIP, do not merge" and comes from another session. Then: "Okay, keep going with everything." The planned order goes on with no stop for approval between steps. Recorded in the decision register, part A, thirty-seventh round.
- **Fixture sign-off of 2026-11-17:** its ten dated lines are in their own entry, dated 2026-11-17, below. A1a recorded them, and in part 2 changed each of the ten files' status line to say it is signed, with the unit tests that asserted the old status; no expected value changes.
- **Part 2, 2026-11-24.** The follow-up run finished what part 1 left. Ten dated notes of 2026-11-22 are added to the signed plan, under its five "$0 rule" lines and its six rows that name the old company (one note covers the C11 and S39 rows); the signed text is kept. The bootstrap example in the `server/cli.js` comment names "DeYoung Contracting" (a comment only; the app behaves as before). Owens Corning, named in the signed plan and `docs/spec/constants.md`, is restored in `docs/research/labor-warranty.md` and `docs/reference/legal/research-law.md`. The app plan is recorded again for rounds 35 and 36. The fixture items of T11 to T14 are closed in their task records, and `docs/plan/open-items.md` now has 0 bytes. Eight unit test assertions on the ten files' old status, and their titles, now say signed. No constant or golden fixture value changes.
- **Tests** (`tests/unit/a1a-records.test.ts`): the A1a tests that do not need the pinned canvas. The ten files signed on 2026-11-17 keep every byte apart from their status line, at the sign-off's SHA-256; the constants block and the rules pack keep their SHA-256; the replaced phrases and "$0 rule", the old domain, the old host in the files edits 58 to 83 change, and the old company name are found only on the lines the planning file's lists allow, each named by its file and the dated note or section that keeps it (the lists as fixed in part 2, 2026-11-24; any other hit fails); the recorded plan and the reference copies name no model, advisor command or working folder; no price file is tracked. Part 2 adds: `docs/plan/open-items.md` is empty; the register quotes rounds 36 and 37 word for word, in order; the copies name no maker but Owens Corning; and no line added since part 1 names a model, the advisor's command or a maker outside the allowed set, or holds a working path. The added-lines tests run only on the A1a task branch in a clone that holds the part 1 commit; they skip in CI's shallow clone and on any other branch. The tests over the pinned files come with the canvas pin, after I1. No code, constant or golden fixture value changes.

## 2026-11-17: the fixture sign-off of the ten T11 to T14 files

- **Fixture sign-off** (`docs/reference/fixture-signoff-2026-11-17.md`, section 4; N18-3). Carson let the advisor Carson named sign the ten files (question E6, 2026-11-16). The ten lines, word for word except the advisor's name. No expected value changes. The acceptance pack's "Holiday clocks" row names S31-V1, and open item 16 of `docs/spec/c-asphalt.md` is closed. A1a recorded these lines on 2026-11-22; each file's status line says it is signed since A1a part 2. The readings the lines name are listed in `CURRENT_STATE.md`:
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-warning-only.json` (FX06 on draft quotes) is golden with its expected values unchanged: labor known $1,500.00 and incomplete, cash base known part $9,250.00, insurance base known part $10,500.00, the direct-rate total unknown, shingles unknown while QTY-3 is unset, and no acknowledgment key anywhere. Stamped constants 0.5.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/hip-dormer.json` (hip plus dormer, S30) is golden with its expected values unchanged: priced sections A, B, C and G with the low-slope porch listed as work not included; squares 21.46, 0.96, 1.40 and 5.56; slope factors 1.1180, 1.2500, 1.0308 and 1.0541; labor known $2,842.00 and incomplete because the 9/12 dormer waits on LAB-4; billable 29.38 squares; cash base known part $10,870.60 and insurance base known part $12,339.60 with the total unknown while PRC-3 is unset. Part of this sign-off: a footprint area times its slope factor is cut to the whole square foot and never rounded up (QTY-1), and the 3.00/12 slope factor is 1.0308.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/two-mode.json` (two-mode entry, S29) is golden with its expected values unchanged: 1,240 sq ft on the roof against a 1,136.00 sq ft footprint at 5.00/12 gives 1,230.67 sq ft from the footprint, a 9.33 sq ft (0.75%) difference and agreement unknown while QTY-6 is unset; the two boundary cases give 13.00 sq ft (1.00%) and -37.00 sq ft (2.96%). Part of this sign-off: the tolerances in the file are test inputs and QTY-6 stays unset; a difference exactly at a tolerance agrees; the percent is taken of the area measured on the roof.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/stale-price.json` (a stale price is flagged; a missing price is unknown) is golden with its ten scenarios unchanged: current at 719 and 720 hours and stale at 721 hours against a test threshold of 720 hours; freshness unknown, never current, while MAT-7 is unset; a hand mark makes a price stale until a newer price is entered; an older price never clears a newer mark; a failed refresh changes only the attempt time; an unavailable or missing price leaves the extended cost unknown, never $0. Part of this sign-off: the 720-hour threshold and the $50.00, $51.00 and $52.00 prices are test inputs, MAT-7 stays unset, and a price is stale when its age is greater than the threshold.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx06-finalized.json` (FX06 on finalized quotes) is golden with its expected values unchanged: on the roof of `fx06-warning-only.json` a direct-rate version is prepared with its total unknown and cannot be approved (409, total_unknown); a typed final price of $12,500.00 (PRC-11) is approved with no acknowledgment; each version keeps the draft's ten warning codes plus its own; the customer document prints no warning text. Part of this sign-off: the $12,500.00 is a test input.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx07-version-chain.json` (FX07 for the quote and its document hash) is golden with its expected values unchanged: version 1 is direct-rate cash on 25.00 squares, $9,250.00 ($10,500.00 on the insurance basis); after an area correction, an eave correction, a new shingle price and a pitch change the live draft is 26.00 squares, $9,620.00 cash and $10,920.00 insurance, while version 1 stays $9,250.00. Part of this sign-off: the 30 price-hold days, the 72-hour stale threshold, the 10% waste and the $71.37, $73.19 and $99.47 prices are test inputs under the settings name synthetic-fx07; CLK-10, MAT-7 and QTY-3 stay unset.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/s31-holiday-clocks.json` (holiday clocks, S31) is golden with its expected values unchanged, on constants 0.5 and rules pack 0.1 (SHA-256 642e0854…9484): the primary vector S31-V1, signed Friday 2027-05-28 at 5:00 p.m. CDT before Memorial Day, gives the SD window ending 2027-05-31T22:00:00Z and the FTC window ending 2027-06-03T05:00:00Z, with the hold unknown while CLK-6 is unset; also S31-N1, S31-V2 to S31-V13, S31-M1 and the refund vector S31-R1 (received 2027-06-01, due by 2027-06-12). The acceptance-pack "Holiday clocks" row may now name S31-V1. Part of this sign-off: this is Carson's sign-off of the arithmetic under rules pack 0.1; counsel still confirms the rules and signs a pack before any clock is used with a customer, and the 48-hour mail grace is a test input, so CLK-6 stays unset.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx15-communications.json` (FX15, cases a1 to a5, b1 to b4, c1 to c3, d1, d2, e1 to e5 and f1 to f6) is golden with its expected outcomes unchanged: a send is suppressed when approval is revoked after queueing; a duplicate completion counts once; a simulated message is labelled, carries no link and satisfies no gate; a reminder stays a draft until Owner/Admin review; opted-out recipients and reminders for cancelled or paid items are suppressed; an expired, revoked, wrong-audience or closed link is denied. Part of this sign-off: the in-person channel in case e5 is a test input and fixes no rule about how money documents may be sent.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/fx09-installments.json` (FX09-a1 to a4, b1, c1, c2, d1 to d3, e1, f1, f2 and g1, and FX10-m1 and m2) is golden with its expected values unchanged: a plan of $3,000 + $3,000 + $4,000 is accepted on a $10,000 contract and plans one cent under or over are refused; $3,000 settled less a $500 refund is $2,500 net with $7,500 outstanding; a replay adds nothing; pending, failed, simulated and mortgage-held rows never count as collected; a full reversal returns collected to $0; with the test cap on, the cap is $1,000 and a $3,000 deposit is refused; $11,200 less $6,500 collected leaves $4,700, which is not a receivable until invoiced. Case FX09-e2 is recorded as not run in this file. Part of this sign-off: the deposit rules are test inputs and MNY-7 stays unset; "10%, at most $1,000" is read as the lesser of the two; a reversal takes back all that remains of a payment, and a partial return is entered as a refund.
  - 2026-11-17, signed by the advisor Carson named as Carson delegated: `fixtures/golden/t14-named-cases.json` is golden with its expected values unchanged: T14-LIEN-1, a last contractor work day of 2027-06-03 plus 120 days is 2027-10-01, and the deadline is unknown while CLK-9 is unset in the machine-readable block or when the date falls past the holiday table; T14-PROG-1, a $9,250.00 contract at 10% and 40% cumulative splits into $925.00, $2,775.00 and $5,550.00, with $2,775.00 due after the $925.00 deposit. Case T14-CPA-1 is recorded as not run in this file. Part of this sign-off: the cumulative-percent split is a test input and MNY-7 stays unset.

## 2026-11-15: PostGIS pinned in the database image

- **Fix (Carson, 2026-11-15: "go ahead and fix it"):** the database image failed to start PostGIS (`undefined symbol: heap_datum_check`). The PostgreSQL apt repository now serves PostGIS 3.7.0, built for PostgreSQL 18.7, while the image's base is pinned to 18.6. Both PostGIS packages are now pinned to `3.6.4+dfsg-2.pgdg13+1`, the build for 18.6, on amd64 and arm64 ([record](docs/tasks/postgis-pin.md)).
- No code, golden fixture, constant or dependency changed.

## 2026-11-08: the double check of every delivered task against plan revision 19

- **Carson asked** (2026-11-08): "So everything else works as the plan states it should? Double check and get back to me." The answer and its evidence are in [docs/tasks/audit-2026-11-08.md](docs/tasks/audit-2026-11-08.md): every check green on main at 3f694bf (unit 1,114 tests, database 771, browser 140) and again at 381b8ef after the MX merges (unit 1,143, database 791, browser 140); eleven audit slices over every plan row, exit line and fixture of T1–T9, T11–T14, F12, the map PRs and design draft 1, with two independent skeptics on every gap or deviation.
- **Found:** three unowned pilot rows (S6 permanent delete, the offline crew notes row of P13, and the G7 cross-task comparison), twelve wording deviations (CLK-9 provisional in the constants table but unset in the machine block; the P15 duplicate warning after save rather than before; no Device record; the constants heading at 0.2; a research file naming model versions; records without a defects line; an in-house PDF writer instead of pdf-lib; T12's extras beyond the plan) and one unclear owner (S12 company defaults). No product rule, golden fixture, constant or line of code changed.
- **Records corrected here:** the constants page heading (0.5); docs/research/devops-cost.md reworded to tier words; T1 (the model-identifier check and the A12 ledger), T5 (the bypass test's coverage), T8 (the offline matrix), T13 (open item 30: without the oral notice the hold is never releasable; the F32 wording), T14 (CLK-9), T9 (S46 and the S3 adapter) and a defects line in ten records. CURRENT_STATE gains the C9, D1/S21, W6 and C5 inputs and the unowned rows, proposed as one small task after T15.
- **Not audited:** PRs 25–28 and 30 (MX0, MX3, MX1, MX2, MX4), merged from another session while the audit ran and just after it; CI was green on each.

## 2026-11-08: MX4, canvassing (PR 30)

- **Built as proposed** (plan §9, decisions 3 and 4):
  - Owner/Admin and Estimators record a building's canvass status (Not visited, No answer, Not interested, Interested, Inspection booked, Do not knock) and notes;
  - Owner/Admin alone assigns buildings, draws territories, keeps canvassers' peddler licences and downloads the canvass CSV;
  - Crew have no Maps access.
- **Two rules held by the database** (migration 024):
  - Do not knock is permanent for the company's building (LP3);
  - a door-knock outcome needs the recorder's current City peddler licence on file (W6).

  Not visited and Do not knock need no licence.
- **The building drawer** gains a Canvassing section: status tiles, a note, the history with who and when, the assignment (Owner/Admin), and Apple Maps and Google Maps links with only the building's position.
- **The map:** dots take the company's status colour, set in the browser and never in the shared tiles.
- **A Canvass tab** selects residential buildings in the map's view, a territory or within 0.5, 1 or 3 km of a storm day's hail reports. It filters by status with counts, lists them, and opens one. For Owner/Admin it also assigns the selection, saves the view as a territory, keeps licences and offers the CSV. A selection never creates a lead.
- **The canvass CSV** holds building id, position, status, assignee, note count and times, ending with the index's CC BY credit. It has no address or contact column. The company record export gains the three new tables and, fixing MX2, `property.building_id`.
- No golden fixture, constant or dependency changed ([record](docs/tasks/mx4-canvass.md)).

## 2026-11-08: MX2, dots, the building drawer, storms on the map and Full screen (PR 28)

- **The Maps screen** (Cream) gains:
  - **building dots**: counted clusters (8 × 8 per tile) to zoom 13, one dot per residential building from 14, tapped within a finger's width. The counts step aside while a storm day is shown;
  - **the building drawer**, in the column beside the map with Back to the list: the source's class, no address, footprint not roof area, the caller's own properties, nearby storms labelled, the index words and credit. An opened building link brings the map to the building;
  - **New lead at this building** (Owner/Admin), or **Open your property**;
  - a **Storms** tab with tiles for kind, period and reported hail size, a list of storm days, reports and radar squares on the map, a legend in words and each source's freshness;
  - **Layers**;
  - **Full screen** and back (Carson, 2026-11-08), filling the window where the browser has no element full screen, with Esc or the same button returning;
  - **Locate me**, which the browser asks for first and which nothing stores.
- **No duplicates from a dot** (migration 023): `property.building_id`, one per building per company. The same dot, a retry or two taps open the first property, and a same-address property gains the link.
- **Storm days** now run 12:00 to 12:00 UTC, as SPC and MRMS do, named by the day they start (fixes MX3's calendar days, which split an evening storm from its overnight grid).
- **Radar words corrected on real data.** MRMS gives a value above zero in many ordinary storms: one Sioux Falls house had 12 storm days above zero in 2025, only one (July 9, 34.4 mm) over 1 in. Until the hail bins (WX-1) are set, a radar value now reads "radar estimate above zero: any size, even a trace", with a note that a trace and a large estimate read the same. W11's "radar-estimated hail likely near here on this date" waits for a bin.
- **Credits:** NOAA's credits show in the map's corner only while a storm day is on the map.
- Radar sizes stay hidden until Carson confirms the hail bins (WX-1). No golden fixture, constant or dependency changed ([record](docs/tasks/mx2-map-screen.md)).

## 2026-11-08: MX1, the shared building index (PR 27)

- **A dot for every residential building the source knows** (Carson, 2026-11-08). FEMA / ORNL USA Structures (CC BY 4.0) is imported for the service area into a shared reference table (migration 022). It is the same for every company, read-only to requests, and kept apart from each company's leads and projects.
- **The real import:** 103,437 structures, 90,313 of them residential, none refused. Esri-style `{…}` UUIDs, 5% of rows, are read as the same ids. Named fields only: the source's address fields are the City of Sioux Falls' data via the NAD and are never requested, and neither are population estimates.
- **Coverage audit against Microsoft's footprints** (CDLA-Permissive-2.0, release 2026-08-13), city box:
  - 89.2% of residential buildings are confirmed by an independent footprint;
  - 6,813 residential buildings (10.8%) have none and are candidates to check;
  - 816 larger Microsoft footprints have no USA Structures building;
  - there are no duplicate records.

  The layer stays labelled incomplete.
- **API** (`property.read`: Owner/Admin and Estimator; Crew refused):
  - Mapbox Vector Tiles from PostGIS: counted clusters to zoom 13, one point per building from zoom 14;
  - the buildings in a map box;
  - one building's facts in words: the source's class and how it was checked, a footprint size that is not roof area, and no address;
  - the caller's own properties at that building.

  At 100,000 synthetic buildings a cluster tile takes 95 ms and a point tile 11 ms.
- **Import:** `node server/cli.js buildings-import --release "…"`. No golden fixture, constant or dependency changed ([record](docs/tasks/mx1-building-index.md)).

## 2026-11-08: MX3 (data), NOAA storm reports and radar hail estimates (PR 26)

- **Storm data for the Sioux Falls service area** (Carson, 2026-11-08), from free NOAA sources with no account:
  - SPC daily storm reports and the SPC severe weather database (hail, wind, tornado);
  - the MRMS MESH 24-hour radar hail maximum, read by a plain TypeScript GRIB2 reader (no native library).
- **Storage** (migration 021): three shared reference tables (`storm_report`, `storm_grid`, `storm_source_check`), read-only to requests. Reports, radar estimates and source checks are kept apart. No comment or narrative is stored, since those can name people. MRMS −1 (no estimate computed) and −3 (outside coverage) are stored as written.
- **API** (`storm.read`: Owner/Admin and Estimator; Crew refused):
  - reports by box, local date, kind and least hail size;
  - storm days;
  - one radar grid with its window, outage flag and W11 words;
  - a point's storm history: reports within a distance, plus the radar estimates at its cell. No-coverage days are listed, and no-estimate, zero and not-stored days are counted, never read as "no hail";
  - each source's freshness.

  SPC's final database replaces its preliminary daily rows for the years it holds.
- **Import:** `node server/cli.js storms-import`. A real import of 2025-07-09 to 07-11 stored 31 database reports for 2025, 5 daily reports and three grids. The grid ending 2025-07-10 12Z peaks at 34.4 mm (1.35 in) at 43.545, −96.805, matching the spotters' 1.00 in that night.
- No golden fixture, constant or dependency changed. WX-1 (radar hail bins) stays unset; no bin is drawn until Carson confirms. The map layers come with MX2's screen work ([record](docs/tasks/mx3-storm-data.md)).

## 2026-11-08: the map and storm expansion plan (MX0)

- **Carson's decisions of 2026-11-08** (his "Build the Rooftec storm and property map" message, recorded in [docs/plan/map-storm-expansion.md](docs/plan/map-storm-expansion.md)):
  - **Canvassing is in scope.** Statuses, notes, assignments, area selection and territories on the map. This reverses plan §3's "leave alone: … canvassing kits". There is still no contact data, owner enrichment or autonomous outreach (plan §6, kept).
  - **Storm layers and a property's storm history** are confirmed for contractor screens, on their own track beside the pilot. NOAA radar estimates are allowed with the "radar-estimated" label, kept apart from reports. This answers weather research question 4 and confirms T16's hail list.
  - **LP3's threshold is 10 years.** The age is estimated only from the most recent matched Finaled re-shingle permit, and no permit means unknown. The second signal becomes an optional filter. LP3 stays inactive until the City's permit rights are settled.
  - **Full-screen map:** a button that switches the map to full screen and back.
- **Sources reviewed** (ledger rows added):
  - USA Structures (FEMA/ORNL, CC BY 4.0) is proposed as the building-dot source: 62,949 residential buildings in the Sioux Falls box, without its City-derived address fields.
  - The NAD, Overture, OpenAddresses and Esri Community Maps addresses for Sioux Falls are the City's own data and stay out.
  - Microsoft's footprints (CDLA-Permissive-2.0) are the coverage check.
  - NOAA SPC reports and MRMS radar hail are cleared for use.
- **The City letter (still unsent)** gains question 15a, on the City's data already republished by the NAD and Esri.
- **Sequencing:** MX0 to MX5 run beside the pilot and never delay T15, T10, T16 or T17. MX2 and MX4 change the Maps screen, so they merge before the first pilot job reaches Agreement or wait until every pilot job is closed out (release freeze).
- No code, constant or fixture changed.

## 2026-11-08: design draft 1 (Cream), from Carson's templates

- Carson chose the Cream variant of his Rooftec templates as design draft 1 ("Use the Rooftec one"). The app is restyled to it; the quartzite palette of 2026-11-06 is superseded. No product rule or golden fixture changed.
- **What changed on screen** ([record](docs/tasks/design-cream.md)): the ivory ground and cards with Carson's ochre on fills and marks and a darker ochre for text; Plus Jakarta Sans with the 800 weight for the company name and titles; his house-and-wordmark logo everywhere; a 256 px sidebar with the nine items of the templates (Dashboard, Pipeline, Maps, Calendar, Planner, Aerial Imagery, Documents, Productivity, Settings), the six unbuilt ones muted with a "Planned" chip and an honest page naming their task; Pricebook under Settings; "Crew view" out of the office navigation (reachable from Settings and the project's crew panel); the office home at `/pipeline`; four small screens built from existing reads and writes (the Pipeline list, the Project overview hub with a tab bar on every project page, the Settings hub, New project); every page restyled to its template, the Payments page included.
- **What did not change:** every route, read and write; `server/`, `db/`, `packages/domain`, the fixtures and constants.md; every rule string (unknown stays unknown with its constant ID, "pending counsel", the delivery words, Crew sees no money, the Estimator's costs only with the grant); the session check, the Crew redirect, the backup notice, the export flow, the crew service worker and the offline queue. Test hooks changed only with their spec in the same commit.
- **Built under Carson's tiered arrangement:** a lead built the foundation (tokens, shell, routes, states) and an independent checker passed it; nine worker orders in two waves restyled the pages two at a time, each with its own server and screenshots; the lead double-checked every diff and screenshot and committed each wave; then four review lenses filed 40 findings (36 after merging duplicates), skeptics reproduced all 19 above low, six fix orders and the lead's own commit fixed 32 with a check that failed first and recorded the four left out with their reasons, and an independent final checker re-ran every suite and compared every screen with its template; the session head fixed the checker's two real departures itself and ran every check again. Details and the full table: the record.
- **In the repository:** the 27 Cream templates as reduced JPEGs under `docs/design/templates/cream/` with the inventory and hashes of the originals in `docs/design/template-route-map.md`; `docs/design/design-system.md`; screenshots of the restyled screens under `docs/design/screens/cream/`; the quartzite draft's README text kept under "Superseded 2026-11-08".
- **Awaiting Carson's confirmation:** the 16 decisions and the open items in the record, among them the darker ochre for text, the Planned items shown, the house logo on sign-in, the "Approved" and "Take photo" words kept for their specs, and the Blue variant left out.

## 2026-11-08: the map's Aerial photo view (PR 23)

- **Street / Aerial photo switch (Carson, 2026-11-08: "Both"):** the map can show USDA NAIP 2023 aerial photos from the federal image service the plan names (§5, §23). It needs no key or account and costs nothing. Nothing is fetched from the service until Aerial photo is picked.
- **View only (Dec. 3):** the photo sits over the street map's shapes and under the street names and house numbers. Nothing is traced, measured or stored from it.
- **Caption:** gives the flight date for the place in view, read from each photo's name (September 19, 2023 over Sioux Falls), with "Check the pin is on the right building: roofs changed since then will not show." The date is asked with named fields only. When the service does not answer, the date reads unknown, never guessed.
- **Credit:** "Aerial photo: USDA NAIP 2023" shows in aerial mode ([record](docs/tasks/map-aerial.md)).
- **Bot block:** the photo service turns away headless test browsers (403 to "HeadlessChrome"). Real Chrome and Safari get the photos, and the browser tests answer the service themselves.
- No golden fixture, constant or dependency changed. F2 (NAIP for tracing and textures) stays Carson's decision.

## 2026-11-08: Rooftec's street map style (PR 22)

- **The look (Carson, 2026-11-08: "Both", the custom style and the aerial view, which follows in its own pull request):** the street map now uses Rooftec's own MapLibre style, built on OpenFreeMap's Liberty and still drawing OpenFreeMap's free tiles. It has a quiet warm-neutral palette that leaves colour to the pins, pale amber highways, flat buildings with outlines from zoom 15, and house numbers from zoom 17 where OpenStreetMap has them.
- **No 3D buildings:** Liberty's are left out, since their heights are OpenStreetMap tags or a default guess, and a 3D height is never a measurement.
- **Files:** Liberty is pinned unchanged in `app/map/openfreemap-liberty.json` with its licence texts (BSD-3-Clause code, CC BY 4.0 design, MIT, CC0 icons). Rooftec's changes are in `app/map/rooftec-style.ts`.
- **Licence list:** `npm run licenses` now lists vendored files as well, with the same copyleft check ([record](docs/tasks/map-style.md)).
- No golden fixture, constant or npm dependency changed.

## 2026-11-08: the map fills its panel

- **Fix:** the map on "Map and properties" was 0 px tall on every screen since T6, so the map area showed nothing. MapLibre's stylesheet loads after app.css and its `.maplibregl-map { position: relative }` overrode `.map { position: absolute; inset: 0 }` on the same element. The rule is now `.map-wrap > .map`, which outranks it whatever the load order. No deploy had run.
- **Test (PR 21):** "the map fills its panel" in `tests/e2e/t6-property.spec.ts`, on a desktop and a phone screen, with software WebGL so MapLibre starts as on a phone; both failed before the fix (0 px against 800 and 379.8 px) and pass with it ([record](docs/tasks/map-height.md)).
- No golden fixture, constant or dependency changed.

## 2026-11-08: T14, the payment ledger and installments (P04)

- **Installment schedules (migration 016):** three entered amounts (deposit, progress, final) that must sum to the contract to the cent, each with its due-upon milestone, an optional due day and its lien-waiver point; bound to an executed agreement and its accepted version's total; a change is a new schedule that supersedes the current one, and a schedule with an invoice is never replaced (adjustment invoices come with T15's change orders). While MNY-7 is unset the deposit cap is "not checked" and the page says so; when it is set, the cap is the lesser of the percent and the dollar cap, refused rather than overridden, at the schedule and again when a deposit settles.
- **The ledger (migration 017):** every delivered payment event is first an `inbound_event` identified by company, source, event id and payload hash (a replay is the same row; a different payload for the same event is kept as a conflict that names the original), then one `payment_event` row that applies it once, in its own transaction, with its receipt in that same transaction. Rows are `pending`, `settled`, `failed`, `held_by_mortgagee`, `released_by_mortgagee`, `refund` or `reversal`, append-only, and each relates to the row it resolves (a failure or settlement to a pending row, a release to a held one, refunds and one full reversal to a settled one). Collected counts only manual settled rows less refunds and reversals; pending, failed, held and simulated rows are their own figures and never count (CG11, invariant 10). A restart mid-transition resumes at the next start or by the Resume button, never twice.
- **Documents (migration 018):** the invoice (a running balance: contract, paid to date, due now, with the lien-waiver line "pending counsel"), the receipt (received, paid to date, remaining; the tender prints, the reference never does) and the credit memo, each built by the domain from entered text and integer cents, rendered once and stored byte for byte. The database recomputes every figure and refuses a forged one, a document number while NUM-1 is unset (every document says "not assigned"), and any cost, margin, reference, mode, constant ID or the word "simulated" anywhere in the stored document.
- **Hand-overs (migrations 015 and 019):** invoices, receipts and payment reminders go in person only, start as drafts for Owner/Admin review, carry exactly their stored document, and a reminder or invoice for an installment already paid is suppressed `already_paid` (the receipt exempt; FX15-e5 now runs).
- **Work days and the lien deadline (migration 020):** the contractor's work days on an executed agreement, append-only with corrections; the lien-statement deadline is the last work day plus CLK-9 days, unknown while CLK-9 is unset and past the holiday table.
- **Screens:** the Payments page (`/projects/:id/payments`): the schedule, the ledger with each row's own actions, hand-overs, fourteen money figures kept apart (CG12), documents with their PDFs, waiting and conflict rows with their reasons, work days and the lien deadline, and the refund card on a cancelled agreement (the amount owed is unknown, pending counsel, while the restocking and emergency-repair amounts are unset); the Payments button on the Agreement, Quote and Measurements pages and a one-line summary on the Agreement page. Owner/Admin only: an Estimator sees a notice and sends no request; Crew is redirected and the bundle Crew loads carries no money text.
- **Permissions:** `payment.read` and `payment.manage`, Owner/Admin only. Every new table has forced row-level security, `refuse_link_writes`, append-only triggers and audit rows, and every new function pins its search path. References and tenders with 12 or more digits in a row are refused (they could be card numbers).
- **Built under Carson's tiered arrangement (2026-11-07):** four stages (domain and fixtures; database; server; screens), each planned as orders by a lead, done by workers two at a time, double-checked by the lead (every changed file reverted to see its test fail; 26 mutation checks) and passed by an independent checker; the database stage took one fix round. The adversarial review (eight lenses; 34 findings after merging duplicates: 2 high, 8 medium, 24 low; every high and medium one reproduced by a skeptic) fixed 26 with a failing-first test each (two commits by the review's lead, one by the session head for the two client parts the fix waves left between them), left 8 as decisions or notes for Carson, and an independent recheck re-proved every fix and re-ran every suite. The two high findings: a payment received before a cancellation could never be applied (money uncounted, the refund owed shown as a known $0.00), and credit memos were honoured by the ledger but not by the next invoice, installment paid-ness or the reminder recheck. Now a payment received while the agreement was executed applies once even after a cancellation, and a credit memo lowers what is owed in every layer (the build-around for the open P18 decision; Carson confirms).
- No value in constants.md's tables or machine block changed (still 0.5; rules pack 0.1). MNY-7, CLK-9 and NUM-1 stay unset and read as unknown. No golden expected value or stamp moved. No new dependency.
- **Awaiting Carson's sign-off (N18-3):**
  - three proposed fixtures: `fixtures/golden/fx09-installments.json` (FX09-a1 to g1 and FX10-m1, m2, with the deposit cap read as the lesser of the percent and the dollar cap), `fixtures/golden/t14-named-cases.json` (T14-LIEN-1, T14-PROG-1, T14-CPA-1) and the change to `fixtures/golden/fx15-communications.json` (`baseExpect.paymentState` from `not_checked_until_T14` to `not_applicable`; FX15-e5 from not run to `already_paid`; the notes in both files say that after a full reversal a new reminder can be sent, while the suppressed one stays suppressed); the acceptance-pack FX09 row names them only after this sign-off;
  - the data-model values: the installment kinds, the seven payment event kinds, the two inbound sources, the three document kinds, the three payer types, the three money delivery purposes and the `already_paid` suppression (commented PROPOSED in migration 016 and 019);
  - the decisions in docs/tasks/T14.md (entered schedules while MNY-7 is unset; the cap reading; in-person-only money documents; no queue yet; the 12-digit rule; a credit memo lowers what is owed, P18) and its 25 open items.

## 2026-11-07: T13, agreements, cancellation clocks and the order hold (P04)

- **Security fix inside T13 (F12 escape-6, migration 013).** PostgreSQL lets every login create temporary tables, and 22 functions did not pin their search path, so SQL in a correctly signed Crew session could create a temporary `membership` table and pass every Owner/Admin check, or send its audit rows to a table of its own. Now TEMPORARY is revoked from PUBLIC (again at every start; the start-up check refuses a login that can still create one), every function pins `search_path = public, pg_temp`, and each request connection runs DISCARD ALL before reuse. Nothing had been deployed and no real data exists.
- **Agreements (migrations 013 and 014):** an agreement per accepted quote version, with signers, the contract, the two-copy cancellation notice and the execution record (every unapproved clause ends "pending counsel"); signatures as hash-bound manual evidence (a signed PDF returned, capped at PHO-3); execution by Owner/Admin in one transaction that the database checks at commit (every signer's counting signature, the accepted version, the execution record, a manual executed copy for every signer, the three clocks). An executed agreement and its documents never change; a change is a new version.
- **Clocks:** South Dakota 72 elapsed hours from execution; FTC three business days with Saturday counting from the local day of execution, ending at midnight; holidays from rules pack 0.1 (2026–2028), the Friday-before-Memorial-Day case passing (S31). The hold on ordering ends at the later window plus CLK-6; with CLK-6 unset the release is unknown and only an Owner override after both windows, with the oral notice recorded before execution and every signer's acknowledgment, opens it. Computed in SQL from the pinned time-zone data and cross-checked by the domain.
- **Deliveries at $0:** quote, agreement, reminder and executed-copy deliveries as `draft`, `queued`, `handed`, `sent`, `failed` or `suppressed`; SMS and email are handed to Carson's own phone or mailbox (`sms:` and `mailto:` links) and count as sent only when he confirms; paper is sent at handover; the pre-send recheck (CG5) runs in the domain and again in SQL. Quote versions gain `issued` and `declined`.
- **The customer's link (`/l`):** a 256-bit token kept in the URL fragment and the `X-Rooftec-Link` header, stored only as its SHA-256, expiring at the end of a day Owner/Admin enters, revocable once, with its own signed context that reads under row-level security and writes only its consent and a simulated signature. The signing page is labelled SIMULATED and its rows never count; the database refuses a signing-page row that is not simulated.
- **Screens:** the Agreement page (`/projects/:id/agreement`) with the paperwork clock, the order hold and its reasons, signers, the signed return, the oral notice, execution, the executed copies, cancellation and the delivery log; the customer's link page; the Quote page's Issued and Declined.
- **Decisions Carson delegated on 2026-11-07, chosen from what AccuLynx and Roofr do** ([memo](docs/research/t13-competitor-decisions.md)):
  - F-A: once one version of a project is accepted, no other version is queued, handed off, sent or reachable through a link (409 `version_accepted`, links answer 410 `link_closed`); later changes are T15 change orders; a cancelled agreement does not lift the block;
  - F-C: Caddy masks `X-Rooftec-Link` in its logs and leaves the app's no-referrer in place; every response refuses framing (`Content-Security-Policy: frame-ancestors 'none'`, `X-Frame-Options: DENY`), which came from Carson's teardown notes;
  - F-D: a link's reads stay with the public routes for the pilot, guarded by a table allowlist test and a two-project isolation test; the database read half is an accepted pilot risk, recorded as an open item.
- **Review:** 68 raw findings from seven lenses, 50 after merging duplicates (plus three gaps from the decisions check). The 18 high and medium ones each went to a skeptic who had to reproduce them (17 did); the 32 low ones were reproduced by the fixers first. 46 were fixed or pinned with a test that failed before its fix, in three commits: the domain (`7db183a`), the database and server (`dc8a5b3`), and the screens and tests (`60a2dc5`, the last group under Carson's tiered arrangement: a lead planned nine orders, workers did them, the lead reverted each fix to see its test fail and committed). The biggest: a signer whose executed copy was suppressed or failed could never be sent one (now Owner/Admin queues another, and execute refuses a copy its handoff would suppress); an execution could commit with only simulated executed copies; Crew or Estimator SQL could rewrite the company's legal name and address; an oral notice entered after execution with an earlier stated time satisfied S24; returned-paper uploads were read before the caller was checked; and a cross-site form could ride the session cookie. F3 (the database trusts the business-day count a clock row carries) is deferred as the plan's intent; F29 (minute-floor printing) and F32 (constant IDs on the contract) are open items. A final checker re-ran every suite and re-proved the fixes (docs/tasks/T13.md).
- No value in constants.md's tables or machine block changed (still 0.5); a new rules-pack section (0.1, pending counsel) was added. No golden expected value or stamp moved. No new dependency.
- **Awaiting Carson's sign-off (N18-3):**
  - rules pack 0.1 data in constants.md: the 33 holidays of 5 U.S.C. 6103 for 2026–2028 with observed days counted, Inauguration Day left out, CLK-6 unset;
  - two proposed fixtures: `fixtures/golden/s31-holiday-clocks.json` (S31-V1: SD 2027-05-31T22:00Z, FTC 2027-06-03T05:00Z, the hold unknown while CLK-6 is unset) and `fixtures/golden/fx15-communications.json`; the acceptance-pack "Holiday clocks" row names S31-V1 only after this sign-off;
  - the `suppressed` delivery status (data-model.md:104);
  - the S49 company columns: legal name, address, City and excise licence numbers;
  - the open items in docs/tasks/T13.md.

## 2026-11-07: database tests no longer read a number out of an id

- **Why:** the crew job view check in `tests/integration/t11-measurements.test.ts` matched `/pitch|sq ft|squares|price|1240/i` against the whole response, ids included. A random id's hex digits can spell a number: on 2026-11-07 a section id beginning `412405e2` matched `1240` once in three full database-suite runs, with nothing wrong in the code.
- **Now:** the check runs on the body with every UUID replaced by `<id>` (`jsonWithoutIds` in `tests/integration/helpers.ts`), so every name, label and number is still checked and no id ever is. Two fixed assertions keep the defect from returning: the reported id passes, and a leak in a section name still fails.
- **The same fix in three sibling checks** with the same exposure, beyond the one test named: Crew's company view (`370`, `420`), the Estimator's draft quote and pricebook (`4739`) and the pricebook as an Estimator sees it (`4310`, `4250`). Each is a one-line change ([record](docs/tasks/test-uuid-digits.md)).
- No product rule, golden fixture or constant changed. No new dependency.

## 2026-11-07: F12 review, the tenant context signed and the start-up check tested

- **Signed tenant context (escape-1, migration 011):** request SQL could overwrite `app.user_id`, and `company_member_names()` lists every member's id, so a Crew member's request SQL could act as the Owner/Admin in every database-layer role check (void, approve, record an acceptance) with a forged audit actor. withTenant now signs company, user, backend and transaction start with a key only the owner reads (`tenant_key`); `app_company_id()` and `app_user_id()` refuse a context that does not match, so request SQL can act neither as another member nor as another company, and a tag from another transaction never matches. Tenant policies read the company once per statement. A membership is added or changed only by an active Owner/Admin, and an audit row always names the signed user.
- **The start-up check (escape-3, escape-4, escape-5):** it now reads what PUBLIC holds (a SECURITY DEFINER function left at the default EXECUTE-to-PUBLIC, table, column and large-object grants, CREATE), server-parameter privileges and role settings. At every start the owner clears the logins' own role settings, restores their passwords and takes over large objects they made, each logged, so nothing a login sets on itself outlives a restart or stops the server.
- **No password in errors (escape-2):** a DATABASE_URL the URL parser rejects (a host in the query) once printed the owner's URL, password included, after the migrations had run. It now stops the start before any database contact in production, and no error repeats it.
- **Two starts at once (tests-4):** the password step locks `pg_authid` and skips a password that is already current, so two starts on one cluster no longer fail with "tuple concurrently updated".
- **Tests (tests-1, -2, -3, -5, -6, -7):** the refusal itself, the server's wiring (`server/runtime.ts`, shared with the test worlds; a Playwright check of which login ran the health check and a sign-in; the same check in CI's stack job), every branch of the facts query, the export's schema version from the database again (`schema_version()`), revokeSessions' company scope, and `set_config('role', …)` in the role scan.
- **Docs (ops-1, ops-2, ops-3):** `.env.example` says the tests do not read `.env`; Playwright makes a login secret for its run when none is set; the restore runbook names the roles a dump's grants really name.
- No product rule, golden fixture or constant changed. No new dependency. CLAUDE.md is unchanged.

## 2026-11-07: F12, requests and sign-in on logins that own nothing (T12 review)

- **Logins (migration 010):** requests log in as `rooftec_web`, a member of `rooftec_app` only (INHERIT FALSE, SET TRUE) with no rights of its own, and Better Auth as `rooftec_auth`, with the four auth tables and `auth_first_company_id()` only. The owner keeps migrations, pg-boss, the CLI and backups. A role reset on a request connection now leaves PUBLIC's rights, so accepted quotes, the guard triggers and forced row-level security hold for any SQL reaching it.
- **Fail closed:** the server derives both passwords from `ROOFTEC_DB_LOGIN_SECRET` and sends them as SCRAM verifiers. In production a missing, short or reused secret stops the start before any database contact; in every mode the server checks each login's own rights and refuses to start if either holds more.
- **Ended connections:** every pool has pool and per-client `'error'` listeners. A connection PostgreSQL ends is logged and dropped; it no longer crashes the process.
- **Carson at T10:** add `ROOFTEC_DB_LOGIN_SECRET` (`openssl rand -hex 32`) to `deploy/.env` before the first deploy (infra/oracle/README.md step 4).
- No product rule, golden fixture or constant changed. No new dependency. CLAUDE.md is unchanged; wording for its Commands table is offered in docs/tasks/F12-db-logins.md.

## 2026-11-07: T12, versioned, immutable quotes (P04)

- **Quote versions:**
  - Prepare freezes the live draft's inputs into a version: a canonical snapshot with its SHA-256, pins to the measurement and price rows it read, and stored views. Nothing is re-priced on read;
  - states are draft, returned, approved, accepted and voided; superseded and expired are worked out when read;
  - one pricing mode per version, never stacked, and each version stores the constants version it used (0.5).
- **Immutable in SQL (P04):** migration 009. The guard trigger refuses every UPDATE of an accepted version, a no-op included, and every DELETE and TRUNCATE. The app role may update only the seven lifecycle columns; content is frozen from insert in every state.
- **Approval:**
  - Owner/Admin only, and never with an acknowledgment;
  - an unknown total cannot be approved, and the 409 names what is missing (for example PRC-3);
  - the margin floor is a note that never blocks, in every mode;
  - a typed final price (PRC-11) is Owner/Admin only for now.
- **Customer PDF:**
  - rendered once at approval, stored with its SHA-256 (checked in SQL) and served as stored;
  - no internal figure, warning, constant ID or pricing mode;
  - "Work not included" always prints, and unset terms print as pending.
- **Acceptance:** Owner/Admin records manual evidence bound to the PDF's hash. It is refused while CLK-10 is unset, and for superseded or expired versions. One accepted version per project.
- **Margin:** 100% or more is refused in five places, SQL included (PRC-9); below 0% is refused too.
- **Screens:** the Quote page (`/projects/:id/quote`), linked from Measurements, the property page and the map panel.
- **Export:** the five new tables, and each approved quote PDF with its SHA-256.
- **Review:** 42 unique findings from seven lenses. 11 were confirmed by reproduction, and the fixers reproduced the 31 low ones first. 38 were fixed, each with a test that failed first. The biggest: the PDF cut words off at the page edge, and is now measured and wrapped; a project-wide quote lock closes cross-option races; phone punctuation prints; a decimal comma is refused in money fields. CI then caught a test-teardown race outside the shared helper, fixed in the same PR (docs/tasks/T12.md).
- constants.md is unchanged (0.5). No golden expected value or stamp changed. No new dependency.
- **For Carson's confirmation:**
  - two new proposed fixtures: fx07-version-chain (v1 $9,250.00 at 25.00 sq; live $9,620.00 cash and $10,920.00 insurance at 26.00 sq) and fx06-finalized (typed $12,500.00);
  - the provisional choices: the version states; PRC-11 Owner/Admin only; acceptance refused while CLK-10 is unset; the document hash is the SHA-256 of the stored PDF bytes;
  - the PDF's fourth line reads "Dated:" rather than "Date:", forced by the purity rule (review F26);
  - limits not in the plan: 100 versions per option, and quote writes only under READ COMMITTED;
  - the 26 open items in docs/tasks/T12.md, among them F8 (supersession), F12 (the database login, before T10's first deploy) and F20 (the contact name for Estimators).
## 2026-11-07: CI installs age and rclone from pinned release binaries

- **Why:** on 2026-11-06 the database job's apt step timed out on PR 13 and PR 14. The runner's Ubuntu mirror served about 35–50 KB/s, so rclone's 17 MB package never finished inside the 5-minute cap. A re-run passed both times.
- **Now:** the step downloads age v1.1.1 and rclone v1.60.1 from their GitHub releases (`curl --fail --retry 3`, 60 s per attempt). It checks each archive against a SHA-256 written in `ci.yml` before installing anything into `/usr/local/bin`, with a 3-minute cap. rclone's hash also matches its signed `SHA256SUMS`; age v1.1.1 publishes no sums, so its hash was taken from the first download.
- **Same versions as production:** Ubuntu 24.04's apt installs these two versions on the server. `deploy.yml` and `infra/oracle/cloud-init.yaml` still install from apt, unchanged.
- **Checked here:** the step ran in 1.3 s, and with one hash altered it stopped before installing anything. The T9 backup tests passed 13 of 13 with only the pinned binaries on PATH ([record](docs/tasks/ci-backup-tools.md)).
- No product rule, fixture or constant changed.

## 2026-11-06: T11, measurements, sections, recipe and manual pricebook (P03)

- **Measurements:**
  - append-only rows on the Property's structures and sections, where a correction names the row it supersedes, with no forks and no cycles;
  - two-mode area entry: the sloped area prices, and a footprint × the exact slope factor (truncated to whole sq ft) checks it;
  - edges and counts per structure;
  - pitch is parsed as text, so 6.995 is refused instead of being stored as 7.00.
- **Pricing:**
  - the Duration recipe, which holds no numbers: coverage lives on product records, and shingles read MAT-2;
  - a manual pricebook with append-only price events and freshness computed at read time, never "current" while MAT-7 is unset;
  - a live draft quote around the unchanged T3 engine, with both bases, the cost-derived alternative kept apart, and warnings that never block.
- **Access:** an Estimator role with two explicit grants, for internal costs and for roof-history confirmation. Cost keys are absent for callers without cost.read.
- **Screens:** Measurements (`/projects/:id/measurements`) and Pricebook (`/pricebook`).
- **Rates out of the browser (review F1):**
  - Carson's labor rates and per-square prices had been in a public, cached client chunk since T8. No deploy had run, so nothing was exposed.
  - Client code now gets a constants module with only the PHO values, and a build test fails if any rate or price reaches `build/client`.
- **Review:** an adversarial review confirmed 12 findings and handed 22 low ones to the fixers. All were fixed, each with a test that failed first. CI then caught a race on concurrent measurement retries, fixed in the same PR (docs/tasks/T11.md).
- **For Carson's confirmation:**
  - constants block 0.5: MAT-1 and MAT-3 copied from the tables; MAT-4, MAT-7 and QTY-6 added as unset; no table row changed;
  - the four golden stamps moved 0.4 → 0.5, with no expected value changed;
  - four new proposed fixtures: fx06-warning-only, hip-dormer, two-mode and stale-price;
  - the 18 open items in docs/tasks/T11.md.

## 2026-11-06: Carson's logo in the app

- Carson supplied his logo in two versions: with mountains, and house only. The originals are in `docs/design/logo/carson/`, pixels as sent, metadata removed.
- `scripts/brand-assets.py` cuts each from its paper so it sits on any ground, makes dark versions, and makes the app icons and favicons from the house mark.
- Where it shows: the full logo on sign-in, set-password and home; the house logo in the sidebar, the phone top bar and the crew bar. The home-screen icons and favicons are new too. Draft #1's SVG mark leaves `public/brand/` and stays in `docs/design/logo/`.
- The crew bar wraps on phones below 600 px. The wider logo had pushed Sign out past the screen edge at 390 px.
- **Open for Carson:** the app's quartzite accent (#983e55) predates the logo. Should the palette move to the logo's charcoal and amber on cream?

## 2026-11-06: T9's backup part: encrypted backups, offsite copies, durable photos

- Nightly backups (`ops/backup/backup.sh`, systemd timer at 03:17 Sioux Falls time):
  - one database snapshot gives the dump, the facts for the restore drill, and the list of photos;
  - the dump, the facts and each photo original are encrypted with age to public keys only;
  - copies go to the rclone remotes and are verified there;
  - photos are marked durable only after a verified offsite copy.

  Without a key or a remote, a run stays local-only and marks nothing durable. Migration 006 records each run.
- The restore drill (`ops/backup/restore-check.sh`) restores into an isolated database and checks it against the backup's own snapshot, plus every photo against its SHA-256.
- The export carries the photo originals, streamed, in parts below 4 GB. Owner/Admin has an "Export records and photos" button and a backup notice (failed, overdue past PHO-2, or local-only).
- Photos and backups live in `/var/lib/rooftec`. The deploy's mirror of `/opt/siouxfallsapp` would have deleted backups kept there; no deploy had run. The deploy workflow now prepares the folders, the tools and the timer.
- constants.md version 0.4: PHO-2's 24 hours made machine-readable. **For Carson's confirmation:** the golden fixtures' stamp moved from 0.3 to 0.4; no expected value changed.
- Decisions for Carson to confirm: age encryption with the key on his own computer; durable only after a verified offsite copy.
- An adversarial review before merge confirmed 21 findings. All were fixed, each with a regression test (docs/tasks/T9-backups.md):
  - copies flushed to disk and vouched for by sidecars, so a crash can never send an empty copy offsite as durable;
  - a key change re-encrypts the mirror;
  - one run at a time;
  - a lost mirror no longer blocks every night;
  - an abandoned export ends;
  - the Owner notice shows no other company's ids;
  - every export part is reachable and pinned to one photo set;
  - corrupt originals are moved aside for the phone to resend;
  - decrypted drill files are removed.

## 2026-11-06: T8, photos captured offline and uploaded exactly once

- Migration 005: crew assignments (Owner/Admin assigns; an assignment ends and is never deleted) and photos named by the phone at capture, with stage, section, capture time, type, size and SHA-256. A photo's capture record never changes; a synced photo keeps its original and its one evidence record; `durable_at` is set once.
- The blob store's local-disk adapter: originals content-addressed per company, never overwritten. The S3-compatible adapter waits for Carson's R2 and B2 accounts.
- Photo routes: announce by id and fingerprint, then chunks with `Content-Range` that resume from the server's offset. The last chunk is hash-checked, and the evidence record and synced state are written in the same transaction. Mismatched, wrong-type, oversized and over-cap uploads are refused, each saying the photo stays on the phone.
- The crew page (`/crew`): photos saved on the phone first (IndexedDB), the queued, uploading, failed and synced counts, Retry, and an upload loop that resumes on reconnect. Photos stay on the phone until the server reports them durable; photos for jobs no longer assigned are kept for the Owner's recovery. A service worker opens the page with no connection and never caches the API. Home-screen manifest and icons.
- The property page shows each open Project's crew and photos. Crew land on `/crew`.
- constants.md version 0.3: PHO-1's 8 GB written as bytes, and two provisional values for Carson: PHO-3 (largest photo, 50 MB) and PHO-4 (low-storage warning at 600 MB). **For Carson's confirmation:** the golden fixtures' constants-version stamp moved from 0.2 to 0.3; no expected value changed, and every golden test passes unchanged.
- Deploy: a `photos` volume at `/app/data` in both Compose files. No new dependency.

## 2026-11-06: T6, the first screens

- Screens on design draft #1:
  - sign-in and set-password;
  - the map: MapLibre 6 with OpenFreeMap, the selected property kept in the address bar, and a stale-response guard;
  - the new-lead form: City address match, Census draft, or manual pin;
  - the property page: structures, sections, Projects and roof history with conflicts kept.
- Migration 004: structures, roof sections, roof history with kept sources and the reviewer's selection, and the F1 location rules as database constraints. City coordinates are never stored; a Census point is a draft; a pin is entered.
- Address search (F1, built as written; still Carson's decision): the City locator with named fields only, with the Census Geocoder as the fallback. Both are keyless, and an outage never blocks a pin.
- New dependency: @fontsource/plus-jakarta-sans 5.3.0 (OFL-1.1), so the typeface is served by the app.
- CI's Playwright job now runs against PostgreSQL 18 + PostGIS. Generated `.react-router/types/` is no longer tracked.

## 2026-11-06: T9 records part; milestone P01 complete

- The company record export (`POST /api/exports`, Owner/Admin): a zip with CSVs, a readable PDF, `manifest.json` (counts, sizes, SHA-256, relationships, versions, what was left out), `SHA256SUMS` and a README. It opens without Rooftec, and every export writes an audit row (migration 003).
- `node server/cli.js reconcile`: compares a restored database with the live one, covering counts, content hashes, foreign keys, row-level security and per-company tenant access.
- `ops/backup/`: `backup.sh`, `restore-check.sh` and the runbook. Encryption and offsite copies wait for P02 and Carson's accounts.
- New dependency: fflate 0.8.3 (MIT) for the zip.

## 2026-11-06: T7, leads and Projects

- Migration 002: properties (minimal), contacts with per-channel consent, Projects with eight stage statuses, call activity, appointments and encounter outcomes. Every table carries `company_id`, forced row-level security and audit rows.
- One create-or-open action for New lead and + Project. An idempotency key, the same address and unit, and one open Project per Property and work type make a double tap, retry or second tab produce one Project (FX01, invariant 4).
- Duplicate warnings, never blocks: a point within 15 m, or the same phone or email (DUP-2). constants.md's machine-readable block now carries DUP-2's 15 m; no value changed.
- Lead sources include both LP1 values. The stage names, other lead sources, work types and retirement reasons are PROPOSED and wait for Carson.

## 2026-11-06: session 3 (T4 + T5)

- T4: migration 001 and its runner. Contents:
  - tenancy with forced row-level security on every company table;
  - invite-only email-and-password sign-in through Better Auth 1.7 (MIT; telemetry off) with revocable sessions;
  - `authorize()` with the starting matrix;
  - an append-only audit trail and append-only evidence;
  - capability modes on source and evidence rows;
  - a JSON API, and a bootstrap command for the first Owner/Admin.
- T5: negative tests for every route class across two companies, row-level security without `authorize()`, Crew denied prices, and role changes applied at the next action (FX02 for Owner and Crew).
- CI gained a database test job on PostgreSQL 18 + PostGIS built from `ops/postgis`. The stack job also checks that public sign-up is refused.
- Deploys need `BETTER_AUTH_SECRET` and `BETTER_AUTH_URL` in `deploy/.env` (infra/oracle/README.md).
- Build output committed by mistake in T2 (`build/`) is no longer tracked.

## 2026-11-06: design draft #1

- Added docs/design/: tokens (the Sioux quartzite palette, `#983e55`), the Rooftec logo (a 7/12 gable with the roofer's pitch triangle), five mock screens and their screenshots. Carson changes it later; nothing in it is a product rule.
- The typeface is Plus Jakarta Sans, not the dealt DM Sans, which has no tabular figures.
- The mock's eight stage names are proposals for data-model.md open item 1.
- tests/unit/design-tokens.test.ts checks text contrast at 4.5:1, controls at 3:1, and that tokens.css matches tokens.json.
- CI: the Playwright browser install is capped at 5 minutes after it hung on PR 5.

## 2026-11-06: authority, domain and the City letter

- Carson DeYoung allowed sessions to merge on green CI, run deploys and contact outside parties. Anything that costs money still needs Carson's permission, and accounts stay with Carson (CLAUDE.md updated).
- Carson's domain is therooftec.com, and the app's address is app.therooftec.com (deploy/.env.example, b1-slice, photo-contract, infra/oracle/README.md).
- T4's migration 001 may go ahead before §2 rows 3, 4, 6 and 7 are signed (Carson). Unsigned values stay unknown in code.
- PR 3's City GIS letter merged, with DeYoung Roofing as sender and Carson's signature, addressed to cityofsfgis@siouxfalls.gov. Not sent: the Gmail connector failed to authenticate.
- Session 2 (PR 4) merged into main.

## 2026-11-06: session 2 (T2 + T3)

- Merged PR 1 and PR 2 into main at Carson's direction. PR 2's deploy workflow now runs only on demand, and the README conflict was resolved into one Rooftec README.
- T2: the one-process scaffold (React Router 8 on Express 5, with pg-boss and /healthz). `npm run stack` starts it with PostgreSQL 18 + PostGIS, built on the multi-arch postgres:18.6 image. Also CI, the pre-commit secret scan, THIRD_PARTY_NOTICES.md, and deploy files adapted to the one app. PR 2's placeholder api/ and web/ were removed.
- T3: the pure pricing engine in packages/domain, with golden fixtures (the 25-square case, FX03–FX05). The fixture values are unchanged from Carson's 2026-11-06 confirmation.
- docs/spec/constants.md gained a machine-readable block with the same values (none new). Code is generated from it.

## 2026-11-06: City GIS inquiry draft (PR 3)

- Added docs/correspondence/city-gis-rights-inquiry-DRAFT.md: the one City GIS rights inquiry (G4), carrying the four permit questions (docs/spec/permits-lead-source.md), the four licence questions (§5, W10/F5) and the wireframe's two sentences. Drafted by another session; not sent.

## 2026-11-06: Carson's decisions after session 1

- Approved CLAUDE.md and docs/spec/, and session 2 (T2 + T3).
- Product-rule changes, signed off by Carson DeYoung on 2026-11-06:
  - The Menards refresh runs at 5:00 a.m. America/Chicago, replacing America/Denver (constants MAT-5, §2 row 5). The company time zone is America/Chicago (CLK-1).
  - The FTC holiday table holds every current federal holiday, Juneteenth included (CLK-5). Counsel still confirms the clock rules.
  - A typed final customer selling price is allowed, with Owner/Admin approval (PRC-11).
  - AI model usage is outside the $0 rule; Carson covers it personally (CLAUDE.md).
  - Pilot review time is a minimum of seven hours a week.
  - A new design replaces the earlier approved mock and palette. Claude drafts design draft #1 right after session 2. The two older design tests (contrast against worst-case imagery; the selected footprint staying visible) are not added back.
  - The earlier reference documents are not added; revision 19 governs.
  - PR 1 and PR 2 merge into main. PR 2's deploy workflow runs only on demand. Oracle Cloud becomes the planned pilot host (§2 row 22), and T2 replaces PR 2's sample app with the single G1 app.
- The constants page moved to version 0.2.

## 2026-11-06: session 1 (P00 + T1)

- Added plan revision 19 and the session 1 prompt in docs/plan/. Drafted CLAUDE.md, the spec packet in docs/spec/ (constants page included) and the T1 task record in docs/tasks/. Moved the revision 16 copy to docs/archive/ and recorded the P00 results in CURRENT_STATE.md. The drafts await Carson's approval.
- Fixture values in docs/spec/acceptance-pack.md ("Values confirmed by Carson") confirmed by Carson DeYoung, 2026-11-06.
