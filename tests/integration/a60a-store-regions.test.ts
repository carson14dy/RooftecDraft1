import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { missoulaPermitFeature, missoulaPermitSource, permitFeature, permitNumber, type RecordedLayers, recordedLayers, SYNTHETIC_PERMITS_URL } from "./city-synthetic";
import { createWorld, hasDatabase, type World } from "./helpers";

// A60a (migration 182): the shared public stores are kept per data region. A second region's rows never overwrite the first's, a refresh
// removes only its own region's unseen rows, and the company's City records carry the company's area for the source's region (null when it
// has none), never the default area (Missoula) by accident. Invented layers only.

const SF = "us-sd-sioux-falls";
const MSLA = "us-mt-missoula";

describe.skipIf(!hasDatabase)("A60a: the shared stores are kept per region", () => {
  let w: World;
  let layers: RecordedLayers;
  const q = async (sql: string, args: unknown[] = []) => (await w.pool.query(sql, args)).rows;
  const refresh = async () => {
    const r = await w.request(w.ownerA, "POST", "/api/city/refresh", { layer: "permits" });
    expect(r.status).toBe(202);
    await settleCityRuns();
    return (await w.request(w.ownerA, "GET", `/api/city/refresh/${r.body.run.id}`)).body.run;
  };
  const permits = async (region: string) => (await q("select object_id::int as id, status from city_permit where region_key = $1 order by object_id", [region])).map((r) => [r.id, r.status]);
  let sfArea: string;
  let mslaArea: string;

  beforeAll(async () => {
    layers = recordedLayers([], []);
    w = await createWorld({ city: layers.deps });
  }, 120_000);
  afterAll(async () => w?.close());

  it("a company with no area for the source's region records the refresh with a null area (unknown), not the default", async () => {
    layers.permits = [permitFeature(1, { PERMITSTATUS: "Finaled" }), permitFeature(2, { PERMITSTATUS: "Finaled" })];
    const run = await refresh();
    expect(run).toMatchObject({ state: "done", rowsNew: 2 });
    expect(await q("select region_key, area_id from city_refresh_run where id = $1", [run.id])).toEqual([{ region_key: SF, area_id: null }]);
  });

  it("a refresh run takes the company's Sioux Falls area even though Missoula is the default area", async () => {
    sfArea = (await q(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
       values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.73, 43.545, 11.5, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD', $2) returning id`, [w.companyA, SF]))[0].id;
    mslaArea = (await q(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
       values ($1, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null, $2) returning id`, [w.companyA, MSLA]))[0].id;
    const run = await refresh();
    expect(await q("select region_key, area_id from city_refresh_run where id = $1", [run.id])).toEqual([{ region_key: SF, area_id: sfArea }]);
  });

  it("a second region's permit with the same OBJECTID does not overwrite the Sioux Falls row", async () => {
    layers.deps.region = MSLA;
    layers.deps.regions = { [MSLA]: { permits: missoulaPermitSource(SYNTHETIC_PERMITS_URL) } }; // A60d: only Sioux Falls is copied whole, so the second region is a Montana-shaped named source
    try {
      layers.permits = [missoulaPermitFeature(1, { RecordStatus: "Void" }), missoulaPermitFeature(2, { RecordStatus: "Void" }), missoulaPermitFeature(3, { RecordStatus: "Void" })];
      const run = await refresh();
      expect(run).toMatchObject({ state: "done", rowsNew: 3 });
      expect(await q("select region_key, area_id from city_refresh_run where id = $1", [run.id])).toEqual([{ region_key: MSLA, area_id: mslaArea }]);
    } finally {
      layers.deps.region = SF;
    }
    expect(await permits(SF)).toEqual([[1, "Finaled"], [2, "Finaled"]]);
    expect(await permits(MSLA)).toEqual([[1, "Void"], [2, "Void"], [3, "Void"]]);
    expect((await q("select region_key, layer, row_count::int as n from city_source order by n"))).toEqual([
      { region_key: SF, layer: "permits", n: 2 },
      { region_key: MSLA, layer: "permits", n: 3 },
    ]);
  });

  it("refreshing one region removes only that region's unseen rows", async () => {
    layers.deps.region = MSLA;
    layers.deps.regions = { [MSLA]: { permits: missoulaPermitSource(SYNTHETIC_PERMITS_URL) } }; // A60d: a Montana-shaped named source (only Sioux Falls is copied whole)
    try {
      layers.permits = [missoulaPermitFeature(2, { RecordStatus: "Void" })];
      expect(await refresh()).toMatchObject({ state: "done", rowsRead: 1 });
    } finally {
      layers.deps.region = SF;
    }
    expect(await permits(MSLA)).toEqual([[2, "Void"]]);
    expect(await permits(SF)).toEqual([[1, "Finaled"], [2, "Finaled"]]);
    // The status line counts the region of the source the app reads.
    expect((await w.request(w.ownerA, "GET", "/api/city/status")).body.permits.store).toMatchObject({ rowCount: 2, storedRows: 2 });
  });

  it("a tag change and an export upload carry the company's area for the City source's region", async () => {
    const tag = await w.request(w.ownerA, "POST", `/api/city/permits/${encodeURIComponent(permitNumber(1))}/tag`, { tag: "Roof" });
    expect(tag.status).toBe(201);
    expect(await q("select area_id from city_tag_change where id = $1", [tag.body.id])).toEqual([{ area_id: sfArea }]);
    const csv = Buffer.from(`Permit Number,Description\n${permitNumber(1)},Tear off and reshingle\n`);
    const up = await fetch(`${w.baseURL}/api/city/export-uploads`, { method: "POST", headers: { origin: w.baseURL, "content-type": "text/csv", cookie: w.ownerA.cookie }, body: csv });
    expect(up.status).toBe(201);
    const id = ((await up.json()) as { id: string }).id;
    expect(await q("select area_id from city_export_upload where id = $1", [id])).toEqual([{ area_id: sfArea }]);
    expect(await q("select distinct area_id from city_permit_export where upload_id = $1", [id])).toEqual([{ area_id: sfArea }]);
  });

  it("storm, grid, check and building rows of two regions sit side by side; the old keys now live inside a region", async () => {
    for (const region of [SF, MSLA]) {
      await w.pool.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
         values ($1, 'spc_daily', 'spc_daily:same-key-001', 'hail', now(), 1.0, 'in', st_setsrid(st_makepoint(-96.7, 43.5), 4326)::geography, true)`, [region]);
      await w.pool.query(
        `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
         values ($1, 'mrms_mesh_max_1440', '2026-06-01T12:00:00Z', 'synthetic/grid.grib2.gz', 43.6, -96.8, 1, 1, 0.01, 0.01, '{1}', 1)`, [region]);
      await w.pool.query("insert into storm_source_check (region_key, source, checked_at, ok) values ($1, 'spc_daily', now(), true)", [region]);
      await w.pool.query(
        `insert into building_index (region_key, source, source_id, location, release, seen_at)
         values ($1, 'usa_structures', '11111111-1111-4111-8111-111111111111', st_setsrid(st_makepoint(-96.7, 43.5), 4326), 'synthetic', now())`, [region]);
      await w.pool.query(
        "insert into building_source (region_key, source, release, checked_at, ok, credit) values ($1, 'usa_structures', 'synthetic', now(), true, 'Buildings: synthetic test credit (CC BY 4.0).')", [region]);
    }
    for (const t of ["storm_report", "storm_grid", "storm_source_check", "building_index", "building_source"]) {
      expect(Number((await q(`select count(*) as n from ${t} where region_key = any($1)`, [[SF, MSLA]]))[0].n), t).toBe(2);
    }
    // The same key twice in one region is still one row.
    await expect(
      w.pool.query(`insert into storm_report (region_key, source, source_key, kind, occurred_at, location, preliminary)
                    values ($1, 'spc_daily', 'spc_daily:same-key-001', 'hail', now(), st_setsrid(st_makepoint(-96.7, 43.5), 4326)::geography, true)`, [SF]),
    ).rejects.toThrow(/duplicate key/);
    // One region can be deleted alone; the other stays.
    await w.pool.query("delete from storm_report where region_key = $1", [MSLA]);
    expect(Number((await q("select count(*) as n from storm_report where region_key = $1", [SF]))[0].n)).toBe(1);
  });

  it("a write names its region: there is no column default, and an unknown region is refused", async () => {
    await expect(w.pool.query("insert into storm_source_check (source, checked_at, ok) values ('spc_database', now(), true)")).rejects.toThrow(/region_key/);
    await expect(w.pool.query("insert into building_source (region_key, source, release, checked_at, ok, credit) values ('us-xx-nowhere', 'usa_structures', 'synthetic', now(), true, 'Buildings: synthetic test credit (CC BY 4.0).')")).rejects.toThrow(/foreign key/);
  });
});
