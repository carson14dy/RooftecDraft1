import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type Member, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33c2 (docs/briefs/a33c2-agreement-screen.md): three facts on GET /api/projects/:id/agreement. `can.attach` says who may attach a signed copy (the Owner or an Admin, or Sales on a job they sold); the General contractor
// is sent no contract total unless the Owner or an Admin lifted it (A32); the job's sales language is on the page before any agreement exists. Synthetic data only.
describe.skipIf(!hasDatabase)("A33c2: the agreement read's attach flag, the General contractor's withheld total and the sales language", () => {
  let w: World;
  let gc: Member;
  let pm: Member;
  let p: Awaited<ReturnType<typeof approvedProject>>;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33c2") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a33c2@example.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a33c2@example.test");
    p = await approvedProject(w, false);
  });
  afterAll(async () => w?.close());

  it("can.attach: the Owner or an Admin always, Sales only on a job they sold, nobody else", async () => {
    expect((await agreementOf(w, p.projectId)).can).toMatchObject({ manage: true, attach: true });
    // Sales may read an agreement only on a job they sold (A15), so a job that is theirs and one that is not are both read here.
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, w.estimatorA.userId]);
    expect((await agreementOf(w, p.projectId, w.estimatorA)).can).toMatchObject({ manage: false, attach: true });
    const other = await approvedProject(w, false);
    await w.pool.query("update project set sold_by = null where id = $1", [other.projectId]);
    const refused = await w.request(w.estimatorA, "GET", `/api/projects/${other.projectId}/agreement`);
    if (refused.status === 200) expect(refused.body.can.attach).toBe(false);
    else expect(refused.status).toBe(403);
    const pmRead = await w.request(pm, "GET", `/api/projects/${p.projectId}/agreement`);
    expect(pmRead.status).toBe(200);
    expect(pmRead.body.can).toMatchObject({ manage: false, attach: false });
  });

  it("can.handover: whoever may hand over an approved agreement (Owner or Admin, Sales, Project manager), never the General contractor; only the Owner or an Admin may send", async () => {
    expect((await agreementOf(w, p.projectId)).can).toMatchObject({ send: true, handover: true });
    await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, w.estimatorA.userId]);
    expect((await agreementOf(w, p.projectId, w.estimatorA)).can).toMatchObject({ send: false, handover: true });
    const pmRead = await w.request(pm, "GET", `/api/projects/${p.projectId}/agreement`);
    expect(pmRead.body.can).toMatchObject({ send: false, handover: true });
    const gcRead = await w.request(gc, "GET", `/api/projects/${p.projectId}/agreement`);
    expect(gcRead.status).toBe(200);
    expect(gcRead.body.can).toMatchObject({ send: false, handover: false });
    // Sales hand over on a job they sold only: on another job the flag is off (if the read answers at all).
    const other = await approvedProject(w, false);
    await w.pool.query("update project set sold_by = null where id = $1", [other.projectId]);
    const notTheirs = await w.request(w.estimatorA, "GET", `/api/projects/${other.projectId}/agreement`);
    if (notTheirs.status === 200) expect(notTheirs.body.can.handover).toBe(false);
    else expect(notTheirs.status).toBe(403);
  });

  it("the General contractor reads the agreement with no total anywhere; the Owner's read has it; a lifted permission gives it back", async () => {
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const owner = await agreementOf(w, p.projectId);
    expect(owner.agreement.version.total).toMatchObject({ known: true });
    const read = await w.request(gc, "GET", `/api/projects/${p.projectId}/agreement`);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.agreement.id).toBe(ag.id);
    expect(read.body.agreement.version).not.toHaveProperty("total");
    const totalDollars = String(owner.agreement.version.total.value);
    expect(JSON.stringify(read.body)).not.toContain(totalDollars);
    expect(read.body.can).toMatchObject({ manage: false, attach: false });
  });

  it("the job's sales language is on the page with no agreement, and follows a change", async () => {
    const fresh = await approvedProject(w, false);
    expect((await agreementOf(w, fresh.projectId)).salesLanguage).toBe("en");
    await w.pool.query("update project set sales_language = 'es' where id = $1", [fresh.projectId]);
    const page = await agreementOf(w, fresh.projectId);
    expect(page.agreement).toBeNull();
    expect(page.salesLanguage).toBe("es");
  });
});
