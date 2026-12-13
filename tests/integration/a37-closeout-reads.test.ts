import { randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { mayDoAction } from "../../app/pages/project/closeout/data";
import { sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, newProject, type World } from "./helpers";
import { executedAt, paymentApiWorld, today, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// A37 screen, T2: three small reads the Closeout page needs. Each read is gated by the key of its write. Synthetic values only.
//   GET /api/projects/:id/closeout           documents[].old: the earlier versions of each current document, newest first (closeout.read)
//   GET /api/projects/:id/review-request     the job's review request or null (delivery.handover)
//   GET /api/projects/:id/watch              storm-watch state of the job's property (lead.create)

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;
const BODY = "Thanks again! Would you leave us a review? https://example.test/review";

describe.skipIf(!hasDatabase)("A37 T2: the closeout page's three reads", () => {
  let w: World;
  let admin: Member;
  let allen: Member; // Project manager
  let gabe: Member; // Sales, sold the job
  let eli: Member; // Sales, did not sell it
  let jaran: Member; // General contractor
  let e: ExecutedAt;
  const at = (id: string, tail = "") => `/api/projects/${id}${tail}`;
  const get = (m: Member | null, path: string) => w.request(m, "GET", path);

  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  const cert = (body: Record<string, unknown> = {}) => w.request(w.ownerA, "POST", at(e.projectId, "/closeout-documents"), { idempotencyKey: key("cdoc"), kind: "completion_certificate", ...body });

  beforeAll(async () => {
    w = await paymentApiWorld("a37reads");
    admin = await w.addMember(w.companyA, "owner_admin", "admin-a37r@company-a.test");
    allen = await w.addMember(w.companyA, "project_manager", "allen-a37r@company-a.test");
    gabe = await w.addMember(w.companyA, "estimator", "gabe-a37r@company-a.test");
    jaran = await w.addMember(w.companyA, "general_contractor", "jaran-a37r@company-a.test");
    eli = await w.addMember(w.companyA, "estimator", "eli-a37r@company-a.test");
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 })).status).toBe(200);
    e = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, gabe.userId]);
    expect((await w.request(w.ownerA, "POST", at(e.projectId, "/gc-assignment"), { membershipId: jaran.membershipId })).status).toBe(201);
    for (const s of STAGES) await addPhoto(e.projectId, s);
    const phys = await w.request(w.ownerA, "POST", at(e.projectId, "/completion"), { idempotencyKey: key("phys"), kind: "physical", completedOn: await today(w) });
    expect(phys.status, JSON.stringify(phys.body)).toBe(201);
  }, 240_000);
  afterAll(async () => w?.close());

  describe("closeout documents carry their earlier versions", () => {
    it("a document never replaced has an empty old list; after two replaces the current one lists both earlier versions, newest first", async () => {
      const first = await cert();
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      const one = (await get(w.ownerA, at(e.projectId, "/closeout"))).body.documents;
      expect(one).toHaveLength(1);
      expect(one[0]).toMatchObject({ id: first.body.document.id, old: [] });

      const second = await cert({ supersedesId: first.body.document.id });
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      const third = await cert({ supersedesId: second.body.document.id });
      expect(third.status, JSON.stringify(third.body)).toBe(201);

      const docs = (await get(w.ownerA, at(e.projectId, "/closeout"))).body.documents;
      expect(docs).toHaveLength(1);
      expect(docs[0].id).toBe(third.body.document.id);
      const row = async (id: string) => (await w.pool.query<{ sha256: string; created_at: Date }>("select sha256, created_at from closeout_document where id = $1", [id])).rows[0]!;
      const s = await row(second.body.document.id);
      const f = await row(first.body.document.id);
      expect(docs[0].old).toEqual([
        { id: second.body.document.id, sha256: s.sha256, createdAt: s.created_at.toISOString() },
        { id: first.body.document.id, sha256: f.sha256, createdAt: f.created_at.toISOString() },
      ]);
      expect(Object.keys(docs[0].old[0]).sort()).toEqual(["createdAt", "id", "sha256"]);
    });

    it("the read keeps its roles: Owner, Admin, PM, Sales and GC read it with the old list; Crew is refused; another company's job is not found", async () => {
      for (const m of [w.ownerA, admin, allen, gabe, jaran]) {
        const r = await get(m, at(e.projectId, "/closeout"));
        expect(r.status, m.email).toBe(200);
        expect(r.body.documents[0].old.length, m.email).toBe(2);
      }
      expect((await get(w.crewA, at(e.projectId, "/closeout"))).status).toBe(403);
      expect((await get(w.ownerB, at(e.projectId, "/closeout"))).status).toBe(404);
    });
  });

  describe("GET /projects/:id/review-request (delivery.handover)", () => {
    let phone: string;
    it("is { request: null } before one is handed over", async () => {
      for (const m of [w.ownerA, admin, allen, gabe]) {
        const r = await get(m, at(e.projectId, "/review-request"));
        expect(r.status, m.email).toBe(200);
        expect(r.body).toEqual({ request: null });
      }
    });

    it("returns the request as the POST does, then its result, with no phone number or customer name", async () => {
      phone = (await w.pool.query<{ id: string }>(
        `select cp.id from project_contact pc join contact_point cp on cp.contact_id = pc.contact_id and cp.kind = 'phone' where pc.project_id = $1 order by pc.is_primary desc, cp.created_at, cp.id limit 1`, [e.projectId])).rows[0]!.id;
      const made = await w.request(admin, "POST", at(e.projectId, "/review-request"), { body: BODY, contactPointId: phone });
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      const read = await get(w.ownerA, at(e.projectId, "/review-request"));
      expect(read.status).toBe(200);
      expect(read.body.request).toEqual(made.body.reviewRequest);
      expect(read.body.request).toMatchObject({ body: BODY, result: null, handedBy: admin.membershipId });
      expect(read.body.request.handedByName).toBeTruthy();

      const done = await w.request(admin, "POST", at(e.projectId, "/review-request/result"), { result: "other", other: "Will do it Friday" });
      expect(done.status, JSON.stringify(done.body)).toBe(200);
      const after = await get(allen, at(e.projectId, "/review-request"));
      expect(after.body.request).toEqual(done.body.reviewRequest);
      expect(after.body.request.result).toMatchObject({ kind: "other", other: "Will do it Friday", by: admin.membershipId });
      const text = JSON.stringify(after.body);
      const contact = (await w.pool.query<{ value: string }>("select value from contact_point where id = $1", [phone])).rows[0];
      if (contact?.value) expect(text).not.toContain(contact.value);
      expect(text).not.toMatch(/"(phone|email|value|contactName|customerName)"/);
    });

    it("Sales on a job they did not sell are refused with the POST's own code, as are the POSTs; the seller still reads it", async () => {
      const read = await get(eli, at(e.projectId, "/review-request"));
      expect(read.status, JSON.stringify(read.body)).toBe(403);
      expect(read.body.error).toBe("not_your_job");
      expect(JSON.stringify(read.body)).not.toContain(BODY);
      const post = await w.request(eli, "POST", at(e.projectId, "/review-request"), { body: BODY, contactPointId: phone });
      expect(post.status).toBe(403);
      expect(post.body.error).toBe(read.body.error);
      expect((await get(gabe, at(e.projectId, "/review-request"))).status).toBe(200);
    });

    it("General contractor and Crew are refused; another company's job is not found", async () => {
      for (const m of [jaran, w.crewA]) expect((await get(m, at(e.projectId, "/review-request"))).status, m.email).toBe(403);
      expect((await get(w.ownerB, at(e.projectId, "/review-request"))).status).toBe(404);
      expect((await get(null, at(e.projectId, "/review-request"))).status).toBe(401);
    });
  });

  describe("the page's read gate matches the server's", () => {
    it("asks the access answer for delivery.handover and lead.create, and every role it lets through is answered 200 and every other 403", async () => {
      for (const [m, role] of [[w.ownerA, "owner"], [admin, "admin"], [allen, "project manager"], [gabe, "sales"], [jaran, "general contractor"], [w.crewA, "crew"]] as const) {
        const access = await w.request(m, "GET", "/api/me/access");
        expect(access.status, role).toBe(200);
        const review = await get(m, at(e.projectId, "/review-request"));
        const watch = await get(m, at(e.projectId, "/watch"));
        expect(mayDoAction(access.body.areas, "quote", "delivery.handover"), `${role} review`).toBe(review.status === 200);
        expect(mayDoAction(access.body.areas, "leads", "lead.create"), `${role} storm`).toBe(watch.status === 200);
      }
    });
  });

  describe("GET /projects/:id/watch (lead.create)", () => {
    let propertyId: string;
    beforeAll(async () => {
      propertyId = (await w.pool.query<{ property_id: string }>("select property_id from project where id = $1", [e.projectId])).rows[0]!.property_id;
    });

    it("not watching before a watch starts: { propertyId, watching: false, id: null, since: null }", async () => {
      for (const m of [w.ownerA, admin, allen, gabe]) {
        const r = await get(m, at(e.projectId, "/watch"));
        expect(r.status, m.email).toBe(200);
        expect(r.body).toEqual({ propertyId, watching: false, id: null, since: null });
      }
    });

    it("after POST /maps/watched it reports the watch id and its start; after a stop it reports not watching again", async () => {
      const started = await w.request(w.ownerA, "POST", "/api/maps/watched", { propertyId });
      expect(started.status, JSON.stringify(started.body)).toBe(201);
      const on = await get(gabe, at(e.projectId, "/watch"));
      expect(on.body).toEqual({ propertyId, watching: true, id: started.body.id, since: started.body.since });
      expect(Object.keys(on.body).sort()).toEqual(["id", "propertyId", "since", "watching"]); // no "by" user id
      expect((await w.request(w.ownerA, "POST", `/api/maps/watched/${started.body.id}/stop`, {})).status).toBe(200);
      expect((await get(w.ownerA, at(e.projectId, "/watch"))).body).toMatchObject({ watching: false, id: null, since: null });
    });

    it("General contractor and Crew are refused; another company's job is not found; an unknown id is not found", async () => {
      for (const m of [jaran, w.crewA]) expect((await get(m, at(e.projectId, "/watch"))).status, m.email).toBe(403);
      expect((await get(w.ownerB, at(e.projectId, "/watch"))).status).toBe(404);
      expect((await get(w.ownerA, at(randomUUID(), "/watch"))).status).toBe(404);
    });
  });

  describe("a deleted job (A47): the three new reads answer 404 for everyone but the Owner or an Admin", () => {
    it("watch, review-request and gc-assignment: Project manager and Sales get 404; the Owner and an Admin still read", async () => {
      const p = await newProject(w, w.ownerA, "480 Deleted Reads Ln");
      const revision = (await w.pool.query("select revision from project where id = $1", [p.projectId])).rows[0].revision;
      expect((await w.request(w.ownerA, "POST", at(p.projectId, "/retire"), { reason: "no_response", revision })).status).toBe(200);
      await w.pool.query("update project set sold_by = $2 where id = $1", [p.projectId, gabe.userId]);
      for (const tail of ["/watch", "/review-request", "/gc-assignment"]) {
        for (const m of [allen, gabe]) expect((await get(m, at(p.projectId, tail))).status, `${m.email} before ${tail}`).toBe(200);
      }
      const del = await w.request(w.ownerA, "POST", `/api/index/jobs/${p.projectId}/delete`, { idempotencyKey: key("del"), note: "Duplicate" });
      expect(del.status, JSON.stringify(del.body)).toBe(201);
      for (const tail of ["/watch", "/review-request", "/gc-assignment"]) {
        for (const m of [allen, gabe]) expect((await get(m, at(p.projectId, tail))).status, `${m.email} ${tail}`).toBe(404);
        for (const m of [w.ownerA, admin]) expect((await get(m, at(p.projectId, tail))).status, `${m.email} ${tail}`).toBe(200);
      }
    });
  });
});
