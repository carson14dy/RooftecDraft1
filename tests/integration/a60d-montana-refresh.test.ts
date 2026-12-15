import { CITY_CREDIT } from "@rooftec/domain";
import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { MONTANA_SOURCES } from "../../server/public-sources";
import { missoulaParcelFeature, missoulaPermitFeature, parcelFeature, permitFeature, type MissoulaLayers, type RecordedLayers, recordedLayers, withMissoula } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, newProject, type World } from "./helpers";

// A60d: the Missoula parcel and permit refresh (named fields only), beside the Sioux Falls whole-layer stores. Invented layers only: every
// request goes to a stub, none to Montana or the City.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const MT_CREDIT = "City of Missoula";
const MT_PARCEL_CREDIT = "Montana State Library, Department of Revenue";
const MT_PARCEL_LINE = /^Montana State Library cadastral parcels \(Montana Cadastral Framework\), read \d{4}-\d{2}-\d{2}$/;
const MT_PERMIT_LINE = /^City of Missoula roofing permits \(AddressesWithPermits_mso\), read \d{4}-\d{2}-\d{2}$/;

describe.skipIf(!hasDatabase)("A60d: the Missoula refresh", () => {
  let w: World;
  let sf: RecordedLayers;
  let mt: MissoulaLayers;
  let gc: Member;
  const q = async (sql: string, args: unknown[] = []) => (await w.pool.query(sql, args)).rows;
  const post = (body: unknown) => w.request(w.ownerA, "POST", "/api/city/refresh", body);
  const refresh = async (body: unknown) => {
    const r = await post(body);
    expect(r.status).toBe(202);
    await settleCityRuns();
    return (await w.request(w.ownerA, "GET", `/api/city/refresh/${r.body.run.id}`)).body.run;
  };
  const inTenant = async <T,>(sql: string, args: unknown[] = []): Promise<T[]> => {
    const { withTenant } = await import("../../server/db");
    return withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, async (c) => (await c.query(sql, args)).rows as T[]);
  };

  beforeAll(async () => {
    sf = recordedLayers([permitFeature(1), permitFeature(2)], [parcelFeature(1), parcelFeature(2)]);
    // Roofing rows 1 and 2 (at the same addresses as Sioux Falls 1 and 2), a plumbing row the service's filter drops; parcels 1 to 3 inside the box, 99 far outside it.
    mt = withMissoula(
      sf,
      [missoulaPermitFeature(1), missoulaPermitFeature(2, { RecordStatus: "Issued" }), missoulaPermitFeature(3, { B1_PER_TYPE: "Plumbing" })],
      [missoulaParcelFeature(1), missoulaParcelFeature(2), missoulaParcelFeature(3), missoulaParcelFeature(99, {}, { x: -100, y: 40 })],
    );
    w = await createWorld({ city: sf.deps });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a60d@example.invalid");
  }, 120_000);
  afterAll(async () => w?.close());

  it("a refresh with no region is today's Sioux Falls refresh: the whole layer, outFields=*, the City's lines and the mailing columns", async () => {
    expect(await refresh({ layer: "permits" })).toMatchObject({ state: "done", rowsNew: 2 });
    expect(await refresh({ layer: "parcels" })).toMatchObject({ state: "done", rowsNew: 2 });
    expect(sf.requests.filter((u) => u.includes("/query")).every((u) => u.includes("outFields=*"))).toBe(true);
    expect(await q("select distinct source_line from city_permit where region_key = $1", [SF])).toEqual([{ source_line: expect.stringMatching(/^City of Sioux Falls Building Permits layer, read \d{4}-\d{2}-\d{2}$/) }]);
    expect(await q("select distinct source_line from city_parcel where region_key = $1", [SF])).toEqual([{ source_line: expect.stringMatching(/^City of Sioux Falls parcel layer, read \d{4}-\d{2}-\d{2}$/) }]);
    expect(Number((await q("select count(*) as n from city_parcel where region_key = $1 and own_address is not null", [SF]))[0].n)).toBe(2);
    expect(mt.requests).toEqual([]);
  });

  it("a region no area of the company names is refused, as is an unknown or a malformed one", async () => {
    const r = await post({ layer: "permits", region: MT });
    expect(r.status).toBe(409);
    expect(r.body.error).toBe("not_configured");
    expect((await post({ layer: "permits", region: "us-xx-nowhere" })).status).toBe(409);
    expect((await post({ layer: "permits", region: "NOT A REGION" })).status).toBe(400);
    expect((await w.request(w.ownerA, "GET", "/api/city/status?region=BAD!")).status).toBe(400);
    expect(mt.requests).toEqual([]);
    expect(await q("select 1 from city_refresh_run where region_key = $1", [MT])).toEqual([]);
  });

  it("only an Owner or an Admin refreshes: a General contractor and Crew are refused", async () => {
    for (const m of [gc, w.crewA, w.estimatorA]) expect((await w.request(m, "POST", "/api/city/refresh", { layer: "permits", region: MT })).status).toBeGreaterThanOrEqual(400);
  });

  it("the Missoula parcels and permits are stored under us-mt-missoula with Montana source lines, no mailing columns and named fields only", async () => {
    await q(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
       values ($1, 'Missoula, MT', 'MT', 'America/Denver', -113.994, 46.872, 11.5, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), true, null, $2)`, [w.companyA, MT]);
    const parcels = await refresh({ layer: "parcels", region: MT });
    expect(parcels).toMatchObject({ state: "done", rowsRead: 3, rowsNew: 3 });
    const permits = await refresh({ layer: "permits", region: MT });
    expect(permits).toMatchObject({ state: "done", rowsRead: 2, rowsNew: 2 });
    expect(await q("select region_key, area_id is not null as has_area from city_refresh_run where id = any($1) order by layer", [[parcels.id, permits.id]])).toEqual([
      { region_key: MT, has_area: true }, { region_key: MT, has_area: true },
    ]);

    expect(await q("select object_id::int as id, parcel_id, county, address, owner_name1 from city_parcel where region_key = $1 order by object_id", [MT])).toEqual([
      { id: 1, parcel_id: "SYN-MT-P00001", county: "Synthetic", address: "1 Example Rd", owner_name1: "SYNTHETIC MT OWNER 1" },
      { id: 2, parcel_id: "SYN-MT-P00002", county: "Synthetic", address: "2 Example Rd", owner_name1: "SYNTHETIC MT OWNER 2" },
      { id: 3, parcel_id: "SYN-MT-P00003", county: "Synthetic", address: "3 Example Rd", owner_name1: "SYNTHETIC MT OWNER 3" },
    ]);
    expect(await q("select count(*)::int as n from city_parcel where region_key = $1 and (own_address is not null or own_city is not null or own_state is not null or own_zip is not null or own_zip2 is not null or owner_name2 is not null or county_id is not null or legal is not null)", [MT])).toEqual([{ n: 0 }]);
    expect(await q("select distinct source_line from city_parcel where region_key = $1", [MT])).toEqual([{ source_line: expect.stringMatching(MT_PARCEL_LINE) }]);
    expect(await q("select permit_number, permit_type, status, work_class, contractor_name is null as no_contractor, issued_ms is null as no_issued, applied_ms is not null as has_applied, address from city_permit where region_key = $1 order by object_id", [MT])).toEqual([
      { permit_number: "SYN-B-00001", permit_type: "Roofing", status: "Final", work_class: null, no_contractor: true, no_issued: true, has_applied: true, address: "101 Synthetic Ave" },
      { permit_number: "SYN-B-00002", permit_type: "Roofing", status: "Issued", work_class: null, no_contractor: true, no_issued: true, has_applied: true, address: "102 Synthetic Ave" },
    ]);
    expect(await q("select distinct source_line from city_permit where region_key = $1", [MT])).toEqual([{ source_line: expect.stringMatching(MT_PERMIT_LINE) }]);

    // Only the named fields are in the stored raw records.
    const keys = (await q("select distinct jsonb_object_keys(raw) as k from city_parcel where region_key = $1", [MT])).map((r) => r.k as string);
    expect(keys.every((k) => (MONTANA_SOURCES[MT].parcels.fields as readonly string[]).includes(k))).toBe(true);
    const pkeys = (await q("select distinct jsonb_object_keys(raw) as k from city_permit where region_key = $1", [MT])).map((r) => r.k as string);
    expect(pkeys.every((k) => (MONTANA_SOURCES[MT].permits.fields as readonly string[]).includes(k))).toBe(true);
    expect(JSON.stringify(await q("select raw from city_permit where region_key = $1", [MT]))).not.toMatch(/Phone|Email|000-000|DescriptionOfWork/);
    expect(await q("select region_key, layer, row_count::int as n from city_source where region_key = $1 order by layer", [MT])).toEqual([
      { region_key: MT, layer: "parcels", n: 3 }, { region_key: MT, layer: "permits", n: 2 },
    ]);
  });

  it("the requests to the Montana services named their fields (never outFields=*), the filter and the region's box", () => {
    const queries = mt.requests.filter((u) => new URL(u).pathname.endsWith("/query"));
    expect(queries.length).toBeGreaterThanOrEqual(2);
    expect(mt.requests.some((u) => u.includes("outFields=*"))).toBe(false);
    for (const u of queries) expect(new URL(u).searchParams.get("outFields")).toMatch(/^OBJECTID,/);
    const parcelQ = queries.filter((u) => u.includes("/parcels/"));
    const permitQ = queries.filter((u) => u.includes("/permits/"));
    for (const u of parcelQ) expect(new URL(u).searchParams.get("geometry")).toBe("-114.75,45.95,-113.65,48.45");
    // The first page is the filter alone; the page after it (a named source ends only on an empty page) adds the keyset.
    expect(new URL(permitQ[0]!).searchParams.get("where")).toBe("(B1_PER_TYPE = 'Roofing')");
    for (const u of permitQ) {
      expect(new URL(u).searchParams.get("where")).toMatch(/^\(B1_PER_TYPE = 'Roofing'\)( AND OBJECTID > \d+)?$/);
      expect(new URL(u).searchParams.has("geometry")).toBe(false);
    }
  });

  it("Sioux Falls rows and lines are untouched by the Missoula refresh, and each region's status line counts its own rows", async () => {
    expect(await q("select object_id::int as id from city_permit where region_key = $1 order by object_id", [SF])).toEqual([{ id: 1 }, { id: 2 }]);
    expect(Number((await q("select count(*) as n from city_parcel where region_key = $1 and own_address is not null", [SF]))[0].n)).toBe(2);
    expect((await q("select distinct source_line from city_permit where region_key = $1", [SF]))[0].source_line).toMatch(/^City of Sioux Falls Building Permits layer, read/);
    const sfStatus = (await w.request(w.ownerA, "GET", "/api/city/status")).body;
    expect(sfStatus.permits.store).toMatchObject({ rowCount: 2, storedRows: 2 });
    expect(sfStatus.credit).toBe(CITY_CREDIT);
    const mtStatus = (await w.request(w.ownerA, "GET", `/api/city/status?region=${MT}`)).body;
    expect(mtStatus.permits.store).toMatchObject({ rowCount: 2, storedRows: 2 });
    expect(mtStatus.parcels.store).toMatchObject({ rowCount: 3, storedRows: 3 });
    expect(mtStatus.credit).toBe(MT_CREDIT);
  });

  it("reads take an optional region: without it both regions' rows at an address, with it one region's, each with its own credit", async () => {
    const both = (await w.request(w.ownerA, "GET", "/api/city/permits?address=101 Synthetic Ave")).body;
    expect(both.permits.map((p: any) => p.regionKey ?? SF).sort()).toEqual([MT, SF]);
    const sfOnly = (await w.request(w.ownerA, "GET", `/api/city/permits?address=101 Synthetic Ave&region=${SF}`)).body;
    expect(sfOnly.permits).toHaveLength(1);
    expect(sfOnly.permits[0]).toMatchObject({ credit: CITY_CREDIT });
    expect(sfOnly.permits[0].regionKey).toBeUndefined();
    expect(sfOnly.credit).toBe(CITY_CREDIT);
    const mtOnly = (await w.request(w.ownerA, "GET", `/api/city/permits?address=101 Synthetic Ave&region=${MT}`)).body;
    expect(mtOnly.permits).toHaveLength(1);
    expect(mtOnly.permits[0]).toMatchObject({ permitNumber: "SYN-B-00001", regionKey: MT, credit: MT_CREDIT, contractorName: null });
    expect(mtOnly.permits[0].sourceLine).toMatch(MT_PERMIT_LINE);
    expect(mtOnly.credit).toBe(MT_CREDIT);
    expect((await w.request(w.ownerA, "GET", `/api/city/permits/SYN-B-00001?region=${MT}`)).body.permits).toHaveLength(1);
    expect((await w.request(w.ownerA, "GET", "/api/city/permits/SYN-B-00001")).body.permits).toHaveLength(2);
    expect((await w.request(w.ownerA, "GET", `/api/city/permits/SYN-B-00003?region=${MT}`)).status).toBe(404);
  });

  // Areas 6b (Carson, 2026-12-15, recommended answer approved): a Missoula Roofing row at "Final" dates the roof by its RecordStatusDate.
  it("the roof age for Missoula reads a Final Roofing row by its status date; with no such row it is unknown with Missoula's own reason; Sioux Falls keeps its words", async () => {
    const mtAge = (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=101 Synthetic Ave&region=${MT}`)).body;
    expect(mtAge.permitsRead).toBe(1);
    expect(mtAge.unknownReason).toBeNull();
    expect(mtAge.label).toBe("inferred");
    expect(mtAge.roofAge).toMatchObject({ permitNumber: "SYN-B-00001", basis: "roof permit", flag: null });
    expect(mtAge.roofAge.roofYear).toBeGreaterThan(2000);
    const none = (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=555 Nowhere Ln&region=${MT}`)).body;
    expect(none.roofAge).toBeNull();
    expect(none.unknownReason).toBe("no City of Missoula roofing permit reads Final or Finaled with its status date; the work may be unpermitted, older or outside the City");
    const sfAge = (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=555 Nowhere Ln&region=${SF}`)).body;
    expect(sfAge.roofAge).toBeNull();
    expect(sfAge.unknownReason).not.toBe(none.unknownReason);
  });

  it("two regions' parcels with the same OBJECTID are read apart by the key lookup", async () => {
    // Parcel 1 of each region: Sioux Falls' near (-96.699, 43.55), Missoula's near (-113.989, 46.87). Both are OBJECTID 1.
    const mtPoint = [-113.9889, 46.8701];
    const sfPoint = [-96.6989, 43.5501];
    expect(await inTenant("select * from city_parcel_keys_at($1, $2)", mtPoint)).toEqual([{ region_key: MT, object_id: "1" }]);
    expect(await inTenant("select * from city_parcel_keys_at($1, $2)", sfPoint)).toEqual([{ region_key: SF, object_id: "1" }]);
    // The old object_id-only join is what the keys replace: it pairs the Missoula point with both regions' parcel 1.
    expect(await inTenant<{ region_key: string }>("select v.region_key from city_parcel_site v join city_parcel_at($1, $2) o(object_id) on v.object_id = o.object_id order by 1", mtPoint)).toEqual([{ region_key: MT }, { region_key: SF }]);
    expect(await inTenant<{ region_key: string }>("select v.region_key from city_parcel_site v join city_parcel_keys_at($1, $2) o on v.region_key = o.region_key and v.object_id = o.object_id", mtPoint)).toEqual([{ region_key: MT }]);
    expect(await inTenant("select city_regions_at($1, $2) as r", mtPoint)).toEqual([{ r: [MT] }]);
    expect(await inTenant("select city_regions_at($1, $2) as r", [0, 0])).toEqual([{ r: null }]);
  });

  it("the owner's name goes to Owner/Admin and Sales; the General contractor gets none and Crew is refused; mailing is empty for Montana", async () => {
    const tag = `/api/city/parcels?tag=SYN-MT-P00001&region=${MT}`;
    const owner = await w.request(w.ownerA, "GET", tag);
    expect(owner.body.parcels[0]).toMatchObject({ regionKey: MT, ownerNames: ["SYNTHETIC MT OWNER 1"], credit: MT_PARCEL_CREDIT, mailingAddress: { line: null, city: null, state: null, zip: null } });
    expect(owner.body.parcels[0].sourceLine).toMatch(MT_PARCEL_LINE);
    const sales = await w.request(w.estimatorA, "GET", tag);
    expect(sales.body.parcels[0].ownerNames).toEqual(["SYNTHETIC MT OWNER 1"]);
    expect(sales.body.parcels[0].mailingAddress).toBeUndefined();
    const contractor = await w.request(gc, "GET", tag);
    expect(contractor.status).toBe(200);
    expect(contractor.body.parcels).toHaveLength(1);
    expect(JSON.stringify(contractor.body)).not.toMatch(/SYNTHETIC MT OWNER|ownerNames|mailingAddress/);
    expect((await w.request(w.crewA, "GET", tag)).status).toBeGreaterThanOrEqual(400);
    expect((await w.request(w.crewA, "GET", `/api/city/parcels/SYN-MT-P00001?region=${MT}`)).status).toBeGreaterThanOrEqual(400);
    expect((await w.request(w.ownerA, "GET", `/api/city/parcels/SYN-MT-P00001?region=${MT}`)).body.parcel.credit).toBe(MT_PARCEL_CREDIT);
    expect((await w.request(w.ownerA, "GET", `/api/city/parcels/SYN-MT-P00001?region=${SF}`)).status).toBe(404);
  });

  it("a failed Missoula run resumes against the Missoula source, from the run's own region", async () => {
    const id = (await q(
      `insert into city_refresh_run (company_id, layer, started_by, region_key, state, failure) values ($1, 'parcels', $2, $3, 'failed', 'the service did not answer') returning id`,
      [w.companyA, w.ownerA.userId, MT]))[0].id as string;
    const before = mt.requests.length;
    const r = await w.request(w.ownerA, "POST", `/api/city/refresh/${id}/resume`);
    expect(r.status).toBe(202);
    await settleCityRuns();
    expect((await w.request(w.ownerA, "GET", `/api/city/refresh/${id}`)).body.run).toMatchObject({ state: "done", rowsRead: 3 });
    expect(mt.requests.length).toBeGreaterThan(before);
    expect(mt.requests.some((u) => u.includes("outFields=*"))).toBe(false);
    expect(Number((await q("select count(*) as n from city_parcel where region_key = $1", [MT]))[0].n)).toBe(3);
  });

  it("a named source ends a run only on an empty page: a short page without exceededTransferLimit asks for the next one, and no row is lost", async () => {
    const before = mt.requests.length;
    expect(await refresh({ layer: "parcels", region: MT })).toMatchObject({ state: "done", rowsRead: 3 });
    const asked = mt.requests.slice(before).filter((u) => u.includes("/parcels/") && new URL(u).pathname.endsWith("/query"));
    expect(asked).toHaveLength(2);
    expect(new URL(asked[1]!).searchParams.get("where")).toMatch(/OBJECTID > 3/);
    expect(Number((await q("select count(*) as n from city_parcel where region_key = $1", [MT]))[0].n)).toBe(3);
    // The Sioux Falls whole-layer rule is unchanged: the short page ends the run at once.
    const sfBefore = sf.requests.length;
    expect(await refresh({ layer: "permits" })).toMatchObject({ state: "done", rowsRead: 2 });
    expect(sf.requests.slice(sfBefore).filter((u) => u.startsWith("https://synthetic.invalid/city/permits/") && new URL(u).pathname.endsWith("/query"))).toHaveLength(1);
  });

  it("a lookup for a job with no data region keeps two regions' permits that share an OBJECTID apart", async () => {
    const job = await newProject(w, w.ownerA, "101 Synthetic Ave");
    expect((await q("select object_id::int as id, region_key from city_permit where address = '101 Synthetic Ave' order by region_key"))).toEqual([{ id: 1, region_key: MT }, { id: 1, region_key: SF }]);
    const r = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/permit-lookup`, { storedOnly: true });
    expect(r.status).toBe(200);
    expect(r.body.results).toHaveLength(2);
  });

  it("the stored field lists equal the registry's", async () => {
    const rows = await q("select region_key, layer, fields from data_source where not whole_layer order by layer");
    expect(rows).toEqual([
      { region_key: MT, layer: "parcels", fields: [...MONTANA_SOURCES[MT].parcels.fields] },
      { region_key: MT, layer: "permits", fields: [...MONTANA_SOURCES[MT].permits.fields] },
    ]);
  });
});

// A60d review: the storm walk list reads its roof part by region. Invented buildings, parcels and hail reports in two regions.
describe.skipIf(!hasDatabase)("A60d: the storm walk list by region", () => {
  const DAY = "2026-06-10";
  const SF_AT = { lat: 43.55, lng: -96.73 };
  const MT_AT = { lat: 46.87, lng: -113.99 };
  let w: World;
  const ids: Record<string, string> = {};

  async function building(name: string, p: { lat: number; lng: number }, region: string, address: string, objectId: number) {
    const b = { lat: p.lat + 0.0004, lng: p.lng + 0.0008 };
    ids[name] = (await w.pool.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ($4, 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`,
      [randomUUID(), b.lat, b.lng, region])).rows[0]!.id;
    await w.pool.query(
      `insert into city_parcel (region_key, object_id, parcel_id, address, outline, raw, data_as_of, source_line)
       values ($1, $2, $3, $4, st_multi(st_makeenvelope($6::float8 - 0.00015, $5::float8 - 0.00015, $6::float8 + 0.00015, $5::float8 + 0.00015, 4326)), '{}', current_date, 'synthetic line')`,
      [region, objectId, `SYN-WALK-${name}`, address, b.lat, b.lng]);
  }
  const report = (p: { lat: number; lng: number }) => w.pool.query(
    `insert into storm_report (region_key, source, source_key, kind, occurred_at, magnitude, unit, location, preliminary)
     values ($4, 'spc_daily', $1, 'hail', $2, 1.75, 'in', st_setsrid(st_makepoint($3, $5), 4326)::geography, true)`,
    [`walk-${randomUUID()}`, `${DAY}T22:00:00Z`, p.lng, p.lat < 45 ? "us-sd-sioux-falls" : "us-mt-missoula", p.lat]);
  const run = (region: string) => w.pool.query("insert into city_refresh_run (region_key, company_id, layer, started_by, state, pages, rows_read, rows_new, data_as_of, finished_at) values ($3, $1, 'permits', $2, 'done', 1, 1, 1, '2026-12-01', now())", [w.companyA, w.ownerA.userId, region]);
  // The walk list reads one region: the request's area (A60b). Each region's list is asked for by its own area.
  const areas: Record<string, string> = {};
  const list = async (region: string) => {
    const r = await w.request(w.ownerA, "GET", `/api/canvass/storm-walk-list?day=${DAY}&area=${areas[region]}`);
    expect(r.status).toBe(200);
    return new Map<string, { score: number | null; parts: Array<{ points: number | null; label: string }> }>(r.body.rows.map((x: { buildingId: string }) => [Object.keys(ids).find((k) => ids[k] === x.buildingId)!, x]));
  };

  beforeAll(async () => {
    w = await createWorld({});
    for (const [region, name, state, zone, lon, lat, box] of [
      [SF, "Sioux Falls, SD", "SD", "America/Chicago", -96.73, 43.545, [-97.05, 43.35, -96.45, 43.75]],
      [MT, "Missoula, MT", "MT", "America/Denver", -113.994, 46.872, [-114.75, 45.95, -113.65, 48.45]],
    ] as const) {
      areas[region] = (await w.pool.query<{ id: string }>(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, data_region_key)
         values ($1, $2, $3, $4, $5, $6, 11.5, st_makeenvelope($7, $8, $9, $10, 4326), $11, $12) returning id`,
        [w.companyA, name, state, zone, lon, lat, ...box, region === MT, region])).rows[0]!.id;
    }
    await report(SF_AT);
    await report(MT_AT);
    await building("sf", SF_AT, SF, "100 Walk Ave", 7001);
    await building("mt", MT_AT, MT, "100 Walk Ave", 7001);
  }, 120_000);
  afterAll(async () => w?.close());

  it("a region with no completed permits run is not searched: the Sioux Falls building stays unknown while only Missoula was read", async () => {
    await run(MT);
    const rows = await list(SF);
    expect(rows.get("sf")).toMatchObject({ score: null });
    expect(rows.get("sf")!.parts[1]).toMatchObject({ points: null });
  });

  it("with the Sioux Falls run done, a Sioux Falls building with no Roof permit is 'no City record', a Missoula one is unknown (its permit rules are not set)", async () => {
    await run(SF);
    const sf = await list(SF);
    expect(sf.get("sf")).toMatchObject({ score: 63 });
    expect(sf.get("sf")!.parts[1]!.label).toBe("no City roof record since 2015");
    expect(sf.has("mt")).toBe(false);
    const mt = await list(MT);
    expect(mt.get("mt")).toMatchObject({ score: null });
    expect(mt.get("mt")!.parts[1]).toMatchObject({ points: null });
    expect(mt.has("sf")).toBe(false);
  });

  it("one building outside every data_region box does not unscope the reads: another region's Roof permit at the same address never dates a Sioux Falls building", async () => {
    // 44.5 N lies outside every region's box (Sioux Falls' tops out at 43.75, Missoula's is 1,000 km west), yet the building is Sioux Falls' by its region_key.
    const FAR_AT = { lat: 44.5, lng: -96.73 };
    await building("far", FAR_AT, SF, "100 Walk Ave", 7002);
    await report(FAR_AT);
    expect((await w.pool.query("select city_regions_at($1, $2) as r", [FAR_AT.lng + 0.0008, FAR_AT.lat + 0.0004])).rows[0].r).toBeNull();
    // A finished Roof permit in the Missoula store at the same address, no point: it would date the roof if the permit read were unscoped.
    await w.pool.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, issued_ms, finalized_ms, raw, data_as_of, source_line)
       values ($1, 990101, 'SYN-WALK-MT-ROOF', 'Residential Building', 'Reshingle', 'Finaled', '100 Walk Ave', 1704067200000, 1704110400000, '{}', current_date, 'synthetic line')`, [MT]);
    const sf = await list(SF);
    expect(sf.has("far")).toBe(true);
    expect(sf.get("sf")).toMatchObject({ score: 63 });
    expect(sf.get("sf")!.parts[1]!.label).toBe("no City roof record since 2015");
    expect(sf.get("far")).toMatchObject({ score: 63 });
    expect(sf.get("far")!.parts[1]!.label).toBe("no City roof record since 2015");
  });

  it("the drawer of a building outside every box reads its own region's permits only", async () => {
    const r = await w.request(w.ownerA, "GET", `/api/maps/buildings/${ids.far}/drawer`);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain("SYN-WALK-MT-ROOF");
    // The same address read by the Missoula building, in the Missoula region, does find that permit.
    const mt = await w.request(w.ownerA, "GET", `/api/maps/buildings/${ids.mt}/drawer`);
    expect(mt.status).toBe(200);
    expect(JSON.stringify(mt.body)).toContain("SYN-WALK-MT-ROOF");
  });
});
