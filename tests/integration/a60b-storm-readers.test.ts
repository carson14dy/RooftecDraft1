import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// A60b part 2: the storm readers (storm routes, walk list, building drawer) read one data region: the request's ?area=, else the default
// area, else (a company with no areas) Sioux Falls. An area with no data region reads "unavailable" and never Sioux Falls (invariant 6).
// Every row is synthetic; two regions' reports, grids, source checks and buildings sit side by side.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const DAY = "2026-06-10";
const AT = { [SF]: { lat: 43.55, lng: -96.73 }, [MT]: { lat: 46.872, lng: -113.994 } } as const;
const BOX = {
  [SF]: "west=-97&south=43.4&east=-96.5&north=43.7",
  [MT]: "west=-114.2&south=46.7&east=-113.8&north=47",
};

describe.skipIf(!hasDatabase)("A60b: the storm readers read the area's data region", () => {
  let w: World;
  const area: Record<string, string> = {};
  const building: Record<string, string> = {};

  async function mkArea(company: string, name: string, region: string | null, isDefault: boolean, p: { lon: number; lat: number }) {
    const { rows } = await w.pool.query<{ id: string }>(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
       values ($1, $2, $3, 'America/Denver', $4::float8, $5::float8, 11, st_makeenvelope($4::float8 - 0.5, $5::float8 - 0.3, $4::float8 + 0.5, $5::float8 + 0.3, 4326), $6, null, $7) returning id`,
      [company, name, name.endsWith("SD") ? "SD" : "MT", p.lon, p.lat, isDefault, region],
    );
    return rows[0]!.id;
  }

  async function seedRegion(region: typeof SF | typeof MT) {
    const p = AT[region];
    const tag = region === SF ? "sf" : "mt";
    // A daily report, and in Sioux Falls also a database report: the Sioux Falls database check supersedes only Sioux Falls' daily report.
    const reports: Array<[string, string, number]> = [[`${tag}-daily`, "spc_daily", region === SF ? 1.0 : 2.0]];
    if (region === SF) reports.push([`${tag}-db`, "spc_database", 1.5]);
    for (const [key, source, mag] of reports) {
      await w.pool.query(
        `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
         values ($1, $2, $3, 'hail', $4, $5, 'in', st_setsrid(st_makepoint($7, $6), 4326)::geography, $8)`,
        [region, source, `${key}-${randomUUID()}`, `${DAY}T22:00:00Z`, mag, p.lat, p.lng, source === "spc_daily"],
      );
    }
    await w.pool.query(
      `insert into storm_grid (region_key, source, valid_at, file_key, north, west, rows, cols, di, dj, values_mm, max_mm)
       values ($1, 'mrms_mesh_max_1440', '2026-06-11T12:00:00Z', $2, $3, $4, 1, 1, 0.01, 0.01, $5, $6)`,
      [region, `synthetic/${tag}-grid.grib2`, p.lat + 0.005, p.lng - 0.005, [region === SF ? 20 : 40], region === SF ? 20 : 40],
    );
    await w.pool.query("insert into storm_source_check (region_key, source, checked_at, ok, holds_from, holds_to) values ($1, 'spc_daily', now(), true, $2, $3)", [region, "2026-01-01", region === SF ? "2026-06-30" : "2026-06-20"]);
    // Sioux Falls only: its database check holds to the end of 2026, which supersedes its daily report and nothing of Missoula's.
    if (region === SF) await w.pool.query("insert into storm_source_check (region_key, source, checked_at, ok, holds_from, holds_to) values ($1, 'spc_database', now(), true, '2000-01-01', '2026-12-31')", [region]);
    const { rows } = await w.pool.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ($1, 'usa_structures', $2, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($4, $3), 4326),
               st_multi(st_makeenvelope($4::float8 - 0.0001, $3::float8 - 0.0001, $4::float8 + 0.0001, $3::float8 + 0.0001, 4326)), 'synthetic', now()) returning id`,
      [region, randomUUID(), p.lat + 0.0004, p.lng],
    );
    building[region] = rows[0]!.id;
  }

  beforeAll(async () => {
    w = await createWorld();
    await seedRegion(SF);
    await seedRegion(MT);
  }, 180_000);
  afterAll(async () => w?.close());

  const reports = async (q: string, region: typeof SF | typeof MT) => {
    const r = await w.request(w.ownerA, "GET", `/api/storms/reports?${BOX[region]}&from=${DAY}&to=${DAY}${q}`);
    return r;
  };
  const sources = async (q = "") => (await w.request(w.ownerA, "GET", `/api/storms/sources${q}`)).body.sources.map((s: { source: string }) => s.source) as string[];
  const walk = (q = "") => w.request(w.ownerA, "GET", `/api/canvass/storm-walk-list?day=${DAY}${q}`);

  describe("a company with no areas reads Sioux Falls, as before areas", () => {
    it("reports, days, radar, history and sources are Sioux Falls' (the database check supersedes the daily report)", async () => {
      const r = await reports("", SF);
      expect(r.status).toBe(200);
      expect(r.body.reports.map((x: { source: string }) => x.source)).toEqual(["spc_database"]);
      expect((await reports("", MT)).body.reports).toEqual([]);
      expect(await sources()).toEqual(["spc_daily", "spc_database"]);
      const days = await w.request(w.ownerA, "GET", `/api/storms/days?${BOX[SF]}&from=${DAY}&to=${DAY}`);
      expect(days.body.days).toHaveLength(1);
      expect(days.body.days[0].radarMaxMm).toBe(20);
      const radar = await w.request(w.ownerA, "GET", "/api/storms/radar?validAt=2026-06-11T12:00:00Z");
      expect(radar.body.maxMm).toBe(20);
    });
    it("the walk list and the drawer read Sioux Falls", async () => {
      const l = await walk();
      expect(l.status).toBe(200);
      expect(l.body.rows.map((r: { buildingId: string }) => r.buildingId)).toEqual([building[SF]]);
    });
  });

  describe("a company with a Sioux Falls and a Missoula area (Missoula the default)", () => {
    beforeAll(async () => {
      area.sf = await mkArea(w.companyA, "Sioux Falls, SD", SF, false, { lon: -96.73, lat: 43.55 });
      area.mt = await mkArea(w.companyA, "Missoula, MT", MT, true, { lon: -113.994, lat: 46.872 });
      area.none = await mkArea(w.companyA, "Nowhere, MT", null, false, { lon: -108.5, lat: 45.78 });
      area.other = await mkArea(w.companyB, "Missoula, MT", MT, true, { lon: -113.994, lat: 46.872 });
    });

    it("?area=Missoula returns only Missoula's reports, grid and source check; so does the default without a parameter", async () => {
      for (const q of [`&area=${area.mt}`, ""]) {
        const r = await reports(q, MT);
        expect(r.body.reports.map((x: { source: string; magnitude: number }) => [x.source, x.magnitude])).toEqual([["spc_daily", 2]]);
        expect((await reports(q, SF)).body.reports).toEqual([]);
        expect(await sources(q.replace("&", "?"))).toEqual(["spc_daily"]);
        const days = await w.request(w.ownerA, "GET", `/api/storms/days?${BOX[MT]}&from=${DAY}&to=${DAY}${q}`);
        expect(days.body.days.map((d: { radarMaxMm: number }) => d.radarMaxMm)).toEqual([40]);
        const radar = await w.request(w.ownerA, "GET", `/api/storms/radar?validAt=2026-06-11T12:00:00Z${q}`);
        expect(radar.body.maxMm).toBe(40);
        const hist = await w.request(w.ownerA, "GET", `/api/storms/history?lat=${AT[MT].lat}&lng=${AT[MT].lng}&km=3&from=2026-01-01${q}`);
        expect(hist.body.reports.rows).toHaveLength(1);
        expect(hist.body.sources.map((s: { source: string }) => s.source)).toEqual(["spc_daily"]);
      }
    });

    it("?area=Sioux Falls returns only Sioux Falls' rows", async () => {
      const q = `&area=${area.sf}`;
      expect((await reports(q, SF)).body.reports.map((x: { source: string }) => x.source)).toEqual(["spc_database"]);
      expect((await reports(q, MT)).body.reports).toEqual([]);
      expect(await sources(`?area=${area.sf}`)).toEqual(["spc_daily", "spc_database"]);
      const radar = await w.request(w.ownerA, "GET", `/api/storms/radar?validAt=2026-06-11T12:00:00Z${q}`);
      expect(radar.body.maxMm).toBe(20);
    });

    it("an area with no data region reads unavailable: no rows, no sources, never Sioux Falls", async () => {
      const q = `&area=${area.none}`;
      for (const region of [SF, MT] as const) expect((await reports(q, region)).body.reports).toEqual([]);
      expect(await sources(`?area=${area.none}`)).toEqual([]);
      expect((await w.request(w.ownerA, "GET", `/api/storms/radar?validAt=2026-06-11T12:00:00Z${q}`)).status).toBe(404);
      const days = await w.request(w.ownerA, "GET", `/api/storms/days?${BOX[SF]}&from=${DAY}&to=${DAY}${q}`);
      expect(days.body.days).toEqual([]);
      const l = await walk(q);
      expect(l.status).toBe(200);
      expect(l.body.rows).toEqual([]);
      expect(l.body.total).toBe(0);
    });

    it("another company's area, or text that is not an id, is refused 400", async () => {
      for (const bad of [area.other, "not-an-id"]) {
        for (const path of [`/api/storms/sources?area=${bad}`, `/api/storms/reports?area=${bad}`, `/api/canvass/storm-walk-list?day=${DAY}&area=${bad}`]) {
          const r = await w.request(w.ownerA, "GET", path);
          expect(r.status, path).toBe(400);
        }
      }
    });

    it("the walk list reads the area's region: Missoula by default and by ?area=, Sioux Falls only when asked", async () => {
      for (const q of ["", `&area=${area.mt}`]) {
        const l = await walk(q);
        expect(l.body.rows.map((r: { buildingId: string }) => r.buildingId), q).toEqual([building[MT]]);
      }
      const sf = await walk(`&area=${area.sf}`);
      expect(sf.body.rows.map((r: { buildingId: string }) => r.buildingId)).toEqual([building[SF]]);
    });

    it("the drawer's storms and coverage are the building's own region's", async () => {
      const mt = await w.request(w.ownerA, "GET", `/api/maps/buildings/${building[MT]}/drawer`);
      expect(mt.status).toBe(200);
      expect(mt.body.storm.coverage).toEqual({ start: "2026-01-01", end: "2026-06-20" });
      expect(mt.body.storm.days.map((d: { largestHailIn: number }) => d.largestHailIn)).toEqual([2]);
      const sf = await w.request(w.ownerA, "GET", `/api/maps/buildings/${building[SF]}/drawer`);
      expect(sf.body.storm.coverage).toEqual({ start: "2000-01-01", end: "2026-12-31" });
      expect(sf.body.storm.days.map((d: { largestHailIn: number }) => d.largestHailIn)).toEqual([1.5]);
    });
  });
});
