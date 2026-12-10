import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { settleCityRuns } from "../../server/city-data";
import { permitFeature, recordedLayers, syntheticParcels } from "./city-synthetic";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";

// A41 T1: the layer list and the credits, per role. Every value is synthetic.
const ALL = ["basemap", "aerial", "buildings", "storm-reports", "storm-radar", "city-permits", "city-parcels", "properties", "storm-atlas"];
const LEAK = [/SYNTHETIC OWNER/, /Example Mailing|Samplecity/, /SYNTHETIC ROOFING/, /owner_name|own_address|contractor_name/i];

describe.skipIf(!hasDatabase)("A41: the map's layer list and credits", () => {
  let w: World;
  let seats: Array<{ name: string; m: Member }>;
  const ids = (body: { layers: Array<{ id: string }> }) => body.layers.map((l) => l.id);

  beforeAll(async () => {
    const layers = recordedLayers([permitFeature(1)], syntheticParcels(2));
    w = await createWorld({ city: layers.deps });
    const admin = await w.addMember(w.companyA, "owner_admin", "admin@company-a.test");
    const pm = await w.addMember(w.companyA, "project_manager", "pm@company-a.test");
    const gc = await w.addMember(w.companyA, "general_contractor", "gc@company-a.test");
    seats = [
      { name: "Owner", m: w.ownerA }, { name: "Admin", m: admin }, { name: "Project manager", m: pm },
      { name: "Sales", m: w.estimatorA }, { name: "General contractor", m: gc }, { name: "Crew", m: w.crewA },
    ];
    for (const layer of ["permits", "parcels"]) {
      expect((await w.request(w.ownerA, "POST", "/api/city/refresh", { layer })).status).toBe(202);
      await settleCityRuns();
    }
  }, 120_000);
  afterAll(async () => w?.close());

  it("the Owner and an Admin see every layer, the placeholder as 'not imported'", async () => {
    for (const s of seats.slice(0, 2)) {
      const r = await w.request(s.m, "GET", "/api/maps/layers");
      expect(r.status, s.name).toBe(200);
      expect(ids(r.body), s.name).toEqual(ALL);
      expect(r.body.layers.find((l: { id: string }) => l.id === "storm-atlas").status).toBe("not imported");
      for (const l of r.body.layers) {
        expect(l.credit, l.id).toBeTruthy();
        expect(l.fields.length, l.id).toBeGreaterThan(0);
        expect(l.fields, l.id).not.toContain("*");
      }
    }
  });

  it("the Project manager, Sales and General contractor see the layers their rights read; Crew, with no map right, is refused", async () => {
    for (const s of seats.slice(2, 5)) {
      const r = await w.request(s.m, "GET", "/api/maps/layers");
      expect(r.status, s.name).toBe(200);
      expect(ids(r.body), s.name).toEqual(ALL);
    }
    // Each layer follows the route behind it: a role that cannot read the storm or City route is never listed its layers.
    for (const s of seats.slice(0, 5)) {
      const got = ids((await w.request(s.m, "GET", "/api/maps/layers")).body);
      expect(got.includes("storm-reports"), `${s.name} storm`).toBe((await w.request(s.m, "GET", "/api/storms/sources")).status === 200);
      expect(got.includes("city-permits"), `${s.name} city`).toBe((await w.request(s.m, "GET", "/api/city/permits?address=101%20Synthetic")).status === 200);
    }
    for (const path of ["/api/maps/layers", "/api/maps/credits"]) {
      const r = await w.request(seats[5]!.m, "GET", path);
      expect(r.status, `Crew ${path}`).toBe(403);
      expect(JSON.stringify(r.body)).not.toMatch(/city-permits|storm-reports/);
    }
  });

  it("no answer holds an owner name, mailing address or contractor name, for any role, in layers or credits", async () => {
    for (const s of seats) {
      for (const path of ["/api/maps/layers", "/api/maps/credits"]) {
        const r = await w.request(s.m, "GET", path);
        const text = JSON.stringify(r.body);
        for (const re of LEAK) expect(re.test(text), `${s.name} ${path} ${re}`).toBe(false);
      }
    }
  });

  it("the credits list every live source's line and the storm lines' combined line, and needs a signed-in member", async () => {
    const r = await w.request(w.ownerA, "GET", "/api/maps/credits");
    expect(r.status).toBe(200);
    const lines = r.body.credits.map((c: { credit: string }) => c.credit);
    expect(lines).toContain("City of Sioux Falls, CC BY 4.0. Data changed by Rooftec: matched to addresses and tagged.");
    expect(lines).toContain("Source: NOAA/NWS Storm Prediction Center; NOAA MRMS. Not endorsed by NOAA.");
    expect(r.body.credits.some((c: { id: string }) => c.id === "storm-atlas")).toBe(false);
    expect((await w.request(null, "GET", "/api/maps/credits")).status).toBe(401);
  });

  it("another company's member sees the same list, nothing of ours", async () => {
    const r = await w.request(w.ownerB, "GET", "/api/maps/layers");
    expect(r.status).toBe(200);
    expect(ids(r.body)).toEqual(ALL);
  });
});
