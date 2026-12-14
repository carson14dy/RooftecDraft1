import { createHash, randomUUID } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { pdfLines } from "../../server/pdf";
import { hasDatabase, type Member, type World } from "./helpers";
import { executedAt, type ExecutedAt, invoice, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";
import { approvedChange, preparedChange } from "./t15-api-helpers";

// A32 Document screen, T1 (docs/briefs/a32-document-screen.md): GET /api/documents/:id and /file read through the list's own code, so the list,
// the viewer and the file cannot disagree. Every value is synthetic.

interface Row {
  id: string;
  kind: string;
  title: string;
  fingerprint: string | null;
  href: string;
}
interface Doc {
  id: string;
  kind: string;
  title: string;
  jobNumber: string;
  projectId: string;
  createdAt: string;
  stored: boolean;
  fingerprint: { short: string; full: string } | null;
  file: string;
  downloadOnly: boolean;
  pages: string[][] | null;
  may: { send: boolean };
}

const STORED_PDF_KINDS = ["quote", "change_order", "agreement", "cancellation_notice", "execution_record", "invoice", "receipt", "credit_memo", "certificate", "warranty"];
const GC_OPENS = ["pick_list", "work_order", "inspection_report", "certificate", "warranty"];
const GC_REFUSED = ["quote", "agreement", "change_order", "invoice", "receipt", "credit_memo"];
const PAYMENT = ["invoice", "receipt", "credit_memo"];
const sha = (s: Buffer | string) => createHash("sha256").update(s).digest("hex");
const short = (h: string) => `${h.slice(0, 4)}\u2026${h.slice(-4)}`;
const CONSTANT_ID = /\b[A-Z]{3}-[0-9]+\b/;
// The stored papers still printed by the line renderer carry constant IDs (an A32 open item). A33b2 prints the contract from the
// agreement template, which carries none, so only the execution record (still line-printed until A33b3) is known to.
const KNOWN_CONSTANT_ID_KINDS = ["execution_record"];
const INTERNAL = /margin|overhead|markup|commission|supplier cost|\binternal\b/i;
const FORBIDDEN_KEY = /(cents|amount|price|total|cost|rate|margin|overhead|fee|dollar|payment|deposit|installment|balance|commission|invoice|receipt|revenue|profit|owner|mailing|contractor)/i;

describe.skipIf(!hasDatabase)("A32 Document screen: the one-document read and file routes", () => {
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

  const rows = async (m: Member): Promise<Row[]> => {
    const r = await w.request(m, "GET", `/api/projects/${job.projectId}/documents`);
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.documents as Row[];
  };
  const view = (m: Member | null, id: string) => w.request(m, "GET", `/api/documents/${id}`);
  const file = (m: Member | null, id: string) => w.fetchBytes(m, `/api/documents/${id}/file`);
  const idOf = async (kind: string) => (await rows(w.ownerA)).find((r) => r.kind === kind)!.id;
  const text = (d: Doc) => (d.pages ?? []).flat().join("\n");

  beforeAll(async () => {
    w = await paymentApiWorld("a32docscreen");
    gc = await w.addMember(w.companyA, "general_contractor", "gc-a32v@company-a.test");
    otherGc = await w.addMember(w.companyA, "general_contractor", "gc2-a32v@company-a.test");
    pm = await w.addMember(w.companyA, "project_manager", "pm-a32v@company-a.test");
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
    // W34 job files (A28): a permit, an insurance paper, an "other" and a supplier file the Owner filed, and an "other" the General contractor filed himself.
    // Each opens by its own kind's rule (mayOpenProjectFile), on the list, the viewer and the file route alike.
    const w34: Array<[Member, string, number]> = [[w.ownerA, "permit", 11], [w.ownerA, "insurance_paper", 12], [w.ownerA, "other", 13], [w.ownerA, "supplier_file", 14], [gc, "other", 15]];
    for (const [m, kind, fill] of w34) {
      const bytes = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, fill), Buffer.from([0xff, 0xd9])]);
      const up = await w.send(m, "POST", `/api/projects/${job.projectId}/job-documents`, bytes, { "x-rooftec-kind": kind, "x-rooftec-idempotency-key": key("w34"), "content-type": "image/jpeg" });
      expect(up.status, `${kind} ${JSON.stringify(up.body)}`).toBe(201);
    }
    // The City's three private fields at this job's own address: an owner of record, his mailing address and a permit's contractor (synthetic).
    const address = (await w.pool.query<{ a: string }>("select pr.address_line as a from project p join property pr on pr.id = p.property_id where p.id = $1", [job.projectId])).rows[0]!.a;
    await w.pool.query(
      `insert into city_permit (region_key, object_id, permit_number, permit_type, work_class, status, address, contractor_name, valuation, issued_ms, finalized_ms, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', 990101, 'SYN-B-A32DOC', 'Residential Building', 'Reshingle', 'Finaled', $1, 'SYNTHETIC ROOFING A32DOC CO', 5000, 1420502400000, 1420545600000, '{}', current_date, 'City of Sioux Falls Building Permits layer, read synthetic')`,
      [address],
    );
    await w.pool.query(
      `insert into city_parcel (region_key, object_id, parcel_id, address, owner_name1, owner_name2, own_address, own_city, own_state, own_zip, owner_occ_status, raw, data_as_of, source_line)
       values ('us-sd-sioux-falls', 990102, 'SYN-P-A32DOC', $1, 'SYNTHETIC OWNER A32DOC ONE', 'SYNTHETIC OWNER A32DOC TWO', '1 Example Mailing Rd A32DOC', 'Samplecity', 'ZZ', '00000', 'Owner Occupied', '{}', current_date, 'City of Sioux Falls parcel layer, read synthetic')`,
      [address],
    );
  }, 600_000);
  afterAll(async () => w?.close());

  it("the General contractor opens his five kinds on both routes, and the file's bytes are the lines the viewer shows", async () => {
    for (const kind of GC_OPENS) {
      const id = await idOf(kind);
      const v = await view(gc, id);
      expect(v.status, `${kind} ${JSON.stringify(v.body)}`).toBe(200);
      const d = v.body.document as Doc;
      expect(d.kind).toBe(kind);
      expect(d.fingerprint, kind).toBeNull();
      expect(d.downloadOnly).toBe(false);
      expect(d.may).toEqual({ send: false });
      expect(d.file).toBe(`/api/documents/${id}/file`);
      expect(text(d).length, kind).toBeGreaterThan(0);
      const f = await file(gc, id);
      expect(f.status, kind).toBe(200);
      expect(f.headers.get("content-type")).toBe("application/pdf");
      expect(f.headers.get("content-disposition")).toMatch(/^inline;/);
      // The fingerprint is not shown to him, so neither header carries it (the certificate and warranty are stored papers; the others are printed on request).
      expect(f.headers.get("x-rooftec-document-sha256"), kind).toBeNull();
      expect(f.headers.get("etag"), kind).toBeNull();
      expect(pdfLines(new Uint8Array(f.bytes)).map((l) => l.text)).toEqual(d.pages!.flat());
    }
    // His own job file too: its blob answer carries neither header.
    const mine = (await rows(gc)).find((r) => r.kind === "job_file" && r.title === "File: other")!;
    const fm = await file(gc, mine.id);
    expect(fm.status).toBe(200);
    expect(fm.headers.get("x-rooftec-document-sha256")).toBeNull();
    expect(fm.headers.get("etag")).toBeNull();
  });

  it("the General contractor is refused a quote, agreement, change order, invoice, receipt and credit memo on both routes, with nothing but error and reason", async () => {
    for (const kind of GC_REFUSED) {
      const id = await idOf(kind);
      const v = await view(gc, id);
      expect(v.status, kind).toBe(403);
      expect(v.body, kind).toEqual({ error: "refused", reason: "gc" });
      const f = await w.request(gc, "GET", `/api/documents/${id}/file`);
      expect(f.status, kind).toBe(403);
      expect(f.body, kind).toEqual({ error: "refused", reason: "gc" });
    }
  });

  it("a General contractor not assigned to the job, an unknown id, another company's id and no session: 404, 404, 404, 401", async () => {
    for (const r of await rows(w.ownerA)) {
      for (const path of [`/api/documents/${r.id}`, `/api/documents/${r.id}/file`]) {
        const g = await w.request(otherGc, "GET", path);
        expect(g.status, `${r.kind} ${path}`).toBe(404);
        expect(g.body).toEqual({ error: "not_found" });
      }
    }
    const some = await idOf("quote");
    for (const [m, id] of [[w.ownerA, randomUUID()], [w.ownerA, "not-a-uuid"], [w.ownerB, some]] as Array<[Member, string]>) {
      for (const path of [`/api/documents/${id}`, `/api/documents/${id}/file`]) {
        const r = await w.request(m, "GET", path);
        expect(r.status, path).toBe(404);
        expect(r.body).toEqual({ error: "not_found" });
      }
    }
    expect((await view(null, some)).status).toBe(401);
    expect((await file(null, some)).status).toBe(401);
  });

  // The old per-kind route's answer differs from the list (and so from the viewer) in these cells; each is named, so the widening is visible.
  // Keyed "role kind": the old route's status where it differs from the viewer's.
  // Every one is the old route opening what the list holds back (the open item for the certificate, warranty and notice; the General contractor's
  // supplier-receipt job file): the viewer is the narrower. No cell is wider: the viewer never opens what the old route refuses (the W34 job files
  // are in the table, one row each, and apply the per-kind route's rule, so they differ in no cell).
  // The W34 job files (permit, insurance paper, other) are also listed here for the Project manager and Sales: the old route opens them by the kind's rule alone,
  // and the list asks that rule on top of the company's photos right (photo.read, which neither role holds), so the viewer is the narrower. An open item for Carson.
  const OLD_ROUTE_DIFFERS: Record<string, number> = {
    "general_contractor job_file (File: receipt)": 200,
    "project_manager job_file (File: insurance paper)": 200,
    "project_manager job_file (File: other)": 200,
    "project_manager job_file (File: permit)": 200,
    "sales_not_own job_file (File: permit)": 200,
    "sales_own job_file (File: insurance paper)": 200,
    "sales_own job_file (File: other)": 200,
    "sales_own job_file (File: permit)": 200,
    "project_manager cancellation_notice": 200,
    "project_manager certificate": 200,
    "project_manager warranty": 200,
    "sales_not_own certificate": 200,
    "sales_not_own warranty": 200,
    "sales_own cancellation_notice": 200,
    "sales_own certificate": 200,
    "sales_own warranty": 200,

  };

  it("the role-by-kind table: list-visible equals viewer-allowed equals file-allowed for every role and kind, and the old per-kind routes differ only in the named cells", async () => {
    const all = await rows(w.ownerA);
    expect(new Set(all.map((r) => r.kind)).size).toBeGreaterThanOrEqual(14);
    expect(all.filter((r) => r.kind === "job_file").map((r) => r.title).sort()).toEqual(["File: inspection document", "File: insurance paper", "File: other", "File: other", "File: permit", "File: receipt", "File: supplier file"]);
    const roles: Array<[string, Member, boolean]> = [
      ["owner_admin", w.ownerA, true],
      ["project_manager", pm, true],
      ["sales_own", sales, true],
      ["sales_not_own", sales, false],
      ["crew", w.crewA, true],
      ["general_contractor", gc, true],
    ];
    const seen: Record<string, number> = {};
    try {
      for (const [name, m, own] of roles) {
        await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, own ? sales.userId : w.ownerA.userId]);
        const listed = new Set((await rows(m)).map((r) => r.id));
        for (const r of all) {
          const v = await view(m, r.id);
          const f = await file(m, r.id);
          const cell = r.kind === "job_file" ? `${name} ${r.kind} (${r.title})` : `${name} ${r.kind}`;
          expect(v.status === 200, `viewer ${cell}`).toBe(listed.has(r.id));
          expect(f.status === 200, `file ${cell}`).toBe(listed.has(r.id));
          // The refusal is named only for a money kind (amounts: quote, change order, agreement, notice, execution record; payment: invoice, receipt, credit memo);
          // every other hidden row, and a kind the list holds back from the role, is "not found", as the list hides it.
          const AMOUNTS = ["quote", "change_order", "agreement", "cancellation_notice", "execution_record"];
          const PAYMENT = ["invoice", "receipt", "credit_memo"];
          const HELD = ["certificate", "warranty", "cancellation_notice"];
          const money = [...AMOUNTS, ...PAYMENT].includes(r.kind) && !(["project_manager", "crew", "sales_own", "sales_not_own"].includes(name) && HELD.includes(r.kind));
          if (!listed.has(r.id)) {
            if (money) {
              expect(v.status, cell).toBe(403);
              expect(Object.keys(v.body).sort(), cell).toEqual(["error", "reason"]);
              const reason = name === "general_contractor" || name === "crew" ? "gc" : name === "sales_not_own" && AMOUNTS.includes(r.kind) ? "own" : "owner";
              expect(v.body, cell).toEqual({ error: "refused", reason });
              expect(f.status, cell).toBe(403);
              expect(JSON.parse(Buffer.from(f.bytes).toString("utf8")), cell).toEqual({ error: "refused", reason });
            } else {
              expect(v.status, cell).toBe(404);
              expect(v.body, cell).toEqual({ error: "not_found" });
              expect(f.status, cell).toBe(404);
              expect(JSON.parse(Buffer.from(f.bytes).toString("utf8")), cell).toEqual({ error: "not_found" });
            }
          } else {
            expect(v.status, cell).toBe(200);
          }
          const old = (await w.fetchBytes(m, r.href)).status;
          if ((old === 200) !== listed.has(r.id)) seen[cell] = old;
        }
      }
    } finally {
      await w.pool.query("update project set sold_by = $2 where id = $1", [job.projectId, sales.userId]);
    }
    expect(seen).toEqual(OLD_ROUTE_DIFFERS);
  });

  it("for each stored PDF kind, sha256 of the file bytes equals the fingerprint and the stored sha256, and the lines are the bytes' lines", async () => {
    const stored = await w.pool.query<{ id: string; sha256: string }>(
      `select d.id, d.sha256 from estimate_document d join estimate_version v on v.id = d.version_id where v.project_id = $1
       union all select d.id, d.sha256 from agreement_document d join agreement a on a.id = d.agreement_id where a.project_id = $1
       union all select id, sha256 from payment_document where project_id = $1
       union all select id, sha256 from closeout_document where project_id = $1`,
      [job.projectId],
    );
    const all = await rows(w.ownerA);
    for (const kind of STORED_PDF_KINDS) {
      const r = all.find((x) => x.kind === kind)!;
      const v = await view(w.ownerA, r.id);
      expect(v.status, kind).toBe(200);
      const d = v.body.document as Doc;
      const f = await file(w.ownerA, r.id);
      const db = stored.rows.find((s) => s.id === r.id)!.sha256;
      expect(d.stored).toBe(true);
      expect(sha(f.bytes), kind).toBe(db);
      expect(d.fingerprint, kind).toEqual({ short: short(db), full: db });
      expect(f.headers.get("x-rooftec-document-sha256")).toBe(db);
      expect(f.headers.get("content-disposition")).toMatch(/^inline;/);
      expect(d.downloadOnly).toBe(false);
      expect(d.title).toBe(r.title);
      expect(pdfLines(new Uint8Array(f.bytes)).map((l) => l.text)).toEqual(d.pages!.flat());
      expect(d.pages!.every((p) => p.length > 0)).toBe(true);
    }
  });

  it("the work order's fingerprint is its stored content hash, and its file is rendered on request from the stored content; the pick list and the inspection report have none", async () => {
    const wo = await w.pool.query<{ id: string; content_sha256: string }>("select id, content_sha256 from work_order_version where project_id = $1", [job.projectId]);
    const v = await view(w.ownerA, wo.rows[0]!.id);
    const d = v.body.document as Doc;
    expect(d.stored).toBe(true);
    expect(d.fingerprint).toEqual({ short: short(wo.rows[0]!.content_sha256), full: wo.rows[0]!.content_sha256 });
    expect(text(d)).toContain("Work Order");
    expect(text(d)).toContain("Tarp the porch.");
    const f = await file(w.ownerA, wo.rows[0]!.id);
    expect(f.status).toBe(200);
    expect(pdfLines(new Uint8Array(f.bytes)).map((l) => l.text)).toEqual(d.pages!.flat());
    // Its bytes are rendered on request, so their hash is not the content fingerprint on screen: no fingerprint header and no etag.
    expect(f.headers.get("x-rooftec-document-sha256")).toBeNull();
    expect(f.headers.get("etag")).toBeNull();
    for (const kind of ["pick_list", "inspection_report"]) {
      const o = (await view(w.ownerA, await idOf(kind))).body.document as Doc;
      expect(o.stored, kind).toBe(false);
      expect(o.fingerprint, kind).toBeNull();
      expect(o.downloadOnly).toBe(false);
      // An on-request paper has no stored fingerprint, so its file answer carries neither header.
      const fo = await file(w.ownerA, await idOf(kind));
      expect(fo.headers.get("x-rooftec-document-sha256"), kind).toBeNull();
      expect(fo.headers.get("etag"), kind).toBeNull();
    }
    expect(text((await view(w.ownerA, await idOf("inspection_report"))).body.document)).toContain("Permit number: SYN-PERMIT-1");
  });

  it("a job file is download-only: no pages, and its file is served as an attachment with its own bytes", async () => {
    const id = (await rows(w.ownerA)).find((r) => r.kind === "job_file" && r.title === "File: receipt")!.id;
    const d = (await view(w.ownerA, id)).body.document as Doc;
    expect(d.downloadOnly).toBe(true);
    expect(d.pages).toBeNull();
    expect(d.stored).toBe(true);
    const f = await file(w.ownerA, id);
    expect(f.status).toBe(200);
    expect(f.headers.get("content-disposition")).toMatch(/^attachment;/);
    // The name carries the extension the per-kind route gives (job-documents.ts), so the two downloads are named alike.
    expect(f.headers.get("content-disposition")).toBe(`attachment; filename="${id}.jpg"`);
    expect(f.headers.get("content-type")).toBe("image/jpeg");
    expect(sha(f.bytes)).toBe(sha(jpeg));
    expect(d.fingerprint!.full).toBe(sha(jpeg));
  });

  it("FX14: the General contractor's and Crew's answers carry no amount, owner name, mailing address or contractor name, and his five kinds' lines hold none", async () => {
    const all = await rows(w.ownerA);
    for (const m of [gc, w.crewA]) {
      for (const r of all) {
        const v = await view(m, r.id);
        const body = JSON.stringify(v.body);
        expect(Object.keys(v.body.document ?? {}).filter((k) => FORBIDDEN_KEY.test(k)), `${m.email} ${r.kind}`).toEqual([]);
        // The certificate and warranty name their customer and job address as stored (the old route serves them the same way); nothing else is named.
        const named = r.kind === "certificate" || r.kind === "warranty" ? /\$\s?\d|Synthetic Payee|owner_name|mailing/i : /\$\s?\d|Pat Payer|Synthetic Payee|owner_name|mailing/i;
        expect(body, `${m.email} ${r.kind}`).not.toMatch(named);
        if (v.status === 403) expect(Object.keys(v.body).sort()).toEqual(["error", "reason"]);
      }
    }
    for (const kind of GC_OPENS) {
      const d = (await view(gc, await idOf(kind))).body.document as Doc;
      expect(text(d), kind).not.toMatch(/\$\s?\d|Synthetic Payee|mailing|owner name|contractor name/i);
    }
    // The seeded City values themselves (owner of record, his mailing address, the permit's contractor): in no answer, line or file byte of either role.
    const CITY = /SYNTHETIC OWNER A32DOC|1 Example Mailing Rd A32DOC|Samplecity|SYNTHETIC ROOFING A32DOC CO/;
    for (const m of [gc, w.crewA]) {
      for (const r of all) {
        const v = await view(m, r.id);
        expect(JSON.stringify(v.body), `${m.email} ${r.kind}`).not.toMatch(CITY);
        const f = await file(m, r.id);
        expect(Buffer.from(f.bytes).toString("latin1"), `${m.email} ${r.kind} file`).not.toMatch(CITY);
        if (f.status === 200 && f.headers.get("content-type") === "application/pdf") expect(pdfLines(new Uint8Array(f.bytes)).map((l) => l.text).join("\n"), `${m.email} ${r.kind} lines`).not.toMatch(CITY);
      }
    }
  });

  it("no constant ID or internal figure is on any customer document's lines, and the design's cancellation sentence is on no stored document", async () => {
    const all = await rows(w.ownerA);
    const withIds: string[] = [];
    for (const kind of STORED_PDF_KINDS) {
      const d = (await view(w.ownerA, all.find((r) => r.kind === kind)!.id)).body.document as Doc;
      if (CONSTANT_ID.test(text(d))) withIds.push(kind);
      expect(text(d), kind).not.toMatch(INTERNAL);
      expect(text(d), kind).not.toMatch(/\bdraft\b|illustrative|inferred/i);
    }
    // FINDING (reported to the coordinator): the stored agreement and execution record print its unset constants' IDs in its terms lines ("not yet set (CLK-11)"); stored text
    // is not ours to change. Named here so the cell is visible; any other kind that gains an ID fails this test.
    expect(withIds).toEqual(KNOWN_CONSTANT_ID_KINDS);
    for (const r of all) {
      const d = (await view(w.ownerA, r.id)).body.document as Doc;
      expect(text(d).toLowerCase(), r.kind).not.toContain("whichever is later");
    }
  });
});
