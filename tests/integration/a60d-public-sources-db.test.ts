import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { applyExport } from "../../server/city-export";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A60d (migration 220): the public-data sources per region and layer. A named-field source keeps no mailing address or contractor and refuses a
// field it did not name; the Sioux Falls lines stay as they were; two regions may share an OBJECTID. Invented values only.

const SF = "us-sd-sioux-falls";
const MT = "us-mt-missoula";
const today = () => new Date().toISOString().slice(0, 10);
const SQUARE = (x: number, y: number) => JSON.stringify({ type: "Polygon", coordinates: [[[x, y], [x + 0.001, y], [x + 0.001, y + 0.001], [x, y + 0.001], [x, y]]] });

describe.skipIf(!hasDatabase)("A60d: public-data sources", () => {
  let w: World;
  const q = async (sql: string, args: unknown[] = []) => (await w.pool.query(sql, args)).rows;
  async function as<T = any>(sql: string, who: Member = w.ownerA) {
    const { withTenant } = await import("../../server/db");
    return withTenant(w.requests, { companyId: w.companyA, userId: who.userId }, (c) => c.query(sql));
  }
  const startRun = async (region: string, layer: "permits" | "parcels") =>
    (await q(`insert into city_refresh_run (company_id, layer, started_by, region_key) values ($1, $2, $3, $4) returning id`, [w.companyA, layer, w.ownerA.userId, region]))[0].id as string;
  const storeParcels = (run: string, rows: unknown[]) => as(`select * from city_store_parcel_page('${run}'::uuid, '${JSON.stringify(rows).replace(/'/g, "''")}'::jsonb, 0, true, current_date)`);
  const storePermits = (run: string, rows: unknown[]) => as(`select * from city_store_permit_page('${run}'::uuid, '${JSON.stringify(rows).replace(/'/g, "''")}'::jsonb, 0, true, current_date)`);

  beforeAll(async () => {
    w = await createWorld({});
  }, 120_000);
  afterAll(async () => w?.close());

  it("lists the four sources, and a whole-layer source is Sioux Falls only", async () => {
    const rows = await q("select region_key, layer, whole_layer, mailing, fields is null as no_fields from data_source order by region_key, layer");
    expect(rows).toEqual([
      { region_key: MT, layer: "parcels", whole_layer: false, mailing: false, no_fields: false },
      { region_key: MT, layer: "permits", whole_layer: false, mailing: false, no_fields: false },
      { region_key: SF, layer: "parcels", whole_layer: true, mailing: true, no_fields: true },
      { region_key: SF, layer: "permits", whole_layer: true, mailing: true, no_fields: true },
    ]);
    await expect(q(`insert into data_source (region_key, layer, line_prefix, credit, whole_layer, fields) values ('${MT}', 'parcels', 'x', 'y', true, null)`)).rejects.toThrow(/data_source_check1/);
    await expect(q(`update data_source set whole_layer = true, fields = null where region_key = '${MT}' and layer = 'parcels'`)).rejects.toThrow(/check/);
    await expect(q(`update data_source set fields = null where region_key = '${MT}' and layer = 'parcels'`)).rejects.toThrow(/check/);
  });

  it("a Montana parcel run stores the Montana line and no mailing address, even when the row carries one", async () => {
    const run = await startRun(MT, "parcels");
    await storeParcels(run, [
      { parcel_id: "SYN-P-1", object_id: 1, address: "1 Invented Way", owner_name1: "SYNTHETIC OWNER", own_address: "9 Mailing Rd", own_city: "Nowhere", own_state: "MT", own_zip: "59999", own_zip2: "1234", outline: SQUARE(-113.99, 46.87), raw: { OBJECTID: 1, OwnerName: "SYNTHETIC OWNER" } },
    ]);
    const [row] = await q("select source_line, own_address, own_city, own_state, own_zip, own_zip2, owner_name1 from city_parcel where region_key = $1", [MT]);
    expect(row).toEqual({ source_line: `Montana State Library cadastral parcels (Montana Cadastral Framework), read ${today()}`, own_address: null, own_city: null, own_state: null, own_zip: null, own_zip2: null, owner_name1: "SYNTHETIC OWNER" });
    expect((await q("select source_line from city_source where region_key = $1 and layer = 'parcels'", [MT]))[0].source_line).toBe(row.source_line);
  });

  it("a Montana permit run keeps no contractor name", async () => {
    const run = await startRun(MT, "permits");
    await storePermits(run, [{ permit_number: "SYN-R-1", object_id: 1, address: "2 Invented Way", contractor_name: "SYNTHETIC ROOFING", raw: { OBJECTID: 1, RecordID: "SYN-R-1" } }]);
    const [row] = await q("select source_line, contractor_name from city_permit where region_key = $1", [MT]);
    expect(row).toEqual({ source_line: `City of Missoula roofing permits (AddressesWithPermits_mso), read ${today()}`, contractor_name: null });
  });

  it("a raw key outside the field list is refused and nothing is stored", async () => {
    const before = await q("select count(*)::int as n from city_parcel where region_key = $1", [MT]);
    const run = await startRun(MT, "parcels");
    await q("update city_refresh_run set state = 'done' where region_key = $1 and layer = 'parcels' and id <> $2", [MT, run]);
    await expect(storeParcels(run, [{ parcel_id: "SYN-P-2", object_id: 2, raw: { OBJECTID: 2, OwnerAddr1: "9 Mailing Rd" } }])).rejects.toThrow(/OwnerAddr1/);
    expect(await q("select count(*)::int as n from city_parcel where region_key = $1", [MT])).toEqual(before);
    expect((await q("select pages, rows_read from city_refresh_run where id = $1", [run]))[0]).toEqual({ pages: 0, rows_read: 0 });
  });

  it("a Sioux Falls run keeps its lines and mailing columns", async () => {
    const run = await startRun(SF, "parcels");
    await storeParcels(run, [{ parcel_id: "SYN-S-1", object_id: 1, own_address: "9 Mailing Rd", own_city: "Nowhere", raw: { OBJECTID: 1, ANYTHING: "goes" } }]);
    const [row] = await q("select source_line, own_address from city_parcel where region_key = $1", [SF]);
    expect(row).toEqual({ source_line: `City of Sioux Falls parcel layer, read ${today()}`, own_address: "9 Mailing Rd" });
    const pr = await startRun(SF, "permits");
    await storePermits(pr, [{ permit_number: "SYN-S-P1", object_id: 1, contractor_name: "SYNTHETIC CO", raw: { OBJECTID: 1 } }]);
    expect(await q("select source_line, contractor_name from city_permit where region_key = $1", [SF])).toEqual([{ source_line: `City of Sioux Falls Building Permits layer, read ${today()}`, contractor_name: "SYNTHETIC CO" }]);
  });

  it("a region with no named source is refused", async () => {
    await q("insert into data_region (key, name, bbox) values ('us-xx-test', 'Test', st_makeenvelope(0, 0, 1, 1, 4326))");
    const run = await startRun("us-xx-test", "permits");
    await expect(storePermits(run, [{ permit_number: "X", object_id: 1, raw: {} }])).rejects.toThrow(/no public data source/);
  });

  it("two regions with the same OBJECTID read apart, and city_parcel_keys_at names the region", async () => {
    // SF object 1 sits at the Montana point too: give both an outline over the same spot.
    await q("update city_parcel set outline = st_multi(st_geomfromgeojson($1)) where object_id = 1", [SQUARE(-113.99, 46.87)]);
    const rows = (await as("select * from city_parcel_keys_at(-113.9895, 46.8705)")).rows;
    expect(rows).toEqual([{ region_key: MT, object_id: "1" }, { region_key: SF, object_id: "1" }]);
    expect((await as("select * from city_parcel_keys_at(null, 46.8)")).rows).toEqual([]);
    await expect(as("select * from city_parcel_keys_at(-113.9895, 46.8705)", w.crewA)).rejects.toThrow(/office roles/);
  });

  it("city_regions_at names the regions covering a point", async () => {
    const at = async (lon: string, lat: string) => (await as(`select city_regions_at(${lon}, ${lat}) as r`)).rows[0].r;
    expect(await at("-96.73", "43.54")).toEqual([SF]);
    expect(await at("-113.99", "46.87")).toEqual([MT]);
    expect(await at("0", "0.5")).toEqual(["us-xx-test"]);
    expect(await at("-100", "30")).toBeNull();
    expect(await at("null", "30")).toBeNull();
  });

  it("every role-limited view carries region_key as its last column", async () => {
    for (const v of ["city_permit_facts", "city_permit_private", "city_parcel_site", "city_parcel_owner", "city_parcel_private"]) {
      const cols = await q("select attname from pg_attribute where attrelid = $1::regclass and attnum > 0 and not attisdropped order by attnum desc limit 1", [v]);
      expect(cols[0].attname, v).toBe("region_key");
    }
    expect((await as("select region_key from city_parcel_private order by region_key")).rows.map((r) => r.region_key)).toEqual([MT, SF]);
  });

  it("the General contractor reads a Montana parcel's site but no owner name", async () => {
    const gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    expect((await as(`select address from city_parcel_site where region_key = '${MT}'`, gc)).rows).toHaveLength(1);
    expect((await as("select * from city_parcel_owner", gc)).rowCount).toBe(0);
    await expect(as("select owner_name1 from city_parcel_site", gc)).rejects.toThrow();
    await expect(as("select owner_name1 from city_parcel", gc)).rejects.toThrow(/permission/);
  });

  it("the City export joins only Sioux Falls permits: a Montana permit with the same number gets no description or contractor and does not match", async () => {
    const { withTenant } = await import("../../server/db");
    // Two invented permits share one number in the two regions.
    const mt = await startRun(MT, "permits");
    await storePermits(mt, [
      { permit_number: "SYN-SHARED-1", object_id: 21, address: "3 Invented Way", raw: { OBJECTID: 21, RecordID: "SYN-SHARED-1" } },
      { permit_number: "SYN-R-1", object_id: 22, address: "4 Invented Way", raw: { OBJECTID: 22, RecordID: "SYN-R-1" } },
    ]);
    const sf = await startRun(SF, "permits");
    await storePermits(sf, [{ permit_number: "SYN-SHARED-1", object_id: 21, address: "3 Invented Way", raw: { OBJECTID: 21 } }]);
    const csv = "Permit Number,Description,Contractor\nSYN-SHARED-1,Invented work,SYNTHETIC EXPORT CO\nSYN-R-1,Montana only,SYNTHETIC EXPORT CO\n";
    const out = await withTenant(w.requests, { companyId: w.companyA, userId: w.ownerA.userId }, (c) => applyExport(c, Buffer.from(csv), "invented.csv", today(), SF));
    // SYN-R-1 exists only in Montana: unmatched. SYN-SHARED-1 matches (the Sioux Falls copy).
    expect(out).toMatchObject({ matched: 1, unmatched: 1, descriptionsAdded: 1 });
    const seen = (await as("select region_key, description, contractor_name from city_permit_private where permit_number = 'SYN-SHARED-1' order by region_key")).rows;
    expect(seen).toEqual([{ region_key: MT, description: null, contractor_name: null }, { region_key: SF, description: "Invented work", contractor_name: "SYNTHETIC EXPORT CO" }]);
    expect((await as("select region_key, description from city_permit_facts where permit_number = 'SYN-R-1'")).rows).toEqual([{ region_key: MT, description: null }]);
  });
});
