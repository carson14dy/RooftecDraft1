import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { createWorld, hasDatabase, type World } from "./helpers";

// T6 (§19, b1-slice.md): identity before address, the F1 location rules, FX01's two Structures with their own
// RoofSections and two repeat Projects, and roof history that keeps both sources of a conflict (Dec. 9).
describe.skipIf(!hasDatabase)("T6: properties, locations and roof history", () => {
  let w: World;
  beforeAll(async () => {
    w = await createWorld();
  });
  afterAll(async () => w?.close());

  const lead = (property: Record<string, unknown>, over: Record<string, unknown> = {}) => ({
    idempotencyKey: randomUUID(),
    workType: "replacement",
    leadSource: "phone_call",
    nextAction: "Inspect the roof",
    nextActionDue: "2026-11-12",
    property,
    ...over,
  });

  describe("locations (F1, A23)", () => {
    it("stores the City match's source id and time, never its coordinates", async () => {
      const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "101 City Match St", city: "Sioux Falls", citySourceId: "48213" }));
      expect(r.status).toBe(201);
      const p = await w.request(w.ownerA, "GET", `/api/properties/${r.body.project.property_id}`);
      expect(p.body).toMatchObject({ location_source: "city_locator", city_source_id: "48213", lat: null, lng: null, location_label: null });
      expect(p.body.city_source_at).not.toBeNull();
      const withCoords = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "103 City Match St", city: "Sioux Falls", lat: 43.5, lng: -96.7, locationSource: "city_locator" }));
      expect(withCoords.status).toBe(400);
      await expect(w.pool.query("update property set location = st_setsrid(st_makepoint(-96.7, 43.5), 4326)::geography, location_label = 'entered' where city_source_id = '48213'")).rejects.toThrow(/no_city_coordinates/);
    });

    it("stores a Census point as a draft and a manual pin as entered", async () => {
      const census = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "105 Census Rd", city: "Sioux Falls", lat: 43.51, lng: -96.71, locationSource: "census_geocoder" }));
      const cp = await w.request(w.ownerA, "GET", `/api/properties/${census.body.project.property_id}`);
      expect(cp.body).toMatchObject({ location_source: "census_geocoder", location_label: "draft" });
      const moved = await w.request(w.ownerA, "PATCH", `/api/properties/${cp.body.id}/location`, { lat: 43.5102, lng: -96.7101, revision: cp.body.revision });
      expect(moved.status).toBe(200);
      expect(moved.body).toMatchObject({ location_source: "manual_pin", location_label: "entered", lat: 43.5102, lng: -96.7101 });
      const stale = await w.request(w.ownerA, "PATCH", `/api/properties/${cp.body.id}/location`, { lat: 43.6, lng: -96.6, revision: cp.body.revision });
      expect(stale.status).toBe(409);
    });

    it("saves a pin-only Property with the geocoder off", async () => {
      const r = await w.request(w.ownerA, "POST", "/api/projects", lead({ lat: 43.52, lng: -96.72 }));
      expect(r.status).toBe(201);
      const p = await w.request(w.ownerA, "GET", `/api/properties/${r.body.project.property_id}`);
      expect(p.body).toMatchObject({ address_line: null, location_source: "manual_pin", location_label: "entered" });
    });

    it("lists stored points for the map, and none for a City-only match", async () => {
      const list = await w.request(w.ownerA, "GET", "/api/properties");
      expect(list.status).toBe(200);
      const cityOnly = list.body.find((p: { address_line: string }) => p.address_line === "101 City Match St");
      expect(cityOnly).toMatchObject({ lat: null, lng: null, open_projects: 1 });
      expect(list.body.some((p: { lat: number | null }) => p.lat !== null)).toBe(true);
    });

    it("needs three characters before it searches", async () => {
      expect((await w.request(w.ownerA, "GET", "/api/geocode?q=ab")).status).toBe(400);
    });
  });

  describe("FX01: one Property, two Structures, two repeat Projects", () => {
    it("holds a house and a detached garage, each with its own sections", async () => {
      const first = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "1420 Example Ave", city: "Sioux Falls", lat: 43.53, lng: -96.73 }));
      const propertyId = first.body.project.property_id;
      const repeat = await w.request(w.ownerA, "POST", "/api/projects", lead({ id: propertyId }, { workType: "replacement", repeatOf: first.body.project.id }));
      expect(repeat.status).toBe(201);
      const house = await w.request(w.ownerA, "POST", `/api/properties/${propertyId}/structures`, { name: "House", kind: "house" });
      const garage = await w.request(w.ownerA, "POST", `/api/properties/${propertyId}/structures`, { name: "Detached garage", kind: "detached_garage" });
      expect(house.status).toBe(201);
      for (const [structure, name, pitch] of [[house, "Main, rear", 6], [house, "Main, front", 6], [garage, "Garage", 4]] as const) {
        const s = await w.request(w.ownerA, "POST", `/api/structures/${structure.body.id}/sections`, { name, pitch });
        expect(s.status).toBe(201);
      }
      expect((await w.request(w.ownerA, "POST", `/api/structures/${garage.body.id}/sections`, { name: "Bad", pitch: 30 })).status).toBe(400);
      const p = await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`);
      expect(p.body.structures.map((s: { name: string; sections: unknown[] }) => [s.name, s.sections.length])).toEqual([["House", 2], ["Detached garage", 1]]);
      expect(p.body.projects).toHaveLength(2);
      expect(p.body.projects[1].repeat_of).toBe(first.body.project.id);
    });
  });

  describe("roof history (Dec. 9)", () => {
    let propertyId: string;
    let entryId: string;
    beforeAll(async () => {
      propertyId = (await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "700 History Ln", city: "Sioux Falls" }))).body.project.property_id;
    });

    it("keeps both sources of a conflict, and the reviewer's selection with a reason", async () => {
      const e = await w.request(w.ownerA, "POST", `/api/properties/${propertyId}/history`, {
        year: "2009",
        work: "Reroof",
        source: { kind: "Homeowner statement", givenBy: "Phone call, Oct 21", claim: "Full tear-off, one layer everywhere." },
      });
      expect(e.status).toBe(201);
      entryId = e.body.id;
      const second = await w.request(w.ownerA, "POST", `/api/history/${entryId}/sources`, {
        kind: "Rooftec inspection",
        givenBy: "Owner, Oct 27",
        claim: "Two layers on the rear section.",
        evidence: "Core cut, 2 photos",
      });
      expect(second.status).toBe(201);
      let p = (await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`)).body;
      const entry = p.history.find((h: { id: string }) => h.id === entryId);
      expect(entry.sources).toHaveLength(2);
      expect((await w.request(w.ownerA, "POST", `/api/history/${entryId}/select`, { sourceId: second.body.id, revision: entry.revision })).status).toBe(400);
      const chosen = await w.request(w.ownerA, "POST", `/api/history/${entryId}/select`, {
        sourceId: second.body.id,
        reason: "The core cut shows two layers at the rear.",
        revision: entry.revision,
      });
      expect(chosen.status).toBe(200);
      p = (await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`)).body;
      const after = p.history.find((h: { id: string }) => h.id === entryId);
      expect(after.selected_source_id).toBe(second.body.id);
      expect(after.selected_by).toBe(w.ownerA.userId);
      expect(after.sources).toHaveLength(2);
    });

    it("never edits or deletes a source", async () => {
      await expect(w.pool.query("update roof_history_source set claim = 'x' where entry_id = $1", [entryId])).rejects.toThrow(/append-only/);
      await expect(w.pool.query("delete from roof_history_source where entry_id = $1", [entryId])).rejects.toThrow(/append-only/);
    });

    it("refuses a selection of another entry's source", async () => {
      const other = await w.request(w.ownerA, "POST", `/api/properties/${propertyId}/history`, {
        year: "1994",
        work: "Original roof",
        source: { kind: "Homeowner statement", givenBy: "Phone call" },
      });
      const p = (await w.request(w.ownerA, "GET", `/api/properties/${propertyId}`)).body;
      const firstEntry = p.history.find((h: { id: string }) => h.id === entryId);
      const foreign = p.history.find((h: { id: string }) => h.id === other.body.id).sources[0].id;
      expect((await w.request(w.ownerA, "POST", `/api/history/${entryId}/select`, { sourceId: foreign, reason: "x", revision: firstEntry.revision })).status).toBe(400);
    });
  });

  describe("tenancy and roles (FX02)", () => {
    it("company B gets 404 on A's Property routes; Crew gets 403", async () => {
      const a = await w.request(w.ownerA, "POST", "/api/projects", lead({ addressLine: "900 Private Way", city: "Sioux Falls" }));
      const id = a.body.project.property_id;
      expect((await w.request(w.ownerB, "GET", `/api/properties/${id}`)).status).toBe(404);
      expect((await w.request(w.ownerB, "PATCH", `/api/properties/${id}/location`, { lat: 43.5, lng: -96.7, revision: 1 })).status).toBe(404);
      expect((await w.request(w.ownerB, "POST", `/api/properties/${id}/structures`, { name: "Shed" })).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", "/api/properties")).body.map((p: { id: string }) => p.id)).not.toContain(id);
      expect((await w.request(w.crewA, "GET", `/api/properties/${id}`)).status).toBe(403);
      expect((await w.request(w.crewA, "GET", "/api/geocode?q=100 Example Ave")).status).toBe(403);
    });
  });
});
