import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { noticeStormDay } from "../../server/map/watched";
import { createWorld, hasDatabase, type World } from "./helpers";

// A60b (migration 200): the storm-day notice is sent once per area and day, counting only that area's watched addresses and its
// region's hail reports. An area with no data region has no storm data and is never told. A company with no areas is told once, as before.
// Every address, report and person is synthetic.

const SF = "us-sd-sioux-falls";
const MSLA = "us-mt-missoula";
const SF_POINT = { lon: -96.7, lat: 43.5 };
const MSLA_POINT = { lon: -114.0, lat: 46.87 };
const BILLINGS_POINT = { lon: -108.5, lat: 45.78 };
const DAY = "2025-07-09"; // a report at 22:00 UTC on the 9th belongs to it
const DAY2 = "2025-07-20";
const DAY3 = "2025-08-02";
const UNLOCATED_POINT = { lon: -113.69, lat: 46.87 }; // just east of the Missoula box (-114.3 to -113.7): no area holds it, so the address is untagged
const AT = (day: string) => `${day}T22:00:00Z`;

describe.skipIf(!hasDatabase)("A60b: the storm-day notice per area", () => {
  let w: World;
  let sfArea: string;
  let mslaArea: string;
  let billingsArea: string;
  let seq = 0;
  const q = async (sql: string, args: unknown[] = []) => (await w.pool.query(sql, args)).rows;

  const area = async (name: string, state: string, tz: string, p: { lon: number; lat: number }, region: string | null, isDefault: boolean) =>
    (await q(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, data_region_key)
       values ($1, $2, $3, $4, $5::float8, $6::float8, 11, st_makeenvelope($5::float8 - 0.3, $6::float8 - 0.2, $5::float8 + 0.3, $6::float8 + 0.2, 4326), $7, $8) returning id`,
      [w.companyA, name, state, tz, p.lon, p.lat, isDefault, region],
    ))[0].id as string;
  /** A watched address (on) at a point; `areaId` null leaves the tag to the database's fill rule. */
  const watched = async (company: string, address: string, p: { lon: number; lat: number }, areaId: string | null) => {
    const prop = (await q(
      `insert into property (company_id, address_line, city, normalized_address, location, location_source, location_label)
       values ($1, $2, 'Synthetic', lower($2), st_setsrid(st_makepoint($3, $4), 4326)::geography, 'manual_pin', 'entered') returning id`,
      [company, address, p.lon, p.lat],
    ))[0].id as string;
    const id = (await q("insert into watched_address (company_id, property_id, area_id) values ($1, $2, $3) returning id", [company, prop, areaId]))[0].id as string;
    await q("insert into watched_address_event (company_id, watched_address_id, kind) values ($1, $2, 'started')", [company, id]);
    return id;
  };
  const hail = async (region: string, day: string, p: { lon: number; lat: number }) => {
    seq += 1;
    await q(
      `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary, office)
       values ($1, 'spc_daily', $2, 'hail', $3, 1.75, 'in', st_setsrid(st_makepoint($4, $5), 4326)::geography, true, 'XXX')`,
      [region, `spc_daily:a60b:${day}:${seq}`, AT(day), p.lon, p.lat],
    );
  };
  const ring = async (day: string, areaId?: string) => {
    const r = await w.request(w.ownerA, "GET", `/api/maps/watched?day=${day}${areaId ? `&area=${areaId}` : ""}`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return (r.body.addresses as Array<{ addressLine: string }>).map((a) => a.addressLine).sort();
  };
  const notices = async (m: { email: string }) => ((await w.request(m as never, "GET", "/api/notifications")).body.items as Array<{ kind: string }>).filter((i) => i.kind === "storm_day");
  const rows = (company: string) =>
    q("select area_id, watched_count from storm_day_notice_sent where company_id = $1 and storm_day = $2::date order by watched_count, area_id", [company, DAY]);

  beforeAll(async () => {
    w = await createWorld();
    mslaArea = await area("Missoula, MT", "MT", "America/Denver", MSLA_POINT, MSLA, true);
    sfArea = await area("Sioux Falls, SD", "SD", "America/Chicago", SF_POINT, SF, false);
    billingsArea = await area("Billings, MT", "MT", "America/Denver", BILLINGS_POINT, null, false);
    await watched(w.companyA, "1 Sioux Falls Test Ave", SF_POINT, sfArea);
    await watched(w.companyA, "2 Missoula Test Ave", MSLA_POINT, mslaArea);
    await watched(w.companyA, "3 Stray Test Ave", SF_POINT, mslaArea); // at the Sioux Falls point, but tagged Missoula
    await watched(w.companyA, "4 Billings Test Ave", SF_POINT, billingsArea); // an area with no data region
    await watched(w.companyB, "5 No Area Test Ave", SF_POINT, null); // company B has no areas
    await watched(w.companyA, "6 Untagged Test Ave", UNLOCATED_POINT, null); // company A has areas, but no box holds this point: area_id stays null
    await hail(SF, DAY, SF_POINT);
    await hail(MSLA, DAY, MSLA_POINT);
    await hail(SF, DAY2, MSLA_POINT); // a Sioux Falls region report at the Missoula point: Missoula's ring must not see it
    await hail(MSLA, DAY3, UNLOCATED_POINT);
  }, 120_000);
  afterAll(async () => w?.close());

  it("each region's ring counts only its own region's reports", async () => {
    expect(await ring(DAY, sfArea)).toEqual(["1 Sioux Falls Test Ave", "3 Stray Test Ave", "4 Billings Test Ave"]); // a request reads one region; the tag does not filter it
    expect(await ring(DAY, mslaArea)).toEqual(["2 Missoula Test Ave"]);
    expect(await ring(DAY2, mslaArea)).toEqual([]); // the Sioux Falls region's report at the Missoula point is not Missoula's
  });

  it("an area with no data region has an empty ring, never Sioux Falls", async () => {
    expect(await ring(DAY, billingsArea)).toEqual([]);
  });

  it("another company's area is refused", async () => {
    const r = await w.request(w.ownerB, "GET", `/api/maps/watched?day=${DAY}&area=${mslaArea}`);
    expect(r.status).toBe(400);
  });

  it("sends one notice per area and day, counting that area's watched addresses; a second run sends none", async () => {
    expect(await noticeStormDay(w.pool, DAY)).toBe(3); // A: Sioux Falls and Missoula; B: no areas. Billings has no data region: not told
    const byArea = (await rows(w.companyA)).sort((x, y) => String(x.area_id).localeCompare(String(y.area_id)));
    expect(byArea).toEqual([
      { area_id: sfArea, watched_count: 1 }, // the stray address is tagged Missoula and the Billings one has no region
      { area_id: mslaArea, watched_count: 1 }, // the Missoula report is near only the Missoula address
    ].sort((x, y) => x.area_id.localeCompare(y.area_id)));
    expect(await rows(w.companyB)).toEqual([{ area_id: null, watched_count: 1 }]);
    expect(await notices(w.ownerA)).toHaveLength(2);
    expect(await notices(w.ownerB)).toHaveLength(1);
    expect(await noticeStormDay(w.pool, DAY)).toBe(0);
    expect(await notices(w.ownerA)).toHaveLength(2);
    expect(await notices(w.ownerB)).toHaveLength(1);
  });

  it("a day with only another region's report near an area's addresses tells that area nothing", async () => {
    expect(await noticeStormDay(w.pool, DAY2)).toBe(0);
    expect(await q("select 1 from storm_day_notice_sent where storm_day = $1::date", [DAY2])).toEqual([]);
  });

  it("a watched address tagged with no area is counted in the notice of the region whose report is near it", async () => {
    expect((await q("select wa.area_id from watched_address wa join property p on p.id = wa.property_id where p.address_line = '6 Untagged Test Ave'"))[0].area_id).toBeNull();
    expect(await noticeStormDay(w.pool, DAY3)).toBe(1); // Missoula only: the Sioux Falls region has no report that day
    expect(await q("select area_id, watched_count from storm_day_notice_sent where company_id = $1 and storm_day = $2::date", [w.companyA, DAY3])).toEqual([
      { area_id: mslaArea, watched_count: 1 },
    ]);
  });

  it("the key treats a null area as one value: a company with no areas cannot be marked twice for a day", async () => {
    await expect(q("insert into storm_day_notice_sent (company_id, storm_day, watched_count) values ($1, $2::date, 1)", [w.companyB, DAY])).rejects.toThrow(/unique|duplicate/i);
  });
});
