import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// A60e: the cut-over from the SPC daily files to the SPC database is midnight the day after the database check holds to, in the data
// region's own time zone, not always Central. a60e-region-zone.test.ts holds the storm reports route; this file holds the other three
// readers of the same rule: the building drawer, the watched ring and the storm walk list. Every row is synthetic.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const AT = { [SF]: { lat: 43.55, lng: -96.73 }, [MT]: { lat: 46.872, lng: -113.994 } } as const;
// holds_to 2027-06-10: the cut-over is 2027-06-11 00:00 local, 05:00Z in Central (CDT) and 06:00Z in Mountain (MDT).
const HOLDS_TO = "2027-06-10";
const REPORTS = ["2027-06-11T04:30:00Z", "2027-06-11T05:30:00Z", "2027-06-11T06:30:00Z"];
// A storm day runs 12:00 UTC to 12:00 UTC and is named by the day it starts: all three reports are on 2027-06-10.
const DAY = "2027-06-10";

describe.skipIf(!hasDatabase)("A60e: the building drawer, the watched ring and the walk list use the data region's time zone", () => {
  let w: World;
  const area: Record<string, string> = {};
  const building: Record<string, string> = {};
  const property: Record<string, string> = {};

  beforeAll(async () => {
    w = await createWorld();
    for (const region of [SF, MT] as const) {
      const p = AT[region];
      for (const at of REPORTS) {
        await w.pool.query(
          `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
           values ($1, 'spc_daily', $2, 'hail', $3, 1.0, 'in', st_setsrid(st_makepoint($5, $4), 4326)::geography, true)`,
          [region, `${region}-${at}-${randomUUID()}`, at, p.lat, p.lng],
        );
      }
      await w.pool.query("insert into storm_source_check (region_key, source, checked_at, ok, holds_from, holds_to) values ($1, 'spc_database', now(), true, '2000-01-01', $2)", [region, HOLDS_TO]);
      const a = await w.pool.query<{ id: string }>(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
         values ($1, $2, $3, 'America/Denver', $4::float8, $5::float8, 11, st_makeenvelope($4::float8 - 0.5, $5::float8 - 0.3, $4::float8 + 0.5, $5::float8 + 0.3, 4326), false, null, $6) returning id`,
        [w.companyA, region === SF ? "Sioux Falls, SD" : "Missoula, MT", region === SF ? "SD" : "MT", p.lng, p.lat, region],
      );
      area[region] = a.rows[0]!.id;
      const b = await w.pool.query<{ id: string }>(
        `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
         values ($1, 'usa_structures', $2, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($4, $3), 4326),
                 st_multi(st_makeenvelope($4 - 0.0001, $3 - 0.0001, $4 + 0.0001, $3 + 0.0001, 4326)), 'synthetic', now()) returning id`,
        [region, randomUUID(), p.lat, p.lng],
      );
      building[region] = b.rows[0]!.id;
      const pr = await w.pool.query<{ id: string }>(
        `insert into property (company_id, address_line, city, normalized_address, location, location_source, location_label)
         values ($1, $2, 'Synthetic', lower($2), st_setsrid(st_makepoint($3, $4), 4326)::geography, 'manual_pin', 'entered') returning id`,
        [w.companyA, `1 Zone Test Ave ${region}`, p.lng, p.lat],
      );
      property[region] = pr.rows[0]!.id;
      const watch = await w.request(w.ownerA, "POST", "/api/maps/watched", { propertyId: property[region] });
      expect(watch.status, JSON.stringify(watch.body)).toBe(201);
    }
  }, 180_000);
  afterAll(async () => w?.close());

  it("the building drawer: Sioux Falls keeps both daily reports after Central midnight, Missoula only the one after Mountain midnight", async () => {
    const hailOn = async (region: typeof SF | typeof MT) => {
      const r = await w.request(w.ownerA, "GET", `/api/maps/buildings/${building[region]}/drawer`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return (r.body.storm.days as Array<{ day: string; hail: number }>).find((d) => d.day === DAY)?.hail;
    };
    expect(await hailOn(SF)).toBe(2);
    expect(await hailOn(MT)).toBe(1);
  });

  it("the watched ring: Sioux Falls counts two daily reports at its address, Missoula one at its own", async () => {
    const countAt = async (region: typeof SF | typeof MT) => {
      const r = await w.request(w.ownerA, "GET", `/api/maps/watched?day=${DAY}&area=${area[region]}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return (r.body.addresses as Array<{ propertyId: string; reports: number }>).find((a) => a.propertyId === property[region])?.reports;
    };
    expect(await countAt(SF)).toBe(2);
    expect(await countAt(MT)).toBe(1);
  });

  it("the storm walk list: Sioux Falls reads two daily reports, Missoula one", async () => {
    const used = async (region: typeof SF | typeof MT) => {
      const r = await w.request(w.ownerA, "GET", `/api/canvass/storm-walk-list?day=${DAY}&area=${area[region]}`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.reportsUsed as { hail: number; wind: number };
    };
    expect((await used(SF)).hail).toBe(2);
    expect((await used(MT)).hail).toBe(1);
  });
});
