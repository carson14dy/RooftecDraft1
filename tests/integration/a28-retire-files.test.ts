import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld } from "./payment-api-helpers";

// A28 S2: Retire is refused while an executed agreement stands (route and database), the stale 409 names who and when, and a job's
// files open by kind (the design's pgFileMay). Every value is synthetic.

describe.skipIf(!hasDatabase)("A28 S2: retire, stale details and who opens a job file", () => {
  let w: World;
  let pm: Member;
  let gc: Member;
  let gcOther: Member;
  let seller: Member;
  let stranger: Member;
  const retire = (projectId: string, revision: number) => w.request(w.ownerA, "POST", `/api/projects/${projectId}/retire`, { reason: "no_response", revision });
  const revisionOf = async (projectId: string): Promise<number> => (await w.pool.query("select revision from project where id = $1", [projectId])).rows[0].revision;
  const sqlRetire = (projectId: string) => w.pool.query("update project set status = 'retired', retirement_reason = 'no_response', retired_at = now() where id = $1", [projectId]);

  beforeAll(async () => {
    w = await paymentApiWorld("a28s2");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a28@company-a.test");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a28@company-a.test");
    gcOther = await w.addMember(w.companyA, "general_contractor", "gc2-a28@company-a.test");
    seller = w.estimatorA;
    stranger = await w.addMember(w.companyA, "estimator", "sales2-a28@company-a.test");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("retire and the executed agreement", () => {
    it("is refused on an executed agreement: the route answers 409 agreement_executed, the database refuses a direct update", async () => {
      const job = await executedAt(w, "9000.00");
      const r = await retire(job.projectId, await revisionOf(job.projectId));
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "agreement_executed"]);
      expect(r.body.message).toMatch(/executed agreement/);
      await expect(sqlRetire(job.projectId)).rejects.toMatchObject({ code: "RT409", message: expect.stringMatching(/^agreement_executed: /) });
      expect((await w.pool.query("select status from project where id = $1", [job.projectId])).rows[0].status).toBe("open");
    });

    it("is allowed once the agreement is cancelled (dated reading 2026-12-10: a cancelled agreement does not block) and when there is none", async () => {
      const job = await executedAt(w, "8000.00");
      const c = await w.request(w.ownerA, "POST", `/api/agreements/${job.agreementId}/cancellation`, {
        customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
        receivedAt: new Date(Date.now() - 1800_000).toISOString(),
        method: "mail",
        note: "Synthetic cancellation",
        revision: job.revision,
      });
      expect(c.status, JSON.stringify(c.body)).toBe(200);
      const r = await retire(job.projectId, await revisionOf(job.projectId));
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      const none = await newProject(w, w.ownerA, "1 No Agreement St");
      await expect(sqlRetire(none.projectId)).resolves.toBeDefined();
      const none2 = await newProject(w, w.ownerA, "1b No Agreement St");
      const r2 = await retire(none2.projectId, await revisionOf(none2.projectId));
      expect(r2.status, JSON.stringify(r2.body)).toBe(200);
    });
  });

  describe("a stale retire", () => {
    it("answers 409 stale_revision with who made the newer write and when", async () => {
      const p = await newProject(w, w.ownerA, "2 Stale Ave");
      const old = await revisionOf(p.projectId);
      const patched = await w.request(pm, "PATCH", `/api/projects/${p.projectId}`, { accountableUserId: pm.userId, nextAction: "Call back", nextActionDue: "2026-12-20", revision: old });
      expect(patched.status, JSON.stringify(patched.body)).toBe(200);
      const r = await retire(p.projectId, old);
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "stale_revision"]);
      expect(r.body.message).toMatch(/changed since you read it; it is now at revision/);
      const name = (await w.pool.query("select name from auth_user where id = $1", [pm.userId])).rows[0].name;
      expect(r.body.details.changedBy).toBe(name);
      expect(Date.parse(r.body.details.changedAt)).toBeGreaterThan(Date.now() - 120_000);
      const missing = await w.request(w.ownerA, "POST", `/api/projects/${randomUUID()}/retire`, { reason: "no_response", revision: 1 });
      expect(missing.status).toBe(404);
    });
  });

  describe("who opens a project file", () => {
    let projectId: string;
    let other: string;
    const ids: Record<string, string> = {};
    const bytes = (tag: string) => Buffer.from(`%PDF-1.4\n% synthetic ${tag} ${randomUUID()}\n%%EOF\n`, "latin1");
    const upload = async (pid: string, kind: string) => {
      const r = await w.send(w.ownerA, "POST", `/api/projects/${pid}/job-documents`, bytes(kind), { "content-type": "application/pdf", "x-rooftec-idempotency-key": `a28-${randomUUID()}`, "x-rooftec-kind": kind });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      return r.body.document.id as string;
    };
    const status = async (m: Member, id: string) => (await w.fetchBytes(m, `/api/job-documents/${id}`)).status;
    const listed = async (m: Member, pid: string) => {
      const r = await w.request(m, "GET", `/api/projects/${pid}/job-documents`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return (r.body.documents as Array<{ id: string; kind: string }>).map((d) => d.kind).sort();
    };

    beforeAll(async () => {
      projectId = (await newProject(w, w.ownerA, "3 Files Ln")).projectId; // sold by the world's Sales member
      other = (await newProject(w, w.ownerA, "4 Others Ln")).projectId;
      await w.pool.query("update project set sold_by = $2 where id = $1", [other, stranger.userId]);
      for (const k of ["permit", "insurance_paper", "supplier_file", "other", "delivery_photo"]) ids[k] = await upload(projectId, k);
      ids.gcOwn = await upload(projectId, "other");
      ids.otherJobInsurance = await upload(other, "insurance_paper");
      // The General contractor filed one file himself: the Owner's upload is re-attributed (the append-only trigger is set aside for the fixture).
      await w.pool.query("alter table job_document disable trigger job_document_append_only");
      await w.pool.query("update job_document set created_by = $2 where id = $1", [ids.gcOwn, gc.userId]);
      await w.pool.query("alter table job_document enable trigger job_document_append_only");
    });

    it("Owner opens every kind; the new kinds are accepted", async () => {
      for (const k of ["permit", "insurance_paper", "supplier_file", "other", "gcOwn"]) expect(await status(w.ownerA, ids[k]!), k).toBe(200);
    });

    it("Project manager opens everything but a supplier file", async () => {
      for (const k of ["permit", "insurance_paper", "other", "gcOwn"]) expect(await status(pm, ids[k]!), k).toBe(200);
      expect(await status(pm, ids.supplier_file!)).toBe(404);
    });

    it("Sales open a permit and, on the job they sold, the other kinds but not a supplier file; on another's job only the permit", async () => {
      expect(await status(seller, ids.permit!)).toBe(200);
      expect(await status(seller, ids.insurance_paper!)).toBe(200);
      expect(await status(seller, ids.other!)).toBe(200);
      expect(await status(seller, ids.supplier_file!)).toBe(404);
      expect(await status(seller, ids.otherJobInsurance!)).toBe(404);
      expect(await status(stranger, ids.insurance_paper!)).toBe(404);
      expect(await status(stranger, ids.permit!)).toBe(200);
      expect(await status(stranger, ids.otherJobInsurance!)).toBe(200);
    });

    it("the General contractor opens a permit and his own file only; another one opens the permit alone; Crew are refused", async () => {
      expect(await status(gc, ids.permit!)).toBe(200);
      expect(await status(gc, ids.gcOwn!)).toBe(200);
      for (const k of ["insurance_paper", "supplier_file", "other"]) expect(await status(gc, ids[k]!), k).toBe(404);
      expect(await status(gcOther, ids.permit!)).toBe(200);
      expect(await status(gcOther, ids.gcOwn!)).toBe(404);
      expect(await status(w.crewA, ids.permit!)).toBe(403);
    });

    it("per kind and role, by id and in the job's list (an older kind keeps its pre-A28 rule: photo.read; the four W34 kinds follow permissions.md)", async () => {
      const oldKinds = ["receipt", "return_photo", "delivery_photo", "shift_code_photo", "inspection_document", "warranty_registration", "field_form"];
      const w34 = ["permit", "insurance_paper", "other", "supplier_file"];
      const projectId = (await newProject(w, w.ownerA, "5 Matrix Ln")).projectId; // sold by the world's Sales member (seller); the stranger sold another
      const own: Record<string, string> = {}; // filed by the Owner on the job Sales sold
      const byGc: Record<string, string> = {}; // filed by the General contractor on the same job
      for (const k of [...oldKinds, ...w34]) {
        own[k] = await upload(projectId, k);
        byGc[k] = await upload(projectId, k);
      }
      await w.pool.query("alter table job_document disable trigger job_document_append_only");
      for (const k of Object.keys(byGc)) await w.pool.query("update job_document set created_by = $2 where id = $1", [byGc[k], gc.userId]);
      await w.pool.query("alter table job_document enable trigger job_document_append_only");
      for (const k of oldKinds) {
        expect(await status(w.ownerA, own[k]!), `owner ${k}`).toBe(200);
        expect(await status(pm, own[k]!), `pm ${k}`).toBe(403); // no photo.read by default: the pre-A28 refusal
        expect(await status(seller, own[k]!), `sales own ${k}`).toBe(403);
        expect(await status(stranger, own[k]!), `sales other ${k}`).toBe(403);
        expect(await status(gc, own[k]!), `gc not uploader ${k}`).toBe(200); // photo.read, whoever filed it
        expect(await status(gc, byGc[k]!), `gc uploader ${k}`).toBe(200);
        expect(await status(gcOther, own[k]!), `gc other ${k}`).toBe(200);
        expect(await status(w.crewA, own[k]!), `crew ${k}`).toBe(403);
      }
      // [Owner, PM, Sales own job, Sales other's job, GC uploader, GC not uploader, Crew]
      const w34Matrix: Record<string, Array<number>> = {
        permit: [200, 200, 200, 200, 200, 200, 403],
        insurance_paper: [200, 200, 200, 404, 200, 404, 403],
        other: [200, 200, 200, 404, 200, 404, 403],
        supplier_file: [200, 404, 404, 404, 200, 404, 403],
      };
      for (const k of w34) {
        const row = [
          await status(w.ownerA, own[k]!), await status(pm, own[k]!), await status(seller, own[k]!), await status(stranger, own[k]!),
          await status(gc, byGc[k]!), await status(gc, own[k]!), await status(w.crewA, own[k]!),
        ];
        expect(row, k).toEqual(w34Matrix[k]);
      }
      // The list shows exactly the files the by-id route opens.
      for (const m of [pm, seller, stranger, gc, gcOther]) {
        const shown = new Set(((await w.request(m, "GET", `/api/projects/${projectId}/job-documents`)).body.documents as Array<{ id: string }>).map((d) => d.id));
        for (const id of [...Object.values(own), ...Object.values(byGc)]) expect(shown.has(id), `${m.userId} ${id}`).toBe((await status(m, id)) === 200);
      }
    });

    it("the list route shows each person only the files they may open, with no bytes", async () => {
      // delivery_photo is an older operational kind: it keeps the pre-A28 rule (photo.read), not the four-kind rule.
      expect(await listed(w.ownerA, projectId)).toEqual(["delivery_photo", "insurance_paper", "other", "other", "permit", "supplier_file"]);
      expect(await listed(pm, projectId)).toEqual(["insurance_paper", "other", "other", "permit"]);
      expect(await listed(seller, projectId)).toEqual(["insurance_paper", "other", "other", "permit"]);
      expect(await listed(stranger, projectId)).toEqual(["permit"]);
      expect(await listed(gc, projectId)).toEqual(["delivery_photo", "other", "permit"]);
      expect(await listed(gcOther, projectId)).toEqual(["delivery_photo", "permit"]);
      const one = (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/job-documents`)).body.documents[0];
      expect(Object.keys(one).sort()).toEqual(["createdAt", "createdBy", "fileName", "id", "kind"]);
      expect((await w.request(w.ownerA, "GET", `/api/projects/${randomUUID()}/job-documents`)).status).toBe(404);
      expect((await w.request(w.crewA, "GET", `/api/projects/${projectId}/job-documents`)).status).toBe(403);
    });
  });
});
