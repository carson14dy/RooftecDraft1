import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { permitFeature, permitNumber, type RecordedLayers, recordedLayers, syntheticParcels, syntheticPermits, parcelFeature } from "./city-synthetic";
import { createWorld, hasDatabase, type World } from "./helpers";

// A15c review round 3: a refresh removes rows that left the layer (only after a whole read), an oversized number never fails a run, a resume pages by
// OBJECTID so an edit between failure and resume cannot skip or repeat a row, and a tag can belong to one row of a reused number. Invented layers only.

describe.skipIf(!hasDatabase)("A15c: a refresh matches the layer", () => {
  let w: World;
  let layers: RecordedLayers;
  const ADDR = "300 Stale Example Ave";
  const count = async (t: string) => Number((await w.pool.query(`select count(*) as n from ${t}`)).rows[0].n);
  const refresh = async (layer: "permits" | "parcels") => {
    const r = await w.request(w.ownerA, "POST", "/api/city/refresh", { layer });
    await settleCityRuns();
    return (await w.request(w.ownerA, "GET", `/api/city/refresh/${r.body.run.id}`)).body.run;
  };
  const age = async (addr: string) => (await w.request(w.ownerA, "GET", `/api/city/roof-age?address=${encodeURIComponent(addr)}`)).body.roofAge;

  beforeAll(async () => {
    layers = recordedLayers([], []);
    w = await createWorld({ city: layers.deps });
  }, 120_000);
  afterAll(async () => w?.close());

  it("removes a permit that left the layer and one re-issued under a new OBJECTID: the store ends equal to the layer, and roof age ignores the stale row", async () => {
    layers.permits = [
      permitFeature(1, { MAINADDRESS: "1 Example Ave", WORKCLASS: "Repair" }),
      permitFeature(2, { MAINADDRESS: "2 Example Ave", WORKCLASS: "Repair" }),
      permitFeature(3, { MAINADDRESS: ADDR, WORKCLASS: "Reshingle", PERMITSTATUS: "Finaled", FINALIZEDATE: Date.UTC(2020, 5, 1, 18) }),
    ];
    expect(await refresh("permits")).toMatchObject({ state: "done", rowsNew: 3 });
    expect(await count("city_permit")).toBe(3);
    expect(await age(ADDR)).toMatchObject({ roofYear: 2020 });
    // The same permits under new OBJECTIDs; permit 3 is Void and permit 2 is gone.
    layers.permits = [
      permitFeature(11, { PERMITNUMBER: permitNumber(1), MAINADDRESS: "1 Example Ave", WORKCLASS: "Repair" }),
      permitFeature(13, { PERMITNUMBER: permitNumber(3), MAINADDRESS: ADDR, WORKCLASS: "Reshingle", PERMITSTATUS: "Void", FINALIZEDATE: Date.UTC(2020, 5, 1, 18) }),
    ];
    expect(await refresh("permits")).toMatchObject({ state: "done", rowsRead: 2 });
    const rows = (await w.pool.query("select object_id, permit_number, status from city_permit order by object_id")).rows;
    expect(rows.map((r) => [Number(r.object_id), r.permit_number, r.status])).toEqual([[11, permitNumber(1), "Finaled"], [13, permitNumber(3), "Void"]]);
    expect(await age(ADDR)).toBeNull();
    expect((await w.request(w.ownerA, "GET", "/api/city/status")).body.permits.store).toMatchObject({ rowCount: 2, storedRows: 2 });
  });

  it("removes a parcel that left the layer the same way", async () => {
    layers.parcels = syntheticParcels(5);
    expect(await refresh("parcels")).toMatchObject({ state: "done", rowsNew: 5 });
    layers.parcels = syntheticParcels(5).slice(0, 3);
    await refresh("parcels");
    expect(await count("city_parcel")).toBe(3);
  });

  it("a failed or partial run deletes nothing, and a run that reads an empty layer deletes nothing", async () => {
    layers.permits = syntheticPermits(1500);
    expect(await refresh("permits")).toMatchObject({ state: "done" });
    expect(await count("city_permit")).toBe(1500);
    layers.permits = syntheticPermits(1200); // 300 rows have left the layer ...
    layers.failAfterQueries = 1; // ... but the run stops after its first page
    expect(await refresh("permits")).toMatchObject({ state: "failed", pages: 1 });
    expect(await count("city_permit")).toBe(1500);
    layers.permits = [];
    expect(await refresh("permits")).toMatchObject({ state: "done", rowsRead: 0 });
    expect(await count("city_permit")).toBe(1500);
  });

  it("a number too big for its column is null, the raw value stays, and the refresh finishes", async () => {
    layers.permits = [
      permitFeature(21, { VALUATION: 1e13, DwellingUnits: 1_000_000, MAINADDRESS: "21 Example Ave" }),
      permitFeature(22, { VALUATION: 123456789012, DwellingUnits: 999999, MAINADDRESS: "22 Example Ave" }),
      permitFeature(23, { PERMITNUMBER: "N".repeat(81), MAINADDRESS: "23 Example Ave" }),
    ];
    layers.parcels = [parcelFeature(31, { TAG: "T".repeat(81) })];
    expect(await refresh("permits")).toMatchObject({ state: "done", rowsRead: 3 });
    expect(await refresh("parcels")).toMatchObject({ state: "done", rowsRead: 1 });
    const big = (await w.pool.query("select valuation, dwelling_units, raw from city_permit where object_id = 21")).rows[0];
    expect(big.valuation).toBeNull();
    expect(big.dwelling_units).toBeNull();
    expect(big.raw.VALUATION).toBe(1e13);
    const ok = (await w.pool.query("select valuation, dwelling_units from city_permit where object_id = 22")).rows[0];
    expect(Number(ok.valuation)).toBe(123456789012);
    expect((await w.pool.query("select permit_number, raw from city_permit where object_id = 23")).rows[0].permit_number).toBeNull();
    expect((await w.pool.query("select parcel_id from city_parcel where object_id = 31")).rows[0].parcel_id).toBeNull();
  });

  it("a resume asks for OBJECTID greater than the last one stored, so an edit between failure and resume skips and repeats no row", async () => {
    layers.permits = syntheticPermits(2300);
    layers.failAfterQueries = 1;
    const failed = await refresh("permits");
    expect(failed).toMatchObject({ state: "failed", resumeOffset: 1000, resumeAfter: "1000" });
    // Between the failure and the resume the City removes a row already read and adds one at the front.
    layers.permits = layers.permits.filter((f) => f.attributes!.OBJECTID !== 5);
    layers.permits.unshift(permitFeature(0));
    const before = layers.requests.length;
    expect((await w.request(w.ownerA, "POST", `/api/city/refresh/${failed.id}/resume`, {})).status).toBe(202);
    await settleCityRuns();
    const wheres = layers.requests.slice(before).filter((u) => u.includes("/query")).map((u) => new URL(u).searchParams.get("where"));
    expect(wheres).toEqual(["OBJECTID > 1000", "OBJECTID > 2000"]);
    const done = (await w.request(w.ownerA, "GET", `/api/city/refresh/${failed.id}`)).body.run;
    expect(done).toMatchObject({ state: "done", rowsRead: 2300 });
    // Rows 1 to 1000 (read before the failure, row 5 included) and 1001 to 2300 (read after it) are stored once each; the row added at the front is not
    // read (it sorts before the last stored id), and the rows of earlier tests, which this run did not see, are removed.
    expect(await count("city_permit")).toBe(2300);
    expect((await w.pool.query("select count(*) filter (where object_id = 5) as five, count(*) filter (where object_id = 1001) as first_after, count(*) filter (where object_id = 0) as zero from city_permit")).rows[0]).toEqual({ five: "1", first_after: "1", zero: "0" });
  });
});
