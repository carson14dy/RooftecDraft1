# Task record: Rooftec's street map style

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | A custom look for the street map: Rooftec's own MapLibre style on OpenFreeMap's free map data |
| Approved | Carson DeYoung, 2026-11-08, in this session ("Both": the custom style and the USGS aerial view; the aerial view is a separate pull request) |
| Goal | A quiet street map that leaves colour to the app's pins, with clear buildings and house numbers for finding a roof; $0, no account, permissive licences only (W9) |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrvNtPPgs7psNcyfeS |
| Model and effort | Model not written here: this environment keeps model identifiers out of repository files, and the session page shows it. Effort: not measured |
| Branch | claude/stoic-hawking-1533gk, restarted from main at df24d6a (PR 21 merged) |

## Choices made in this session

Carson approved a custom style but did not pick the starting look (the plain grey Positron or the colourful Liberty). The session chose:

- **Liberty as the base.** OpenFreeMap says Liberty is "fresh and alive" while the OpenMapTiles styles, Positron among them, "are abandoned by their upstream project" (openfreemap-styles README, read 2026-11-08). Rooftec's palette replaces Liberty's colours, so the result is as quiet as Positron.
- **Liberty's 3D buildings left out.** Their heights are OpenStreetMap tags or a default guess, and a 3D height is never a measurement (docs/research/map-imagery-terrain.md). The plan keeps 3D context as a later, optional decision (Dec. 22). Buildings are drawn flat with an outline instead, which reads better from above.
- **A warm-neutral palette** that suits today's cool-grey screens with the quartzite accent and the cream direction of Carson's templates (CURRENT_STATE, Next 1). Colour stays on the pins (design draft #1: colour on data and status). Highways are a pale amber, a nod to the logo's gable.

Carson can change any of these. A colour is one line in `PALETTE`.

## What changed

- **`app/map/openfreemap-liberty.json`:** OpenFreeMap's Liberty style, fetched unchanged on 2026-11-08 (SHA-256 `408245464e76791801a64393c403433d09e8110eb9516040f8dc2b62584eee2a`).
- **`app/map/LICENSE-openfreemap-liberty.md`:** its licence texts as published. Style code BSD-3-Clause, design CC BY 4.0 (credit "© OpenMapTiles", which MapLibre already shows), OpenFreeMap's changes MIT, Maki icons CC0. All are permissive.
- **`app/map/rooftec-style.ts`:** Rooftec's changes, applied in code to a copy of Liberty, so they read in one place and the pinned file stays as published:
  - the palette (`PALETTE`) and its rules by layer id (`RULES`);
  - flat buildings from zoom 13 with an outline from zoom 15;
  - house numbers from zoom 17, reading only the `housenumber` field;
  - no 3D buildings.
- **`app/map/README.md`:** what each file is, how to change the look, and how to move to a newer Liberty.
- **`app/components/MapView.tsx`:** loads the style with MapLibre, in the browser only, instead of OpenFreeMap's Positron URL. Tiles, sprites and fonts still come from OpenFreeMap.
- **`scripts/licenses.mjs` and `THIRD_PARTY_NOTICES.md`:** a "Vendored files" section for files copied into the repository rather than installed from npm. The same copyleft check applies, and a missing licence text fails it. The style is its first entry.
- **`tests/unit/map-style.test.ts`** (8 tests):
  - the style is valid for MapLibre;
  - the pinned copy is byte for byte as fetched, and building the style does not change it;
  - every rule still finds a Liberty layer;
  - only OpenFreeMap hosts are used;
  - no 3D layer;
  - flat buildings and outlines;
  - house numbers reading one field;
  - the palette applied.
- **`tests/e2e/t6-property.spec.ts`:** the blank-style stub is gone, since the style is now built into the app. Map tiles, sprites and fonts are still blocked in tests.

## Checks

Defects: none found by these checks. (Line added 2026-11-08 for the G7 record fields.)

Local runs used PostgreSQL 16.15 with PostGIS 3.4.2, Node 24 and Playwright 1.63.0 against the production build. CI runs the same tests on PostgreSQL 18 from `ops/postgis`.

| Check | Result |
|---|---|
| `tests/unit/map-style.test.ts` | 8 of 8 pass |
| `npm test` (includes the client-bundle scan for rates and prices, which builds the app) | 74 files pass, 1 skipped; 1,063 tests pass, 1 todo |
| `npm run typecheck` | Pass |
| `npm run test:e2e`, whole suite | 60 of 60 pass, 1.4 min. The map tests ("the map fills its panel", desktop and phone) start MapLibre with the new style |
| The real app on the synthetic demo data, production build, software WebGL, live OpenFreeMap tiles | Drawn at the city view, a neighbourhood and roof level, with no console errors. House numbers show where OpenStreetMap has them, which in Sioux Falls is sparse (screenshots sent to Carson in the session; not committed) |
| Secret scan (485 tracked files), licence check (147 production packages, 1 vendored file, no copyleft), constants check (rules pack 0.1) | Pass |
| CI on PR 22 (head 74262a5, run 42481004153) | All five jobs green: Checks on Node 26 and 24, End-to-end (Playwright), Integration (PostgreSQL 18 + PostGIS) and the one-command stack, 12:35 to 12:43 UTC. No review threads. Merged as 51d2c2e. This line was added with the aerial view (PR 23), to save a CI run |

Exit lines: none changes meaning. B1.1 (the correct property survives navigation and reload) still passes in `t6-property.spec.ts`. B2.4 (attribution behaviour) is untouched: OpenFreeMap's attribution still shows in the map's corner.

## Open items for Carson

1. The look itself: the palette, Liberty as the base, and no 3D buildings. Each is a small change in `app/map/rooftec-style.ts`.
2. The map still depends on OpenFreeMap's public servers, which run with no SLA. A fallback, or self-hosting the tiles, is not built; it is one of the research's open questions (docs/research/map-imagery-terrain.md, question 5).

## Time and cost

| Field | Value |
|---|---|
| Wall clock | 12:25 UTC (branch restarted from main) to 12:34 UTC for the style, the tests, the checks and the screenshots; records after |
| Provider wait | Not measured |
| User wait | Not measured |
| Cost | Not measured; Carson to fill in from usage |
