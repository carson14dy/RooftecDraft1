# Task record: the map toolbar on the phone (MT5) in Draft 1's Maps board

This is the G7 record. It gives measured values only; anything not measured says so.

| Field | Value |
|---|---|
| Task | MT5, the map toolbar on the phone, in the "Rooftec Draft 1" artifact's Maps board |
| Approved | Carson DeYoung, 2026-11-29: "Go ahead, start with the phone layout", then "Go ahead with your whole plan. I give you all permissions to push and commit for improvements and updates." The P10 layout and the new words stay Proposed until Carson says yes |
| Goal | The map toolbar works on a phone inside the pinned 320 px map box (P2) and in full screen: every tool by taps only, the credit lines always clear (R4), 44 px targets on a finger (P3), the lasso tap-the-corners only on a finger (P10), and the desktop above 600 px unchanged |
| Spec | [map-toolbar-spec.md](../plan/map-toolbar-spec.md) §10, rows P10 and P12 |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Branch | claude/festive-volta-tbryc3 (draft PR 34) |

## How the layout was chosen

Three layouts were built as overrides on the draft and measured at 360, 390 and 430 px with touch contexts:

| Variant | Score | Why |
|---|---|---|
| A, toolbar and half sheet | 3 | An open sheet left about 6% of the map in view, and its collapsed summary hid the measure caveat (M3, decided 2026-11-28) |
| B, toolbar and action strip | 6 | Fewest taps, but the 46 px strip fits only by hiding the caveat and the hint |
| **C, one Tools button** | **7.5** | Most map left in view at 390 (48.6% idle; 19.9% measuring an area in the box; 62.6% in full screen), the caveat and hint shown, 0 overlaps, every target 44 px or more on a finger. One new word |

## What was built (C, with the review's fixes)

- **The Tools button:** 48 × 48 at the bottom left of the map box, above the credit lines. It opens a four-column grid of the role's tools and panels, named with their existing words. Crew has no Tools button.
- **The chip:** the active tool's options above the credit lines.
  - Its head (name, reading, count) and its button row stay in view.
  - Only the hint, caveat and notes between them scroll.
- **One sheet at a time:** Filters, Heatmap and the building card stand above the chip, and the chip keeps its state. Esc closes the panel first.
- **Full screen (Proposed):**
  - On the phone, choosing a drawing tool, Filters, Heatmap or a card enters the pinned full screen.
  - It is left when the last of them closes.
  - Leaving it by hand keeps the tool in the 320 px box.
- **Sideways phones:** a coarse pointer in a window 500 px tall or less gets the phone layout.
- **Tablets:** a taller coarse tablet keeps the desktop rail, which scrolls inside a short box.
- **The touch lasso:** on a finger it takes tapped corners. A one-finger drag pans, and double-tap zoom is off while the lasso is the tool.
- **Undo corner on a finished shape** reopens it, and the next tap adds a corner. Before, every corner was lost; this was a defect at 1440 too.
- **Note pins on a finger:** drawn at radius 10, and they open within 30 px.
- **Credits on the phone:**
  - The lines are back to 11 px.
  - Full credits never wraps.
  - On a finger it answers within a 44 px-tall area.
- **Focus and keys:**
  - The focus moves on after Finish, Undo corner, Save pin, Cancel and Esc.
  - Arrow keys, Home and End move along the toolbar.
- **Ghost taps:** the phone's guard counts only a tap on the map, not a pan.
- **K11 report marks:** a mark under the controls takes the nearest exit clear of every padded keep-clear rectangle, at every width. Before, two touching controls could bounce it under one of them.

## Files

- **Changed:**
  - in `draft/`: `live-maps.ts`, `live-maps-view.ts`, `live-maps.css` and `smoke.mjs`;
  - in `app/map/`: `live-map.ts`, `rail.ts` and `tools.ts`;
  - tests in `tests/unit`: `live-map`, `live-maps-logic`, `map-rail` and `map-tools`.
- **Not changed:**
  - generated screens, legacy logic and `design/canvas/v1/`;
  - constants.md and golden fixtures;
  - production routes, the server and migrations.

## Checks (commit 6f66c67)

| Check | Result |
|---|---|
| `npx tsc --noEmit -p .` | no output, exit 0 |
| `npx vitest run tests/unit` | 80 files; 1,202 passed, 5 skipped |
| `npm run port:check` | 110 generated files match a fresh port |
| `npm run licenses:check` | current, 156 production packages, no copyleft |
| `npm run secrets:check` | 972 files, no credentials |
| `npm run constants:check` | matches constants.md |
| `npm run draft:build` | 29 pages; draft:check passed, 192 files, 28.45 MB |
| `npm run draft:smoke` (full) | passed: 28 boards × 2 sizes, 0 page errors, 788/788 design links, 0 outside requests. The live-map line adds: phone toolbar inside the box at 44 px and up, full screen for a tool, Area 11.90 acres, credits clear with the chip open, in pin mode and turned sideways |
| Desktop 1440 × 900 | the Select and Measure area screenshots are pixel-identical to the pre-MT5 build |
| Phone verify (a session driver at 360, 390, 430 and sideways 844 × 390, 780 × 360, 932 × 430, 700 × 400, as Owner, Sales and the General contractor) | 0 failures, 0 outside requests |

The full smoke ran on the build before the last CSS change: the chip head's 6 px gap, a selector fix, phone only. The phone verify, the unit tests and draft:check ran after it.

## Defects found and fixed

- **The phone UX review found 11, all fixed:**
  - landscape phones still used the desktop rail;
  - the chip was squeezed to 47 px;
  - the map strip was too thin while drawing;
  - the notes squeezed the grid;
  - Filters showed as a 44 px sliver over a chip;
  - Undo after Finish lost the shape;
  - note pins were too small for a finger;
  - the ghost guard ate a real tap;
  - focus fell to the page;
  - the hints said "press Enter" on a phone;
  - the credits were 10 px.
- **Found by me on the screenshots:** the chip head ran the name into the reading ("Measure areaArea"). A desktop rule outranked the phone's gap. Fixed in 6f66c67.
- **The code review's findings** reached the first fix round only in part (its prompt was cut). They are handled in the second round below.

## Exit lines

- P10 (phone toolbar): built in the draft. Not passed until Carson says yes to the Proposed layout and a real device test is done.
- R4 (credits): passed in every phone state the smoke and the verify check.
- P3 (44 px on a finger): passed for the toolbar, grid, chip buttons and note pins. Full credits answers within a 44 px-tall area.

## Effort

| Field | Value |
|---|---|
| Wall clock | The first workflow (explore three layouts, judge, build, smoke, two reviews, fix) took 4 h 3 min (14,562,710 ms), with 9 agents and 723 tool calls |
| Provider wait | not measured |
| User wait | not measured |
| Cost | not measured; Carson covers his own model usage, and nothing else was spent |

## Open

- Carson's yes to the P10 layout, the full-screen rule and the P12 words.
- A real-device test of the touch lasso, double-tap finish and ghost taps (only headless Chromium's touch emulation was used).
- A coarse window taller than 500 px but short (1024 × 600) keeps the tablet rail, which scrolls. A `max-height: 640px` phone rule is the alternative if Carson prefers.
- After full screen is left by hand with a tool open, the 320 px box has only 6 to 24 px of free map.
