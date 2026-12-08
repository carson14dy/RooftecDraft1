# The toolkit

One place for every outward tool DeYoung Technologies uses or has looked at, working in the background for the app and for every session. Carson, 2026-11-25: "a database like a brain to fit all our outward tools in the background for maximum efficiency. Using /graphify". Plan: [docs/plan/toolkit.md](../docs/plan/toolkit.md).

| File | What it is | Who reads it |
|---|---|---|
| `sources.json` | The **runtime sources**: each outside service the app calls (or will), its kind, its place in line, the exact endpoint and fields, its credit line, what it stores, what happens when it is down, and its DYT Brain note. Hand-kept | The app (`server/toolkit/registry.ts`); sessions |
| `registry.json` | The **registry**: every tool, skill, connector and repo note in the DYT Brain (`03 Tools`, `06 Skills and AI`), one entry each with its status, category, licence, cost, link and one-line summary, and the runtime sources linked to their notes. Generated; do not edit | Sessions; the tests |
| `graphify-out/` | The **graph**: a graphify knowledge graph of the registry, the runtime sources, the map's code and the public-apis catalogue. Built on each machine and kept out of git | Sessions, through `graphify query` |

## How a session uses it

1. **Which tool or source?** Ask the graph:
   ```
   graphify query "<question>" --graph toolkit/graphify-out/graph.json --budget 400
   ```
   Runtime sources are labelled by what the map needs ("Address search geocoder source, first choice: …"), so a plain question finds them. `graphify path "<A>" "<B>" --graph toolkit/graphify-out/graph.json` shows how two things connect (a source to the code that calls it, a tool to a product).
2. **The facts for a source the app calls:** read its entry in `sources.json`. The tests prove the endpoint, fields and credit match the code.
3. **The full write-up of a tool:** its `note` in `registry.json` is the path of its DYT Brain note. In the brain, `python scripts/brain_find.py "<question>"` finds the note and the section to read.
4. **A catalogue API** (label status "catalogue (not vetted)") is only listed by the public-apis project. Before it is used, it gets a brain tool note checked at its own source (the brain's Note standard), and then a runtime entry here if the app calls it.

## How it is kept current

| Step | Command | When |
|---|---|---|
| Rebuild the registry from the brain | `npm run toolkit -- --brain ../DYT-Brain` | After tool notes change in the brain; commit `registry.json` |
| Check the registry is current | `npm run toolkit:check -- --brain ../DYT-Brain` | Before a commit that touches the toolkit |
| Build the graph | `python3 scripts/toolkit_graph.py --catalogue ../public-apis/README.md` (graphify's Python) | After either file changes, or on a fresh machine |
| Prove the runtime sources match the code | `npx vitest run tests/unit/toolkit-sources.test.ts` (part of `npm test`) | Every run; CI |

The brain path may also come from `TOOLKIT_BRAIN`. graphify's Python is the one its command uses: `head -1 "$(which graphify)"`.

## Rules

- **Add a runtime source** to `sources.json` when the app starts calling a new service, in the same pull request, with its `code` reference so the test checks it. A source the app does not call yet is `planned`.
- **The brain is the source of truth** for what a tool is and whether it is vetted. A runtime source links a brain tool note, and the build refuses one that does not exist.
- **No timers:** a refresh is started by a person or by a view (CLAUDE.md, Public data). The check refuses "every N minutes".
- **Named fields only**, never `*`. The check refuses it.
- Nothing here calls a service. Health checks, when built (TK1), run when a person presses for them.
