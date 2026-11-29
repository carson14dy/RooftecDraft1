# Task record: the map toolbar's draft step (MT1–MT4 front ends in Draft 1's Maps board)

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Carson's map toolbar, built into the "Rooftec Draft 1" artifact's Maps section (Carson, 2026-11-26: "Put it into our Rooftec draft 1 artifact maps section"; 2026-11-28: "Go ahead and start working") |
| Approved | Carson DeYoung, 2026-11-28. He answered the spec's decisions 1 to 5 and said "You don't need to ask for my permission. I give you permission for everything right now", so decisions 6 to 12 take their recommended answers (decision register part F) |
| Goal | The live MapLibre map and the eight-button tool rail in the draft's Maps board, on packed real data with no sample customers on real houses, with no outside request, and nothing generated, legacy or pinned edited |
| Spec | [docs/plan/map-toolbar-spec.md](../plan/map-toolbar-spec.md) |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 34) |

## What changed

The work landed in five commits on the branch: d4b723b (GeoLibre parts), 80e3e2d (terra-draw), d1dba54 (pack script), 7bb01a0 (shared map code) and this record's commit (the draft mount).

- **`app/map/geolibre/`** (new): `edge-lengths.ts`, `selection.ts`, `heading.ts`, `keys.ts` and `paint.ts`.
  - They are copied from GeoLibre v3.10.1 (commit 28c9a8a0d0a1, MIT, "Copyright (c) 2026 Qiusheng Wu"), each with a notice header, and changed only for Rooftec's types and feet.
  - The notice is in `app/map/LICENSE-geolibre.md`, with five VENDORED entries in `scripts/licenses.mjs`.
- **Shared map code** (new):
  - `app/map/pack.ts`: the pack format and the building points.
  - `zoom-bands.ts`: Town, District and Roof views.
  - `storm-day.ts`: report words, radar bands and outlook labels.
  - `credits.ts`: the draft's plain credit lines and the credits page.
  - `credits-live.ts`: the live lines with links, for the AWS app only.
  - `rail.ts`: tools by role, panels and option words.
  - `live-map.ts`: the map engine.
  - `flight.ts`: moved out of `aerial.ts`, which re-exports it.
- **Dependencies:** terra-draw 1.40.0 and terra-draw-maplibre-gl-adapter 1.5.0, both MIT. Neither npm package ships a licence file, so `licenses/` holds the root LICENSE from tag terra-draw@1.40.0. `scripts/licenses.mjs` and `draft/notices.ts` fall back to those files.
- **`scripts/draft-pack.mjs`** (new, `npm run draft:pack`): it writes `.draft-pack/map/`, which is git-ignored and docker-ignored. The pack holds no City data. USA Structures is asked for by named fields only.
- **The draft mount** (new):
  - `draft/live-maps.ts`: a subclass of the pinned Maps logic. `prepareMaps` runs before `mountBoard`.
  - `draft/live-maps-view.ts`: the portal for the rail, the panels, the in-box card and notes, and the aerial caption.
  - `draft/pack-load.ts`: the `pack://` protocol and the storm and aerial adapters.
  - `draft/live-maps.css`.
  - `draft/map-assets.ts`: the build plugin. It copies the packs with outside addresses stripped, puts the MapLibre worker beside its chunk, and guards the build against live-source imports.
  - `draft/map-credits.html` and `map-credits.ts`: the "Full credits" page.
- **Changed:**
  - `draft/main.ts` and `vite.config.ts`.
  - `draft/check-static.mjs`: scans `.mjs` and `.json`, with the dated allow list and the host sentinels.
  - `draft/notices.ts`: PART 2 for data and fonts.
  - `draft/serve.mjs`: new file types.
  - `draft/smoke.mjs`: outside requests fail. It adds a live-map step, a credits-page step, a WebGL-off run, pin-mode credit checks, a closed-lasso check and the dated `LIVE_MAP_DROPS` list.
- **Tests:**
  - New: `map-geolibre`, `map-pack`, `zoom-bands`, `storm-day`, `map-credits`, `map-rail`, `live-map`, `live-maps-logic` and `draft-map-assets`.
  - Changed: `draft-host`.
  - All use synthetic data.
- **Not changed:** generated screens, legacy logic, `design/canvas/v1/`, constants.md, golden fixtures, reference pictures, production routes, the server and migrations.

## The pack (measured, 2026-11-28)

| File | Bytes | Contents |
|---|---|---|
| street.pack | 8,170,827 | 1,020 service-area tiles, z10–14, uncompressed MVT; 4 glyph ranges × 3 fonts; sprites |
| buildings.bin | 722,512 | 90,313 residential points. 13 of them lie just outside the service area and are kept |
| aerial.pack | 7,697,200 | 178 NAIP tiles: z14 citywide, and z15–17 near 3 W Sioux Falls. The photo index lists 22 photos on 3 dates |
| storms.json | 19,984 | 2025-07-09: 4 hail reports at 1.00 in, 1 wind report at 61 mph, the day-1 outlook |
| radar.json | 11,070 | MESH crop, 60 × 40 cells, max 34.4 mm |
| style.json, manifest.json | 43,274; 10,381 | The `pack://` street style; each file's licence and credit line |

The built draft has 191 files and 21.82 MB, within the host's 255 files and 64 MB per publish.

## Words

The words below are new, or are session choices. They are for Carson to confirm; each is also on a dated CHANGELOG line where it is a choice.

- **Given as session choices:**
  - the row tag " (sample day)";
  - "Nothing drawn is stored. It is gone when the page reloads.";
  - "No door knocks are recorded in this draft, so the heatmap is empty.";
  - the O16 line, which shows in the box.
- **Proposed by the design, not in the spec:**
  - "A sample day: real reports and radar for Jul 9, 2025, packed for this draft.";
  - "No door result is recorded for real buildings in this draft."
- **New in this step:**
  - the Filters line: "No door result or assignment is recorded for real buildings in this draft, so every building still shows.";
  - "The drawing tools could not start on this device.";
  - "Note pin" and "Close the note pin".
- **Status line wind clause (decision 9 (a)):** "{n} wind report(s), {speed}, shown as a point/points", where {speed} is "61 mph", "speed unknown", "largest 61 mph" or "largest 61 mph ({k} speed unknown)".
- **Report times:**
  - a report shows its own local date, for example "Thu Jul 10, 12:42 am";
  - preliminary reports add the pinned "early report".
- **Sources and freshness:**
  - "packed for this draft on Nov 28, 2026";
  - "unavailable at the last check (not in the pack)";
  - the aerial row: "Federal aerial survey, flown August 29, 2023 to October 2, 2023".
- **Aerial caption sizes:**
  - "(about 11 ft per pixel in this sample)", and 6 ft or 3 ft for the neighbourhood below full detail;
  - "(about 1 to 2 ft per pixel)" where photos overlap;
  - "Aerial photo flown: unknown." with no size where the sample holds no photo.
- **Outlook:**
  - labels "{risk words} (forecast, valid {Day Mon D, YYYY}, {time} to …)";
  - the box note "The storm outlook is a sample, packed for this draft: a forecast, valid …";
  - SPC's own risk words on the map ("General Thunderstorms Risk", "Marginal Risk", "Slight Risk", "5% Hail Risk", "15% Hail Risk", "10% Significant Hail Risk").
- **K8 summary:** "The map shows 90,313 residential buildings from the public index, the Jul 9 radar hail estimate in three size bands, the Jul 9 storm reports as points." It adds "the Jul 9, 2025 storm outlook (a forecast)" when that layer is on.
- **Credits page:** "Full credits" and "Back to the Maps screen".
- **Look choices (Proposed):**
  - note pins teal #0E7490;
  - a teal ring on wind reports of 58 mph and over;
  - a green outlook swatch;
  - a hatched outside-stored-area swatch;
  - the bubbles' shadow ring;
  - building dots #9AA6B3 with colours on and #7C8794 with colours off;
  - an open panel's rail button shown pressed.

## Checks

These were run in the session on Node 26.13.1, on the committed files.

| Check | Result |
|---|---|
| Typecheck (`npx tsc --noEmit -p .`) | Pass |
| Unit tests (`npx vitest run tests/unit`) | 1,131 passed, 5 skipped (79 files) |
| `npm run port:check` | 110 generated files match a fresh port of design/canvas/v1 |
| Licences | THIRD_PARTY_NOTICES.md current, 156 production packages, no copyleft |
| Secret scan (all files), constants check | Pass |
| `npm run draft:build` with draft:check | Passed: 191 files, 21.82 MB |
| `npm run draft:smoke` | Passed (full results below) |
| Database tests, end-to-end tests | Not run: no server, database or production route changed. CI runs them where its change list calls for them |
| `npm run draft` (the dev server's map middleware) | Not run |

The full `draft:smoke` results:
- 28 boards × 2 sizes, 0 page errors.
- 0 outside requests.
- Click sweep: 2,331 of 2,347 tagged clickables (99.3%).
- 788 of 788 visible design links end on the design's board.
- Live map:
  - features drawn;
  - credits exact, with only a Full credits link;
  - a report mark opens only its popover;
  - a lasso dragged closed is counted;
  - pin-mode credits are clear at 1440 and 390.
- The credits page has 8 lines and 0 problems.
- With WebGL off, the pinned failure panel shows.

**Reviews:** three independent reviewers covered rules and network, words, and the visual result, at 1440 × 900, 1280 × 800 and 390 × 844, with four roles, English and Spanish, and WebGL off. They raised 30 findings (8, 12 and 10), some of them by two reviewers.
- The fix step re-ran each finding's repro on the rebuilt draft. Every finding was fixed except the bubble count font, which was partly fixed: it needs Plex Mono glyphs in the pack.
- The four most serious findings were:
  - the pin bar covered the credit lines;
  - report dates were one day early;
  - a closed-loop lasso drag was thrown away;
  - the building card sat under the cluster at 1280.

**Exit lines:** none changes. The draft is A1b's static build; no rev 17 exit line covers it.

## Effort, time and cost

| Field | Value |
|---|---|
| Effort | Not measured |
| Wall clock, measured per workflow on 2026-11-28 and 29 | Research 50.8 min; GeoLibre self-host 43.2; rule sweep 44.1; spec correction 52.5; pack, mount design and terra-draw spike 53.6; shared map code 76.6; draft mount, reviews and fixes 168.4. The main session's own time is not measured |
| Agents and tokens, measured | 43 workflow agents; 11,403,715 workflow tokens in total (2,349,610 for the draft mount) |
| Provider wait, user wait | Not measured |
| Cost | No paid service, API or tier used; the pack used free public sources within their limits. Model usage is Carson's own (CLAUDE.md) and is not measured here |

## Open items

- **Not built:** the Storms tab's S1 (date picker), S2 (several storm days) and S4 (filter by storm), and the Proposed tornado path (O18). Decision 2 (a) allows them; with one packed day they would show little.
- **Production:** the AWS app, with live sources and `credits-live.ts`, and its build guard. MT1's NWS alerts and SPC outlook adapters. MT2's saved note pins, territories and walking order (migration 025). MT3's heatmap on real door knocks. MT5, the phone.
- **The draft's open items:**
  - The count bubbles use Noto Sans Bold, not the pinned IBM Plex Mono 600, which needs Plex glyphs packed.
  - Outlook labels give way to the bubbles, so few show at Town view.
  - A report mark can sit over a bubble's number.
  - The measure reading updates per corner, not while the pointer moves.
  - The Filters tiles change nothing on real buildings, and the panel says so.
  - The picked-building status keeps the band sentence, because real buildings have no street names.
  - The Dashboard link `Maps.dc.html#storms=2026-11-13` opens the Storms tab with no day on the map.
  - The rail and panel words have no Spanish rows yet.
- **C1 cap wording on the server:** "the first 2,000 of {n} residential buildings" is a lowercase fragment shown on its own line. A full sentence is a wording change for Carson. The draft never shows it.
- **Pack items:**
  - 13 points lie just outside the service area;
  - `style.json` is written even if `street.pack` fails;
  - the manifest's run block covers only the last run. The build copy leaves it out.
- **Checked only by mouse or by fakes:** touch jitter on lasso taps, the stray-shape guard and reversed rings. Role switching was driven by one reviewer and covered by unit tests.
- **Server observation, unchanged:** `importStorms`' MESH key is one day off.
- **Unchecked on the artifact host:**
  - the `.mjs` type for the module worker;
  - the host's CSP for module workers;
  - the types for `.pack` and `.bin`.
