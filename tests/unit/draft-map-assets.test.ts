// The draft build's copies of the map packs (map toolbar, 2026-11-28; draft/map-assets.ts): the copies name no outside
// host, the source addresses and the pack run's per-host record included. Synthetic manifest blocks only.
import { describe, expect, it } from "vitest";

import { manifestCopy, packCopy, stripAddresses } from "../../draft/map-assets";

// The hosts draft-pack fetches from, as its run block records them when a run is not fully cached.
const HOSTS = ["tiles.openfreemap.org", "imagery.geoplatform.gov", "services2.arcgis.com", "www.spc.noaa.gov", "noaa-mrms-pds.s3.amazonaws.com"];
const run = { started: "2026-11-28T19:33:41.264Z", fetched: 1272, fromCache: 0, hosts: Object.fromEntries(HOSTS.map((h) => [h, { requests: 3, bytes: 1000 }])) };

describe("the map packs' copies in the draft build", () => {
  it("leaves out address strings and keys that are host names, and keeps file names", () => {
    const out = stripAddresses({
      source: ["https://tiles.openfreemap.org/planet", "pack://street/tiles/{z}/{x}/{y}"],
      userAgent: "a pack script",
      hosts: { "tiles.openfreemap.org": { requests: 1 } },
      counts: { "storms.json": 1, "m_4309601_ne_14_060_20230919.tif": 2, "14": 132, "15,16,17": "the neighbourhood only" },
      credit_line: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)",
    });
    expect(out).toEqual({
      source: ["pack://street/tiles/{z}/{x}/{y}"],
      hosts: {},
      counts: { "storms.json": 1, "m_4309601_ne_14_060_20230919.tif": 2, "14": 132, "15,16,17": "the neighbourhood only" },
      credit_line: "OpenFreeMap · © OpenMapTiles.org · © OpenStreetMap contributors, ODbL (openstreetmap.org/copyright)",
    });
  });

  it("copies the manifest without the run block, so no fetched host reaches the build", () => {
    const manifest = { name: "draft map packs", stormDay: "2025-07-09", userAgent: "x", files: [], run };
    const files = [{ name: "storms.json", bytes: 10, sha256: "a".repeat(64) }];
    const copy = manifestCopy(manifest, files);
    expect(copy.run).toBeUndefined();
    expect(copy.userAgent).toBeUndefined();
    expect(copy.files).toEqual(files);
    expect(copy.stormDay).toBe("2025-07-09");
    const text = JSON.stringify(copy);
    for (const h of HOSTS) expect(text).not.toContain(h);
    // Even a run block left in would lose its host-name keys.
    expect(JSON.stringify(stripAddresses({ run }))).not.toMatch(/openfreemap|geoplatform|arcgis|noaa/);
  });

  it("strips the addresses from a JSON pack file's copy", () => {
    const raw = Buffer.from(JSON.stringify({ stormDay: "2025-07-09", sources: ["https://www.spc.noaa.gov/climo/reports/250709_rpts_hail.csv"], run }));
    const copy = JSON.parse(new TextDecoder().decode(packCopy("storms.json", raw)));
    expect(copy).toEqual({ stormDay: "2025-07-09", sources: [], run: { started: run.started, fetched: 1272, fromCache: 0, hosts: {} } });
  });
});
