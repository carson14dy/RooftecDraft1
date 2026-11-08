# Task record: the map fills its panel

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | The map on "Map and properties" was 0 px tall, so the map area showed nothing, on desktop and phone screens alike |
| Approved | Carson DeYoung, 2026-11-08, in this session ("Fix the map") |
| Goal | The map, and the canvas MapLibre draws on, fill the map panel at desktop and phone widths, with a browser test that fails without the fix |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, restarted from main at f0254c9 (PR 20 merged) |

## The problem

`app/styles/app.css` placed the map with `.map { position: absolute; inset: 0; }` inside `.map-wrap`. MapLibre's own stylesheet (`maplibre-gl.css`, imported by `app/components/MapView.tsx`) loads after app.css and sets `.maplibregl-map { position: relative }`. MapLibre adds that class to the same element when it starts. Both rules have one class, so the later one won: the map element became `position: relative` with no height of its own, and measured 0 px tall. It happened in development and in the production build, at desktop and phone widths, ever since the map screen was built in T6 (commit 3d2fa8b). No deploy has run, so no one used the broken screen.

No test caught it. The T6 tests use the map's list and pins, not its size. Their browser also has no WebGL by default, and when WebGL is missing, MapLibre takes its class back off, so the bug cannot show there. T6's record put blank screenshots down to tiles not loading; the size was the real cause.

## What changed

- **`app/styles/app.css`:** the rule is now `.map-wrap > .map { position: absolute; inset: 0; }`. Two classes outrank MapLibre's one, whatever order the stylesheets load in. A comment says why.
- **`tests/e2e/t6-property.spec.ts`:** "the map fills its panel", on a desktop screen (1280 × 800) and a phone screen (390 × 844):
  - each test launches its own Chromium with software WebGL (`--use-angle=swiftshader --enable-unsafe-swiftshader`), so MapLibre starts as it does on a phone;
  - it checks that MapLibre started (its class is on, and "The map could not start" is absent), that the panel is at least 320 px tall, and that the map element and MapLibre's canvas take the panel's full height and width;
  - each browser signs in from its own client address, as the other browser tests do, so the sign-in rate limit never couples these sign-ins to the file's other tests.
- **Not changed:** product behaviour beyond the map's size, golden fixtures, constants, dependencies, CI, the licence list.

## Checks

Defects: none found by these checks. (Line added 2026-11-08 for the G7 record fields.)

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2 and Node 24 (the project's fallback). Playwright 1.63.0 ran the production build, as CI does. CI runs the same tests on PostgreSQL 18 from `ops/postgis`.

| Check | Result |
|---|---|
| The new tests before the fix | Both fail: the map measured 0 px tall against a panel of 800 px (desktop) and 379.8 px (phone) |
| `t6-property.spec.ts` with the fix | 5 of 5 pass (the three T6 tests and the two new ones), 13.1 s |
| The real app on the synthetic demo data, production build, software WebGL | The map is 820 px tall on a 1280 × 820 desktop and 379.8 px on a 390 × 844 phone, with tiles, pins and controls drawn (screenshots sent to Carson in the session; not committed) |
| `npm run typecheck` | Pass |
| `npm test` | 73 files pass, 1 skipped; 1,055 tests pass, 1 todo |
| Secret scan (484 tracked files), licence check (147 production packages, no copyleft), constants check (rules pack 0.1) | Pass |
| CI on PR 21, first run (head 8b262cb, run 42478337810) | All five jobs green: Checks on Node 26 and 24, End-to-end (Playwright), Integration (PostgreSQL 18 + PostGIS) and the one-command stack. The end-to-end job ran 60 tests, all passed, the two new map tests among them (1.2 s and 1.1 s), from 12:03:32 to 12:05:47 UTC. No review threads |

Exit lines: none changes meaning. B1.1 (the correct property survives navigation and reload) still passes in the same file. The design requirements in T6's record (48 px targets, spacing, contrast) are untouched; the map simply has its intended size.

## Open items

None for Carson's decision.

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 11:55 UTC (branch restarted from main) to 12:00 UTC for the fix, the local checks and the screenshots; records and the push by 12:02 UTC; CI 12:02 to 12:09 UTC; this CI line written at 12:10 UTC |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
