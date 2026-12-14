import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// MX2 (2026-11-08): create-or-open a lead from a building dot, without duplicates (migration 023). Synthetic buildings.

async function building(w: World, lat: number, lng: number) {
  const { rows } = await w.pool.query<{ id: string }>(
    `insert into building_index (region_key, source, source_id, occupancy, primary_use, location, footprint, release, seen_at)
     values ('us-sd-sioux-falls', 'usa_structures', $1, 'Residential', 'Single Family Dwelling', st_setsrid(st_makepoint($3, $2), 4326),
             st_multi(st_makeenvelope($3 - 0.0001, $2 - 0.0001, $3 + 0.0001, $2 + 0.0001, 4326)), 'synthetic', now())
     returning id`,
    [randomUUID(), lat, lng],
  );
  return rows[0]!.id;
}

const lead = (property: Record<string, unknown>) => ({
  idempotencyKey: randomUUID(),
  workType: "replacement",
  leadSource: "phone_call",
  nextAction: "Knock",
  nextActionDue: "2026-12-01",
  property,
});

describe.skipIf(!hasDatabase)("a lead from a building dot (MX2)", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  }, 120_000);
  afterAll(async () => w?.close());

  it("makes one property for the building; the same building again opens it with its open project", async () => {
    const b = await building(w, 43.51, -96.71);
    const first = await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.51, lng: -96.71, locationSource: "manual_pin" }));
    expect(first.status).toBe(201);
    expect(first.body.created).toBe(true);
    const stored = await w.pool.query("select building_id from property where id = $1", [first.body.project.property_id]);
    expect(stored.rows[0].building_id).toBe(b);
    // A new request for the same building, even with another pin: no second property.
    const again = await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.5101, lng: -96.7101, locationSource: "manual_pin" }));
    expect(again.body).toMatchObject({ created: false, reason: "open_project_exists" });
    expect(again.body.project.property_id).toBe(first.body.project.property_id);
    // A29: the reopen changes nothing on the project: another language or consent in the request is ignored.
    const reopened = await w.request(w.ownerA, "POST", "/api/projects", { ...lead({ buildingId: b, lat: 43.51, lng: -96.71, locationSource: "manual_pin" }), salesLanguage: "es", contact: { name: "Late Person", phone: "605-555-0190", consentText: true } });
    expect(reopened.body).toMatchObject({ created: false, reason: "open_project_exists", project: { id: first.body.project.id, sales_language: "en" } });
    expect((await w.pool.query("select count(*)::int as n from contact where name = 'Late Person'")).rows[0].n).toBe(0);
    // The building shows the property as started from it.
    const detail = await w.request(w.ownerA, "GET", `/api/buildings/${b}`);
    expect(detail.body.myProperties[0]).toMatchObject({ id: first.body.project.property_id, match: "linked", matchWords: "Your property was started from this building" });
  });

  it("makes exactly one property when two taps arrive at once", async () => {
    const b = await building(w, 43.52, -96.72);
    const both = await Promise.all([
      w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.52, lng: -96.72, locationSource: "manual_pin" })),
      w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.52, lng: -96.72, locationSource: "manual_pin" })),
    ]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 201]);
    expect(new Set(both.map((r) => r.body.project.property_id)).size).toBe(1);
    const n = await w.pool.query("select count(*)::int as n from property where building_id = $1", [b]);
    expect(n.rows[0].n).toBe(1);
  });

  it("links an existing property at the same address to the building, instead of making another", async () => {
    const b = await building(w, 43.53, -96.73);
    const byAddress = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "2207 Sample St", city: "Sioux Falls" }));
    expect(byAddress.status).toBe(201);
    const fromDot = await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, addressLine: "2207 Sample St", city: "Sioux Falls" }));
    expect(fromDot.body.project.property_id).toBe(byAddress.body.project.property_id);
    const stored = await w.pool.query("select building_id from property where id = $1", [byAddress.body.project.property_id]);
    expect(stored.rows[0].building_id).toBe(b);
  });

  it("keeps each company's property at the same building apart", async () => {
    const b = await building(w, 43.54, -96.74);
    const a = await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.54, lng: -96.74, locationSource: "manual_pin" }));
    const other = await w.request(w.ownerB, "POST", "/api/projects", lead({ buildingId: b, lat: 43.54, lng: -96.74, locationSource: "manual_pin" }));
    expect([a.status, other.status]).toEqual([201, 201]);
    expect(other.body.project.property_id).not.toBe(a.body.project.property_id);
    expect((await w.request(w.ownerB, "GET", `/api/buildings/${b}`)).body.myProperties.map((p: { id: string }) => p.id)).toEqual([other.body.project.property_id]);
  });

  it("refuses a building id that is not one, or not in the index", async () => {
    expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: "x", lat: 43.5, lng: -96.7, locationSource: "manual_pin" }))).status).toBe(400);
    expect((await w.request(w.ownerA, "POST", "/api/projects", lead({ buildingId: randomUUID(), lat: 43.5, lng: -96.7, locationSource: "manual_pin" }))).status).toBe(400);
  });

  it("lets Sales and a Project manager start a lead from a dot (A14: 'sales may create leads'), and refuses Crew and the General contractor", async () => {
    const b = await building(w, 43.55, -96.75);
    const made = await w.request(w.estimatorA, "POST", "/api/projects", lead({ buildingId: b, lat: 43.55, lng: -96.75, locationSource: "manual_pin" }));
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const gc = await w.addMember(w.companyA, "general_contractor", "gc-mx2@company-a.test");
    const b2 = await building(w, 43.56, -96.76);
    for (const m of [w.crewA, gc]) {
      expect((await w.request(m, "POST", "/api/projects", lead({ buildingId: b2, lat: 43.56, lng: -96.76, locationSource: "manual_pin" }))).status).toBe(403);
    }
  });
});
