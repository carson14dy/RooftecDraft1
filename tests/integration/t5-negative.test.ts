import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { withTenant } from "../../server/db";
import { createWorld, hasDatabase, jsonWithoutIds, newProject, type World } from "./helpers";

// T5 (§19, FX02): company B is denied on A's ids for every route class; row-level security returns zero rows
// when authorize() is bypassed; Crew sees no prices; a role change applies at the next authenticated action.
describe.skipIf(!hasDatabase)("T5: tenant and authorization negative tests", () => {
  let w: World;
  let sourceA: { id: string; revision: number };
  let evidenceA: string;
  // T11: A's project, structure, section and product.
  let projectA: { projectId: string; propertyId: string };
  let structureA: string;
  let sectionA: string;
  let productA: string;

  beforeAll(async () => {
    w = await createWorld();
    sourceA = (await w.request(w.ownerA, "POST", "/api/sources", { namespace: "a-only", name: "A only", capabilityMode: "manual" })).body;
    evidenceA = (await w.request(w.ownerA, "POST", "/api/evidence", { kind: "photo", capabilityMode: "manual" })).body.id;
    projectA = await newProject(w, w.ownerA, "1420 Example Ave");
    structureA = (await w.request(w.ownerA, "POST", `/api/properties/${projectA.propertyId}/structures`, { name: "House" })).body.id;
    sectionA = (await w.request(w.ownerA, "POST", `/api/structures/${structureA}/sections`, { name: "Main", pitch: "6.00" })).body.id;
    productA = (await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "underlayment", packageUnit: "roll", name: "Synthetic underlayment" })).body.id;
  });

  /** The T11 routes on company A's ids (measurements, draft quote, structures, sections, pricebook). */
  const t11Routes = (): Array<[string, string, unknown?]> => [
    ["GET", `/api/projects/${projectA.projectId}/measurements`],
    ["POST", `/api/projects/${projectA.projectId}/measurements`, { sectionId: sectionA, kind: "roof_area", value: "100", method: "sloped_area_on_roof", source: "x" }],
    ["GET", `/api/projects/${projectA.projectId}/draft-quote`],
    ["POST", `/api/properties/${projectA.propertyId}/structures`, { name: "Shed" }],
    ["PATCH", `/api/structures/${structureA}`, { name: "Taken", revision: 1 }],
    ["POST", `/api/structures/${structureA}/sections`, { name: "Taken" }],
    ["PATCH", `/api/sections/${sectionA}`, { name: "Taken", revision: 1 }],
    ["PATCH", `/api/pricebook/products/${productA}`, { name: "Taken", revision: 1 }],
    ["POST", `/api/pricebook/products/${productA}/prices`, { price: "1.00", source: "x" }],
    ["POST", `/api/pricebook/products/${productA}/flags`, { kind: "stale", reason: "x" }],
  ];
  afterAll(async () => w?.close());

  describe("company B on company A's ids, per route class", () => {
    it("read by id: 404, the same as an id that does not exist", async () => {
      expect((await w.request(w.ownerB, "GET", `/api/sources/${sourceA.id}`)).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", `/api/evidence/${evidenceA}`)).status).toBe(404);
      expect((await w.request(w.ownerB, "GET", "/api/sources/00000000-0000-4000-8000-000000000000")).status).toBe(404);
    });

    it("update by id: 404, and A's record is unchanged", async () => {
      const r = await w.request(w.ownerB, "PATCH", `/api/sources/${sourceA.id}`, { name: "Taken over", capabilityMode: "live", revision: sourceA.revision });
      expect(r.status).toBe(404);
      expect((await w.request(w.ownerA, "GET", `/api/sources/${sourceA.id}`)).body.name).toBe("A only");
    });

    it("membership changes and revocation: 404", async () => {
      expect((await w.request(w.ownerB, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "owner_admin", revision: 1 })).status).toBe(404);
      expect((await w.request(w.ownerB, "DELETE", `/api/members/${w.crewA.membershipId}`)).status).toBe(404);
      expect((await w.request(w.crewA, "GET", "/api/me")).status).toBe(200);
    });

    it("create under A's parent: 404", async () => {
      const r = await w.request(w.ownerB, "POST", `/api/sources/${sourceA.id}/records`, { rawKey: "1", capabilityMode: "manual" });
      expect(r.status).toBe(404);
    });

    it("T11 routes: 404 on A's project, structure, section and product, and A's rows stay unchanged", async () => {
      for (const [method, path, body] of t11Routes()) {
        expect((await w.request(w.ownerB, method, path, body)).status, `${method} ${path}`).toBe(404);
      }
      const { rows } = await w.pool.query("select (select count(*)::int from measurement) as m, (select name from roof_section where id = $1) as s, (select count(*)::int from price_event) as e", [sectionA]);
      expect(rows[0]).toEqual({ m: 0, s: "Main", e: 0 });
      const pricebook = await w.request(w.ownerB, "GET", "/api/pricebook");
      expect(JSON.stringify(pricebook.body)).not.toContain(productA);
    });

    it("lists hold only B's rows", async () => {
      const sources = await w.request(w.ownerB, "GET", "/api/sources");
      expect(sources.body.map((s: { id: string }) => s.id)).not.toContain(sourceA.id);
      const members = await w.request(w.ownerB, "GET", "/api/members");
      expect(members.body.map((m: { user_id: string }) => m.user_id)).toEqual([w.ownerB.userId]);
      const audit = await w.request(w.ownerB, "GET", "/api/audit");
      expect(audit.body.every((a: { record_id: string }) => a.record_id !== sourceA.id)).toBe(true);
      const company = await w.request(w.ownerB, "GET", "/api/company");
      expect(company.body.id).toBe(w.companyB);
    });
  });

  describe("row-level security as the second layer", () => {
    it("returns zero rows of A when a query runs as B without authorize()", async () => {
      const seen = await withTenant(w.pool, { companyId: w.companyB, userId: w.ownerB.userId }, async (c) => ({
        sources: (await c.query("select id from source_definition where id = $1", [sourceA.id])).rowCount,
        evidence: (await c.query("select id from evidence where id = $1", [evidenceA])).rowCount,
        members: (await c.query("select id from membership where company_id = $1", [w.companyA])).rowCount,
        audit: (await c.query("select id from audit_event where company_id = $1", [w.companyA])).rowCount,
        company: (await c.query("select id from company where id = $1", [w.companyA])).rowCount,
      }));
      expect(seen).toEqual({ sources: 0, evidence: 0, members: 0, audit: 0, company: 0 });
    });

    it("refuses to write a row into another company, even in SQL", async () => {
      await expect(
        withTenant(w.pool, { companyId: w.companyB, userId: w.ownerB.userId }, (c) =>
          c.query("insert into source_definition (company_id, namespace, name) values ($1, 'smuggled', 'Smuggled')", [w.companyA]),
        ),
      ).rejects.toThrow(/row-level security/);
      const updated = await withTenant(w.pool, { companyId: w.companyB, userId: w.ownerB.userId }, (c) =>
        c.query("update source_definition set name = 'x' where id = $1", [sourceA.id]),
      );
      expect(updated.rowCount).toBe(0);
    });
  });

  describe("Crew (FX02)", () => {
    it("sees no prices", async () => {
      expect((await w.request(w.crewA, "GET", "/api/company/rates")).status).toBe(403);
      const owner = await w.request(w.ownerA, "GET", "/api/company/rates");
      expect(owner.status).toBe(200);
      expect(owner.body.baseCashPerSquare).toBe("370.00");
      expect(owner.body.pitchAddOnPerSquare).toBeNull();
      const me = await w.request(w.crewA, "GET", "/api/company");
      expect(jsonWithoutIds(me.body)).not.toMatch(/370|420|price|rate/i);
    });

    it("is denied every Owner/Admin route", async () => {
      const denied: Array<[string, string, unknown?]> = [
        ["PATCH", "/api/company", { name: "Crew renamed it", revision: 1 }],
        ["GET", "/api/members"],
        ["POST", "/api/members", { email: "x@company-a.test", name: "X", role: "crew" }],
        ["PATCH", `/api/members/${w.ownerA.membershipId}`, { role: "crew", revision: 1 }],
        ["DELETE", `/api/members/${w.ownerA.membershipId}`],
        ["GET", "/api/audit"],
        ["GET", "/api/sources"],
        ["POST", "/api/sources", { namespace: "crew", name: "Crew", capabilityMode: "manual" }],
        ["GET", `/api/sources/${sourceA.id}`],
        ["PATCH", `/api/sources/${sourceA.id}`, { name: "x", capabilityMode: "manual", revision: 1 }],
        ["POST", `/api/sources/${sourceA.id}/records`, { rawKey: "9", capabilityMode: "manual" }],
        ["GET", `/api/evidence/${evidenceA}`],
        // T11: no measurements, draft quotes or pricebook for Crew
        ...t11Routes(),
        ["GET", "/api/pricebook"],
        ["POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x" }],
      ];
      for (const [method, path, body] of denied) {
        const r = await w.request(w.crewA, method, path, body);
        expect(r.status, `${method} ${path}`).toBe(403);
      }
    });

    it("can append evidence: notes, photos and checklists", async () => {
      const r = await w.request(w.crewA, "POST", "/api/evidence", { kind: "checklist", capabilityMode: "manual" });
      expect(r.status).toBe(201);
    });
  });

  it("answers 401 to every route without a session", async () => {
    for (const [method, path] of [
      ["GET", "/api/me"],
      ["GET", "/api/company"],
      ["GET", "/api/company/rates"],
      ["GET", "/api/members"],
      ["GET", "/api/audit"],
      ["GET", "/api/sources"],
      ["POST", "/api/evidence"],
      ["GET", "/api/pricebook"],
      ["POST", "/api/pricebook/products"],
    ] as const) {
      expect((await w.request(null, method, path, method === "GET" ? undefined : {})).status, `${method} ${path}`).toBe(401);
    }
    for (const [method, path] of t11Routes()) {
      expect((await w.request(null, method, path, method === "GET" ? undefined : {})).status, `${method} ${path}`).toBe(401);
    }
  });

  it("applies a role change at the next authenticated action", async () => {
    const promote = await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "owner_admin", revision: 1 });
    expect(promote.status).toBe(200);
    expect((await w.request(w.crewA, "GET", "/api/company/rates")).status).toBe(200);
    // A14: the new roles are real values, a person may be moved to each, and none of them is Owner/Admin.
    const gc = await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "general_contractor", revision: promote.body.revision });
    expect(gc.status, JSON.stringify(gc.body)).toBe(200);
    expect((await w.request(w.crewA, "GET", "/api/company/rates")).status).toBe(403);
    expect((await w.request(w.crewA, "GET", "/api/audit")).status).toBe(403);
    const pm = await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "project_manager", revision: gc.body.revision });
    expect(pm.status, JSON.stringify(pm.body)).toBe(200);
    expect((await w.request(w.crewA, "GET", "/api/members")).status).toBe(403);
    const demote = await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "crew", revision: pm.body.revision });
    expect(demote.status).toBe(200);
    expect((await w.request(w.crewA, "GET", "/api/company/rates")).status).toBe(403);
  });
});
