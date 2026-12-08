# Task record: real storm days, the date picker, several days and the storm filter (S1, S2, S4) in Draft 1

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | Pack more real Sioux Falls storm days into the "Rooftec Draft 1" artifact, and build the Storms tab's date picker (S1), several storm days on the map (S2) and the storm filter (S4) |
| Approved | Carson DeYoung, 2026-11-29: "Go ahead with your whole plan. I give you all permissions to push and commit for improvements and updates." The place is his 2026-11-28 answer to decisions 2 and 3 ("Yes to both (Recommended)": S1, S2 and S4 sit in the pinned Storms tab under the dated allowed-differences line). One day by default with several as an opt-in is decision 8 (a). The new words and behaviour stay Proposed until Carson says yes |
| Goal | Several real storm days in the draft, each under its own date. A calendar that puts a stored day on the map. Several days at once, each mark and radar area naming its day, with no unknown day folded into a maximum. A filter that draws only the buildings near the chosen days' reports |
| Spec | [map-toolbar-spec.md](../plan/map-toolbar-spec.md) §5.4, rows S1, S2 and S4 |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 34) |

## The storm days

Eight real days, newest first. Each comes from the SPC preliminary daily reports, the archived 1300 UTC day-1 outlook and the MRMS MESH 24-hour maximum valid at 12:00 UTC the next day. The pack is built into the git-ignored `.draft-pack/map`; none of it is committed.

| Day | In the service area |
|---|---|
| Tue Sep 16, 2025 | 1 hail (largest 1.00 in), radar |
| Tue Aug 5, 2025 | 2 hail (largest 1.75 in), radar |
| Mon Jul 28, 2025 | 6 wind, radar |
| Wed Jul 23, 2025 | 2 wind, radar |
| Wed Jul 9, 2025 | 4 hail (largest 1.00 in), 1 wind, radar. The default day, still `storms.json` and `radar.json` |
| Mon Apr 28, 2025 | radar only: no storm report stored |
| Mon Jul 29, 2024 | 2 wind, radar |
| Mon May 6, 2024 | 4 wind, radar |

- **The files:** each other day is `storms-YYYY-MM-DD.json` and `radar-YYYY-MM-DD.json`, one pack step per file, and the manifest lists them in `stormDays`.
- **Checked against the sources:** every MRMS file's S3 MD5 ETag and size match, and every window runs 12:00 to 12:00 UTC. All eight grids share one geometry (60 × 40 at 0.01°). The only sentinel in them is −1.
- **Size:** the build grows from 192 files and 28.46 MB to 206 files and 28.69 MB, inside the host's 255 files and 64 MB.

## What was built

- **S1, the calendar.** "Pick a date…" and the switch "Storm days on the map (pick several)" sit right after the tiles, at the top of the day list.
  - Only stored days are buttons, marked by shape. The arrows step between months that hold a stored day.
  - A day the tiles hide is dashed, and a pick does not put it on the map.
  - On the desktop it opens under the button and moves up by its own height, so it always shows whole.
  - On a phone and a sideways phone it is a bottom sheet.
- **S2, several days.**
  - With the switch off, a pick replaces the day; with it on, a pick adds or removes one.
  - Each report mark carries a short date tag and names its day in its label, title and popover.
  - Radar areas show the highest estimate above zero and are labelled with their day. A thin edge separates areas of different days.
  - −1 and 0 add no estimate. −3, any other non-estimate or a missing grid makes that day unknown, named "No radar estimate for {day}." and cross-hatched where it is unknown at a cell. No maximum drops an unknown day.
  - The building card lists each chosen day's band.
  - The address reads `#storms=<d1>,<d2>`, and back and forward restore each entry's days.
- **S4, the storm filter.** "Only near the chosen storm days" at 0.5, 1 (the default) or 3 km.
  - It draws only the buildings near the chosen days' reports, and filters the count, the arrow keys and the lasso count.
  - It leaves alone a drawn territory's count, the report marks, the radar and the saved list.
- **The radar-only day** (Apr 28, 2025) lists while Hail is on, under Any size only. It reads "no storm report stored · radar estimate stored", and its box line says it is not the same as no storms or no hail.
- **The pinned Nov 13 links** (Dashboard, bell notices, Settings, the lead) open the default packed day with "Fri Nov 13, 2026 is not packed in this draft, so the sample day Wed Jul 9, 2025 is on the map instead."
- **The Period tile** does not filter the packed sample days. The sample clock stays Nov 14, 2026, and every packed day is more than 12 months before it. A note under the Period tiles says so.
- **storm-day.ts:** the comments now say 6 am CST, 7 am CDT for 12:00 UTC; the code was already right.

## Files

- **Changed:**
  - `scripts/draft-pack.mjs`;
  - in `draft/`: `pack-load.ts`, `pack-check.mjs`, `live-maps.ts`, `live-maps-view.ts`, `live-maps.css` and `smoke.mjs`;
  - in `app/map/`: `storm-day.ts`, `pack.ts` and `live-map.ts`;
  - the tests `live-map` and `live-maps-logic`.
- **New:** `draft/storm-tools.ts`, `draft/storm-tools-view.ts`, `tests/unit/storm-days.test.ts` and `tests/unit/storm-tools.test.ts`. The tests use synthetic values only.
- **Not changed:**
  - generated screens, legacy logic and `design/canvas/v1/`;
  - constants.md and golden fixtures;
  - production routes, the server and migrations;
  - no dependency was added.

## Reviews and fixes

One workflow ran nine agents in order:

1. two scouts, one on the data and one on the screens;
2. the data build, then the screen build;
3. a code review and a UX review;
4. a fix round;
5. an adversarial check;
6. a third pass on what that check found.

| Round | Found | Result |
|---|---|---|
| Code review | 8: a malformed address crashed the page; a link followed in the open page read the rewritten address; a day with no report and no readable radar was offered as radar-only; grids that do not line up blanked the radar; the address stopped naming the days after a link with no storms part; an unpacked day in a mixed link was dropped silently; a smoke step did not reload; some test values were copied from real data | All fixed. draft:check now refuses a day whose grid does not line up |
| UX review | 16, among them: "Pick a date…" sat below the whole list, off screen; Enter in the calendar took the day off; radar areas had no edge; −3 cells looked like the outside hatch; the phone card hid its caution; the sideways phone got the desktop popup | 13 fixed, 2 partly fixed (the lead's day with several days on; tags on count bubbles), 1 not changed: "0 hail reports shown as points" on a wind-only day is the pinned S0c form |
| Adversarial check | 6: the desktop calendar ran off the window; the map summary named an unknown day in the radar maximum; the not-packed line came back after the day went off and on; a link to a packed day whose file failed said "not packed"; the switch in the calendar spoke behind the dialog; smoke steps could pass without checking | All fixed, each reproduced in a browser first (22 problems before, 0 after). Each new test fails on the old code |

## Checks (on the final tree, run by me before the commit)

| Check | Result |
|---|---|
| `npx tsc --noEmit -p .` | no output, exit 0 |
| `npx vitest run tests/unit` | 82 files; 1,277 passed, 5 skipped |
| `npm run port:check` | 110 generated files match a fresh port |
| `npm run licenses:check` | current, 156 production packages, no copyleft |
| `npm run secrets:check` | 973 files, no credentials |
| `npm run constants:check` | matches constants.md |
| `npm run draft:build` | 29 pages; draft:check passed, 206 files, 28.69 MB |
| `node draft/smoke.mjs --no-links Maps` | passed in 269 s: 81/81 clickables, 0 page errors, 0 outside requests; the phone line with credits clear in 11 states; the storm tools line: calendar, links followed in the page, several days (6 marks labelled), the filter (1,074 dots in view, then 190 / 919 / 1,074), a day with no radar grid (Tue Aug 5, 2025), the desktop calendar whole (Aug 2025, six weeks, with a message), and the 844, 390 and 360 px calendars |
| `npm run draft:smoke` (full, by the third pass on the same files) | passed: 28 boards × 2 sizes, 0 page errors, click sweep 2,332 of 2,348 (99.3%), 788/788 design links, 0 outside requests. The storm tools line: calendar, links followed in the page, several days (6 marks labelled), the filter (1,074 dots in view, then 190 / 919 / 1,074 at 0.5 / 1 / 3 km), a day with no radar grid, the desktop calendar whole, and the 844, 390 and 360 px calendars |
| Desktop 1440 × 900 | the third pass: the Select and Measure area screenshots are pixel-identical to the pre-MT5 build (0 pixels differ). My own rerun on the committed build: 0 pixels differ in both |
| MT5 phone verify (the same driver as MT5) | the third pass: 125 results, 0 failures, 0 outside requests. My own rerun: 0 failures, 0 outside requests, 0 errors |
| My own screens (several days, the filter, the radar-only day, the Nov 13 link, the 390 px calendar) | 0 page errors, 0 outside requests |

## Exit lines

- S1, S2, S4: built in the draft. Not passed until Carson says yes to the Proposed words and behaviour.
- R4 (credits): the phone credits check passes in the 11 states the smoke checks.
- Invariant 6 (unknown is not zero): an unknown radar day is named and hatched, never folded into a maximum. A value that is not a number counts as "other", not as zero.

## Effort

| Field | Value |
|---|---|
| Wall clock | The workflow took 6 h 15 min (22,542,542 ms), with 9 agents and 949 tool calls. My own checks and screens are not timed separately |
| Provider wait | not measured |
| User wait | not measured |
| Cost | not measured; Carson covers his own model usage. Nothing was bought. The pack's own run sent 49 requests, all to the SPC host. The scouts' source checks also read the public SPC and NOAA archives |

## Open

- **Needs Carson decision:** "0 hail reports shown as points" on a wind-only day. It is the pinned S0c form, so it is unchanged.
- **Needs Carson decision:** "Take it off the map" says "it" when several days are on. A plural would change pinned words.
- Carson's yes to the Proposed words and behaviour (listed in CHANGELOG.md), and Spanish rows for them. The new elements carry `lang="en"`, as the rail does.
- At the town view the 1 km areas of S4 are about 24 px across and their count bubbles sit under the report marks, so the map looks almost empty; the count line gives the number. Zooming in shows them. A "zoom in" hint is a possible follow-up.
- Radar area day labels drop where MapLibre finds no room; the building card always names every day.
- A mark's day tag can sit on a count bubble.
- On a sideways phone (844 × 390), "Pick a date…" is 33 px below the window with the Storms tab at its top.
- The generated board's own focus after "Take it off the map" is unchanged; only the draft fixes it. The production app should focus a control.
- The calendar is a modal dialog but does not make the page behind it inert, and it is refitted on each draw, not on a window resize.
- The domain's `meshCell` reads an unknown sentinel as `no_mesh`, while the draft reads it as unknown. No real grid holds such a value.
- The server's MESH import key is one day off (`server/app.ts`, `import.ts`). The draft pack uses the right file. It is fixed in the server step.
- The SPC daily files are preliminary: they list hail of 1 in and over only, and some wind speeds read UNK.
- The fetch dates differ by day (Nov 28 for the default day, Nov 29 for the others). The Sources block names both.
