# Task record: Carson's logo in the app

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Replace design draft #1's mark in the app with Carson's logo |
| Approved | Carson DeYoung, 2026-11-06: "These are my logos", sending two images; standing instruction to keep going to the finish |
| Goal | Carson's logo everywhere the app showed draft #1's mark: sign-in, set-password, home, sidebar, phone top bar, crew bar, favicons and home-screen icons. Layout stays usable at phone width |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wp3c7ywkEoXoJivsPx |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/admiring-volta-gtlk1p, restarted from main after PR 12 merged |

## What was built

- **Originals:** `docs/design/logo/carson/`, the full logo (with mountains) and the house-only logo. Pixels are as Carson sent them; the metadata was removed (an EXIF block with no location in it).
- **Generator:** `scripts/brand-assets.py`, run by hand (Python 3 with Pillow and numpy; not part of the app or its licence list). It writes `public/brand/`:
  - `rooftec-logo-full.png` (640 × 330) and `rooftec-logo.png` (480 × 196), cut from the paper so they sit on any ground:
    - the colour is taken out only where it darkens the paper, so paper texture does not survive as a haze;
    - faint edge pixels are set to the logo's charcoal or amber, so the edges show no colour fringe;
    - the "07" in the corner of the originals is left out;
  - a `-dark` version of each, with light ink, for a dark theme later;
  - `icon-192.png`, `icon-512.png`, `apple-touch-icon-180.png`, `favicon-32.png` and `favicon-64.png`. These show the house mark (roof, chimney, amber gable) on the logo's cream, with the swash and the wordmark masked out.
- **Placement:**

  | Where | File | Size on screen |
  |---|---|---|
  | Sign-in, set-password, home | full logo | 120 px tall (233 px wide) |
  | Sidebar | house logo | 44 px tall |
  | Phone top bar | house logo | 32 px tall |
  | Crew bar | house logo | 36 px tall |
  | Browser tab | favicon-32/64 PNG | — |
  | Home screen (manifest, Apple touch) | icons on cream, manifest background `#fdead2` | — |

- **Crew bar on phones:** below 600 px it wraps, putting the online pill on a second row. The logo is 88 px wide where draft #1's icon was 32 px. Without the wrap, the bar measured 498 px wide at 390 px for the Owner, so Office and Sign out sat off screen.
- **Removed from `public/brand/`:** draft #1's four SVGs. They stay in `docs/design/logo/` for the record.

## Checks

| Check | Result |
|---|---|
| Typecheck | Pass |
| Unit and golden tests (Vitest) | 134 of 134 pass, 13 files |
| Playwright on a fresh database (PostgreSQL 16 + PostGIS locally) | 9 of 9 pass, including the crew page in T8's offline-photo tests |
| Secret scan, licence check, constants check | Pass |
| Logo files load (Chromium, production build) | Every `/brand/` file and both favicon links answer 200 with `image/png`; the manifest answers 200 |
| Rendered logo sizes | Sidebar 108 × 44, phone top bar 78 × 32, crew bar 88 × 36, sign-in 233 × 120, each from its 480 × 196 or 640 × 330 file |
| Crew bar width | No sideways scroll at 320, 360, 390, 601 and 1440 px (document width equals the viewport). Before the wrap it was 498 px at every phone width |
| Touch targets on the crew page | 0 controls under 44 px at 1440 and 390 px |
| Screenshots looked at | Sign-in, map and crew at 1440 and 390 px; the crew bar at 320 and 390 px |
| Golden fixtures | Unchanged |

Exit lines: none touched. This is a design change outside the plan's task list.

## Defects found and fixed

- First cut: paper noise in the red channel survived the colour-to-alpha step. The crops came out 16:9 and 600 KB. **Fix:** alpha only where a pixel is darker than the paper.
- The swash under the house stayed in the first icon. **Fix:** masks for the swash and the R's wall stroke, then a speck filter.
- The crew bar overflowed at phone width once the wider logo was in (above).

## Open for Carson

- **Palette.** The app's quartzite accent (`#983e55`, also the manifest's theme colour) was chosen before the logo. Does it move to the logo's charcoal and amber on cream? The app keeps the quartzite until he says.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | From Carson's message at 17:30 UTC to the checks passing at 17:58 UTC: 28 minutes, including the context summary partway |
| Provider wait, user wait | Not measured |
| Cost | $0 in services. Model usage is Carson's own and not measured here |
