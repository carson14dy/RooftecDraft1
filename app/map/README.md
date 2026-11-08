# The street map's style

| File | What it is |
|---|---|
| `openfreemap-liberty.json` | OpenFreeMap's Liberty style, fetched unchanged from https://tiles.openfreemap.org/styles/liberty on 2026-11-08 (SHA-256 `408245464e76791801a64393c403433d09e8110eb9516040f8dc2b62584eee2a`, checked by `tests/unit/map-style.test.ts`) |
| `LICENSE-openfreemap-liberty.md` | Its licence texts: BSD-3-Clause for the style code, CC BY 4.0 for the design, MIT for OpenFreeMap's changes, CC0 for the Maki icons. `npm run licenses` copies them into THIRD_PARTY_NOTICES.md |
| `rooftec-style.ts` | Rooftec's changes, applied in code to a copy of Liberty: the warm-neutral palette (`PALETTE`), flat buildings with outlines, house numbers from zoom 17, and no 3D buildings |

**To change the look,** edit `PALETTE` or `RULES` in `rooftec-style.ts`. Leave the pinned Liberty file alone.

**To move to a newer Liberty:**
1. Replace `openfreemap-liberty.json` with the new file and update its SHA-256 in this README and in the test.
2. Run `npm test`. The test fails if one of Rooftec's changes no longer finds its layer.

The style keeps loading its tiles, sprites and fonts from OpenFreeMap, which runs with no SLA. A fallback when OpenFreeMap is down is not built yet (docs/research/stack-options.md).
