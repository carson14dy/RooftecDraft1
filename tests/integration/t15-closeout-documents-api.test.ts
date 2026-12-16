import { randomUUID } from "node:crypto";

import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { customerFromCanonical, warrantySquares } from "@rooftec/domain";

import { pdfLines } from "../../server/pdf";
import { writeChangeSchedule } from "../../server/payment-ledger";
import { backdateExecution, sha256 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, today, type ExecutedAt } from "./payment-api-helpers";
import { asMember } from "./payment-sql-helpers";
import { key, oneSection } from "./quote-helpers";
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
    const r = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: await today(w) });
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
    // The baseline of this file: the company has typed its own years (a test input). Tests that need it unset say so.
    await setYears(7);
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

  it("a2. the PDF route keeps the JSON error shape: 401, 403 and 404 are application/json with an error body, no stack and no path; the bytes are the PDF on success", async () => {
    const e = await executedAt(w, "10000.00");
    await physical(e);
    const doc = (await closeout(e.projectId, { kind: "completion_certificate" })).body.document;
    const url = `/api/closeout-documents/${doc.id}/document.pdf`;
    const json = (r: { bytes: Buffer; headers: Headers }) => ({ type: r.headers.get("content-type") ?? "", body: JSON.parse(r.bytes.toString("utf8")) as Record<string, unknown>, text: r.bytes.toString("utf8") });
    const none = await w.fetchBytes(null, url);
    expect(none.status).toBe(401);
    const n = json(none);
    expect(n.type).toMatch(/^application\/json/);
    expect(n.body.error).toBeTruthy();
    for (const m of [w.crewA]) {
      const r = await w.fetchBytes(m, url);
      expect(r.status).toBe(403);
      expect(json(r).type).toMatch(/^application\/json/);
      expect(json(r).body.error).toBe("forbidden");
    }
    const missing = await w.fetchBytes(w.ownerA, `/api/closeout-documents/${randomUUID()}/document.pdf`);
    expect(missing.status).toBe(404);
    const m = json(missing);
    expect(m.type).toMatch(/^application\/json/);
    expect(m.body.error).toBe("not_found");
    for (const t of [n.text, m.text]) expect(t).not.toMatch(/at .*\.(ts|js)|node_modules|\/home\/|<html/i);
    // another company's document is a 404 too
    const other = await w.fetchBytes(w.ownerB, url);
    expect(other.status).toBe(404);
    expect(json(other).type).toMatch(/^application\/json/);
    // success: the stored bytes, as stored
    const ok = await w.fetchBytes(w.ownerA, url);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(sha256Buf(ok.bytes)).toBe(doc.sha256);
    expect(ok.headers.get("content-disposition")).toMatch(/^inline; filename="completion-certificate-/);
    expect(ok.headers.get("x-rooftec-document-sha256")).toBe(doc.sha256);
  });

  it("b. warranty: years copy the company setting; unset, the record keeps null ('Not set') and no document is generated; the registration number prints only when entered", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await today(w);
    try {
      await setYears(null);
      const none = await closeout(e.projectId, { kind: "warranty" });
      expect(none.status, JSON.stringify(none.body)).toBe(409);
      expect(none.body.error).toBe("required_fields");
      // A record written while the years are unset keeps null; the screens read "Not set".
      const r1 = await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
      expect(r1.status, JSON.stringify(r1.body)).toBe(201);
      expect(r1.body.record.laborYears).toBeNull();
      expect((await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/closeout`)).body.warranty).toMatchObject({ laborYears: null, laborYearsDisplay: "Not set" });
      // ...and no warranty document is generated from it, and nothing is stored.
      const d0 = await closeout(e.projectId, { kind: "warranty" });
      expect([d0.status, d0.body.error, d0.body.message.split(".")[0]]).toEqual([409, "labor_years_not_set", "Warranty: labor years not set"]);
      expect(await count("select count(*) as n from closeout_document where project_id = $1 and kind = 'warranty'", [e.projectId])).toBe(0);
      // Typing the years in the company's settings alone does not generate it from the old record: that record kept null.
      await setYears(10);
      const stale = await closeout(e.projectId, { kind: "warranty" });
      expect([stale.status, stale.body.error]).toEqual([409, "labor_years_not_set"]);

      const again = await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
      expect(again.status, JSON.stringify(again.body)).toBe(409);
      expect(again.body.error).toBe("warranty_moved");

      const r2 = await record(e.projectId, { supersedesId: r1.body.record.id, product: "Synthetic Shingle", color: "Charcoal", startsOn: day, manufacturerRegistrationNumber: "REG-SYN-77" });
      expect(r2.status, JSON.stringify(r2.body)).toBe(201);
      expect(r2.body.record.laborYears).toBe(10);
      const d2 = await closeout(e.projectId, { kind: "warranty" });
      expect(d2.status, JSON.stringify(d2.body)).toBe(201);
      // A record keeps the years it was written with: the company changes its value and clears it, the record and the document stay.
      await setYears(3);
      await setYears(null);
      expect((await w.pool.query("select labor_years from warranty_record where id = any($1) order by created_at", [[r1.body.record.id, r2.body.record.id]])).rows).toEqual([{ labor_years: null }, { labor_years: 10 }]);
      const t2 = await pdfText(d2.body.document.id);
      expect(t2).toContain("Labor warranty: 10 years");
      expect(t2).toContain("Manufacturer registration number: REG-SYN-77");
      expect(t2).not.toContain("Labor warranty: not set");
      // A12b: the roof area is read from the contract version's frozen snapshot at render time, never from the record (QTY-4).
      const snap = (await w.pool.query<{ customer_json: string; canonical_json: string }>(
        "select v.customer_json, d.canonical_json from closeout_document d join estimate_version v on v.id = d.contract_version_id where d.id = $1", [d2.body.document.id])).rows[0]!;
      const want = warrantySquares(customerFromCanonical(snap.customer_json).sections);
      expect(want, "the synthetic roof is measured").not.toBeNull();
      expect(JSON.parse(snap.canonical_json).squares).toBe(want);
      expect(t2).toContain(`Roof area: ${want} squares`);
      expect((await w.pool.query("select 1 from information_schema.columns where table_name = 'warranty_record' and column_name like '%squares%'")).rowCount).toBe(0);
      for (const s of ["$", "MNY-", "CLK-", "NUM-1", "simulated"]) expect(t2).not.toContain(s);
      expect(t2).toContain("pending counsel");

      // internal text is refused where it is typed
      await setYears(10);
      const bad = await record(e.projectId, { supersedesId: r2.body.record.id, product: "Shingle MNY-7 line", color: "Charcoal", startsOn: day });
      expect(bad.status, JSON.stringify(bad.body)).toBe(409);
      expect(bad.body.error).toBe("internal_figure");
    } finally {
      await setYears(7);
    }
  });

  it("b2. a section whose net area is not known: the warranty prints 'Roof area: not known', never zero, and stores null", async () => {
    // A waste-inclusive entered report total has no known net area (the quote prints "net area not known").
    const spec = oneSection("2750", "6.00");
    spec.sections[0] = { ...spec.sections[0]!, roofLabel: "entered", roofIncludesWaste: true };
    const e = await executedAt(w, "10000.00", spec);
    try {
      await setYears(10);
      const snap = (await w.pool.query<{ customer_json: string }>("select customer_json from estimate_version where id = $1", [e.versionId])).rows[0]!;
      expect(customerFromCanonical(snap.customer_json).sections.map((s) => s.squares.known), "the contract's section has no known net area").toEqual([false]);
      expect((await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: await today(w) })).status).toBe(201);
      const d = await closeout(e.projectId, { kind: "warranty" });
      expect(d.status, JSON.stringify(d.body)).toBe(201);
      const stored = (await w.pool.query<{ canonical_json: string }>("select canonical_json from closeout_document where id = $1", [d.body.document.id])).rows[0]!;
      expect(JSON.parse(stored.canonical_json)).toHaveProperty("squares", null);
      const text = await pdfText(d.body.document.id);
      expect(text).toContain("Roof area: not known");
      expect(text).not.toMatch(/Roof area: 0|Roof area: \d/);
    } finally {
      await setYears(7);
    }
  });

  it("b1. the labor warranty setting: Owner/Admin only, read with its suggestion; the suggestion alone sets nothing", async () => {
    try {
      await setYears(null);
      const read = await w.request(w.ownerA, "GET", "/api/company/labor-warranty");
      expect(read.status, JSON.stringify(read.body)).toBe(200);
      expect(read.body).toEqual({
        years: null,
        display: "Not set",
        suggestion: { defaultYears: 5, otherYears: 10, source: "Carson, 2026-11-17, question 58 (recommended)" },
      });
      // Reading the suggestion, and doing everything else, leaves the company's value unset.
      expect((await w.pool.query("select labor_warranty_years as y from company where id = $1", [w.companyA])).rows[0].y).toBeNull();
      const e = await executedAt(w, "10000.00");
      expect((await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: await today(w) })).body.record.laborYears).toBeNull();
      expect((await w.pool.query("select labor_warranty_years as y from company where id = $1", [w.companyA])).rows[0].y).toBeNull();
      // Typing a value is the company's own act, by Owner/Admin only; 0, 100 and 2.5 are refused.
      const co = await w.request(w.ownerA, "GET", "/api/company");
      for (const bad of [0, 100, 2.5, "5"]) {
        const r = await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: bad });
        expect([r.status, r.body.error], String(bad)).toEqual([400, "invalid"]);
      }
      for (const m of [w.estimatorA, w.crewA]) {
        expect((await w.request(m, "GET", "/api/company/labor-warranty")).status).toBe(403);
        expect((await w.request(m, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 5 })).status).toBe(403);
      }
      expect((await w.request(w.ownerB, "GET", "/api/company/labor-warranty")).body.years).toBeNull();
      await setYears(10);
      expect((await w.request(w.ownerA, "GET", "/api/company/labor-warranty")).body).toMatchObject({ years: 10, display: "10 years" });
      expect((await w.request(w.ownerB, "GET", "/api/company/labor-warranty")).body.years).toBeNull();
    } finally {
      await setYears(7);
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

  it("c. a change order delivery is an in-person draft bound to the change-order document; an SMS needs its link expiry day (A38a)", async () => {
    const e = await executedAt(w, "10000.00");
    const v = await asOwner(async (c) => {
      const ch = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1_120_000n });
      const sha = await rawApproveChange(c, ch.versionId);
      return { versionId: ch.versionId, sha };
    });
    const sms = await deliver({ purpose: "change_order", versionId: v.versionId, agreementId: e.agreementId, recipients: [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: randomUUID() }] });
    expect(sms.status, JSON.stringify(sms.body)).toBe(400);
    expect(sms.body.message).toMatch(/^linkExpiresOn: enter a link expiry day/);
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

  it("c4. a queued certificate delivery whose document was replaced is suppressed at send time (document_changed), and the replaced document cannot be queued", async () => {
    const e = await executedAt(w, "10000.00");
    await physical(e);
    const cert = (await closeout(e.projectId, { kind: "completion_certificate" })).body.document;
    const dc = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    expect(dc.status, JSON.stringify(dc.body)).toBe(201);
    const id = dc.body.deliveries[0].id;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    const next = await closeout(e.projectId, { kind: "completion_certificate", supersedesId: cert.id });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("suppressed");
    expect(sent.body.suppressedReason ?? sent.body.reason).toBe("document_changed");
    // the replaced document is no longer a thing to deliver; the newest is
    const again = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    expect(again.status).not.toBe(201);
    const fresh = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: next.body.document.id, recipients: inPerson(e) });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
  });

  it("c6. round 2: a certificate queued on v1 is suppressed at hand-over once change v2 is accepted (document_changed)", async () => {
    const e = await executedAt(w, "10000.00");
    await physical(e);
    const cert = (await closeout(e.projectId, { kind: "completion_certificate" })).body.document;
    const dc = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    expect(dc.status, JSON.stringify(dc.body)).toBe(201);
    const id = dc.body.deliveries[0].id;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    await asOwner(async (c) => {
      const ch = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1_120_000n });
      await rawApproveChange(c, ch.versionId);
      await acceptChange(c, ch.versionId);
    });
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("suppressed");
    expect(sent.body.suppressedReason ?? sent.body.reason).toBe("document_changed");
  });

  it("c7. round 2: correcting the completion day to an earlier day suppresses the queued certificate (document_changed); a new certificate prints the corrected day", async () => {
    const e = await executedAt(w, "10000.00");
    await backdateExecution(w, e.agreementId, 10);
    await physical(e);
    const cert = (await closeout(e.projectId, { kind: "completion_certificate" })).body.document;
    const dc = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: cert.id, recipients: inPerson(e) });
    const id = dc.body.deliveries[0].id;
    expect((await w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {})).status).toBe(200);
    const head = (await w.pool.query<{ id: string }>("select id from completion_record where project_id = $1 and kind = 'physical'", [e.projectId])).rows[0]!.id;
    const fix = await w.request(w.ownerA, "POST", `/api/projects/${e.projectId}/completion`, { idempotencyKey: key("fix"), kind: "physical", completedOn: (await w.pool.query<{ d: string }>("select to_char((now() at time zone time_zone)::date - 3, 'YYYY-MM-DD') d from company where id = $1", [w.companyA])).rows[0]!.d, supersedesId: head });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
    expect(sent.body.status, JSON.stringify(sent.body)).toBe("suppressed");
    expect(sent.body.suppressedReason ?? sent.body.reason).toBe("document_changed");
    const next = await closeout(e.projectId, { kind: "completion_certificate", supersedesId: cert.id });
    expect(next.status, JSON.stringify(next.body)).toBe(201);
    const fresh = await deliver({ purpose: "completion_certificate", agreementId: e.agreementId, closeoutDocumentId: next.body.document.id, recipients: inPerson(e) });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
  });

  it("c5. after an accepted change the root v1 sent again as a quote warns (superseded) and a row queued before it warns at hand-over; c3 keeps the invoice and executed copy sendable", async () => {
    const e = await executedAt(w, "10000.00");
    const queued = await deliver({ purpose: "quote", versionId: e.versionId, recipients: inPerson(e) });
    await asOwner(async (c) => {
      const ch = await rawChangeVersion(c, { rootVersionId: e.versionId, totalCents: 1_120_000n });
      await rawApproveChange(c, ch.versionId);
      await acceptChange(c, ch.versionId);
    });
    const again = await deliver({ purpose: "quote", versionId: e.versionId, recipients: inPerson(e) });
    // Gates 2: a newer version warns (acknowledge_required) and no longer stops the queue; the row it would make waits for the press.
    expect([again.status, again.body.error], JSON.stringify(again.body)).toEqual([409, "acknowledge_required"]);
    expect(again.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.superseded_version"]);
    // a quote delivery queued before the change warns at hand-over (it was suppressed as superseded on A11; gates 2: Acknowledge, never a stop)
    expect(queued.status, JSON.stringify(queued.body)).toBe(201);
    const rowId = queued.body.deliveries[0].id as string;
    const sent = await w.request(w.ownerA, "POST", `/api/deliveries/${rowId}/handoff`, {});
    expect([sent.status, sent.body.error], JSON.stringify(sent.body)).toEqual([409, "acknowledge_required"]);
    expect(sent.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.superseded_version"]);
    expect((await w.pool.query("select status from delivery where id = $1", [rowId])).rows[0].status).toBe("queued");
  });

  it("b3. the labor-years race: the company's years change between the read and the write, and the record answers 409 labor_years_changed", async () => {
    const e = await executedAt(w, "10000.00");
    const day = await today(w);
    await w.pool.query(
      `create or replace function a_race_years() returns trigger language plpgsql as $$ begin update company set labor_warranty_years = 3 where id = new.company_id; return new; end $$`,
    );
    await w.pool.query("create trigger a_race_years before insert on warranty_record for each row execute function a_race_years()");
    try {
      const r = await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day });
      expect([r.status, r.body.error], JSON.stringify(r.body)).toEqual([409, "labor_years_changed"]);
      expect(r.body.message).toMatch(/labor warranty years changed/);
    } finally {
      await w.pool.query("drop trigger a_race_years on warranty_record");
      await setYears(7);
    }
    expect(await count("select count(*) as n from warranty_record where project_id = $1", [e.projectId])).toBe(0);
    expect((await record(e.projectId, { product: "Synthetic Shingle", color: "Charcoal", startsOn: day })).status).toBe(201);
  });

  it("d. an Estimator and Crew are refused on the warranty-record and closeout-document routes", async () => {
    const e = await executedAt(w, "10000.00");
    for (const m of [w.estimatorA, w.crewA]) {
      expect((await record(e.projectId, { product: "x", color: "y" }, m)).status).toBe(403);
      expect((await closeout(e.projectId, { kind: "warranty" }, m)).status).toBe(403);
      // A14: Sales read the closeout page and its documents (no amount prints on them); an unknown document is a 404 for them.
      expect((await w.request(m, "GET", `/api/closeout-documents/${randomUUID()}/document.pdf`)).status).toBe(m === w.estimatorA ? 404 : 403);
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
