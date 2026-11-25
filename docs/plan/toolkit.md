# Toolkit (TK): every outward tool, in the background, for the app and its sessions

| Field | Value |
|---|---|
| Asked by | Carson DeYoung, 2026-11-25: "When I said toolkit. I meant a database like a brain to fit all our outward tools in the background for maximum efficiency. Using /graphify" |
| Status | Addendum to the active [app plan](rooftec-app-plan.md). The map's tool rail idea is kept separately as the [map toolbar](map-toolbar.md) (Carson: "we will keep the wording separate. Like toolbar instead of toolkit") |
| Written | 2026-11-25, on main at c06a7ac |

## 1. Carson's choices (2026-11-25)

| Question | Carson's answer |
|---|---|
| Which tools it holds | **Everything, all products:** all outside tools, skills, connectors and repos across DeYoung Technologies, organised so the map section draws from it |
| Who uses it in the background | **Both:** a graph sessions query to pick the right tool fast, and a runtime registry the app reads to choose and switch sources |
| Where it lives | **Both, linked:** the source notes stay in the DYT Brain; the registry and a map-centred graph built from them live in this repository |

## 2. What it is

Three layers, each built from the one before:

1. **The notes (DYT Brain).** 291 tool notes in `03 Tools` and 84 skill, skill pack, connector and repo notes in `06 Skills and AI`, each written to the brain's Note standard (status, category, licence, cost, link, verified date). The brain stays the source of truth for what a tool is and whether it is vetted.
2. **The registry (this repo, `toolkit/`).**
   - `toolkit/registry.json`: one entry per brain note (frontmatter and one summary line only; no note body; nothing from `01 Company`). Built by `scripts/toolkit-build.mjs`, sorted, with no clock time, so the same brain gives the same file.
   - `toolkit/sources.json`: the **runtime sources**, the outside services the app calls, in the order it tries them, each with its exact endpoint, fields, credit, what it stores, what happens when it is down, and its brain note. 8 in use and 4 planned on 2026-11-25.
   - `server/toolkit/registry.ts`: the app's reader. `sourcesFor(kind)`, `chooseSource(kind, up)` (the first source that is not known to be down; none means the screen's own manual path), `creditsFor(ids)`, and `validateSources()`.
3. **The graph (each machine, `toolkit/graphify-out/`).** `scripts/toolkit_graph.py` hands the registry, the runtime sources, the map's code (graphify's AST pass) and the public-apis catalogue to graphify's build, clustering and report. First build: 2,955 nodes, 3,900 edges, 69 communities, at no model cost. Every edge is EXTRACTED from a stated fact except 13 INFERRED links from catalogue sections to the kinds they could serve (confidence 0.65).

## 3. The runtime sources (2026-11-25)

| Kind | In line | Source | Status |
|---|---|---|---|
| Street map | 1 | OpenFreeMap | in use |
| Aerial photo | 1 | USDA NAIP 2023 | in use |
| Address search | 1, then 2 | City of Sioux Falls address-point locator, then the US Census Geocoder | in use |
| Buildings | 1 | USA Structures (ORNL / FEMA) | in use |
| Storm reports | 1 | NOAA SPC daily reports | in use |
| Storm history | 1 | NOAA SPC severe weather database | in use |
| Radar hail | 1 | NOAA MRMS MESH (AWS Open Data) | in use |
| Live warnings | 1 | NWS API alerts | planned (map toolbar MT1) |
| Outlooks | 1 | NOAA SPC convective outlooks | planned (map toolbar MT1) |
| City records | 1, 2 | City permits layer, City parcels | planned (A15c, A15d) |

`tests/unit/toolkit-sources.test.ts` proves each source in use against the constant the code calls (`NAIP_SERVICE`, `CITY_LOCATOR`, `CENSUS_GEOCODER`, `USA_STRUCTURES`, `SPC_DAILY`, `SPC_DATABASE`, `MRMS_BUCKET`, the OpenFreeMap style's tile source), and its fields and credit where the code holds them. The IEM MRMS mirror is not a runtime source: its brain note is rejected.

## 4. Rules

- The brain decides what a tool is; this repo decides what the app calls. A runtime source must link a brain tool note, and the build refuses one that does not exist.
- A catalogue API is listed, not vetted. It is used only after a brain note checks it at its own source.
- No timers, named fields only, no outside call from the registry itself (CLAUDE.md, Public data). The checks refuse a timer and `*`.
- The registry holds no supplier material price; tool notes give a software subscription's price only.
- `toolkit/graphify-out/` stays out of git, as the brain's does.

## 5. Tasks, one pull request each

| Task | What | State |
|---|---|---|
| TK0 | The registry, the runtime sources and their tests, the reader, the build script, the graph script, this plan | On PR 34 with MT0 (the session's one branch) |
| TK1 | The app reads it: `GET /api/toolkit/sources` (signed-in members), the map's data credits from `creditsFor`, and "Check sources" for Owner/Admin, a person-started health check that records up or down per source and feeds `chooseSource` | Next |
| TK2 | The geocoder and storm imports read their endpoints from the registry instead of their own constants, so one change moves every caller | After TK1 |
| TK3 | Sessions: a line in `CLAUDE.md` pointing map work at `graphify query --graph toolkit/graphify-out/graph.json` first, as the brain's recall section does (a `CLAUDE.md` edit needs Carson's yes) | Waits on Carson |
| TK4 | The other products (future trades) get their own runtime sources file on the same schema | When a second product starts |

## 6. Open items for Carson

1. TK3's `CLAUDE.md` line (it changes the repository's instructions).
2. Whether the public-apis catalogue should also be listed in the brain (one note per section), or stay only in the graph.
