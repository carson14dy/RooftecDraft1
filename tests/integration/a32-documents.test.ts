import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { MONEY_KEY } from "@rooftec/domain";
import { pdfLines } from "../../server/pdf";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { approvedChange, preparedChange } from "./t15-api-helpers";

// A32 (plan A32; docs/changes/2026-12-10-A32.md): a job's document list shows each row only to a role that passes the check of that row's own
// route; the General contractor opens the pick list, work order, inspection report, certificate and warranty and is refused every customer
// paper, on the list and on the direct routes. Every value is synthetic.

interface Row {
  id: string;
  kind: string;
  title: string;
  createdAt: string;
  fingerprint: string | null;
  href: string;
}

const CUSTOMER_PAPER = ["quote", "agreement", "change_order", "invoice", "receipt", "credit_memo", "cancellation_notice", "execution_record"];
const FORBIDDEN_KEY = /(cents|amount|price|total|cost|rate|margin|overhead|fee|dollar|payment|deposit|installment|balance|commission|invoice|receipt|revenue|profit|owner|mailing|contractor)/i;
const sha = (s: Buffer | string) => createHash("sha256").update(s).digest("hex");
const short = (h: string) => `${h.slice(0, 4)}…${h.slice(-4)}`;

describe.skipIf(!hasDatabase)("A32: the document list, the inspection report and the General contractor's paper rule", () => {
  let w: World;
  let gc: Member;
  let otherGc: Member;
  let pm: Member;
  let sales: Member;
  let job: ExecutedAt;
  let changeVersionId = "";
  let invoiceDocId = "";
  let receiptDocId = "";
  let memoDocId = "";
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 7), Buffer.from([0xff, 0xd9])]);

  const list = (m: Member | null, projectId = job.projectId) => w.request(m, "GET", `/api/projects/${projectId}/documents`);
  const rows = async (m: Member | null, projectId = job.projectId) => {
    const r = await list(m, projectId);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.documents as Row[];
  };
  const kinds = async (m: Member) => (await rows(m)).map((r) => r.kind);

  beforeAll(async () => {
    w = await paymentApiWorld("a32docs");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a32@company-a.test");
    otherGc = await w.addMember(w.companyA, "general_contractor", "gc2-a32@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a32@company-a.test");
    sales = w.estimatorA;
    const day = await today(w);
    job = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, sales.userId]);
    // A schedule, an invoice, a paid deposit (its receipt) and a credit memo.
    expect((await postSchedule(w, job.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await pay(w, job.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    const inv = await invoice(w, job.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "100.00", reason: "Synthetic goodwill" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const docs = await w.pool.query<{ id: string; kind: string }>("select id, kind::text from payment_document where project_id = $1", [job.projectId]);
    invoiceDocId = docs.rows.find((d) => d.kind === "invoice")!.id;
    receiptDocId = docs.rows.find((d) => d.kind === "receipt")!.id;
    memoDocId = docs.rows.find((d) => d.kind === "credit_memo")!.id;
    // A change order, a work order (the General contractor is assigned below), a permit with two inspections, job files, a certificate and a warranty.
    const change = await preparedChange(w, w.ownerA, job.projectId);
    await approvedChange(w, change.version.id);
    changeVersionId = change.version.id;
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/work-orders`, { idempotencyKey: key("wo"), expectedHeadWorkOrderId: null, notes: ["Tarp the porch."] })).status).toBe(201);
    const permit = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/permits`, {
      idempotencyKey: key("permit"),
      expectedCurrentPermitId: null,
      permitRequired: "yes",
      status: "pulled",
      permitNumber: "SYN-PERMIT-1",
      inspections: [{ name: "Final", on: "2026-11-02", result: "passed", note: "Synthetic note" }, { name: "Rough", result: "scheduled" }],
    });
    expect(permit.status, JSON.stringify(permit.body)).toBe(201);
    for (const kind of ["inspection_document", "receipt"]) {
      const up = await w.send(w.ownerA, "POST", `/api/projects/${job.projectId}/job-documents`, jpeg, { "x-rooftec-kind": kind, "x-rooftec-idempotency-key": key("jdoc"), "content-type": "image/jpeg" });
      expect(up.status, JSON.stringify(up.body)).toBe(201);
    }
    for (const stage of ["before_work", "decking_repairs", "underlayment_flashing", "finished_cleanup"]) {
      const id = randomUUID();
      const ev = await w.pool.query<{ id: string }>("insert into evidence (company_id, kind, capability_mode, subject_table, subject_id) values ($1, 'photo', 'manual', 'photo', $2) returning id", [w.companyA, id]);
      await w.pool.query(
        `insert into photo (id, company_id, project_id, stage, captured_by, captured_at, mime, size_bytes, sha256, bytes_received, state, blob_key, evidence_id, uploaded_by, synced_at)
         values ($1, $2, $3, $4, $5, now(), 'image/jpeg', 10, $6, 10, 'synced', $7, $8, $5, now())`,
        [id, w.companyA, job.projectId, stage, w.crewA.userId, sha(id), `blob/${id}`, ev.rows[0]!.id],
      );
    }
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/completion`, { idempotencyKey: key("phys"), kind: "physical", completedOn: day })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "completion_certificate" })).status).toBe(201);
    const co = await w.request(w.ownerA, "GET", "/api/company");
    expect((await w.request(w.ownerA, "PATCH", "/api/company", { name: co.body.name, revision: co.body.revision, laborWarrantyYears: 7 })).status).toBe(200);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/warranty-records`, { idempotencyKey: key("war"), product: "Synthetic Shingle", color: "Charcoal", startsOn: day })).status).toBe(201);
    const war = await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/closeout-documents`, { idempotencyKey: key("cdoc"), kind: "warranty" });
    expect(war.status, JSON.stringify(war.body)).toBe(201);
    // The General contractor is assigned to the job; Crew too.
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/gc-assignment`, { membershipId: gc.membershipId })).status).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/projects/${job.projectId}/crew`, { userId: w.crewA.userId })).status).toBeLessThan(300);
  }, 600_000);
  afterAll(async () => w?.close());

  it("the Owner sees every kind, with the stored fingerprint of each stored row and a download href that opens", async () => {
    const all = await rows(w.ownerA);
    const k = all.map((r) => r.kind);
    for (const want of ["quote", "change_order", "agreement", "cancellation_notice", "execution_record", "invoice", "receipt", "credit_memo", "certificate", "warranty", "work_order", "pick_list", "inspection_report", "job_file"]) {
      expect(k, want).toContain(want);
    }
    const stored: Array<[string, string]> = [
      ["estimate_document", "select d.id, d.sha256 from estimate_document d join estimate_version v on v.id = d.version_id where v.project_id = $1"],
      ["agreement_document", "select d.id, d.sha256 from agreement_document d join agreement a on a.id = d.agreement_id where a.project_id = $1"],
      ["payment_document", "select id, sha256 from payment_document where project_id = $1"],
      ["closeout_document", "select id, sha256 from closeout_document where project_id = $1"],
      ["job_document", "select id, sha256 from job_document where project_id = $1"],
      ["work_order_version", "select id, content_sha256 as sha256 from work_order_version where project_id = $1"],
    ];
    for (const [, sql] of stored) {
      for (const d of (await w.pool.query<{ id: string; sha256: string }>(sql, [job.projectId])).rows) {
        const row = all.find((r) => r.id === d.id);
        expect(row, d.id).toBeDefined();
        expect(row!.fingerprint, row!.kind).toBe(short(d.sha256));
      }
    }
    for (const r of all.filter((x) => ["pick_list", "inspection_report"].includes(x.kind))) expect(r.fingerprint).toBeNull();
    for (const r of all) expect((await w.fetchBytes(w.ownerA, r.href)).status, `${r.kind} ${r.href}`).toBe(200);
  });

  it("the General contractor on his job sees the pick list, work order, inspection report, certificate and warranty, and no customer paper, and no fingerprint", async () => {
    const mine = await rows(gc);
    const k = mine.map((r) => r.kind);
    for (const want of ["pick_list", "work_order", "inspection_report", "certificate", "warranty"]) expect(k, want).toContain(want);
    for (const refused of CUSTOMER_PAPER) expect(k, refused).not.toContain(refused);
    expect(mine.some((r) => r.kind === "job_file" && r.title.includes("receipt"))).toBe(false); // a supplier receipt carries an amount
    expect(mine.every((r) => r.fingerprint === null)).toBe(true);
    for (const r of mine) expect((await w.fetchBytes(gc, r.href)).status, `${r.kind} ${r.href}`).toBe(200);
  });

  it("the General contractor is refused each customer paper by default, and his stored Customer amounts and Payments permissions lift it by group, on the list and on the routes", async () => {
    const quotePaper = [
      `/api/quote-versions/${job.versionId}/document.pdf`,
      `/api/quote-versions/${changeVersionId}/document.pdf`,
      `/api/agreements/${job.agreementId}/documents/contract.pdf`,
      `/api/agreements/${job.agreementId}/documents/notice.pdf`,
      `/api/agreements/${job.agreementId}/documents/execution_record.pdf`,
    ];
    const paymentPaper = [`/api/payment-documents/${invoiceDocId}/pdf`, `/api/payment-documents/${receiptDocId}/pdf`, `/api/payment-documents/${memoDocId}/pdf`];
    const QUOTE_KINDS = ["quote", "change_order", "agreement", "cancellation_notice", "execution_record"];
    const PAYMENT_KINDS = ["invoice", "receipt", "credit_memo"];
    const expectOpen = async (paths: string[], kindsOpen: string[], open: boolean, why: string) => {
      for (const path of paths) expect((await w.fetchBytes(gc, path)).status, `${why} ${path}`).toBe(open ? 200 : 403);
      const shown = await rows(gc);
      for (const k of kindsOpen) expect(shown.some((r) => r.kind === k), `${why} list ${k}`).toBe(open);
      if (open) for (const r of shown.filter((x) => kindsOpen.includes(x.kind))) expect((await w.fetchBytes(gc, r.href)).status, `${why} ${r.kind} ${r.href}`).toBe(200);
    };
    const searched = async (q: string) => ((await w.request(gc, "GET", `/api/search?q=${encodeURIComponent(q)}&in=documents`)).body.groups[0].rows as unknown[]).length;
    // By default: every customer paper is refused, on the routes and in the list.
    await expectOpen(quotePaper, QUOTE_KINDS, false, "default");
    await expectOpen(paymentPaper, PAYMENT_KINDS, false, "default");
    expect(await searched("Roofing Agreement")).toBe(0);
    expect(await searched("Invoice")).toBe(0);
    try {
      // With Customer amounts (Read) stored: the quote, agreement and change-order papers open; the payment papers stay refused.
      expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "amounts", level: "read" })).status).toBe(201);
      await expectOpen(quotePaper, QUOTE_KINDS, true, "amounts");
      await expectOpen(paymentPaper, PAYMENT_KINDS, false, "amounts");
      expect(await searched("Roofing Agreement")).toBeGreaterThan(0);
      expect(await searched("Invoice")).toBe(0);
      // With Payments (Read) stored too: the payment papers open.
      expect((await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area: "payments", level: "read" })).status).toBe(201);
      await expectOpen(quotePaper, QUOTE_KINDS, true, "amounts and payments");
      await expectOpen(paymentPaper, PAYMENT_KINDS, true, "amounts and payments");
      expect(await searched("Invoice")).toBeGreaterThan(0);
    } finally {
      // The later tests read him without a stored permission.
      for (const area of ["amounts", "payments"]) await w.request(w.ownerA, "POST", "/api/permissions/members", { membershipId: gc.membershipId, area, level: "removed" });
    }
    expect((await kinds(gc)).filter((x) => CUSTOMER_PAPER.includes(x))).toEqual([]);
  });

  it("a General contractor who is not assigned reads no work order and is not shown one", async () => {
    expect((await w.request(otherGc, "GET", `/api/crew/jobs/${job.projectId}/work-order`)).status).toBe(403);
    expect(await kinds(otherGc)).not.toContain("work_order");
    const mine = await w.request(gc, "GET", `/api/crew/jobs/${job.projectId}/work-order`);
    expect(mine.status, JSON.stringify(mine.body)).toBe(200);
    expect(mine.body.workOrder).not.toBeNull();
    // The answer holds no customer amount, whatever grants he has: no money key at any depth, no "$" figure in any text (the work order is quantities only).
    const keysOf = (v: unknown): string[] => (Array.isArray(v) ? v.flatMap(keysOf) : v && typeof v === "object" ? Object.entries(v).flatMap(([k, x]) => [k, ...keysOf(x)]) : []);
    expect(keysOf(mine.body).filter((k) => MONEY_KEY.test(k)), "money keys in the General contractor's work order").toEqual([]);
    expect(JSON.stringify(mine.body)).not.toMatch(/\$\s?\d/);
  });

  it("the Project manager and Sales still get 403 on the work order, and Sales sees no payment document", async () => {
    for (const m of [pm, sales]) expect((await w.request(m, "GET", `/api/crew/jobs/${job.projectId}/work-order`)).status, m.email).toBe(403);
    const s = await kinds(sales);
    for (const k of ["invoice", "receipt", "credit_memo"]) expect(s, k).not.toContain(k);
    for (const m of [sales, pm]) expect((await w.fetchBytes(m, `/api/payment-documents/${invoiceDocId}/pdf`)).status, m.email).toBe(403);
  });

  it("Sales see the quote and agreement on the job they sold, and not on another's; the certificate, warranty and notice are held back (open item)", async () => {
    const s = await kinds(sales);
    for (const k of ["quote", "agreement", "execution_record"]) expect(s, k).toContain(k);
    for (const k of ["certificate", "warranty", "cancellation_notice"]) expect(s, k).not.toContain(k);
    await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, w.ownerA.userId]);
    try {
      const other = await kinds(sales);
      for (const k of ["quote", "change_order", "agreement", "execution_record"]) expect(other, k).not.toContain(k);
    } finally {
      await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, sales.userId]);
    }
    const p = await kinds(pm);
    for (const k of ["certificate", "warranty", "cancellation_notice", "work_order", "job_file", "invoice"]) expect(p, k).not.toContain(k);
    expect(p).toContain("quote");
  });

  it("Crew sees the work order of an assigned job and nothing else, and a job not assigned answers 404; another company's job is 404", async () => {
    expect(await kinds(w.crewA)).toEqual(["work_order"]);
    const unassigned = await w.pool.query<{ id: string }>("select id from project where company_id = $1 and id <> $2 limit 1", [w.companyA, job.projectId]);
    if (unassigned.rows[0]) expect((await list(w.crewA, unassigned.rows[0].id)).status).toBe(404);
    expect((await list(w.ownerB)).status).toBe(404);
    expect((await list(null)).status).toBe(401);
  });

  it("no row carries an amount, an owner name, a mailing address or a contractor name for the General contractor or Crew (FX14)", async () => {
    for (const m of [gc, w.crewA]) {
      const r = await list(m);
      const body = JSON.stringify(r.body);
      expect(Object.keys(r.body.documents[0] ?? {}).filter((k) => FORBIDDEN_KEY.test(k)), m.email).toEqual([]);
      expect(body).not.toMatch(/\$\s?\d/);
      expect(body).not.toMatch(/Pat Payer|Synthetic Payee|owner_name|mailing/i);
    }
  });

  it("the inspection report prints the entered entries under fixed labels, with no amount or owner name; roles without permit.read are refused", async () => {
    const path = `/api/projects/${job.projectId}/inspection-report.pdf`;
    for (const m of [w.ownerA, gc, pm, sales]) {
      const r = await w.fetchBytes(m, path);
      expect(r.status, m.email).toBe(200);
      expect(r.headers.get("content-type")).toBe("application/pdf");
      const text = pdfLines(new Uint8Array(r.bytes)).map((l) => l.text).join("\n");
      expect(text).toContain("Inspection Report");
      expect(text).toContain("Permit number: SYN-PERMIT-1");
      expect(text).toContain("1. Final");
      expect(text).toContain("Result: passed");
      expect(text).toContain("Date: Not set");
      expect(text).toContain("Note: None recorded");
      expect(text).not.toMatch(/\$\s?\d|Pat Payer/);
    }
    expect((await w.fetchBytes(w.crewA, path)).status).toBe(403);
    expect((await w.fetchBytes(w.ownerB, path)).status).toBe(404);
    expect((await w.fetchBytes(null, path)).status).toBe(401);
  });

  it("the documents search group finds a document by kind title or job number, and shows each role only what its list shows", async () => {
    const number = (await w.pool.query<{ job_number: number }>("select job_number from project where id = $1", [job.projectId])).rows[0]!.job_number;
    const search = async (m: Member, q: string) => {
      const r = await w.request(m, "GET", `/api/search?q=${encodeURIComponent(q)}&in=documents`);
      expect(r.status, JSON.stringify(r.body)).toBe(200);
      return r.body.groups[0].rows as Array<{ id: string; title: string; subtitle: string; href: string }>;
    };
    const owner = await search(w.ownerA, "Inspection Report");
    expect(owner.map((r) => r.href)).toContain(`/projects/${job.projectId}/documents`);
    expect(owner.length).toBeLessThanOrEqual(8);
    expect((await search(w.ownerA, String(number))).length).toBeGreaterThan(0);
    expect((await search(gc, "Inspection Report")).length).toBeGreaterThan(0);
    expect(await search(gc, "Roofing Agreement")).toEqual([]);
    expect(await search(gc, "Invoice")).toEqual([]);
    expect(await search(sales, "Invoice")).toEqual([]);
    expect((await search(pm, "Roofing Agreement")).length).toBeGreaterThan(0);
    expect(await search(w.ownerB, "Inspection Report")).toEqual([]);
    expect((await w.request(w.crewA, "GET", "/api/search?q=Inspection&in=documents")).status).toBe(403);
  });

  it("no stored document of the seed contains the design's cancellation sentence 'whichever is later'", async () => {
    const hits = await w.pool.query<{ n: string }>(
      `select (
         (select count(*) from agreement_document where position('whichever is later' in lower(document_json)) > 0) +
         (select count(*) from closeout_document where position('whichever is later' in lower(canonical_json)) > 0)
       )::text as n`,
    );
    expect(hits.rows[0]!.n).toBe("0");
    for (const r of (await rows(w.ownerA)).filter((x) => x.href.endsWith(".pdf"))) {
      const f = await w.fetchBytes(w.ownerA, r.href);
      expect(pdfLines(new Uint8Array(f.bytes)).map((l) => l.text).join(" ").toLowerCase(), r.kind).not.toContain("whichever is later");
    }
  });
});
