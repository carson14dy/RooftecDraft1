# Task record: the map fills the Maps page right of the navigation (Draft 1)

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | The live map as the whole background of the Maps page right of the navigation column, with the Maps buttons rearranged over it, in the "Rooftec Draft 1" artifact |
| Approved | Carson DeYoung, 2026-11-29. With a screenshot and a hand-drawn line: "I want the map to take up all of the background to roughly the right of the line… And then I want you to rearrange the maps tabs specific buttons." Then "make sure we are still using apple icons", which he settled on 2026-11-30 as the design's existing icons, not SF Symbols. All of it is in the decision register, part G |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 34) |

## How the layout was chosen

Three layouts were injected into the built draft and measured at 1440 × 900, 1280 × 720, 1024 × 768 and 390 × 844 touch, then judged.

| Layout | Score | In short |
|---|---|---|
| **A, floating list panel (Google Maps style)** | **8.5** | The list as a floating panel that folds to a pill, the rail beside it, Layers top right, Street/Aerial bottom left, Locate me over zoom bottom right, and a folding key card. Map visible: 43% → 64% at 1440, 34% → 60% at 1280, 23% → 54% at 1024 (88/83/78% with the list folded) |
| B, header bar | 7.2 | A frosted bar over the map; it hid 8–10% of the window |
| C, docked panel | 7.1 | One control stack on the right |

A won. It took B's idea of opening the list by default only at 1200 px and wider, and C's idea of putting the date on its own line.

## What was built (layout A)

- **Scope:** the filled page applies only on the Maps board, in windows at least 900 px wide and 560 px tall (`html.pg-fill`). Every other board, the phone layout (MT5) and narrower or shorter windows stay as before.
- **The map** runs from the navigation column's edge to the window's right edge, top to bottom, under the header. The search and the company/team/help/bell/avatar group become floating bars, and the app rail floats on the right.
- **The list** is a floating panel under a title band holding "Maps", the date, New lead and a handle ("Hide the list" / "Show the list"). Folded, it becomes a pill with Maps, Properties | Storms, New lead and the handle. It is open by default at 1200 px and wider, and the viewer's choice is remembered in this browser only. A property drawer stands in the list's place.
- **The buttons:**
  - the tool rail beside the list;
  - Layers at the top right;
  - Street | Aerial photo as a tile at the bottom left;
  - Locate me above the zoom buttons at the bottom right;
  - Full screen hidden on the filled page (folding the list gives nearly as much map) and kept on the phone.
- **The key card** sits at the bottom right, folded by default. It always shows the status line, and opening it adds the Map key, the storm key, the summary and the credits link. It is never narrower than 240 px; where the bottom row cannot give it that, it stacks above Locate me.
- **K11 and credits:** every floating panel is cover for report marks and pins, and the small controls move them out. On the filled page a mark or pin shows only whole. The credit lines run across the foot, right of the list, and stay clear in every case measured.
- **Icons:** no new icon family. The handle reuses the kit's chevron, and Map key uses the kit's own chevron.
- **The view:**
  - The map's padding keeps its centre in the open part.
  - The status line's counts follow the open part of the map.
  - "Show on the map" fits into the open part.

## Files

- **New:** `app/map/fill-layout.ts` and `tests/unit/map-fill-layout.test.ts`.
- **Changed:**
  - in `draft/`: `live-maps.ts`, `live-maps-view.ts`, `live-maps.css` and `smoke.mjs`;
  - in `app/map/`: `live-map.ts`;
  - `tests/unit/live-maps-logic.test.ts` and other unit tests.
- **Not changed:** generated, legacy and canvas files; constants.md and golden fixtures; the server and migrations; no dependency added.

## Reviews and fixes

| Round | Found | Result |
|---|---|---|
| Code review | 8 | Fixed |
| UX review | 14 | Fixed, except where listed under Open (the 601–899 px range, auto-fitting a storm day, the phone at rest) |
| Adversarial check | 5 | A1 to A4 fixed with tests that failed on the old code: the key card climbing off a short window, the property drawer piling up the right side, focus lost when the list folds itself, and smoke steps that passed without checking. A5 did not reproduce in 83 measured states |

## Checks

| Check | Result |
|---|---|
| The workflow's final ordered run | tsc 0 errors; vitest 104 files, 1,842 passed, 5 skipped; port:check 110 files match; licences current (182 packages, no copyleft); secrets 1,252 files clean; constants match; draft:check passed (207 files, 28.80 MB); full draft:smoke passed (28 boards × 2 sizes, 0 page errors, 788/788 design links, 0 outside requests, click sweep 2,366 of 2,382); MT5 verify 0 failures |
| My run on the final tree | tsc exit 0; vitest 104 files, 1,842 passed, 5 skipped; port:check, licences, secrets and constants pass; draft:check passed (207 files, 28.80 MB); Maps smoke passed in 538 s, 0 page errors, 0 outside requests |

## Effort

| Field | Value |
|---|---|
| Wall clock | The workflow took 6 h 58 min (25,105,693 ms), with 10 agents and 750 tool calls |
| Provider wait | not measured |
| User wait | not measured |
| Cost | not measured; Carson covers his own model usage, and nothing was bought |

## Open

- **For Carson:** windows 601 to 899 px wide (a portrait tablet) keep the old page, because the shell's header wraps there. Filling them needs the header reflowed.
- Putting a storm day on the map does not yet fit its reports into the open part of the map.
- A property opened from a pin while the list is folded: the drawer can cover that pin.
- The aerial caption runs to 6 or 7 lines between about 1050 and 1300 px.
- The storm key has no fold of its own inside the key card.
- The focus order puts Map key after the pins and Full credits.
- The cluster's button groups are reordered in the page, which needs checking again if the pinned tools list changes.
- The new words "Hide the list", "Show the list", "Map key" and "Map lists" are Proposed and have no Spanish rows.
- The phone (MT5) is unchanged: the map is a small box at rest, and Full credits is under 44 px there.
