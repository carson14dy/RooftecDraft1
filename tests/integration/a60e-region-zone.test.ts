import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// A60e: the cut-over from the SPC daily files to the SPC database is midnight the day after the database check holds to, in the data
// region's own time zone (data_region.time_zone), not always Central. Every row is synthetic.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const AT = { [SF]: { lat: 43.55, lng: -96.73 }, [MT]: { lat: 46.872, lng: -113.994 } } as const;
const BOX = { [SF]: "west=-97&south=43.4&east=-96.5&north=43.7", [MT]: "west=-114.2&south=46.7&east=-113.8&north=47" };
// holds_to 2027-06-10: the cut-over is 2027-06-11 00:00 local, 05:00Z in Central (CDT) and 06:00Z in Mountain (MDT).
const HOLDS_TO = "2027-06-10";
const REPORTS = ["2027-06-11T04:30:00Z", "2027-06-11T05:30:00Z", "2027-06-11T06:30:00Z"];

describe.skipIf(!hasDatabase)("A60e: the cut-over uses the data region's time zone", () => {
  let w: World;
  const area: Record<string, string> = {};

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
      const { rows } = await w.pool.query<{ id: string }>(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
         values ($1, $2, $3, 'America/Denver', $4::float8, $5::float8, 11, st_makeenvelope($4::float8 - 0.5, $5::float8 - 0.3, $4::float8 + 0.5, $5::float8 + 0.3, 4326), false, null, $6) returning id`,
        [w.companyA, region === SF ? "Sioux Falls, SD" : "Missoula, MT", region === SF ? "SD" : "MT", p.lng, p.lat, region],
      );
      area[region] = rows[0]!.id;
    }
  }, 180_000);
  afterAll(async () => w?.close());

  const kept = async (region: typeof SF | typeof MT) => {
    const r = await w.request(w.ownerA, "GET", `/api/storms/reports?${BOX[region]}&from=2027-06-09&to=2027-06-12&area=${area[region]}`);
    expect(r.status).toBe(200);
    return (r.body.reports as Array<{ source: string; occurredAt?: string; time?: string }>).filter((x) => x.source === "spc_daily").length;
  };

  it("seeds the two regions' zones", async () => {
    const { rows } = await w.pool.query("select key, time_zone from data_region where key = any($1) order by key", [[SF, MT]]);
    expect(rows).toEqual([{ key: MT, time_zone: "America/Denver" }, { key: SF, time_zone: "America/Chicago" }]);
  });

  it("region_time_zone answers the zone, and America/Chicago for an unknown region", async () => {
    const q = async (k: string | null) => (await w.pool.query("select region_time_zone($1::text) as z", [k])).rows[0].z;
    expect(await q(MT)).toBe("America/Denver");
    expect(await q(SF)).toBe("America/Chicago");
    expect(await q("us-xx-nowhere")).toBe("America/Chicago");
    expect(await q(null)).toBe("America/Chicago");
  });

  it("Sioux Falls cuts over at Central midnight: the daily reports at 05:30Z and 06:30Z stay", async () => {
    expect(await kept(SF)).toBe(2);
  });

  it("Missoula cuts over at Mountain midnight: only the daily report at 06:30Z stays", async () => {
    expect(await kept(MT)).toBe(1);
  });

  it("a time zone that is not an IANA name is refused", async () => {
    await expect(w.pool.query("update data_region set time_zone = 'Mars/Olympus' where key = $1", [MT])).rejects.toThrow(/time_zone_unknown/);
    await expect(w.pool.query("update data_region set time_zone = '' where key = $1", [MT])).rejects.toThrow();
  });
});
