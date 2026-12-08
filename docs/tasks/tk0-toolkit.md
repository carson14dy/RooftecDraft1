# Task record: TK0, the toolkit registry and graph

This is the G7 record. Only measured values appear; anything not measured says so.

| Field | Value |
|---|---|
| Task | Carson's toolkit request (2026-11-25): "a database like a brain to fit all our outward tools in the background for maximum efficiency. Using /graphify" |
| Approved | Carson DeYoung, 2026-11-25, in this session, with three answers: everything across all products; used by both sessions and the app; living in both the DYT Brain and this repository, linked |
| Goal | One registry of every outward tool, a runtime list of the sources the app calls (proved against the code), the app's reader, and a graphify graph sessions query first |
| Session | Claude Code, cloud session: https://claude.ai/code/session_01P7Y4wrbMegTri3keyk1CGW |
| Effort | Not measured |
| Branch | claude/festive-volta-tbryc3 (the session's one branch; shared with MT0 on PR 34) |

## How it was done

- **Read:** the brain's 291 tool notes and their frontmatter, `06 Skills and AI`, the public-apis README (2,292 table rows in 52 sections), and every outside address in `server/` and `app/map/`.
- **Built:** `toolkit/sources.json` (12 runtime sources, each linked to an existing brain note), `toolkit/registry.json` (from the brain at 7262abc), `server/toolkit/registry.ts`, `scripts/toolkit-build.mjs`, `scripts/toolkit_graph.py`, `toolkit/README.md`, `docs/plan/toolkit.md`, `tests/unit/toolkit-sources.test.ts`; `toolkit/graphify-out/` added to `.gitignore`; `npm run toolkit` and `npm run toolkit:check`.
- **The graph:** graphify 0.9.111's own build, clustering, report and HTML, fed structured extraction: 2,955 nodes, 3,900 edges, 69 communities; 0 model tokens. The health check found 0 missing endpoints, 0 self-loops and 0 duplicate edges after one fix (the first build repeated each category link once per tool: 287 duplicates); 35 dangling endpoints are graphify's own references to outside packages (`maplibre-gl`, `node:zlib`). 2,250 of the catalogue's 2,251 rows outside its APILayer advert section were read; one row did not match the table pattern.
- **Queries checked:** "address search geocoder fallback" starts at the two geocoder sources in order; "radar hail estimate source" reaches NOAA MRMS MESH; "live weather warnings alerts" reaches the planned NWS alerts source and its brain note. The first labels (source names only) missed the radar question, so source and kind labels now carry the words a person uses.
- **Also in this round:** "map toolkit" renamed "map toolbar" in MT0's plan, record, code comments, tests, CHANGELOG and CURRENT_STATE (Carson: "Like toolbar instead of toolkit"); Carson's quoted words keep "toolkit".

## Checks

| Check | Result |
|---|---|
| `tests/unit/toolkit-sources.test.ts` | 23 passed |
| Unit and golden tests, typecheck, secret scan, licence check, constants check | 1,370 passed, 5 skipped, 1 todo (88 files); the rest pass |
| `npm run toolkit:check -- --brain ../DYT-Brain` | Current |
| Exit lines | None changes |

## Defects

- None open. The duplicate-edge and label misses above were found and fixed before the commit.

## Open items for Carson

1. TK3: a `CLAUDE.md` line pointing map sessions at the toolkit graph (plan §5).
2. Whether the public-apis catalogue gets brain notes (plan §6).

## Measures

| Measure | Value |
|---|---|
| Wall clock | Not measured separately from the session |
| Provider wait, user wait | Not measured |
| Cost | Graph build: 0 model tokens (graphify report). Session cost not measured |
