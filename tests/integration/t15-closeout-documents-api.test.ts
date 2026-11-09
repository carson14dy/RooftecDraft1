import { randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pdfLines } from "../../server/pdf";
import { writeChangeSchedule } from "../../server/payment-ledger";
import { sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { acceptChange, rawApproveChange, rawChangeVersion } from "./t15-sql-helpers";

// T15 (sections 4, 6, 8; R8, invariant 2): the completion certificate, the warranty records and documents, and the
// deliveries of change orders, certificates and warranties. A stored document never changes; a new one supersedes it.
// Synthetic values only.

const STAGES = ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"] as const;

describe.skipIf(!hasDatabase)("T15: closeout documents and deliveries", () => {
  let w: World;
  const count = async (sql: string, params: unknown[] = []) => Number((await w.pool.query<{ n: string }>(sql, params)).rows[0]!.n);

  async function addPhoto(projectId: string, stage: string): Promise<void> {
    const id = randomUUID();
    const ev = await w.pool.query<{ id: string }>(
      "insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id",
      [w.companyA, id],
    );
    await w.pool.query(
      `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
       values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
      [id, w.companyA, projectId, stage, w.crewA.userId, sha256(id), `blob/${id}`, ev.rows[0]!.id],
    );
  }
  async function physical(e: ExecutedAt): Promise<void> {
    for (const s of STAGES) await addPhoto(e.projectId, s);
    const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
  }
  const record = (projectId: string, body: Record<string, unknown>, m: Member | null = w.ownerA) =>
    w.request(m, "POST", `/api/projects/${projectId}/warranty-records`, { idempotencyKey: key("war"), ...body });
  const closeout = (projectId: string, body: Record<string, unknown>, m: Member | null = w.ownerA) =>
    w.request(m, "POST", `/api/projects/${projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), ...body });
  async function pdfText(documentId: string): Promise<string> {
    const r = await w.fetchBytes(w.ownerA, `/api/closeout-documents/${documentId}/document.pdf`);
    expect(r.status).toBe(200);
    return pdfLines(new Uint8Array(r.bytes)).map((l) => l.text).join("\n");
  }
  const setYears = async (years: number | null) => {
    const co = await w.request(w.ownerA, "GET", "/api/company");
    const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: years });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };
  const deliver = (body: Record<string, unknown>, m: Member = w.ownerA) =>
    w.request(m, "POST", "/api/deliveries", { idempotencyKey: key("dlv"), mode: "manual", ...body });
  const inPerson = (e: ExecutedAt) => [{ projectContactId: e.owner.projectContactId, channel: "in_person" }];
  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);

  beforeAll(async () => {
    w = await paymentApiWorld("t15closedoc");
  }, 180_000);
  afterAll(async () => w?.close());

  it("a. the certificate waits for physical completion, then prints 'Completion is not payment.' with no money or internal word", async () => {
    const e = await executedAt(w, "10000.00");
    const early = await closeout(e.projectId, { kind: "completion_certificate" });
    expect(early.status, JSON.stringify(early.body)).toBe(409);
    expect(early.body.error).toBe("physical_missing");
    expect(early.body.message).toBe("Record physical completion first.");
    await physical(e);
    const k = key("cdoc");
    const made = await closeout(e.projectId, { kind: "completion_certificate", idempotencyKey: k });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    const doc = made.body.document;
    expect(doc.kind).toBe("completion_certificate");
    expect(doc.contractVersionId).toBe(e.versionId);
    expect(doc.number).toBeNull();
    const row = (await w.pool.query("select number, number_unknown_reason, supersedes_id from closeout_document where id = $1", [doc.id])).rows[0];
    expect(row.number).toBeNull();
    expect(row.number_unknown_reason).toBeTruthy();
    const text = await pdfText(doc.id);
    expect(text).toContain("Completion is not payment.");
    expect(text).toContain("pending counsel");
    expect(text).not.toContain("$");
    for (const s of ["MNY-", "CLK-", "NUM-1", "simulated"]) expect(text).not.toContain(s);
    const res = await w.fetchBytes(w.ownerA, `/api/closeout-documents/${doc.id}/document.pdf`);
    expect(res.headers.get("content-type")).toBe("application/pdf");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.get("cache-control")).toBe("private, no-store");
    expect(res.headers.get("etag")).toBe(`"${doc.sha256}"`);
    expect(sha256Buf(res.bytes)).toBe(doc.sha256);
    // a second certificate must name the head
    const moved = await closeout(e.projectId, { kind: "completion_certificate" });
    expect(moved.status).toBe(409);
    expect(moved.body.error).toBe("document_moved");
    const next = await closeout(e.projectId, { kind: "completion_certificate", supersedesId: doc.id });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    expect(next.body.document.supersedesId).toBe(doc.id);
    expect(await count("select count(*) as n from closeout_document where project_id = $1", [e.projectId])).toBe(2);
  });

  it("b. warranty: years copy the company setting, 'not set' when unset, the registration number only when entered", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await today(w);
    try {
      await setYears(null);
      const none = await closeout(e.projectId, { kind: "warranty" });
      expect(none.status, JSON.stringify(none.body)).toBe(409);
      expect(none.body.error).toBe("required_fields");
      const r1 = await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(r1.body.record.laborYears).toBeNull();
      const d1 = await closeout(e.projectId, { kind: "warranty" });
      expect(d1.status, JSON.stringify(d1.body)).toBe(201);
      const t1 = await pdfText(d1.body.document.id);
      expect(t1).toContain("Labor warranty: not set");
      expect(t1).not.toContain("Manufacturer registration number");
      expect(t1).toContain("pending counsel");
      for (const s of ["$", "MNY-", "CLK-", "NUM-1", "simulated"]) expect(t1).not.toContain(s);

      const again = await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
      expect(again.status, JSON.stringify(again.body)).toBe(409);
      expect(again.body.error).toBe("warranty_moved");

      await setYears(10);
      const r2 = await record(e.projectId, { supersedesId: r1.body.record.id, product: "Synthetic Shingle", color: "Charcoal", startsOn: day, manufacturerRegistrationNumber: "REG-SYN-77" });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
      expect(r2.body.record.laborYears).toBe(10);
      const d2 = await closeout(e.projectId, { kind: "warranty", supersedesId: d1.body.document.id });
      expect(d2.status, JSON.stringify(d2.body)).toBe(201);
      const t2 = await pdfText(d2.body.document.id);
      expect(t2).toContain("Labor warranty: 10 years");
      expect(t2).toContain("Manufacturer registration number: REG-SYN-77");
      // the first document is untouched
      expect(await pdfText(d1.body.document.id)).toBe(t1);

      // internal text is refused where it is typed
      const bad = await record(e.projectId, { supersedesId: r2.body.record.id, product: "Shingle MNY-7 line", color: "Charcoal", startsOn: day });
      expect(bad.status, JSON.stringify(bad.body)).toBe(409);
      expect(bad.body.error).toBe("internal_figure");
    } finally {
      await setYears(null);
    }
  });

  it("b2. a warranty without a product or colour is refused naming what is missing", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await today(w);
    expect((await record(e.projectId, { color: "Charcoal", startsOn: day })).status).toBe(201);
    const r = await closeout(e.projectId, { kind: "warranty" });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect(r.body.error).toBe("required_fields");
    expect(r.body.missing).toEqual(["product"]);
    expect(await count("select count(*) as n from closeout_document where project_id = $1", [e.projectId])).toBe(0);
  });

  it("c. a change order delivery is an in-person draft bound to the change-order document; an SMS is refused", async () => {
    const e = await executedAt(w, "10000.00");
    const v = await asOwner(async (c) => {
      const ch = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1_120_000n });
      const sha = await rawApproveChange(c, ch.versionId);
      return { versionId: ch.versionId, sha };
    });
    const sms = await deliver({ purpose: "change_order", versionId: v.versionId, agreementId: e.agreementId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: randomUUID() }] });
    expect(sms.status, JSON.stringify(sms.body)).toBe(400);
    expect(sms.body.message).toBe("A change order, certificate or warranty is handed over in person (link delivery waits).");
    const k = key("dlv");
    const r = await deliver({ idempotencyKey: k, purpose: "change_order", versionId: v.versionId, agreementId: e.agreementId, recipients: inPerson(e) });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const d = r.body.deliveries[0];
    expect(d.status).toBe("draft");
    expect(d.channel).toBe("in_person");
    expect(d.files).toEqual([{ kind: "change_order", sha256: v.sha }]);
    const replay = await deliver({ idempotencyKey: k, purpose: "change_order", versionId: v.versionId, agreementId: e.agreementId, recipients: inPerson(e) });
    expect(replay.status).toBe(200);
    expect(replay.body.deliveries[0].id).toBe(d.id);
    expect(await count("select count(*) as n from delivery where version_id = $1", [v.versionId])).toBe(1);
    const reused = await deliver({ idempotencyKey: k, purpose: "change_order", versionId: v.versionId, agreementId: e.agreementId, mode: "simulated", recipients: inPerson(e) });
    expect(reused.status).toBe(400);
    // the review and the handover go through the unchanged flows
    const ok = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/approve`, {});
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${d.id}/handoff`, {});
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.status).toBe("sent");
  });

  it("c2. a certificate and a warranty delivery bind their stored closeout document", async () => {
    const e = await executedAt(w, "10000.00");
    await physical(e);
    const cert = (await closeout(e.projectId, { kind: "completion_certificate" })).body.document;
    expect((await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: await today(w) })).status).toBe(201);
    const war = (await closeout(e.projectId, { kind: "warranty" })).body.document;
    const dc = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    expect(dc.status, JSON.stringify(dc.body)).toBe(201);
    expect(dc.body.deliveries[0].status).toBe("draft");
    expect(dc.body.deliveries[0].files).toEqual([{ kind: "completion_certificate", sha256: cert.sha256 }]);
    expect(dc.body.deliveries[0].closeoutDocumentId).toBe(cert.id);
    const dw = await deliver({ purpose: "warranty", agreementId: e.agreementId, closeoutDocumentId: war.id, recipients: inPerson(e) });
    expect(dw.status, JSON.stringify(dw.body)).toBe(201);
    expect(dw.body.deliveries[0].files).toEqual([{ kind: "warranty", sha256: war.sha256 }]);
    const wrong = await deliver({ purpose: "warranty", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    expect(wrong.status).toBe(400);
    const sms = await deliver({ purpose: "warranty", agreementId: e.agreementId, closeoutDocumentId: war.id, recipients: [{ projectContactId: e.owner.projectContactId, channel: "email_carson_mailbox", contactPointId: randomUUID() }] });
    expect(sms.status).toBe(400);
    // the certificate is handed over: approved, then handed in person
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${dc.body.deliveries[0].id}/approve`, {})).status).toBe(200);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${dc.body.deliveries[0].id}/handoff`, {});
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("sent");
  });

  it("c3. carve-out: after an accepted change, v1's invoice delivery is not superseded and is handed over", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const d = await deliver({ purpose: "invoice", agreementId: e.agreementId, paymentDocumentId: inv.body.document.id, recipients: inPerson(e) });
    expect(d.status, JSON.stringify(d.body)).toBe(201);
    const id = d.body.deliveries[0].id;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    await asOwner(async (c) => {
      const ch = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1_120_000n });
      await rawApproveChange(c, ch.versionId);
      await acceptChange(c, ch.versionId);
      await writeChangeSchedule(c, e.agreementId, ch.versionId);
    });
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect(sent.status, JSON.stringify(sent.body)).toBe(200);
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("sent");
    expect(sent.body.reason).toBeUndefined();
  });

  it("d. an Estimator and Crew are refused on the warranty-record and closeout-document routes", async () => {
    const e = await executedAt(w, "10000.00");
    for (const m of [w.estimatorA, w.crewA]) {
      expect((await record(e.projectId, { product: "x", color: "y" }, m)).status).toBe(403);
      expect((await closeout(e.projectId, { kind: "warranty" }, m)).status).toBe(403);
      expect((await w.request(m, "GET", `/api/closeout-documents/${randomUUID()}/document.pdf`)).status).toBe(403);
    }
    expect((await record(e.projectId, { product: "x", color: "y" }, null)).status).toBe(401);
    expect(await count("select count(*) as n from warranty_record where project_id = $1", [e.projectId])).toBe(0);
  });

  it("e. replays add no row and a changed body under the same key is refused", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await today(w);
    const k = key("war");
    const first = await record(e.projectId, { idempotencyKey: k, product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const replay = await record(e.projectId, { idempotencyKey: k, product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
    expect(replay.status).toBe(200);
    expect(replay.body.record.id).toBe(first.body.record.id);
    const other = await record(e.projectId, { idempotencyKey: k, product: "Another Shingle", color: "Charcoal", startsOn: day });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("key_reused");
    expect(await count("select count(*) as n from warranty_record where project_id = $1", [e.projectId])).toBe(1);
    const dk = key("cdoc");
    const d1 = await closeout(e.projectId, { idempotencyKey: dk, kind: "warranty" });
    expect(d1.status, JSON.stringify(d1.body)).toBe(201);
    const d2 = await closeout(e.projectId, { idempotencyKey: dk, kind: "warranty" });
    expect(d2.status).toBe(200);
    expect(d2.body.document.id).toBe(d1.body.document.id);
    const d3 = await closeout(e.projectId, { idempotencyKey: dk, kind: "completion_certificate" });
    expect(d3.status).toBe(409);
    expect(d3.body.error).toBe("key_reused");
    expect(await count("select count(*) as n from closeout_document where project_id = $1", [e.projectId])).toBe(1);
  });
});

import { createHash } from "node:crypto";
function sha256Buf(b: Buffer): string {
  return createHash("sha256").update(b).digest("hex");
}
