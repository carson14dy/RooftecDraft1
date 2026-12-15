import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_STORM_REGIONS, listStormRegions } from "../../server/storm/import";
import { freshDatabase, hasDatabase } from "./helpers";

// A60b: the storm import's regions come from the areas (listStormRegions, read by the owner login). Synthetic companies and areas.

describe.skipIf(!hasDatabase)("A60b: the storm import regions", () => {
  let db: Awaited<ReturnType<typeof freshDatabase>>;
  const box = (w: number, s: number, e: number, n: number) => `st_makeenvelope(${w}, ${s}, ${e}, ${n}, 4326)`;
  const area = (company: string, name: string, region: string | null, b: string) =>
    db.pool.query(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, data_region_key)
       values ($1, $2, 'MT', 'America/Denver', -114, 46.9, 11, ${b}, $3)`,
      [company, name, region],
    );

  beforeAll(async () => {
    db = await freshDatabase({ max: 2 });
  });
  afterAll(async () => {
    await db?.drop();
  });

  it("with no area naming a region, is today's Sioux Falls box", async () => {
    expect(await listStormRegions(db.pool)).toEqual(DEFAULT_STORM_REGIONS);
  });

  it("gives one region per key with the union box across companies, and ignores an area with no region", async () => {
    const a = (await db.pool.query("insert into company (name) values ('Synthetic A') returning id")).rows[0].id as string;
    const b = (await db.pool.query("insert into company (name) values ('Synthetic B') returning id")).rows[0].id as string;
    await area(a, "Missoula east", "us-mt-missoula", box(-114.5, 46, -113.2, 47));
    await area(b, "Missoula north", "us-mt-missoula", box(-114.9, 46.5, -114, 48.9));
    await area(a, "Nowhere", null, box(-100, 40, -99, 41));
    const regions = await listStormRegions(db.pool);
    expect(regions.map((r) => r.key)).toEqual(["us-mt-missoula"]);
    // data_region box -114.75,45.95,-113.65,48.45 widened by the areas to -114.9,45.95,-113.2,48.9.
    expect(regions[0]).toEqual({ key: "us-mt-missoula", west: -114.9, south: 45.95, east: -113.2, north: 48.9 });
  });

  it("adds a second region when another area names it", async () => {
    const c = (await db.pool.query("insert into company (name) values ('Synthetic C') returning id")).rows[0].id as string;
    await area(c, "Sioux Falls", "us-sd-sioux-falls", box(-97, 43.4, -96.5, 43.7));
    const regions = await listStormRegions(db.pool);
    expect(regions.map((r) => r.key)).toEqual(["us-mt-missoula", "us-sd-sioux-falls"]);
    expect(regions[1]).toEqual({ key: "us-sd-sioux-falls", west: -97.05, south: 43.35, east: -96.45, north: 43.75 });
  });

  it("lists Sioux Falls once while a company has no areas, and not duplicated", async () => {
    await db.pool.query("insert into company (name) values ('Synthetic D, no areas')");
    const regions = await listStormRegions(db.pool);
    expect(regions.map((r) => r.key)).toEqual(["us-mt-missoula", "us-sd-sioux-falls"]);
  });
});

describe.skipIf(!hasDatabase)("A60b: the storm import regions with a company that has no areas", () => {
  it("adds the Sioux Falls region beside the named ones", async () => {
    const db = await freshDatabase({ max: 2 });
    try {
      const a = (await db.pool.query("insert into company (name) values ('Synthetic E') returning id")).rows[0].id as string;
      await db.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, data_region_key)
         values ($1, 'Missoula', 'MT', 'America/Denver', -114, 46.9, 11, st_makeenvelope(-114.5, 46, -113.2, 47, 4326), 'us-mt-missoula')`,
        [a],
      );
      expect((await listStormRegions(db.pool)).map((r) => r.key)).toEqual(["us-mt-missoula"]);
      await db.pool.query("insert into company (name) values ('Synthetic F, no areas')");
      const regions = await listStormRegions(db.pool);
      expect(regions.map((r) => r.key)).toEqual(["us-mt-missoula", "us-sd-sioux-falls"]);
      expect(regions[1]).toEqual({ key: "us-sd-sioux-falls", west: -97.05, south: 43.35, east: -96.45, north: 43.75 });
    } finally {
      await db.drop();
    }
  });
});
