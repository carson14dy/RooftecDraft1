import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type World } from "./helpers";

// MX3 (2026-11-08): the storm API over the shared storm tables. Synthetic reports and grids only (CLAUDE.md); the
// import from NOAA is checked by hand against the real files and recorded in docs/tasks/mx-storms.md.

const report = (key: string, kind: string, at: string, lat: number, lon: number, magnitude: number | null, unit: string | null, fScale: string | null = null) => ({
  key, kind, at, lat, lon, magnitude, unit, fScale,
});

describe.skipIf(!hasDatabase)("the storm API (MX3)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
    const rows = [
      report("t:hail:in", "hail", "2025-07-10T05:42:00Z", 43.53, -96.84, 1.0, "in"),
      report("t:hail:big", "hail", "2025-07-10T05:50:00Z", 43.55, -96.73, 1.75, "in"),
      report("t:wind:in", "wind", "2025-06-01T23:00:00Z", 43.5, -96.7, 60, "mph"),
      report("t:torn:in", "tornado", "2026-05-10T22:00:00Z", 43.6, -96.75, null, null, "F1"),
      report("t:hail:far", "hail", "2025-07-10T05:42:00Z", 44.5, -98.0, 2.0, "in"),
    ];
    for (const r of rows) {
      await w.pool.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, f_scale, location, preliminary, office)
         values ('us-sd-sioux-falls', 'spc_daily', $1, $2, $3, $4, $5, $6, st_setsrid(st_makepoint($8, $7), 4326)::geography, true, 'FSD')`,
        [`spc_daily:${r.key}`, r.kind, r.at, r.magnitude, r.unit, r.fScale, r.lat, r.lon],
      );
    }
    // A 3 × 3 grid at 0.01°, north-west cell centre 43.56 N, 96.74 W: an estimate, a real zero, −1 and −3 among them.
    await w.pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ('us-sd-sioux-falls', 'mrms_mesh_max_1440', '2025-07-10T12:00:00Z', 'CONUS/MESH_Max_1440min_00.50/20250710/x.grib2.gz', 43.56, -96.74, 3, 3, 0.01, 0.01,
               '{34.4, 0, -1, -3, 12.5, 0, 0, 0, 0}', 34.4)`,
    );
    await w.pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ('us-sd-sioux-falls', 'mrms_mesh_max_1440', '2025-07-11T12:00:00Z', 'CONUS/MESH_Max_1440min_00.50/20250711/x.grib2.gz', 43.56, -96.74, 3, 3, 0.01, 0.01,
               '{0, 0, 0, 0, 0, 0, 0, 0, 0}', 0)`,
    );
    await w.pool.query(`insert into storm_source_check (region_key, source, checked_at, ok, reason) values ('us-sd-sioux-falls', 'spc_daily', now(), false, 'SPC hail file answered 503')`);
  }, 120_000);
  afterAll(async () => w?.close());

  const box = "west=-97.05&south=43.35&east=-96.45&north=43.75";

  it("lists reports in a map box and date range, by kind and least hail size, kept apart as reported evidence", async () => {
    const all = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-01-01&to=2026-12-31`);
    expect(all.status).toBe(200);
    expect(all.body.evidence).toBe("reported");
    expect(all.body.credit).toContain("Not endorsed by NOAA");
    expect(all.body.reports.map((r: { kind: string }) => r.kind).sort()).toEqual(["hail", "hail", "tornado", "wind"]);
    const big = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-01-01&to=2026-12-31&kinds=hail&minHail=1.5`);
    expect(big.body.reports).toHaveLength(1);
    expect(big.body.reports[0]).toMatchObject({ magnitude: 1.75, unit: "in", stormDay: "2025-07-09", preliminary: true });
    const torn = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2026-05-10&to=2026-05-10&kinds=tornado`);
    expect(torn.body.reports[0]).toMatchObject({ fScale: "F1", magnitude: null });
  });

  it("dates reports by storm day, 12:00 to 12:00 UTC named by its start: 05:42 UTC on July 10 is storm day July 9", async () => {
    const r = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-07-09&to=2025-07-09&kinds=hail`);
    expect(r.body.reports).toHaveLength(2);
    expect((await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-07-10&to=2025-07-10&kinds=hail`)).body.reports).toHaveLength(0);
  });

  it("refuses a bad box or date rather than guessing", async () => {
    expect((await w.request(w.ownerA, "GET", `/api/storms/reports?west=1&south=1&east=0&north=2`)).status).toBe(400);
    expect((await w.request(w.ownerA, "GET", `/api/storms/reports?from=2025-13-40`)).status).toBe(400);
    expect((await w.request(w.ownerA, "GET", `/api/storms/history?lat=999&lng=0`)).status).toBe(400);
  });

  it("lists storm days with report counts and the stored radar maximum, and leaves out a day with nothing", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/storms/days?from=2025-01-01&to=2026-12-31");
    expect(r.status).toBe(200);
    // The overnight reports and the grid ending 12:00 UTC on July 10 are one storm day: July 9.
    const july9 = r.body.days.find((d: { day: string }) => d.day === "2025-07-09");
    expect(july9).toMatchObject({ hail: 2, largestHail: 1.75, radarMaxMm: 34.4, radarValidAt: "2025-07-10T12:00:00.000Z" });
    // The grid ending 2025-07-11 12Z (storm day July 10) holds only zeros and no report fell then: not a storm day.
    expect(r.body.days.find((d: { day: string }) => d.day === "2025-07-10")).toBeUndefined();
  });

  it("returns a stored radar grid with −1 and −3 as written, its 24-hour window and the radar words", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/storms/radar?validAt=2025-07-10T12:00:00Z");
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ evidence: "radar_estimated", words: "radar estimate above zero: any size, even a trace", binned: false, rows: 3, cols: 3 });
    expect(r.body.values).toEqual([34.4, 0, -1, -3, 12.5, 0, 0, 0, 0]);
    expect(r.body.window).toEqual({ from: "2025-07-09T12:00:00.000Z", to: "2025-07-10T12:00:00.000Z" });
    expect(JSON.stringify(r.body).toLowerCase()).not.toContain("this roof was hit");
    expect((await w.request(w.ownerA, "GET", "/api/storms/radar?validAt=2024-01-01T12:00:00Z")).status).toBe(404);
  });

  it("gives a point's history: reports within the distance, and its cell's estimate, missing and no-coverage days kept", async () => {
    // The north-west cell (34.4 mm on July 10).
    const nw = await w.request(w.ownerA, "GET", "/api/storms/history?lat=43.56&lng=-96.74&km=3&from=2025-01-01");
    expect(nw.status).toBe(200);
    expect(nw.body.reports.rows.map((r: { kind: string; magnitude: number }) => [r.kind, r.magnitude])).toEqual([["hail", 1.75]]);
    expect(nw.body.radar.storedDays).toBe(2);
    expect(nw.body.radar.estimates).toHaveLength(1);
    expect(nw.body.radar.estimates[0]).toMatchObject({ mm: 34.4, stormDay: "2025-07-09" });
    expect(nw.body.radar).toMatchObject({ zeroDays: 1, noEstimateDays: 0, noCoverage: [], outsideStoredArea: 0 });
    expect(nw.body.radar.gap).toContain("2012");
    // The cell holding −3 (no coverage) is listed as a gap, never as zero or as no hail.
    const sw = await w.request(w.ownerA, "GET", "/api/storms/history?lat=43.55&lng=-96.74&km=1&from=2025-01-01");
    expect(sw.body.radar).toMatchObject({ estimates: [], noCoverage: ["2025-07-09"], zeroDays: 1 });
    // The cell holding −1 (no estimate computed) is counted, not listed and not read as zero.
    const ne = await w.request(w.ownerA, "GET", "/api/storms/history?lat=43.56&lng=-96.72&km=1&from=2025-01-01");
    expect(ne.body.radar).toMatchObject({ estimates: [], noEstimateDays: 1, zeroDays: 1 });
    // Outside the stored box: not stored, which is not zero either.
    const out = await w.request(w.ownerA, "GET", "/api/storms/history?lat=43.7&lng=-96.5&km=1&from=2025-01-01");
    expect(out.body.radar).toMatchObject({ estimates: [], outsideStoredArea: 2, zeroDays: 0 });
    // A failed source check comes back with its reason.
    expect(nw.body.sources).toContainEqual(expect.objectContaining({ source: "spc_daily", ok: false, reason: "SPC hail file answered 503" }));
  });

  it("uses SPC's final database for the years it holds and leaves out the preliminary daily copies", async () => {
    const before = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-07-09&to=2025-07-09&kinds=hail`);
    expect(before.body.reports.map((r: { source: string }) => r.source)).toEqual(["spc_daily", "spc_daily"]);
    await w.pool.query(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
       values ('us-sd-sioux-falls', 'spc_database', 'spc_database:hail:2025:1', 'hail', '2025-07-10T05:42:00Z', 1.0, 'in', st_setsrid(st_makepoint(-96.84, 43.53), 4326)::geography, false)`,
    );
    await w.pool.query(`insert into storm_source_check (region_key, source, checked_at, ok, holds_from, holds_to) values ('us-sd-sioux-falls', 'spc_database', now(), true, '2025-01-01', '2025-12-31')`);
    const after = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-07-09&to=2025-07-09&kinds=hail`);
    expect(after.body.reports.map((r: { source: string; preliminary: boolean }) => [r.source, r.preliminary])).toEqual([["spc_database", false]]);
    // 2026 is after the database's last year: the daily rows still stand there.
    const later = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2026-01-01&to=2026-12-31`);
    expect(later.body.reports.map((r: { source: string }) => r.source)).toEqual(["spc_daily"]);
    await w.pool.query("delete from storm_report where source = 'spc_database'");
    await w.pool.query("delete from storm_source_check where source = 'spc_database'");
  });

  it("is for Owner/Admin and Estimators: Crew and a stranger are refused", async () => {
    expect((await w.request(w.estimatorA, "GET", `/api/storms/reports?${box}`)).status).toBe(200);
    expect((await w.request(w.crewA, "GET", `/api/storms/reports?${box}`)).status).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/storms/history?lat=43.56&lng=-96.74")).status).toBe(403);
    expect((await w.request(null, "GET", `/api/storms/days`)).status).toBe(401);
  });

  it("is the same for every company, and request SQL can read but never write it", async () => {
    const a = await w.request(w.ownerA, "GET", `/api/storms/reports?${box}&from=2025-01-01&to=2026-12-31`);
    const b = await w.request(w.ownerB, "GET", `/api/storms/reports?${box}&from=2025-01-01&to=2026-12-31`);
    expect(b.body.reports.map((r: { id: string }) => r.id)).toEqual(a.body.reports.map((r: { id: string }) => r.id));
    const codes = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
      const out: string[] = [];
      for (const sql of [
        "insert into storm_report (region_key, source, source_key, kind, occurred_at, location, preliminary) values ('us-sd-sioux-falls', 'spc_daily', 'spc_daily:forged', 'hail', now(), 'SRID=4326;POINT(-96.7 43.5)', true)",
        "update storm_grid set max_mm = 99",
        "delete from storm_source_check",
      ]) {
        await c.query("savepoint s");
        try {
          await c.query(sql);
          out.push("no error");
        } catch (error) {
          out.push(String((error as { code?: string }).code));
        } finally {
          await c.query("rollback to savepoint s");
        }
      }
      return out;
    });
    expect(codes).toEqual(["42501", "42501", "42501"]);
  });
});
