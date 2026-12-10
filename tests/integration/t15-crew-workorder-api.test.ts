import { createHash, randomBytes } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, jsonWithoutIds, keysOf, type Member, type World } from "./helpers";
import { asMember } from "./payment-sql-helpers";
import { executedAt, paymentApiWorld, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T15 stage 3 (S3-05): crew records, job documents in the blob store, work order versions with the crew's online
// decision, and the crew job list's work-order status. Every value is synthetic; no tax number appears anywhere
// (a W-9 is only a file).

const MONEY_KEY = /(cents|price|cost|total|rate|margin|amount|balance|paid|due)/i;
const pdf = (label: string) => Buffer.from(`%PDF-1.4\n% synthetic ${label} ${randomBytes(6).toString("hex")}\n%%EOF\n`, "latin1");
const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const CPA = "1099 threshold not computed: the CPA decides";

describe.skipIf(!hasDatabase)("T15: crew records, job documents and work orders (API)", () => {
  let w: World;
  let ex: ExecutedAt;
  let ex2: ExecutedAt;
  let crewMemberId: string;

  const upload = (m: Member | null, path: string, bytes: Buffer, headers: Record<string, string>) =>
    w.send(m, "POST", path, bytes, { "content-type": "application/pdf", "x-rooftec-idempotency-key": key("up"), ...headers });
  const jobDoc = (m: Member | null, projectId: string, kind: string, bytes = pdf(kind), headers: Record<string, string> = {}) =>
    upload(m, `/api/projects/${projectId}/job-documents`, bytes, { "x-rooftec-kind": kind, ...headers });
  const crewDoc = (m: Member | null, id: string, kind: string, headers: Record<string, string> = {}) =>
    upload(m, `/api/crew-members/${id}/documents`, pdf(kind), { "x-rooftec-kind": kind, ...headers });
  const issue = (projectId: string, head: string | null, over: Record<string, unknown> = {}, m: Member = w.ownerA) =>
    w.request(m, "POST", `/api/projects/${projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: head, notes: ["Tarp the porch before tear-off."], ...over });
  const decide = (m: Member, woId: string, over: Record<string, unknown> = {}) =>
    w.request(m, "POST", `/api/work-orders/${woId}/decisions`, { idempotencyKey: key("dec"), decision: "accepted", typedName: "Synthetic Crew One", ...over });
  const view = (m: Member | null, projectId: string) => w.request(m, "GET", `/api/crew/jobs/${projectId}/work-order`);
  const rows = async (sql: string, p: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, p)).rows[0]!.n);

  beforeAll(async () => {
    w = await paymentApiWorld("t15cwo");
    ex = await executedAt(w, "10000.00");
    ex2 = await executedAt(w, "12000.00");
    for (const p of [ex, ex2]) {
      const a = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/crew`, { userId: w.crewA.userId });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
    }
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  describe("crew records", () => {
    it("creates a member linked to a Crew login, files documents, and shows the 1099 view", async () => {
      const k = key("crew");
      const body = { idempotencyKey: k, displayName: "Synthetic Crew One", trades: ["shingle"], userId: w.crewA.userId, form1099: true };
      const made = await w.request(w.ownerA, "POST", "/api/crew-members", body);
      expect(made.status, JSON.stringify(made.body)).toBe(201);
      crewMemberId = made.body.crewMember.id;
      expect(made.body.crewMember).toMatchObject({ displayName: "Synthetic Crew One", userId: w.crewA.userId, form1099: true, active: true, revision: 1 });

      const ins = await crewDoc(w.ownerA, crewMemberId, "insurance_certificate", { "x-rooftec-expires-on": "2099-12-31" });
      expect(ins.status, JSON.stringify(ins.body)).toBe(201);
      const w9 = await crewDoc(w.ownerA, crewMemberId, "w9");
      expect(w9.status, JSON.stringify(w9.body)).toBe(201);

      // A11: what a member was paid is the paid cost entries that name them; with none recorded the amount reads unknown, never zero.
      const tax = await w.request(w.ownerA, "GET", `/api/crew-members/${crewMemberId}/1099`);
      expect(tax.status, JSON.stringify(tax.body)).toBe(200);
      expect(tax.body).toMatchObject({
        paid: { known: false, reason: "no payment recorded" },
        reportable: { known: true, value: true },
        w9: "on_file",
        threshold: { known: false, reason: CPA },
      });

      const list = await w.request(w.ownerA, "GET", "/api/crew-members");
      expect(list.status).toBe(200);
      const m = list.body.crewMembers.find((x: any) => x.id === crewMemberId);
      expect(m.w9OnFile).toBe(true);
      expect(m.documents.find((d: any) => d.kind === "insurance_certificate")).toMatchObject({ expiresOn: "2099-12-31" });
      // No tax identifier field in the answer. Field names only: a random id or login can hold "ssn" or "tin" by chance
      // (CI, 2026-12-10: a Crew login id "…IiISssN…" failed the whole-text check).
      const keys: string[] = [];
      const walk = (v: unknown): void => {
        if (Array.isArray(v)) v.forEach(walk);
        else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) { keys.push(k); walk(x); }
      };
      walk(list.body);
      expect(keys.filter((k) => /tin|ssn|tax_id|taxpayer/i.test(k))).toEqual([]);
    });

    it("answers a stale revision with 409 and refuses Crew and Estimator", async () => {
      const ok = await w.request(w.ownerA, "PATCH", `/api/crew-members/${crewMemberId}`, { revision: 1, payTo: "Synthetic Crew One LLC", paymentTerms: "Net 7", rateOverride: "42.50" });
      expect(ok.status, JSON.stringify(ok.body)).toBe(200);
      expect(ok.body.crewMember).toMatchObject({ revision: 2, payTo: "Synthetic Crew One LLC", rateOverrideCents: "4250" });
      const stale = await w.request(w.ownerA, "PATCH", `/api/crew-members/${crewMemberId}`, { revision: 1, displayName: "Other" });
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("stale_revision");
      for (const m of [w.crewA, w.estimatorA]) {
        expect((await w.request(m, "GET", "/api/crew-members")).status).toBe(403);
        expect((await w.request(m, "GET", `/api/crew-members/${crewMemberId}/1099`)).status).toBe(403);
      }
    });

    it("keeps the current document of a kind in a chain: a second upload must name the one it replaces", async () => {
      const again = await crewDoc(w.ownerA, crewMemberId, "insurance_certificate", { "x-rooftec-expires-on": "2100-01-31" });
      expect(again.status, JSON.stringify(again.body)).toBe(409);
      expect(again.body.error).toBe("document_moved");
      const list = await w.request(w.ownerA, "GET", "/api/crew-members");
      const head = list.body.crewMembers.find((x: any) => x.id === crewMemberId).documents.find((d: any) => d.kind === "insurance_certificate");
      const next = await crewDoc(w.ownerA, crewMemberId, "insurance_certificate", { "x-rooftec-expires-on": "2100-01-31", "x-rooftec-supersedes": head.id });
      expect(next.status, JSON.stringify(next.body)).toBe(201);
      const after = await w.request(w.ownerA, "GET", "/api/crew-members");
      const now = after.body.crewMembers.find((x: any) => x.id === crewMemberId).documents.filter((d: any) => d.kind === "insurance_certificate");
      expect(now).toHaveLength(1);
      expect(now[0].expiresOn).toBe("2100-01-31");
    });

    it("refuses an expiry on a W-9 and a bad kind", async () => {
      expect((await crewDoc(w.ownerA, crewMemberId, "subcontract", { "x-rooftec-expires-on": "2099-01-01" })).status).toBe(400);
      expect((await crewDoc(w.ownerA, crewMemberId, "receipt")).status).toBe(400);
    });

    it("replays by key: the same key and body returns the stored row, another body is key_reused", async () => {
      const body = { idempotencyKey: key("crew"), displayName: "Synthetic Crew Two", trades: [], form1099: null };
      const a = await w.request(w.ownerA, "POST", "/api/crew-members", body);
      expect(a.status).toBe(201);
      const n = await rows("select count(*) as n from crew_member");
      const b = await w.request(w.ownerA, "POST", "/api/crew-members", body);
      expect(b.status).toBe(200);
      expect(b.body.crewMember.id).toBe(a.body.crewMember.id);
      expect(await rows("select count(*) as n from crew_member")).toBe(n);
      const c = await w.request(w.ownerA, "POST", "/api/crew-members", { ...body, displayName: "Different" });
      expect(c.status).toBe(409);
      expect(c.body.error).toBe("key_reused");
      expect(c.body.message).toBe("This key was already used for a different request.");
      // a null 1099 flag is unknown, never false
      const tax = await w.request(w.ownerA, "GET", `/api/crew-members/${a.body.crewMember.id}/1099`);
      expect(tax.body.reportable.known).toBe(false);
      expect(tax.body.paid).toEqual({ known: false, reason: "no payment recorded" });
      expect(tax.body.w9).toBe("missing");
    });

    it("replays a document upload by key and refuses another file under the same key", async () => {
      const m = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew Three", trades: [], form1099: false });
      const id = m.body.crewMember.id;
      const k = key("up");
      const bytes = pdf("sub");
      const a = await upload(w.ownerA, `/api/crew-members/${id}/documents`, bytes, { "x-rooftec-kind": "subcontract", "x-rooftec-idempotency-key": k });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const n = await rows("select count(*) as n from crew_document where crew_member_id = $1", [id]);
      const b = await upload(w.ownerA, `/api/crew-members/${id}/documents`, bytes, { "x-rooftec-kind": "subcontract", "x-rooftec-idempotency-key": k });
      expect(b.status, JSON.stringify(b.body)).toBe(200);
      expect(b.body.document.id).toBe(a.body.document.id);
      expect(await rows("select count(*) as n from crew_document where crew_member_id = $1", [id])).toBe(n);
      const c = await upload(w.ownerA, `/api/crew-members/${id}/documents`, pdf("other"), { "x-rooftec-kind": "subcontract", "x-rooftec-idempotency-key": k });
      expect(c.status).toBe(409);
      expect(c.body.error).toBe("key_reused");
    });
  });

  describe("work orders", () => {
    let v1: string;
    let v2: string;

    it("issues version 1 from the executed contract and shows Crew quantities only", async () => {
      expect((await issue(ex.projectId, "00000000-0000-4000-8000-000000000000")).status).toBe(409);
      const first = await issue(ex.projectId, null);
      expect(first.status, JSON.stringify(first.body)).toBe(201);
      v1 = first.body.workOrder.id;
      expect(first.body.workOrder.number).toBe(1);
      const got = await view(w.crewA, ex.projectId);
      expect(got.status, JSON.stringify(got.body)).toBe(200);
      expect(got.body.workOrder).toMatchObject({ id: v1, number: 1 });
      expect(got.body.workOrder.content.sections.length).toBeGreaterThan(0);
      expect(got.body.workOrder.content.materials.length).toBeGreaterThan(0);
      expect(got.body.workOrder.content.sections[0].squares).toMatch(/^\d+\.\d{2}$/);
      expect(got.body.workOrder.content.property).toContain("Synthetic Payments Way");
      expect(got.body.status).toMatchObject({ status: "awaiting", number: 1 });
      expect(got.body.decision).toBeNull();
      const bad = [...keysOf(got.body)].filter((k) => MONEY_KEY.test(k));
      expect(bad).toEqual([]);
      const text = jsonWithoutIds(got.body);
      expect(text).not.toContain("$");
      expect(text).not.toContain("@");
      expect(text).not.toMatch(/\d{3}[-. )]*\d{3}[-. ]*\d{4}/);
      expect(text).not.toMatch(/agreement|contract_version|10000|1000000/i);
    });

    it("lets Crew accept version 1 online", async () => {
      const r = await decide(w.crewA, v1);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.decision).toMatchObject({ decision: "accepted", onBehalf: false, crewMemberId, typedName: "Synthetic Crew One" });
      const got = await view(w.crewA, ex.projectId);
      expect(got.body.status.status).toBe("accepted");
      expect(got.body.decision).toMatchObject({ decision: "accepted" });
    });

    it("issues version 2, refuses a decision on version 1, and takes the decision on version 2", async () => {
      const stale = await issue(ex.projectId, "00000000-0000-4000-8000-000000000000");
      expect(stale.status).toBe(409);
      expect(stale.body.error).toBe("work_order_moved");
      expect(stale.body.headWorkOrderId).toBe(v1);
      const second = await issue(ex.projectId, v1);
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      v2 = second.body.workOrder.id;
      expect(second.body.workOrder.number).toBe(2);
      const old = await decide(w.crewA, v1, { decision: "rejected", reason: "late" });
      expect(old.status).toBe(409);
      expect(old.body.error).toBe("work_order_superseded");
      expect(old.body.message).toBe("A newer work order version exists; decide on that one.");
      const awaiting = await view(w.crewA, ex.projectId);
      expect(awaiting.body.status).toMatchObject({ status: "awaiting", number: 2 });
      const r = await decide(w.crewA, v2);
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect((await view(w.crewA, ex.projectId)).body.status.status).toBe("accepted");
      // the old version and its decision are untouched
      expect(await rows("select count(*) as n from work_order_version where project_id = $1", [ex.projectId])).toBe(2);
    });

    it("requires a reason to decline, and the Owner can read the work order", async () => {
      const r = await decide(w.crewA, v2, { decision: "rejected" });
      expect(r.status).toBe(400);
      expect((await view(w.ownerA, ex.projectId)).status).toBe(200);
      expect((await view(w.estimatorA, ex.projectId)).status).toBe(403);
      expect((await view(null, ex.projectId)).status).toBe(401);
    });

    it("refuses a bad note list, a money note, a non-owner and an unknown project", async () => {
      expect((await issue(ex.projectId, v2, { notes: Array.from({ length: 21 }, () => "x") })).status).toBe(400);
      expect((await issue(ex.projectId, v2, { notes: ["costs $5"] })).status).toBe(400);
      expect((await issue(ex.projectId, v2, {}, w.crewA)).status).toBe(403);
      expect((await issue("00000000-0000-4000-8000-000000000001", null)).status).toBe(404);
    });

    it("replays an issue and a decision by key, and refuses another body under the same key", async () => {
      const k = key("wo");
      const a = await issue(ex2.projectId, null, { idempotencyKey: k });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const n = await rows("select count(*) as n from work_order_version where project_id = $1", [ex2.projectId]);
      const b = await issue(ex2.projectId, null, { idempotencyKey: k });
      expect(b.status).toBe(200);
      expect(b.body.workOrder.id).toBe(a.body.workOrder.id);
      expect(await rows("select count(*) as n from work_order_version where project_id = $1", [ex2.projectId])).toBe(n);
      const c = await issue(ex2.projectId, null, { idempotencyKey: k, notes: ["different"] });
      expect(c.status).toBe(409);
      expect(c.body.error).toBe("key_reused");

      const dk = key("dec");
      const d1 = await decide(w.crewA, a.body.workOrder.id, { idempotencyKey: dk });
      expect(d1.status, JSON.stringify(d1.body)).toBe(201);
      const d2 = await decide(w.crewA, a.body.workOrder.id, { idempotencyKey: dk });
      expect(d2.status).toBe(200);
      expect(d2.body.decision.id).toBe(d1.body.decision.id);
      const d3 = await decide(w.crewA, a.body.workOrder.id, { idempotencyKey: dk, typedName: "Someone Else" });
      expect(d3.status).toBe(409);
      expect(d3.body.error).toBe("key_reused");
    });

    it("concurrent decisions under one key: one 201 and the rest replays, never a 409", async () => {
      const e3 = await executedAt(w, "11000.00");
      expect((await w.request(w.ownerA, "POST", `/api/projects/${e3.projectId}/crew`, { userId: w.crewA.userId })).status).toBe(201);
      const wo = await issue(e3.projectId, null);
      expect(wo.status, JSON.stringify(wo.body)).toBe(201);
      const dk = key("dec");
      const race = await Promise.all([1, 2, 3].map(() => decide(w.crewA, wo.body.workOrder.id, { idempotencyKey: dk })));
      expect(race.map((r) => r.status).sort(), JSON.stringify(race.map((r) => r.body))).toEqual([200, 200, 201]);
      expect(await rows("select count(*) as n from work_order_acceptance where work_order_version_id = $1", [wo.body.workOrder.id])).toBe(1);
    });

    it("concurrent work order issues under one key: one 201 and the rest replays, one row", async () => {
      const e4 = await executedAt(w, "12000.00");
      const body = { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch before tear-off."] };
      const race = await Promise.all([1, 2, 3].map(() => w.request(w.ownerA, "POST", `/api/projects/${e4.projectId}/work-orders`, body)));
      expect(race.map((r) => r.status).sort(), JSON.stringify(race.map((r) => r.body))).toEqual([200, 200, 201]);
      expect(await rows("select count(*) as n from work_order_version where project_id = $1", [e4.projectId])).toBe(1);
    });

    it("concurrent crew member creates under one key: one 201 and the rest replays, one row", async () => {
      const body = { idempotencyKey: key("crew"), displayName: "Synthetic Race Crew", trades: [] };
      const race = await Promise.all([1, 2, 3].map(() => w.request(w.ownerA, "POST", "/api/crew-members", body)));
      expect(race.map((r) => r.status).sort(), JSON.stringify(race.map((r) => r.body))).toEqual([200, 200, 201]);
      expect(await rows("select count(*) as n from crew_member where idempotency_key = $1", [body.idempotencyKey])).toBe(1);
    });

    it("lets the Owner decide on behalf only with a crew member named", async () => {
      const wo = (await w.pool.query<{ id: string }>("select id from work_order_version where project_id = $1 and number = 1", [ex2.projectId])).rows[0]!.id;
      // crewA already decided on this version above: on behalf for a second member
      const other = await w.request(w.ownerA, "POST", "/api/crew-members", { idempotencyKey: key("crew"), displayName: "Synthetic Crew Four", trades: [], form1099: null });
      const missing = await decide(w.ownerA, wo, {});
      expect(missing.status).toBe(400);
      const r = await decide(w.ownerA, wo, { crewMemberId: other.body.crewMember.id });
      expect(r.status, JSON.stringify(r.body)).toBe(201);
      expect(r.body.decision).toMatchObject({ onBehalf: true, crewMemberId: other.body.crewMember.id });
      // Crew cannot name a crew member
      expect((await decide(w.crewA, wo, { crewMemberId: other.body.crewMember.id, idempotencyKey: key("dec") })).status).toBe(400);
    });

    it("ends access with the assignment: the work order answers 404 and a decision is refused", async () => {
      const first = (await w.pool.query<{ id: string }>("select id from work_order_version where project_id = $1 and number = 1", [ex2.projectId])).rows[0]!.id;
      const second = await issue(ex2.projectId, first);
      expect(second.status, JSON.stringify(second.body)).toBe(201);
      expect((await view(w.crewA, ex2.projectId)).status).toBe(200);
      const end = await w.request(w.ownerA, "DELETE", `/api/projects/${ex2.projectId}/crew/${w.crewA.userId}`);
      expect(end.status).toBe(200);
      expect((await view(w.crewA, ex2.projectId)).status).toBe(404);
      const r = await decide(w.crewA, second.body.workOrder.id);
      expect([403, 404]).toContain(r.status);
      expect(await rows("select count(*) as n from work_order_acceptance where work_order_version_id = $1", [second.body.workOrder.id])).toBe(0);
    });
  });

  describe("job documents", () => {
    it("takes a delivery photo from assigned Crew, refuses Crew's W-9, and serves the same bytes to the Owner", async () => {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), randomBytes(2_000)]);
      const up = await jobDoc(w.crewA, ex.projectId, "delivery_photo", bytes, { "content-type": "image/jpeg" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
      expect(up.body.document).toMatchObject({ kind: "delivery_photo", sha256: sha(bytes), byteSize: bytes.length, mediaType: "image/jpeg" });
      expect((await jobDoc(w.crewA, ex.projectId, "w9")).status).toBe(403);
      expect((await jobDoc(w.crewA, ex.projectId, "receipt")).status).toBe(403);
      expect((await jobDoc(w.crewA, ex2.projectId, "delivery_photo")).status).toBe(403); // no longer assigned
      const got = await w.fetchBytes(w.ownerA, `/api/job-documents/${up.body.document.id}`);
      expect(got.status).toBe(200);
      expect(sha(got.bytes)).toBe(sha(bytes));
      expect(got.headers.get("cache-control")).toBe("private, no-store");
      expect((await w.fetchBytes(w.crewA, `/api/job-documents/${up.body.document.id}`)).status).toBe(403);
    });

    it("lets the Owner file a receipt, checks the bytes and the kind, and replays by key", async () => {
      const k = key("up");
      const bytes = pdf("receipt");
      const a = await jobDoc(w.ownerA, ex.projectId, "receipt", bytes, { "x-rooftec-idempotency-key": k });
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      const n = await rows("select count(*) as n from job_document where project_id = $1", [ex.projectId]);
      const b = await jobDoc(w.ownerA, ex.projectId, "receipt", bytes, { "x-rooftec-idempotency-key": k });
      expect(b.status).toBe(200);
      expect(b.body.document.id).toBe(a.body.document.id);
      expect(await rows("select count(*) as n from job_document where project_id = $1", [ex.projectId])).toBe(n);
      const c = await jobDoc(w.ownerA, ex.projectId, "receipt", pdf("another"), { "x-rooftec-idempotency-key": k });
      expect(c.status).toBe(409);
      expect(c.body.error).toBe("key_reused");
      expect((await jobDoc(w.ownerA, ex.projectId, "receipt", Buffer.from("not a pdf at all"))).status).toBe(400);
      expect((await jobDoc(w.ownerA, ex.projectId, "w9")).status).toBe(400); // a crew member's kind
      expect((await jobDoc(w.ownerA, ex.projectId, "nonsense")).status).toBe(400);
      expect((await jobDoc(null, ex.projectId, "receipt")).status).toBe(401);
      expect((await jobDoc(w.ownerB, ex.projectId, "receipt")).status).toBe(404);
    });

    it("serves a crew member's document only to crew.manage", async () => {
      const { rows: r } = await w.pool.query<{ id: string }>("select job_document_id as id from crew_document where crew_member_id = $1 limit 1", [crewMemberId]);
      expect((await w.fetchBytes(w.ownerA, `/api/job-documents/${r[0]!.id}`)).status).toBe(200);
      expect((await w.fetchBytes(w.estimatorA, `/api/job-documents/${r[0]!.id}`)).status).toBe(403);
      expect((await w.fetchBytes(w.ownerA, `/api/job-documents/00000000-0000-4000-8000-000000000002`)).status).toBe(404);
    });
  });

  describe("the crew job list", () => {
    it("shows crewA's work order status on each job, and no money", async () => {
      const list = await w.request(w.crewA, "GET", "/api/crew/jobs");
      expect(list.status).toBe(200);
      const job = list.body.find((j: any) => j.id === ex.projectId);
      expect(job.workOrder).toEqual({ status: "accepted", number: 2 });
      expect(list.body.find((j: any) => j.id === ex2.projectId)).toBeUndefined();
      expect([...keysOf(list.body)].filter((k) => MONEY_KEY.test(k))).toEqual([]);
      const owner = await w.request(w.ownerA, "GET", "/api/crew/jobs");
      expect("workOrder" in owner.body.find((j: any) => j.id === ex.projectId)).toBe(false);
    });
  });
});
