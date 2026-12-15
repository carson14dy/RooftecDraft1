import { gzipSync } from "node:zlib";

import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { DEFAULT_STORM_REGIONS, importMeshDay, importSpcDay, listStormRegions, type StormRegion } from "../../server/storm/import";

// A60b: the importers fetch each file once and cut it per region. Synthetic rows, a stub fetch and a recording pool.

vi.mock("../../server/storm/grib2", () => ({
  readMrmsGrib2: (_file: Buffer, box: { west: number }) => {
    if (box.west > -50) throw new Error("box lies outside the file");
    return { validAt: "2025-07-10T12:00:00.000Z", crop: { north: 44, west: box.west, rows: 1, cols: 1, di: 0.01, dj: 0.01, values: new Float32Array([2.5]) } };
  },
}));

const SF: StormRegion = { key: "us-sd-sioux-falls", west: -97.05, south: 43.35, east: -96.45, north: 43.75 };
const MSO: StormRegion = { key: "us-mt-missoula", west: -114.75, south: 45.95, east: -113.65, north: 48.45 };

const hailCsv = [
  "Time,Size,Location,County,State,Lat,Lon,Comments",
  "2318,150,Sioux,Minnehaha,SD,43.53,-96.84,(FSD)",
  "2330,100,Missoula,Missoula,MT,46.87,-113.99,(MSO)",
  "2340,100,Nowhere,X,NE,41.0,-100.0,(LBF)",
].join("\n");
const emptyWind = "Time,Speed,Location,County,State,Lat,Lon,Comments";
const emptyTorn = "Time,F_Scale,Location,County,State,Lat,Lon,Comments";

function recorder() {
  const queries: { sql: string; args: unknown[] }[] = [];
  const pool = { query: async (sql: string, args: unknown[] = []) => { queries.push({ sql, args }); return { rows: [] }; } } as unknown as pg.Pool;
  const reports = () => queries.filter((q) => q.sql.includes("insert into storm_report")).map((q) => ({ region: q.args[14], key: q.args[1] }));
  const checks = () => queries.filter((q) => q.sql.includes("insert into storm_source_check")).map((q) => ({ region: q.args[5], source: q.args[0], ok: q.args[1] }));
  return { pool, queries, reports, checks };
}

function stubFetch() {
  const urls: string[] = [];
  const impl = (async (url: string) => {
    urls.push(url);
    const text = url.endsWith("_hail.csv") ? hailCsv : url.endsWith("_wind.csv") ? emptyWind : emptyTorn;
    return new Response(text, { status: 200 });
  }) as unknown as typeof fetch;
  return { urls, impl };
}

describe("A60b: the regions listed for the import", () => {
  /** A pool that answers storm_import_regions() with `listed` and the "some company has no areas" question with `bare`. */
  const poolOf = (listed: StormRegion[], bare: boolean) =>
    ({
      query: async (sql: string) => ({ rows: sql.includes("storm_import_regions") ? listed : [{ any: bare }] }),
    }) as unknown as pg.Pool;

  it("lists the Sioux Falls region too while a company has no areas, in key order", async () => {
    expect(await listStormRegions(poolOf([MSO], true))).toEqual([MSO, SF]);
  });

  it("lists only the named regions when every company has areas", async () => {
    expect(await listStormRegions(poolOf([MSO], false))).toEqual([MSO]);
  });

  it("merges with a Sioux Falls region an area names: one entry for the key, the union of the boxes", async () => {
    const wider = { ...SF, west: -97.5, north: 44 };
    const out = await listStormRegions(poolOf([MSO, wider], true));
    expect(out.map((r) => r.key)).toEqual(["us-mt-missoula", "us-sd-sioux-falls"]);
    expect(out[1]).toEqual({ key: SF.key, west: -97.5, south: 43.35, east: -96.45, north: 44 });
  });

  it("keeps the fallback when nothing is listed", async () => {
    expect(await listStormRegions(poolOf([], true))).toEqual(DEFAULT_STORM_REGIONS);
  });
});

describe("A60b: SPC daily import over regions", () => {
  it("writes each region's reports under its own key, drops what lies outside both, and fetches each file once", async () => {
    const r = recorder();
    const f = stubFetch();
    const out = await importSpcDay(r.pool, "2025-07-09", f.impl, [SF, MSO]);
    expect(out).toMatchObject({ ok: true, stored: 2 });
    expect(f.urls).toHaveLength(3);
    expect(r.reports().map((x) => x.region)).toEqual(["us-sd-sioux-falls", "us-mt-missoula"]);
    expect(r.checks()).toEqual([
      { region: "us-sd-sioux-falls", source: "spc_daily", ok: true },
      { region: "us-mt-missoula", source: "spc_daily", ok: true },
    ]);
  });

  it("with no regions passed, is today's result: Sioux Falls only", async () => {
    const r = recorder();
    const out = await importSpcDay(r.pool, "2025-07-09", stubFetch().impl);
    expect(out).toMatchObject({ ok: true, stored: 1 });
    expect(r.reports().map((x) => x.region)).toEqual(["us-sd-sioux-falls"]);
    expect(DEFAULT_STORM_REGIONS.map((x) => x.key)).toEqual(["us-sd-sioux-falls"]);
    expect(r.checks()).toHaveLength(1);
  });

  it("marks every region unavailable when a file fails", async () => {
    const r = recorder();
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    const out = await importSpcDay(r.pool, "2025-07-09", down, [SF, MSO]);
    expect(out.ok).toBe(false);
    expect(r.checks()).toEqual([
      { region: "us-sd-sioux-falls", source: "spc_daily", ok: false },
      { region: "us-mt-missoula", source: "spc_daily", ok: false },
    ]);
  });
});

describe("A60b: MESH import over regions", () => {
  it("decodes one file and crops it per region, one check each", async () => {
    const r = recorder();
    let fetched = 0;
    const impl = (async () => { fetched++; return new Response(gzipSync(Buffer.from("x"))); }) as unknown as typeof fetch;
    const out = await importMeshDay(r.pool, "2025-07-10", impl, [SF, MSO]);
    expect(fetched).toBe(1);
    expect(out).toMatchObject({ ok: true, stored: 2 });
    expect(r.queries.filter((q) => q.sql.includes("insert into storm_grid")).map((q) => q.args[10])).toEqual(["us-sd-sioux-falls", "us-mt-missoula"]);
    expect(r.checks().map((c) => c.region)).toEqual(["us-sd-sioux-falls", "us-mt-missoula"]);
  });
});
