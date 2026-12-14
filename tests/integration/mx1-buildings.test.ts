import { randomUUID } from "node:crypto";

import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, type World } from "./helpers";

// MX1 (2026-11-08): the shared building index. Synthetic buildings only (CLAUDE.md); the real import from USA Structures
// is recorded in docs/tasks/mx1-building-index.md. The city-scale check loads 100,000 synthetic buildings, about the
// service area's 103,437, and times the tiles and the list.

/** Web-Mercator tile x/y for a point at zoom z. */
function tileOf(lat: number, lng: number, z: number) {
  const n = 2 ** z;
  const x = Math.floor(((lng + 180) / 360) * n);
  const r = (lat * Math.PI) / 180;
  const y = Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  return { x, y };
}

async function tileXY(w: World, member: World["ownerA"], z: number, x: number, y: number) {
  const res = await fetch(`${w.baseURL}/api/buildings/tiles/${z}/${x}/${y}`, { headers: { cookie: member.cookie, origin: w.baseURL } });
  const bytes = Buffer.from(await res.arrayBuffer());
  const ok = res.status === 200 && bytes.length > 0;
  return { status: res.status, type: res.headers.get("content-type"), cache: res.headers.get("cache-control"), bytes, vt: ok ? new VectorTile(new PbfReader(bytes)) : null };
}
async function tile(w: World, member: World["ownerA"], z: number, lat: number, lng: number) {
  const { x, y } = tileOf(lat, lng, z);
  return tileXY(w, member, z, x, y);
}

const insertBuilding = (w: World, b: { lat: number; lng: number; occupancy: string; primaryUse?: string; half?: number }) => {
  const h = b.half ?? 0.00008;
  return w.pool.query<{ id: string }>(
    `insert into building_index (region_key, source, source_id, occupancy, primary_use, sq_feet, validation, location, footprint, release, seen_at)
     values ('us-sd-sioux-falls', 'usa_structures', $1, $2, $3, 1200, 'Manual', st_setsrid(st_makepoint($5, $4), 4326),
             st_multi(st_makeenvelope($5 - $6, $4 - $6, $5 + $6, $4 + $6, 4326)), 'synthetic', now())
     returning id`,
    [randomUUID(), b.occupancy, b.primaryUse ?? null, b.lat, b.lng, h],
  );
};

describe.skipIf(!hasDatabase)("the shared building index (MX1)", () => {
  let w: World;
  let house: string;
  let shop: string;

  beforeAll(async () => {
    w = await createWorld();
    house = (await insertBuilding(w, { lat: 43.5, lng: -96.7, occupancy: "Residential", primaryUse: "Single Family Dwelling" })).rows[0]!.id;
    shop = (await insertBuilding(w, { lat: 43.4998, lng: -96.7008, occupancy: "Commercial", primaryUse: "Retail Trade" })).rows[0]!.id;
    await insertBuilding(w, { lat: 43.5005, lng: -96.7005, occupancy: "Residential", primaryUse: "Multi - Family Dwelling" });
    await w.pool.query(`insert into building_source (region_key, source, release, checked_at, ok, stored, refused, credit) values ('us-sd-sioux-falls', 'usa_structures', 'synthetic', now(), true, 3, 0, 'Buildings: synthetic test credit (CC BY 4.0).')`);
  }, 120_000);
  afterAll(async () => w?.close());

  it("draws buildings as points from zoom 14, each with its id, residential flag and use", async () => {
    // At zoom 14 the three test buildings share tile 3791/5989 (a tile edge runs between 43.5005 and 43.501).
    const t = await tile(w, w.ownerA, 14, 43.5, -96.7);
    expect(t.status).toBe(200);
    expect(t.type).toContain("application/vnd.mapbox-vector-tile");
    expect(t.cache).toBe("private, max-age=3600");
    const layer = t.vt!.layers.buildings!;
    const props = Array.from({ length: layer.length }, (_, i) => layer.feature(i).properties);
    expect(props).toHaveLength(3);
    expect(props.find((p) => p.id === house)).toMatchObject({ r: 1, u: "Single Family Dwelling" });
    expect(props.find((p) => p.id === shop)).toMatchObject({ r: 0, u: "Retail Trade" });
  });

  it("counts buildings into clusters below zoom 14, all and residential, and draws nothing below zoom 10", async () => {
    const t = await tile(w, w.ownerA, 12, 43.5, -96.7);
    const layer = t.vt!.layers.clusters!;
    const counts = Array.from({ length: layer.length }, (_, i) => layer.feature(i).properties as { n: number; nr: number });
    expect(counts.reduce((s, c) => s + c.n, 0)).toBe(3);
    expect(counts.reduce((s, c) => s + c.nr, 0)).toBe(2);
    const low = await tile(w, w.ownerA, 9, 43.5, -96.7);
    expect([low.status, low.bytes.length]).toEqual([200, 0]);
  });

  it("refuses a tile that is not a tile", async () => {
    const res = await fetch(`${w.baseURL}/api/buildings/tiles/12/99999/1`, { headers: { cookie: w.ownerA.cookie } });
    expect(res.status).toBe(400);
  });

  it("lists the residential buildings in a map box, nearest the centre first, or all with all=1", async () => {
    const box = "west=-96.71&south=43.49&east=-96.69&north=43.51";
    const res = await w.request(w.ownerA, "GET", `/api/buildings?${box}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ total: 2, shown: 2 });
    expect(res.body.buildings[0].id).toBe(house);
    expect(res.body.words.notALead).toContain("not a lead");
    expect((await w.request(w.ownerA, "GET", `/api/buildings?${box}&all=1`)).body.total).toBe(3);
    expect((await w.request(w.ownerA, "GET", "/api/buildings?west=-97&south=43&east=-96&north=44")).status).toBe(400);
  });

  it("describes one building in words, with its footprint, and no address", async () => {
    const res = await w.request(w.ownerA, "GET", `/api/buildings/${house}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ residential: true, sqFeet: 1200, validation: "Manual" });
    expect(res.body.footprint.type).toBe("MultiPolygon");
    expect(res.body.words).toMatchObject({ use: "Single Family Dwelling (source's class)", classCheck: "class checked by hand at the source", size: "Footprint about 1,200 sq ft (not roof area)" });
    expect(res.body.words.noAddress).toContain("No address");
    expect(Object.keys(res.body)).not.toContain("address");
    expect(res.body.myProperties).toEqual([]);
    expect((await w.request(w.ownerA, "GET", `/api/buildings/${randomUUID()}`)).status).toBe(404);
  });

  it("shows a company only its own property at a building, inside the footprint or within 15 m", async () => {
    const lead = (lat: number, lng: number) => ({
      idempotencyKey: randomUUID(), workType: "replacement", leadSource: "phone_call", nextAction: "Inspect the roof", nextActionDue: "2026-11-12",
      property: { lat, lng },
    });
    expect((await w.request(w.ownerA, "POST", "/api/projects", lead(43.50001, -96.70001))).status).toBe(201);
    expect((await w.request(w.ownerB, "POST", "/api/projects", lead(43.50002, -96.70002))).status).toBe(201);
    const a = await w.request(w.ownerA, "GET", `/api/buildings/${house}`);
    expect(a.body.myProperties).toHaveLength(1);
    expect(a.body.myProperties[0]).toMatchObject({ match: "inside_footprint", openProjects: 1 });
    const b = await w.request(w.ownerB, "GET", `/api/buildings/${house}`);
    expect(b.body.myProperties).toHaveLength(1);
    expect(b.body.myProperties[0].id).not.toBe(a.body.myProperties[0].id);
    // The building itself is the same for both companies.
    expect(b.body.id).toBe(a.body.id);
  });

  it("is for Owner/Admin and Estimators: Crew and a stranger are refused", async () => {
    expect((await w.request(w.estimatorA, "GET", `/api/buildings/${house}`)).status).toBe(200);
    expect((await w.request(w.crewA, "GET", `/api/buildings/${house}`)).status).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/buildings?west=-96.71&south=43.49&east=-96.69&north=43.51")).status).toBe(403);
    expect((await tile(w, w.crewA, 15, 43.5, -96.7)).status).toBe(403);
    expect((await w.request(null, "GET", "/api/buildings-source")).status).toBe(401);
    const src = await w.request(w.ownerA, "GET", "/api/buildings-source");
    expect(src.body.sources[0]).toMatchObject({ release: "synthetic", shown: 3, residential: 2 });
  });

  it("can be read but never written by request SQL", async () => {
    const codes = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => {
      const out: string[] = [];
      for (const sql of [
        `insert into building_index (region_key, source, source_id, location, release, seen_at) values ('us-sd-sioux-falls', 'usa_structures', '${randomUUID()}', st_setsrid(st_makepoint(-96.7, 43.5), 4326), 'x', now())`,
        "update building_index set occupancy = 'Commercial'",
        "delete from building_source",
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

  it("serves tiles and the list quickly at city scale: 100,000 buildings", async () => {
    // A 0.4° × 0.3° grid around Sioux Falls, nine in ten residential.
    await w.pool.query(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, release, seen_at)
       select 'us-sd-sioux-falls', 'usa_structures', gen_random_uuid()::text, case when i % 10 = 0 then 'Commercial' else 'Residential' end,
              'Synthetic', st_setsrid(st_makepoint(-96.95 + (i % 400) * 0.001, 43.40 + (i / 400) * 0.0012), 4326), 'synthetic', now()
       from generate_series(0, 99999) as i`,
    );
    await w.pool.query("analyze building_index");
    const times: Record<string, number> = {};
    const time = async (name: string, run: () => Promise<{ status: number }>) => {
      const t0 = performance.now();
      const r = await run();
      times[name] = Math.round(performance.now() - t0);
      expect(r.status, name).toBe(200);
    };
    await time("z10 clusters", () => tile(w, w.ownerA, 10, 43.55, -96.75));
    await time("z12 clusters", () => tile(w, w.ownerA, 12, 43.55, -96.75));
    await time("z14 points", () => tile(w, w.ownerA, 14, 43.55, -96.75));
    await time("z16 points", () => tile(w, w.ownerA, 16, 43.55, -96.75));
    await time("list 0.02°", () => w.request(w.ownerA, "GET", "/api/buildings?west=-96.76&south=43.54&east=-96.74&north=43.56"));
    console.log("MX1 city-scale timings (ms):", JSON.stringify(times));
    for (const [name, ms] of Object.entries(times)) expect(ms, name).toBeLessThan(3000);
    // Every building is counted in the zoom-10 tiles that cover the grid, the three from the tests above included; a
    // point on a tile edge can count in both tiles, never in none.
    const nw = tileOf(43.71, -96.96, 10);
    const se = tileOf(43.39, -96.54, 10);
    let total = 0;
    for (let x = nw.x; x <= se.x; x++) {
      for (let y = nw.y; y <= se.y; y++) {
        const t = await tileXY(w, w.ownerA, 10, x, y);
        const clusters = t.vt?.layers.clusters;
        if (!clusters) continue;
        expect(clusters.length).toBeLessThanOrEqual(8 * 8);
        for (let i = 0; i < clusters.length; i++) total += (clusters.feature(i).properties as { n: number }).n;
      }
    }
    expect(total).toBeGreaterThanOrEqual(100_003);
    expect(total).toBeLessThan(100_003 + 2_000);
  }, 300_000);
});
