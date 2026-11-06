# Task record: design draft #1

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Design draft #1: layout, palette and logo under `docs/design/` (b1-slice.md open item 1; needed before T6) |
| Approved | Carson DeYoung, 2026-11-06: "go ahead with design draft #1", and "keep going until the finish" |
| Goal | A first design Carson can change: tokens with checked contrast, a logo, and mock screens for the B Overview and Roof History screens plus Measurements, Leads and the crew job view, at phone and desktop widths |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: max (session setting) |
| Branch | claude/admiring-volta-gtlk1p, restarted from main after PR 5 merged |

## What was built

- **Tokens:** `docs/design/tokens.css` and `tokens.json`.
  - The Sioux quartzite ladder (`#983e55`, its tints and ink) on a cool ground.
  - Plus Jakarta Sans, an 8 px unit and 48 px targets.
- **Logo:** `docs/design/logo/`, four SVGs. The mark is a 7/12 gable with the roofer's pitch triangle; the wordmark is converted to outlines.
- **Mocks:** `docs/design/mock/`, five screens rendered from one synthetic dataset that checks its own sums and clock math:
  - Project overview, with the paperwork clock and the readiness lines;
  - Roof history;
  - Measurements;
  - Leads;
  - the crew job view.
- **Screenshots:** `docs/design/screens/`, the first screen of each mock at 1440 and 390 px.
- **Test:** `tests/unit/design-tokens.test.ts`, contrast for 21 colour pairs, plus checks that tokens.css matches tokens.json and that touch targets are 48 px.
- **README:** `docs/design/README.md`, with the decisions, the coverage statement, each screen's question, the checks, the sample data and open items.
- **CI:** the Playwright browser-install step now has a 5-minute cap. It hung for 12 minutes on PR 5's first run.

## Checks

| Check | Result |
|---|---|
| Design inspector, app rules, at 1440, 768 and 390 px | 0 FAIL, 0 WARN on all five screens. The first run had 1 WARN on the overview (status icons in tinted circles) and 1 on Leads (46% of text under 13 px); both were fixed |
| Design lint, app rules | 0 FAIL, 0 WARN |
| Contrast test (Vitest) | 25 of 25 pass |
| Touch targets, measured in Chromium | 123 controls at 1440 and 390 px; 0 under 48 × 48 after the breadcrumb links were raised from 32 px |
| Page width at 390 px | No sideways scroll on any screen. The overview's warning pill overflowed by 17 px until its header was allowed to wrap |
| Data assertions in `mock/data.js` | All pass (console clean on every screen) |
| Hover-only information | None |

## Defects and findings

- **The dealt typeface has no tabular figures.** DM Sans has no `tnum` feature, so the face changed to Plus Jakarta Sans. The specimen comparison and the measurement are in the README.
- **Class-name clash.** The crew view's work-order list picked up the sidebar's `.scope` button style; it was renamed.
- **A thumbnail rule hit every SVG** in a photo tile, which blew up the Retry icon; it was narrowed to the tile's own picture.
- **Stuck CI run on PR 5.** The browser install hung before any test ran. The run was cancelled and re-run once, and passed in 34 s.

## Exit lines

| Line | Result |
|---|---|
| B1 design requirement (b1-slice.md, Design): 48 × 48 targets, 8 px spacing, text 4.5:1, controls 3:1, no hover-only information | Passed for the mock screens. The app inherits it in T6 |
| B1.1–B1.6 | Not run: they test the built app (T6–T10) |

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 12:26 UTC (first design step, while PR 5's CI re-ran) to 12:52 UTC (this record): 26 min. Reading the specs and the skill, and dealing the style sheet, came before 12:26 and were not timed |
| User wait | None |
| Provider wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
