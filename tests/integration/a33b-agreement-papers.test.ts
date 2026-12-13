import { createHash } from "node:crypto";

import { DOCUMENT_WORDING_MANIFEST, fingerprintMatches } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, execute, prepareAgreement, readyToExecute, seedContact, setS49 } from "./agreement-helpers";
import { createWorld, hasDatabase, type World } from "./helpers";
import { ODD_PRICES, addPrices, syntheticFull } from "./quote-helpers";

// A33b1 (docs/changes/2026-12-12-A33b.md): the stored notice prints from the notice templates, a copy pair per signer for each form
// the job needs, and records the wording versions it was printed with (migration 113). Synthetic data only.
// The job records no storm or insurance answer yet, so the answer is unknown and both forms print (A33a); the one-form and the
// storm-yes cases are covered where the paper is built (tests/unit/a33b-notice.test.ts, tests/unit/agreement-pdf.test.ts).

const FORMS = ["door_to_door_notice", "storm_notice"];
const pageCount = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page /g) ?? []).length;

describe.skipIf(!hasDatabase)("A33b1: the notices from the templates and the wording record", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33b") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const rowsOf = async (agreementId: string) =>
    (
      await w.pool.query<{ kind: string; schema: string; wording_record: any; pdf: Buffer; sha256: string }>(
        "select kind, schema, wording_record, pdf, sha256 from agreement_document where agreement_id = $1 order by kind",
        [agreementId],
      )
    ).rows;

  for (const signers of [1, 2]) {
    it(`${signers} signer${signers === 1 ? "" : "s"}: the stored notice has the template schema, a wording record equal to the manifest, and three pages per signer per form`, async () => {
      const p = await approvedProject(w, false);
      const people = [p.owner.projectContactId];
      if (signers === 2) people.push((await seedContact(w, w.companyA, p.projectId, "Sam Tenant", "signer")).projectContactId);
      const ag = await prepareAgreement(w, p.versionId, people.map((projectContactId) => ({ projectContactId })));
      const rows = await rowsOf(ag.id);
      const notice = rows.find((r) => r.kind === "notice")!;
      expect(notice.schema).toBe("rooftec.cancellation-notice/2");
      expect(notice.wording_record.map((r: { kind: string }) => r.kind)).toEqual(FORMS);
      for (const r of notice.wording_record) {
        const m = DOCUMENT_WORDING_MANIFEST.find((x) => x.kind === r.kind && x.language === "en")!;
        expect(r).toEqual({ kind: m.kind, docId: m.docId, language: "en", version: m.version, fingerprint: m.fingerprint });
      }
      expect(pageCount(notice.pdf)).toBe(3 * signers * FORMS.length);
      expect(notice.sha256).toBe(ag.hashes.notice);
      // A33b2: the contract prints from the agreement template: its own schema and wording record (tests below).
      const contract = rows.find((r) => r.kind === "contract")!;
      expect([contract.schema, contract.wording_record.map((x: { kind: string }) => x.kind)]).toEqual(["rooftec.contract/2", ["agreement"]]);
    });
  }

  it("the stored text of each form gives its printed fingerprint back (and the PDF prints it)", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const notice = (await rowsOf(ag.id)).find((r) => r.kind === "notice")!;
    const stored = JSON.parse((await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'notice'", [ag.id])).rows[0]!.document_json);
    const sha = (t: string) => createHash("sha256").update(t).digest("hex");
    expect(stored.printed.map((x: { kind: string }) => x.kind)).toEqual(FORMS);
    for (const f of stored.printed as { kind: string; fingerprint: string; text: string }[]) {
      expect(fingerprintMatches(f.text, f.fingerprint, sha), f.kind).toBe(true);
      expect(stored.lines.map((l: { text: string }) => l.text).join("\n")).toContain(f.fingerprint);
    }
    // The stored company email is set here, so its sentences print; the licence numbers sit in the footer of every page.
    expect(stored.printed[1].text).toContain("We also accept an email to office@example.test.");
    expect(notice.pdf.toString("latin1")).toContain("City license");
    // The licence footer the PDF carries is in the stored JSON too, so the stored JSON is the whole paper.
    expect(stored.licenceFooter).toMatch(/^City license .+ - State excise license .+$/);
    expect(notice.pdf.toString("latin1")).toContain(stored.licenceFooter);
  });

  it("the migration's checks: a /2 notice needs a non-empty record, a /1 row has none", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    // The paper is rendered once, in the transaction that prepares it (a trigger refuses a second one), so the forged rows go in with
    // triggers off (session_replication_role = replica) inside a transaction that is rolled back; check constraints still run.
    const forge = async (schema: string, record: string | null, kind = "notice", asKind = kind) => {
      const c = await w.pool.connect();
      try {
        await c.query("begin");
        await c.query("set local session_replication_role = replica");
        await c.query(
          `insert into agreement_document (company_id, agreement_id, kind, schema, document_json, document_json_sha256, pdf, byte_size, sha256, wording_record, created_by, created_xact)
           select company_id, agreement_id, $5, $2, document_json, document_json_sha256, pdf, byte_size, sha256, $3::jsonb, created_by, created_xact
             from agreement_document where agreement_id = $1 and kind = $4`,
          [ag.id, schema, record, kind, asKind],
        );
      } finally {
        await c.query("rollback");
        c.release();
      }
    };
    await expect(forge("rooftec.cancellation-notice/2", null)).rejects.toThrow(/notice_2_wording/);
    await expect(forge("rooftec.cancellation-notice/2", "[]")).rejects.toThrow(/notice_2_wording/);
    await expect(forge("rooftec.cancellation-notice/1", '[{"kind":"door_to_door_notice"}]')).rejects.toThrow(/notice_1_no_wording/);
    // A /1 contract (line renderer) carries no record; a /2 contract needs a non-empty one (migration 114); the execution record carries none.
    await expect(forge("rooftec.contract/1", '[{"kind":"agreement"}]', "contract")).rejects.toThrow(/contract_1_no_wording/);
    await expect(forge("rooftec.contract/2", null, "contract")).rejects.toThrow(/contract_2_wording/);
    await expect(forge("rooftec.contract/2", "[]", "contract")).rejects.toThrow(/contract_2_wording/);
    await expect(forge("rooftec.contract/2", '[{"kind":"agreement"}]', "notice")).rejects.toThrow(/kind_schema/);
    // An execution record still printed by the line renderer carries no record: `line_papers_no_wording` (copied from the contract row as an execution record).
    await expect(forge("rooftec.execution-record/1", '[{"kind":"execution_record"}]', "contract", "execution_record")).rejects.toThrow(/line_papers_no_wording/);
    // A record that is not a list is refused (a notice row's own checks or `wording_record_shape` name it; every one refuses it).
    await expect(forge("rooftec.cancellation-notice/2", '{"a":1}')).rejects.toThrow(/notice_2_wording/);
  });

  it("the wording record cannot be changed or removed, and the execution record has none", async () => {
    const r = await readyToExecute(w);
    const notice = (await rowsOf(r.agreement.id)).find((x) => x.kind === "notice")!;
    await expect(w.pool.query("update agreement_document set wording_record = '[]'::jsonb where agreement_id = $1 and kind = 'notice'", [r.agreement.id])).rejects.toThrow();
    await expect(w.pool.query("update agreement_document set wording_record = null where agreement_id = $1 and kind = 'notice'", [r.agreement.id])).rejects.toThrow();
    await expect(w.pool.query("update agreement_document set wording_record = '[]'::jsonb where agreement_id = $1 and kind = 'contract'", [r.agreement.id])).rejects.toThrow();
    expect((await rowsOf(r.agreement.id)).find((x) => x.kind === "notice")!.wording_record).toEqual(notice.wording_record);
    const done = await execute(w, r.agreement, r.owner);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const record = (await rowsOf(r.agreement.id)).find((x) => x.kind === "execution_record")!;
    expect([record.schema, record.wording_record]).toEqual(["rooftec.execution-record/1", null]);
  });

  it("without the company phone the agreement is not prepared: required_fields names company_phone; the email is optional", async () => {
    const p = await approvedProject(w, false);
    const put = (body: Record<string, unknown>) => w.request(w.ownerA, "PUT", "/api/company/legal", body);
    expect((await put({ companyPhone: null })).status).toBe(201);
    try {
      // The screen warns before submit: the page's company block lists the phone as not set, and the preview names it in `missing`.
      const before = await agreementOf(w, p.projectId);
      expect(before.company.companyPhone).toBe("not set");
      expect(before.company.notSet).toContain("companyPhone");
      const preview = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements/preview`, {
        signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }],
        paperOfRecord: "rooftec_pdf",
      });
      expect([preview.status, preview.body.missing, preview.body.notice.lines]).toEqual([200, ["company_phone"], []]);
      const res = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, {
        idempotencyKey: `a33b-phone-${Math.random()}`,
        signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }],
        paperOfRecord: "rooftec_pdf",
      });
      expect([res.status, res.body.error, res.body.fields]).toEqual([409, "required_fields", ["company_phone"]]);
      // A missing email does not refuse: the sentences that need it are left out.
      expect((await put({ companyPhone: "605-555-0100", companyEmail: null })).status).toBe(201);
      const after = (await agreementOf(w, p.projectId)).company;
      expect(after.companyPhone).toBe("605-555-0100");
      expect(after.notSet).not.toContain("companyPhone");
      const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
      const stored = JSON.parse((await w.pool.query<{ document_json: string }>("select document_json from agreement_document where agreement_id = $1 and kind = 'notice'", [ag.id])).rows[0]!.document_json);
      expect(JSON.stringify(stored)).not.toMatch(/We also accept an email|An electronic notice may be sent/);
    } finally {
      expect((await put({ companyPhone: "605-555-0100", companyEmail: "office@example.test" })).status).toBe(201);
    }
  });

  it("a Spanish sale prepares its papers in Spanish (A33b3), recorded as the Spanish wording versions", async () => {
    const p = await approvedProject(w, false);
    const { rows } = await w.pool.query<{ revision: number }>("select revision from project where id = $1", [p.projectId]);
    const set = await w.request(w.ownerA, "POST", `/api/projects/${p.projectId}/sales-language`, { salesLanguage: "es", note: "Synthetic: the customer speaks Spanish", revision: rows[0]!.revision });
    expect(set.status, JSON.stringify(set.body)).toBe(201);
    const res = await w.request(w.ownerA, "POST", `/api/quote-versions/${p.versionId}/agreements`, {
      idempotencyKey: `a33b-es-${Math.random()}`,
      signers: [{ projectContactId: p.owner.projectContactId, relationship: "owner" }],
      paperOfRecord: "rooftec_pdf",
    });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    const { rows: docRows } = await w.pool.query<{ wording_record: { language: string }[] }>("select wording_record from agreement_document where agreement_id = $1 and kind in ('contract', 'notice')", [res.body.agreement.id]);
    expect(docRows.flatMap((r) => r.wording_record.map((x: { language: string }) => x.language))).toEqual(["es", "es", "es"]);
  });
});

describe.skipIf(!hasDatabase)("A33b2: the contract from the agreement template", () => {
  let w: World;

  beforeAll(async () => {
    w = await createWorld({ engineSettings: syntheticFull("a33b2") });
    await addPrices(w, w.ownerA, ODD_PRICES);
    await setS49(w);
  });
  afterAll(async () => w?.close());

  const contractOf = async (agreementId: string) =>
    (
      await w.pool.query<{ schema: string; wording_record: any; document_json: string; pdf: Buffer; sha256: string }>(
        "select schema, wording_record, document_json, pdf, sha256 from agreement_document where agreement_id = $1 and kind = 'contract'",
        [agreementId],
      )
    ).rows[0]!;
  const sha = (t: string) => createHash("sha256").update(t).digest("hex");

  it("stores the contract as /2 with the agreement wording record, the typed contract and the printed text whose fingerprint holds", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const c = await contractOf(ag.id);
    expect(c.schema).toBe("rooftec.contract/2");
    const m = DOCUMENT_WORDING_MANIFEST.find((x) => x.kind === "agreement" && x.language === "en")!;
    expect(c.wording_record).toEqual([{ kind: "agreement", docId: m.docId, language: "en", version: m.version, fingerprint: m.fingerprint }]);
    const stored = JSON.parse(c.document_json);
    expect(stored.contractor.legalName).toBeTruthy();
    expect(stored.paper.wording).toEqual(c.wording_record);
    expect(fingerprintMatches(stored.paper.text, stored.paper.fingerprint, sha)).toBe(true);
    expect(stored.paper.text).toContain("Roofing Agreement");
    expect(stored.paper.text).toContain("Payment schedule: not set");
    expect(stored.paper.text).not.toMatch(/\b[A-Z]{3}-\d{1,2}\b/);
    expect(c.sha256).toBe(ag.hashes.contract);
  });

  it("the PDF prints the paper with the agreement footer and page numbers outside the fingerprint", async () => {
    const p = await approvedProject(w, false);
    const ag = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const c = await contractOf(ag.id);
    const pages = pageCount(c.pdf);
    expect(pages).toBeGreaterThan(2);
    expect(c.pdf.toString("latin1")).toContain(`page ${pages} of ${pages}`);
    expect(JSON.parse(c.document_json).paper.text).not.toMatch(/Page \S+ of \S+/);
  });

  it("a stored /1 contract still executes, and the execution record builds from the /2 contract", async () => {
    // The /2 contract executes: the execution record reads its contractor block.
    const r = await readyToExecute(w);
    const done = await execute(w, r.agreement, r.owner);
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    const rec = await w.pool.query("select 1 from agreement_document where agreement_id = $1 and kind = 'execution_record'", [r.agreement.id]);
    expect(rec.rowCount).toBe(1);
    // An old-shape row: turn another agreement's contract back into a /1 row (triggers off, as a stored row from before 114 would be).
    const r1 = await readyToExecute(w);
    const c = await contractOf(r1.agreement.id);
    const typed = JSON.parse(c.document_json);
    delete typed.paper;
    typed.schema = "rooftec.contract/1";
    const old = JSON.stringify(Object.fromEntries(Object.entries(typed).sort()));
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local session_replication_role = replica");
      await client.query(
        "update agreement_document set schema = 'rooftec.contract/1', wording_record = null, document_json = $2, document_json_sha256 = $3 where agreement_id = $1 and kind = 'contract'",
        [r1.agreement.id, old, sha(old)],
      );
      await client.query("commit");
    } finally {
      client.release();
    }
    const done1 = await execute(w, r1.agreement, r1.owner);
    expect(done1.status, JSON.stringify(done1.body)).toBe(200);
  });
});
