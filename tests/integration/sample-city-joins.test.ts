import { randomBytes, randomUUID } from "node:crypto";

import { NO_CITY_RECORD } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { parcelFeature, permitFeature, recordedLayers, type RecordedLayers } from "./city-synthetic";
import { createWorld, hasDatabase, type World } from "./helpers";

// Sample 2 (migration 310, docs/briefs/sample2-missoula-job.md): a sample property never joins to a real City permit, parcel address or owner on
// record, wherever a reader matches a property to the City's stores by its address or point: the permit lookup, the permit history and the map
// drawer's address fallback. A real property at the same place still joins. Every layer, address and name here is invented.
// The walk list and the canvass phone read the stores by a building's point and carry no property, so a sample property has nothing to skip there.

const midnight = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const ring = (x: number, y: number, d = 0.0003): number[][] => [[x - d, y - d], [x - d, y + d], [x + d, y + d], [x + d, y - d], [x - d, y - d]];
const LOOKUP = { lng: -96.701, lat: 43.55 }; // 410 Synthetic Ave: a parcel with an address, one permit on it
const NO_ADDR = { lng: -96.9, lat: 43.52 }; // a parcel with no site address, a building on it, one permit at 420 Synthetic Ave
const address = "410 Synthetic Ave";
const permitAt = (n: number, number: string, addr: string, at: { lng: number; lat: number }) => ({
  ...permitFeature(n, { PERMITNUMBER: number, MAINADDRESS: addr, PERMITSTATUS: "Finaled", WORKCLASS: "Reshingle", APPLYDATE: midnight(2016, 5, 1), ISSUEDATE: midnight(2016, 5, 20), FINALIZEDATE: Date.UTC(2016, 5, 1, 18) }),
  geometry: { x: at.lng + 0.00005, y: at.lat + 0.00005 },
});

describe.skipIf(!hasDatabase)("sample 2: a sample property never joins to a real parcel, owner or permit", () => {
  let w: World;
  let layers: RecordedLayers;
  let buildingId = "";
  let real = { projectId: "", propertyId: "" };
  let sample = { projectId: "", propertyId: "" };

  const key = (p: string) => `${p}-${randomBytes(6).toString("hex")}`;
  // A real job entered at a sample property's address or building reuses that property (projects.ts), so the sample takes its own unit here.
  async function project(addressLine: string, at: { lng: number; lat: number }, sample: boolean, withBuilding = false): Promise<{ projectId: string; propertyId: string }> {
    const body = {
      idempotencyKey: key("project"), workType: "replacement", leadSource: "phone_call", nextAction: "Measure the roof", nextActionDue: "2026-12-30",
      property: { addressLine, ...(sample ? { unit: "S" } : {}), city: "Sioux Falls", state: "SD", lat: at.lat, lng: at.lng, locationSource: "manual_pin", ...(withBuilding ? { buildingId } : {}) },
    };
    const r = sample
      ? await w.send(w.ownerA, "POST", "/api/projects", Buffer.from(JSON.stringify(body)), { "content-type": "application/json", "x-rooftec-sample": "add" })
      : await w.request(w.ownerA, "POST", "/api/projects", body);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const flag = (await w.pool.query<{ sample: boolean }>("select sample from property where id = $1", [r.body.project.property_id])).rows[0]!.sample;
    expect(flag).toBe(sample);
    return { projectId: r.body.project.id, propertyId: r.body.project.property_id };
  }

  beforeAll(async () => {
    layers = recordedLayers(
      [permitAt(5001, "SYN-B-S001", address, LOOKUP), permitAt(5002, "SYN-B-S002", "420 Synthetic Ave", NO_ADDR)],
      [
        { ...parcelFeature(7001, { TAG: "SYN-PL", MAINADDRESS: address }), geometry: { rings: [ring(LOOKUP.lng, LOOKUP.lat)] } },
        { ...parcelFeature(7002, { TAG: "SYN-PN", MAINADDRESS: null }), geometry: { rings: [ring(NO_ADDR.lng, NO_ADDR.lat)] } },
      ],
    );
    w = await createWorld({ city: layers.deps });
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
    const b = await w.pool.query<{ id: string }>(
      `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
       values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
               st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now()) returning id`, [randomUUID(), NO_ADDR.lat, NO_ADDR.lng]);
    buildingId = b.rows[0]!.id;
  }, 120_000);
  afterAll(async () => w?.close());

  it("the permit lookup finds the permit for a real property and nothing for a sample one at the same address and point, asking the City nowhere", async () => {
    real = await project(address, LOOKUP, false);
    sample = await project(address, LOOKUP, true);
    for (const [how, body] of [["by address", {}], ["by number", { permitNumber: "SYN-B-S001" }]] as const) {
      const r = await w.request(w.ownerA, "POST", `/api/projects/${real.projectId}/permit-lookup`, { ...body, storedOnly: true });
      expect([how, r.status, r.body.state]).toEqual([how, 200, "found"]);
    }
    const before = layers.requests.length;
    for (const [how, body] of [["by address", {}], ["by number", { permitNumber: "SYN-B-S001" }], ["by address, asking the City", { storedOnly: false }]] as const) {
      const r = await w.request(w.ownerA, "POST", `/api/projects/${sample.projectId}/permit-lookup`, body);
      expect([how, r.status, r.body.state, r.body.results]).toEqual([how, 200, "none", []]);
    }
    expect(layers.requests.length).toBe(before);
  });

  it("the permit history lists the permit for a real property and none for a sample one", async () => {
    const r = await w.request(w.ownerA, "GET", `/api/projects/${real.projectId}/permit-history`);
    expect([r.status, r.body.state, r.body.permits.map((p: { permitNumber: string }) => p.permitNumber)]).toEqual([200, "found", ["SYN-B-S001"]]);
    const s = await w.request(w.ownerA, "GET", `/api/projects/${sample.projectId}/permit-history`);
    expect([s.status, s.body.state, s.body.message, s.body.permits]).toEqual([200, "none", NO_CITY_RECORD, []]);
  });

  it("the map drawer takes a parcel's missing address from a real property at the building, never from a sample one", async () => {
    const drawer = async () => (await w.request(w.ownerA, "GET", `/api/maps/buildings/${buildingId}/drawer`)).body;
    await project("420 Synthetic Ave", NO_ADDR, true, true);
    const before = await drawer();
    expect(before.parcel.count).toBe(1);
    expect([before.history.address, before.history.permits, before.history.state]).toEqual([null, [], "unverified"]);
    expect(before.properties.map((p: { sample: boolean }) => p.sample)).toEqual([true]);
    await project("420 Synthetic Ave", NO_ADDR, false);
    const after = await drawer();
    expect(after.history.address).toBe("420 Synthetic Ave");
    expect(after.history.permits.map((p: { permitNumber: string }) => p.permitNumber)).toEqual(["SYN-B-S002"]);
  });
});
