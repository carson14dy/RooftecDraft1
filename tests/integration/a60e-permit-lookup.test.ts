import { randomBytes } from "node:crypto";

import { NO_PERMIT_SOURCE } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { regionExtent } from "../../server/city-routes";
import { CITY_FIELDS } from "../../server/permit-lookup";
import { MONTANA_SOURCES } from "../../server/public-sources";
import {
  DATE_ONLY_EPOCH, missoulaParcelFeature, missoulaPermitFeature, type MissoulaLayers, permitFeature, permitNumber, type RecordedLayers, recordedLayers, SYNTHETIC_MT_PARCELS_URL,
  SYNTHETIC_MT_PERMITS_URL, withMissoula,
} from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";

// A60e: the permit lookup per area. A Missoula job reads its stored Missoula copy and asks the City of Missoula's own layer (named fields only, the
// source's own filter); Sioux Falls is unchanged; a region with no permits source asks nothing. Invented layers only: every request goes to a stub.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const MT_FIELDS = "OBJECTID,RecordID,B1_PER_TYPE,RecordStatus,RecordStatusDate,ApplicationDate,Address";

describe.skipIf(!hasDatabase)("A60e: the permit lookup per area", () => {
  let w: World;
  let sf: RecordedLayers;
  let mt: MissoulaLayers;
  let gc: Member;
  let missoulaArea = "";
  let bozemanArea = "";
  let siouxArea = "";
  let j102 = "";
  const key = (p: string) => `${p}-${randomBytes(6).toString("hex")}`;
  const post = (m: Member, path: string, body: unknown = {}) => w.request(m, "POST", path, body);
  const refresh = async (body: unknown) => {
    expect((await post(w.ownerA, "/api/city/refresh", body)).status).toBe(202);
    await settleCityRuns();
  };
  async function job(addressLine: string, city: string, state: string, areaId: string | null): Promise<string> {
    const r = await post(w.ownerA, "/api/projects", {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-11-12", property: { addressLine, city, state },
    });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    // The area is pinned when a project is made; these tests give the job the area its pin would have chosen.
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2 where id = $1", [r.body.project.id, areaId]);
    await w.pool.query("alter table project enable trigger area_pin");
    return r.body.project.id as string;
  }
  const lookup = (projectId: string, extra: Record<string, unknown> = {}) => post(w.ownerA, `/api/projects/${projectId}/permit-lookup`, extra);
  const params = (url: string) => new URL(url).searchParams;

  beforeAll(async () => {
    sf = recordedLayers([permitFeature(2)], []);
    // 101 Synthetic Ave: "Final" (a word the repo does not map); 102: "Issued"; 103: a plumbing row the service's own filter drops.
    mt = withMissoula(
      sf,
      [missoulaPermitFeature(1), missoulaPermitFeature(2, { RecordStatus: "Issued" }), missoulaPermitFeature(3, { B1_PER_TYPE: "Plumbing" })],
      [missoulaParcelFeature(1), missoulaParcelFeature(2)],
    );
    w = await createWorld({ city: sf.deps });
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a60e@example.invalid");
    const area = async (name: string, state: string, region: string) =>
      (await w.pool.query(
        `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
         values ($1, $2, $3, 'America/Denver', -113.99, 46.87, 11, st_makeenvelope(-114.75, 45.95, -113.65, 48.45, 4326), false, null, $4) returning id`,
        [w.companyA, name, state, region],
      )).rows[0].id as string;
    missoulaArea = await area("Missoula, MT", "MT", MT);
    // A region with no public-data source at all.
    await w.pool.query("insert into data_region (key, name, bbox) values ('us-mt-bozeman', 'Bozeman, MT', st_makeenvelope(-111.3, 45.5, -110.8, 45.9, 4326))");
    bozemanArea = await area("Bozeman, MT", "MT", "us-mt-bozeman");
    siouxArea = (await w.pool.query(
      `insert into area (company_id, name, state, time_zone, centre_lon, centre_lat, zoom, bbox, is_default, rule_set_key, data_region_key)
       values ($1, 'Sioux Falls, SD', 'SD', 'America/Chicago', -96.7, 43.55, 11, st_makeenvelope(-97.05, 43.35, -96.45, 43.75, 4326), false, 'SD', $2) returning id`,
      [w.companyA, SF],
    )).rows[0].id as string;
    await refresh({ layer: "permits", region: MT });
    await refresh({ layer: "parcels", region: MT });
  }, 120_000);
  afterAll(async () => w?.close());

  it("a Missoula job reads its stored Missoula copy (not 'no permit source') and asks nobody when stored only", async () => {
    const id = (j102 = await job("102 Synthetic Ave", "Missoula", "MT", missoulaArea));
    const asked = mt.requests.length;
    const sfAsked = sf.requests.length;
    const r = await lookup(id, { storedOnly: true });
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ state: "found", message: null });
    expect(r.body.results).toHaveLength(1);
    expect(r.body.results[0]).toMatchObject({ source: "stored", permitNumber: permitNumber(2), status: "Issued", savedAs: "pulled", usable: true, regionKey: MT });
    // The words and the credit are the source's own, not the City of Sioux Falls's.
    expect(r.body.cityDataAsOfText).toMatch(/^Data as of \d{4}-\d{2}-\d{2}$/);
    expect(r.body.credit).toBe("City of Missoula");
    expect(mt.requests.length).toBe(asked);
    expect(sf.requests.length).toBe(sfAsked);
  });

  it("the live ask goes to the Missoula layer: its address, the named fields, its own filter and the street; never outFields=* and never the Sioux Falls address", async () => {
    const id = j102;
    const mtBefore = mt.requests.length;
    const sfBefore = sf.requests.length;
    const r = await lookup(id);
    expect(r.status).toBe(200);
    const asks = mt.requests.slice(mtBefore).filter((u) => u.includes("/query"));
    expect(asks).toHaveLength(1);
    const u = asks[0]!;
    expect(u.startsWith(`${SYNTHETIC_MT_PERMITS_URL}/query?`)).toBe(true);
    expect(u).not.toContain("outFields=*");
    expect(params(u).get("outFields")).toBe(MT_FIELDS);
    expect(params(u).get("where")).toBe(`(${MONTANA_SOURCES[MT].permits.where}) AND UPPER(Address) LIKE '102 %' AND UPPER(Address) LIKE '%SYNTHETIC%'`);
    expect(params(u).get("resultRecordCount")).toBe("200");
    expect(sf.requests.slice(sfBefore)).toEqual([]);
    expect(mt.requests.slice(mtBefore).some((x) => x.startsWith(SYNTHETIC_MT_PARCELS_URL))).toBe(false);
    // The live row is the City of Missoula's: its source line names Missoula, and it replaced the stored one.
    expect(r.body.results).toHaveLength(1);
    expect(r.body.results[0]).toMatchObject({ source: "city", permitNumber: permitNumber(2), usable: true, regionKey: MT });
    expect(r.body.results[0].sourceLine).toMatch(/^City of Missoula permits layer, read \d{4}-\d{2}-\d{2} \(one permit, asked on a person's request\)$/);
    expect(r.body.results[0].sourceLine).not.toMatch(/Sioux Falls/);
    expect(r.body.cityDataAsOfText).toMatch(/^Data as of /);
  });

  it("a permit number is asked as the source's own number field (the route admits no quote, so the escape is the same as the Sioux Falls ask's)", async () => {
    const id = j102;
    const before = mt.requests.length;
    const r = await lookup(id, { permitNumber: "SYN-B-00002" });
    expect(r.status).toBe(200);
    const u = mt.requests.slice(before).find((x) => x.includes("/query"))!;
    expect(params(u).get("where")).toBe(`(${MONTANA_SOURCES[MT].permits.where}) AND RecordID = 'SYN-B-00002'`);
    expect(params(u).get("outFields")).toBe(MT_FIELDS);
  });

  // Areas 6b (Carson, 2026-12-15, recommended answer approved): "Final" is completed work for roof age, but still maps to no permit state here.
  it("'Final' is not a state the repo records: the row is shown, cannot be used, and nothing is saved; it reads as completed work (roof age)", async () => {
    const id = await job("101 Synthetic Ave", "Missoula", "MT", missoulaArea);
    const r = await lookup(id, { storedOnly: true });
    expect(r.body.state).toBe("found");
    const row = r.body.results[0];
    expect(row).toMatchObject({ status: "Final", savedAs: null, usable: false, completedWork: true, token: null });
    expect(row.refusal).toContain('"Final" is not one of the six permit states');
    expect(Number((await w.pool.query("select count(*) as n from permit where project_id = $1", [id])).rows[0].n)).toBe(0);
  });

  it("'Use these' on a Missoula row saves with the authority 'City of Missoula', the dates in Denver and a source line, and never the Sioux Falls authority", async () => {
    const id = j102;
    const found = await lookup(id, { storedOnly: true });
    const used = await post(w.ownerA, `/api/projects/${id}/permit-lookup/use`, { idempotencyKey: key("use"), token: found.body.results[0].token });
    expect(used.status, JSON.stringify(used.body)).toBe(201);
    const saved = (await w.pool.query("select authority, status, permit_number, applied_on::text as applied_on, sources from permit where project_id = $1", [id])).rows[0];
    expect(saved).toMatchObject({ authority: "City of Missoula", status: "pulled", permit_number: permitNumber(2) });
    // ApplicationDate is a date-only (00:00 UTC) value: it shows as that date whatever the zone.
    expect(saved.applied_on).toBe(new Date(DATE_ONLY_EPOCH + 2 * 86_400_000).toISOString().slice(0, 10));
    expect(saved.sources.status).toMatchObject({ confirmedBy: expect.any(String) });
  });

  it("a region with no permits source says so and asks nothing, Sioux Falls included", async () => {
    const id = await job("5 Willow Rd", "Bozeman", "MT", bozemanArea);
    const mtBefore = mt.requests.length;
    const sfBefore = sf.requests.length;
    const r = await lookup(id);
    expect(r.body).toMatchObject({ state: "no_permit_source", message: NO_PERMIT_SOURCE, results: [] });
    expect((await w.request(w.ownerA, "GET", `/api/projects/${id}/permit-history`)).body).toMatchObject({ state: "no_permit_source" });
    expect(mt.requests.length).toBe(mtBefore);
    expect(sf.requests.length).toBe(sfBefore);
    // a Montana job with no area at all is the same
    const loose = await job("9 Elk Rd", "Hamilton", "MT", null);
    expect((await lookup(loose)).body).toMatchObject({ state: "no_permit_source" });
    expect(sf.requests.length).toBe(sfBefore);
  });

  it("a Sioux Falls lookup is unchanged: the Sioux Falls layer is asked as before, the Missoula one never", async () => {
    const id = await job("102 Synthetic Ave", "Sioux Falls", "SD", siouxArea);
    const mtBefore = mt.requests.length;
    const sfBefore = sf.requests.length;
    const r = await lookup(id);
    expect(r.status).toBe(200);
    const asks = sf.requests.slice(sfBefore).filter((u) => u.includes("/query"));
    expect(asks).toHaveLength(1);
    expect(params(asks[0]!).get("where")).toBe("UPPER(MAINADDRESS) LIKE '102 %' AND UPPER(MAINADDRESS) LIKE '%SYNTHETIC%'");
    expect(params(asks[0]!).get("outFields")).toBe(CITY_FIELDS);
    expect(mt.requests.length).toBe(mtBefore);
    expect(r.body.cityDataAsOfText).toMatch(/^City data as of /);
    expect(r.body.credit).toContain("City of Sioux Falls");
    // its area's stored rows are Sioux Falls's: none of the Missoula rows, which sit in the store beside them
    expect(r.body.results.every((x: { regionKey?: string }) => x.regionKey === undefined)).toBe(true);
  });

  // Areas 6b (Carson, 2026-12-15, recommended answer approved): a new Missoula-area job with a Montana address starts at Required Yes.
  it("the permit sheet's defaults and a first manual save use the job's region authority: City of Missoula for a Missoula job, Required Yes", async () => {
    const id = await job("77 Synthetic Ave", "Missoula", "MT", missoulaArea);
    const read = await w.request(w.ownerA, "GET", `/api/projects/${id}/permit`);
    expect(read.status).toBe(200);
    expect(read.body.defaults).toEqual({ permitRequired: "yes", authority: "City of Missoula" });
    // a first save that says the permit is required and names no authority takes the region's
    const saved = await post(w.ownerA, `/api/projects/${id}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "yes" });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    expect(saved.body.permit.authority).toBe("City of Missoula");
    // Sioux Falls is unchanged
    const sfJob = await job("78 Synthetic Ave", "Sioux Falls", "SD", siouxArea);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${sfJob}/permit`)).body.defaults).toEqual({ permitRequired: "yes", authority: "City of Sioux Falls" });
    // a region with no permits source keeps Unknown and no authority
    const bz = await job("6 Willow Rd", "Bozeman", "MT", bozemanArea);
    expect((await w.request(w.ownerA, "GET", `/api/projects/${bz}/permit`)).body.defaults).toEqual({ permitRequired: "unknown", authority: null });
  });

  it("'Use these' on a Missoula-region job whose address text says Sioux Falls still saves the region's authority", async () => {
    // The Sioux Falls job of the test above, now pinned to the Missoula area: its address text says Sioux Falls, its region is Missoula.
    const id = (await w.pool.query("select p.id from project p join property pr on pr.id = p.property_id where pr.city = 'Sioux Falls' and pr.address_line = '102 Synthetic Ave'")).rows[0].id as string;
    await w.pool.query("alter table project disable trigger area_pin");
    await w.pool.query("update project set area_id = $2 where id = $1", [id, missoulaArea]);
    await w.pool.query("alter table project enable trigger area_pin");
    const found = await lookup(id, { storedOnly: true });
    expect(found.body.results).toHaveLength(1);
    const used = await post(w.ownerA, `/api/projects/${id}/permit-lookup/use`, { idempotencyKey: key("use"), token: found.body.results[0].token });
    expect(used.status, JSON.stringify(used.body)).toBe(201);
    expect((await w.pool.query("select authority from permit where project_id = $1", [id])).rows[0].authority).toBe("City of Missoula");
  });

  it("a data region with no recorded box is refused, never judged against the Sioux Falls box", async () => {
    const c = await w.pool.connect();
    try {
      await expect(regionExtent(c, "us-xx-nowhere")).rejects.toMatchObject({ status: 409, code: "no_region_box" });
      expect(await regionExtent(c, SF)).toBeUndefined();
      expect(await regionExtent(c, null)).toBeUndefined();
      expect(await regionExtent(c, MT)).toMatchObject({ west: -114.75, east: -113.65 });
    } finally {
      c.release();
    }
  });

  describe("city_parcel_at with a region", () => {
    const at = async (m: Member, sql: string, args: unknown[]) => (await asMember(w, m, (c) => c.query<Record<string, unknown>>(sql, args))).rows;
    const P = [-113.9889, 46.8701];
    it("returns only that region's parcels; the unscoped form still returns every region's", async () => {
      // A Sioux Falls parcel stored over the same point (invented outline), so the two regions overlap on purpose.
      await w.pool.query(
        `insert into city_parcel (region_key, object_id, parcel_id, outline, raw, source_line, read_at, data_as_of)
         select 'us-sd-sioux-falls', 424242, 'SYN-SF-OVER', st_geomfromtext('POLYGON((-113.9895 46.8695, -113.9895 46.8705, -113.9885 46.8705, -113.9885 46.8695, -113.9895 46.8695))', 4326), '{}'::jsonb, 'synthetic overlapping parcel', now(), current_date`,
      );
      const scoped = await at(w.ownerA, "select * from city_parcel_at($1, $2, $3)", [P[0], P[1], MT]);
      const sfScoped = await at(w.ownerA, "select * from city_parcel_at($1, $2, $3)", [P[0], P[1], SF]);
      const all = await at(w.ownerA, "select * from city_parcel_at($1, $2)", [P[0], P[1]]);
      const ids = (rows: Array<Record<string, unknown>>) => rows.map((r) => String(r.city_parcel_at));
      expect(ids(scoped).length).toBeGreaterThan(0);
      expect(ids(scoped)).not.toContain("424242");
      expect(ids(sfScoped)).not.toContain(ids(scoped)[0]);
      for (const id of ids(sfScoped)) expect(id).toBe("424242");
      expect(new Set(ids(all))).toEqual(new Set([...ids(scoped), ...ids(sfScoped)]));
      expect(await at(w.ownerA, "select * from city_parcel_at($1, $2, $3)", [P[0], P[1], "us-nowhere"])).toEqual([]);
      expect(await at(w.ownerA, "select * from city_parcel_at($1, $2, null)", [P[0], P[1]])).toEqual([]);
      // the same role check as the unscoped form: the General contractor reads, Crew is refused
      expect(await at(gc, "select * from city_parcel_at($1, $2, $3)", [P[0], P[1], MT])).toHaveLength(scoped.length);
      await expect(at(w.crewA, "select * from city_parcel_at($1, $2, $3)", [P[0], P[1], MT])).rejects.toThrow();
    });
  });
});
