import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COST_KEYS } from "../../server/draft-quote";
import { type BuiltRoof, buildRoof, createWorld, hasDatabase, jsonWithoutIds, keysOf, newProject, type World } from "./helpers";

// The Estimator's cells (permissions.md, Dec. 1, Dec. 9, Dec. 10, Dec. 15; T11 plan D8; FX02 for Stage C,
// exit lines B1.3, B1.5 and F.3): measurements and draft quotes by default, no approval and no management;
// internal costs and roof-history confirmation only through an explicit grant, read fresh at the next request.
describe.skipIf(!hasDatabase)("T11: the Estimator", () => {
  let w: World;
  let roof: BuiltRoof;
  let historyEntry: { id: string; sourceId: string };

  const grant = async (grants: { internalCostGrant?: boolean; historyConfirmGrant?: boolean }) => {
    const members = await w.request(w.ownerA, "GET", "/api/members");
    const me = members.body.find((m: { id: string }) => m.id === w.estimatorA.membershipId);
    const r = await w.request(w.ownerA, "PATCH", `/api/members/${w.estimatorA.membershipId}`, { role: "estimator", revision: me.revision, ...grants });
    expect(r.status).toBe(200);
    return r.body;
  };

  beforeAll(async () => {
    w = await createWorld();
    // The Estimator measures the whole roof itself; the Owner made the Project.
    roof = await buildRoof(w, w.estimatorA, "1420 Estimator Ave", {
      structures: [{ id: "h", name: "House", kind: "house", edges: { eave: "1200", rake: "960", hip: "0", ridge: "480", valley: "0" }, counts: { roof_vent: "4", pipe_boot: "2" } }],
      sections: [{ id: "A", structureId: "h", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" }],
    });
    const p = await w.request(w.ownerA, "POST", "/api/pricebook/products", { recipeLine: "shingles", packageUnit: "bundle", name: "Synthetic Duration bundle" });
    await w.request(w.ownerA, "POST", `/api/pricebook/products/${p.body.id}/prices`, { price: "47.39", source: "synthetic shelf tag" });
    const h = await w.request(w.ownerA, "POST", `/api/properties/${roof.propertyId}/history`, { year: "2009", work: "Reroof", source: { kind: "Homeowner statement", givenBy: "Phone call" } });
    const second = await w.request(w.ownerA, "POST", `/api/history/${h.body.id}/sources`, { kind: "Inspection", givenBy: "Owner", claim: "Two layers at the rear" });
    historyEntry = { id: h.body.id, sourceId: second.body.id };
  });
  afterAll(async () => w?.close());

  it("reads properties, writes structures, sections and measurements, and reads measurements", async () => {
    expect((await w.request(w.estimatorA, "GET", `/api/properties/${roof.propertyId}`)).status).toBe(200);
    expect((await w.request(w.estimatorA, "GET", "/api/properties")).status).toBe(200);
    const st = await w.request(w.estimatorA, "POST", `/api/properties/${roof.propertyId}/structures`, { name: "Detached garage", kind: "detached_garage" });
    expect(st.status).toBe(201);
    const sec = await w.request(w.estimatorA, "POST", `/api/structures/${st.body.id}/sections`, { name: "G", pitch: "4.00", pitchLabel: "measured" });
    expect(sec.status).toBe(201);
    expect((await w.request(w.estimatorA, "PATCH", `/api/sections/${sec.body.id}`, { layers: 1, stories: 1, system: "asphalt_shingle", revision: sec.body.revision })).status).toBe(200);
    expect((await w.request(w.estimatorA, "PATCH", `/api/structures/${st.body.id}`, { name: "Garage", revision: st.body.revision })).status).toBe(200);
    const m = await w.request(w.estimatorA, "POST", `/api/projects/${roof.projectId}/measurements`, { sectionId: sec.body.id, kind: "roof_area", value: "528", method: "sloped_area_on_roof", source: "synthetic tape" });
    expect(m.status).toBe(201);
    expect(m.body.measurement.recordedBy).toBe(w.estimatorA.userId);
    const v = await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/measurements`);
    expect(v.status).toBe(200);
    expect(v.body.structures).toHaveLength(2);
  });

  it("sees only each Project's id, work type and status on the property, never its lead or next action (review F13)", async () => {
    const est = await w.request(w.estimatorA, "GET", `/api/properties/${roof.propertyId}`);
    expect(est.status).toBe(200);
    expect(est.body.projects).toHaveLength(1);
    // A15: Sales read every open job, so the property shows each job's lead and next action as the Owner's view does; no amount is on it.
    expect(est.body.projects[0]).toMatchObject({ id: roof.projectId, work_type: "replacement", status: "open", next_action: "Measure the roof" });
    expect(JSON.stringify(est.body)).not.toMatch(/total|price|amount|cents/i);
    const owner = await w.request(w.ownerA, "GET", `/api/properties/${roof.propertyId}`);
    expect(owner.body.projects[0]).toMatchObject({ id: roof.projectId, next_action: "Measure the roof", next_action_due: "2026-11-12" });
    expect(owner.body.projects[0]).toHaveProperty("lead_class");
  });

  it("reads the draft quote with customer prices, quantities and warnings, and no internal cost key", async () => {
    const q = await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(q.status).toBe(200);
    expect(q.body.showsCosts).toBe(false);
    const keys = keysOf(q.body);
    expect(COST_KEYS.filter((k) => keys.has(k))).toEqual([]);
    // 2500 sq ft on the house plus the Estimator's 528 sq ft garage: 30.28 squares at $370 (PRC-1).
    expect(q.body.directRate.cash.baseKnownPart).toBe("11203.60");
    expect(q.body.directRate.billableSquares.total).toEqual({ known: true, value: "30.28" });
    expect(q.body.takeoff.lines.find((l: { key: string }) => l.key === "shingles").price).toMatchObject({ state: "freshness-unknown" });
    expect(jsonWithoutIds(q.body)).not.toMatch(/47\.39|4739/);
    expect(q.body.warnings.length).toBeGreaterThan(0);
    const owner = await w.request(w.ownerA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(COST_KEYS.filter((k) => !keysOf(owner.body).has(k))).toEqual([]);
  });

  it("reads the pricebook's states without prices", async () => {
    const p = await w.request(w.estimatorA, "GET", "/api/pricebook");
    expect(p.status).toBe(200);
    expect(p.body.showsCosts).toBe(false);
    const shingles = p.body.lines.find((l: { key: string }) => l.key === "shingles").products[0];
    expect(shingles.state).toBe("freshness-unknown");
    expect(shingles).not.toHaveProperty("lastGood");
    expect(shingles).not.toHaveProperty("history");
    expect(jsonWithoutIds(p.body)).not.toMatch(/47\.39|4739/);
  });

  it("may create a lead and hand over nothing else it was not given (A14: 'sales may create leads')", async () => {
    const made = await w.request(w.estimatorA, "POST", "/api/projects", { idempotencyKey: "estimator-project-1", workType: "replacement", leadSource: "phone_call", nextAction: "x", nextActionDue: "2026-11-12", property: { addressLine: "1 X St" } });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    // A15: Sales read every open job; changing a Project stays refused.
    expect((await w.request(w.estimatorA, "GET", `/api/projects/${made.body.project.id}`)).status).toBe(200);
    expect((await w.request(w.estimatorA, "POST", `/api/projects/${made.body.project.id}/retire`, {})).status).toBe(403);
  });

  it("is denied rates, the pricebook's management, members, exports, crew, Projects and history confirmation (403)", async () => {
    const shingles = (await w.request(w.ownerA, "GET", "/api/pricebook")).body.lines.find((l: { key: string }) => l.key === "shingles").products[0];
    const denied: Array<[string, string, unknown?]> = [
      ["GET", "/api/company/rates"],
      ["POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x" }],
      ["PATCH", `/api/pricebook/products/${shingles.id}`, { name: "x", revision: shingles.revision }],
      ["POST", `/api/pricebook/products/${shingles.id}/prices`, { price: "1.00", source: "x" }],
      ["POST", `/api/pricebook/products/${shingles.id}/flags`, { kind: "stale", reason: "x" }],
      ["GET", "/api/members"],
      ["PATCH", `/api/members/${w.estimatorA.membershipId}`, { role: "estimator", internalCostGrant: true, revision: 1 }],
      ["POST", "/api/exports"],
      ["GET", "/api/exports/parts"],
      ["GET", `/api/projects/${roof.projectId}/crew`],
      ["POST", `/api/projects/${roof.projectId}/crew`, { userId: w.crewA.userId }],
      // (A14: Sales create a lead, 2026-11-16 "sales may create leads"; the project reads and changes below stay refused until A15's job scope)
      ["PATCH", `/api/projects/${roof.projectId}`, { accountableUserId: w.estimatorA.userId, nextAction: "x", nextActionDue: "2026-11-12", revision: 1 }],
      ["PATCH", `/api/properties/${roof.propertyId}/location`, { lat: 43.5, lng: -96.7, revision: 1 }],
      ["POST", `/api/properties/${roof.propertyId}/history`, { year: "2010", work: "x", source: { kind: "x", givenBy: "x" } }],
      ["POST", `/api/history/${historyEntry.id}/select`, { sourceId: historyEntry.sourceId, reason: "x", revision: 1 }],
      ["GET", "/api/audit"],
      ["GET", "/api/system/backups"],
      // T12: an Estimator prepares quote versions but never types a final price, approves, returns, voids or accepts.
      ["POST", `/api/projects/${roof.projectId}/quote-versions`, { idempotencyKey: "estimator-typed-1", pricing: { mode: "final-entered", total: "9999.99" }, expectedHeadVersionId: null }],
      ["POST", `/api/quote-versions/${randomUUID()}/approve`, { revision: 1, snapshotSha256: "0".repeat(64) }],
      ["POST", `/api/quote-versions/${randomUUID()}/return`, { revision: 1, reason: "x" }],
      ["POST", `/api/quote-versions/${randomUUID()}/void`, { revision: 1, reason: "x" }],
      ["POST", `/api/quote-versions/${randomUUID()}/accept`, { revision: 1, documentSha256: "0".repeat(64), idempotencyKey: "estimator-accept-1", method: "other", note: "x" }],
    ];
    for (const [method, path, body] of denied) {
      expect((await w.request(w.estimatorA, method, path, body)).status, `${method} ${path}`).toBe(403);
    }
    // Carson, 2026-12-10: Sales list the photos of a job that is their own and no other (the original and the upload stay refused).
    const was = (await w.pool.query<{ sold_by: string | null; accountable_user_id: string }>("select sold_by, accountable_user_id from project where id = $1", [roof.projectId])).rows[0]!;
    const setOwner = (soldBy: string | null, accountable: string) => w.pool.query("update project set sold_by = $2, accountable_user_id = $3 where id = $1", [roof.projectId, soldBy, accountable]);
    await setOwner(null, w.ownerA.userId);
    expect((await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/photos`)).status, "a job not theirs").toBe(403);
    await setOwner(w.estimatorA.userId, w.ownerA.userId);
    expect((await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/photos`)).status, "a job of their own").toBe(200);
    await setOwner(was.sold_by, was.accountable_user_id);
  });

  it("sees internal costs at the next request once granted, and stops at the next request once revoked", async () => {
    const granted = await grant({ internalCostGrant: true });
    expect(granted).toMatchObject({ internal_cost_grant: true, history_confirm_grant: false });
    expect((await w.request(w.estimatorA, "GET", "/api/me")).body).toMatchObject({ role: "estimator", internalCostGrant: true, historyConfirmGrant: false });
    const q = await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(q.body.showsCosts).toBe(true);
    expect(COST_KEYS.filter((k) => !keysOf(q.body).has(k))).toEqual([]);
    // 30.28 squares at $100 (LAB-1), both below 7/12.
    expect(q.body.labor.total).toEqual({ known: true, value: "3028.00" });
    expect((await w.request(w.estimatorA, "GET", "/api/company/rates")).status).toBe(200);
    const p = (await w.request(w.estimatorA, "GET", "/api/pricebook")).body;
    expect(p.lines.find((l: { key: string }) => l.key === "shingles").products[0].lastGood.price).toBe("47.39");
    // Costs, not management: still no pricebook writes.
    expect((await w.request(w.estimatorA, "POST", "/api/pricebook/products", { recipeLine: "starter", packageUnit: "bundle", name: "x" })).status).toBe(403);

    await grant({});
    const after = await w.request(w.estimatorA, "GET", `/api/projects/${roof.projectId}/draft-quote`);
    expect(COST_KEYS.filter((k) => keysOf(after.body).has(k))).toEqual([]);
    expect((await w.request(w.estimatorA, "GET", "/api/company/rates")).status).toBe(403);
  });

  it("confirms a roof-history conflict only with history_confirm_grant", async () => {
    const entry = () => w.request(w.estimatorA, "GET", `/api/properties/${roof.propertyId}`).then((r) => r.body.history.find((h: { id: string }) => h.id === historyEntry.id));
    const select = async () =>
      w.request(w.estimatorA, "POST", `/api/history/${historyEntry.id}/select`, { sourceId: historyEntry.sourceId, reason: "Core cut shows two layers", revision: (await entry()).revision });
    expect((await select()).status).toBe(403);
    await grant({ historyConfirmGrant: true });
    const ok = await select();
    expect(ok.status).toBe(200);
    expect((await entry()).selected_by).toBe(w.estimatorA.userId);
    await grant({});
    expect((await select()).status).toBe(403);
  });

  it("refuses either grant on anyone but an Estimator (400)", async () => {
    const members = (await w.request(w.ownerA, "GET", "/api/members")).body;
    const crew = members.find((m: { id: string }) => m.id === w.crewA.membershipId);
    expect((await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "crew", internalCostGrant: true, revision: crew.revision })).status).toBe(400);
    expect((await w.request(w.ownerA, "PATCH", `/api/members/${w.crewA.membershipId}`, { role: "crew", historyConfirmGrant: true, revision: crew.revision })).status).toBe(400);
    expect(members.every((m: Record<string, unknown>) => "internal_cost_grant" in m && "history_confirm_grant" in m)).toBe(true);
  });

  it("gets 404 on company B's records, and company B gets 404 on A's", async () => {
    const b = await newProject(w, w.ownerB, "2207 Example Ave");
    for (const path of [`/api/projects/${b.projectId}/measurements`, `/api/projects/${b.projectId}/draft-quote`, `/api/properties/${b.propertyId}`]) {
      expect((await w.request(w.estimatorA, "GET", path)).status, path).toBe(404);
    }
    expect((await w.request(w.estimatorA, "POST", `/api/properties/${b.propertyId}/structures`, { name: "x" })).status).toBe(404);
    for (const path of [`/api/projects/${roof.projectId}/measurements`, `/api/projects/${roof.projectId}/draft-quote`]) {
      expect((await w.request(w.ownerB, "GET", path)).status, path).toBe(404);
    }
  });
});
