import { buildInvoice, entered, paymentDocumentToCanonical, type S49Block } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// A34b T2 (migration 171): payment_document.wording_record and printed_text. Both null or both set; one-item record of 113's shape;
// the printed text meets the same internal-figure backstop as the stored JSON; neither changes after insert; the audit row leaves
// printed_text out. Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const REC = JSON.stringify([{ kind: "invoice", docId: "payment.invoice", language: "en", version: 1, fingerprint: "a".repeat(64) }]);

describe.skipIf(!hasDatabase)("A34b T2: payment_document wording columns", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("a34bcols");
  });
  afterAll(async () => w?.close());

  async function insert(record: string | null, text: string | null, deposit = true): Promise<string> {
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    return asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      const sid = await rawSchedule(c, { agreementId: e.agreementId, amounts: amt });
      const json = paymentDocumentToCanonical(
        buildInvoice({
          s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: "2026-11-07", installment: "deposit",
          dueUpon: ent("at signing"), contract: e.totalCents, paidToDate: 0n, dueNow: amt.deposit, lienWaiver: "none",
        }),
      );
      const idem = key("doc");
      const r = await c.query<{ id: string }>(
        `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, schema, contract_cents, paid_to_date_cents, due_now_cents,
                                       number_unknown_reason, document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256,
                                       wording_record, printed_text, created_by, created_xact)
         values (app_company_id(), $1, $2, $3, 'invoice', 'deposit', 'rooftec.invoice/1', $4::bigint, 0, $5::bigint, 'NUM-1 format not set',
                 $6, encode(sha256(convert_to($6::text, 'UTF8')), 'hex'), $7::bytea, octet_length($7::bytea), encode(sha256($7::bytea), 'hex'), $8,
                 encode(sha256(convert_to($8::text, 'UTF8')), 'hex'), $9::jsonb, $10::text, app_user_id(), 0) returning id`,
        [e.projectId, e.agreementId, sid, e.totalCents.toString(), amt.deposit.toString(), json, PDF, idem, record, text],
      );
      void deposit;
      return r.rows[0]!.id;
    });
  }
  const tryInsert = async (record: string | null, text: string | null) => {
    try {
      await insert(record, text);
      return "ok";
    } catch (err) {
      return (err as Error).message;
    }
  };

  it("stores a record and its printed text; the audit row leaves the text out; neither can change", async () => {
    const id = await insert(REC, "Invoice\nAmount due: $1.00");
    const row = (await w.pool.query("select wording_record, printed_text from payment_document where id = $1", [id])).rows[0];
    expect(row.wording_record).toEqual(JSON.parse(REC));
    expect(row.printed_text).toBe("Invoice\nAmount due: $1.00");
    const audit = await w.pool.query("select after from audit_event where table_name = 'payment_document' and action = 'insert' and record_id = $1", [id]);
    const keys = Object.keys(audit.rows[0].after);
    expect(keys).not.toContain("printed_text");
    expect(keys).not.toContain("pdf");
    expect(keys).not.toContain("document_json");
    expect(keys).toContain("wording_record");
    // The owner's login passes every grant, so the append-only trigger is what refuses.
    for (const sql of ["update payment_document set printed_text = 'x'", "update payment_document set wording_record = null", "update payment_document set printed_text = null"]) {
      await expect(w.pool.query(sql), sql).rejects.toThrow(/payment_document is append-only/);
    }
  });

  it("a row with neither column is still stored (old rows and direct seeds stay null)", async () => {
    const id = await insert(null, null);
    const row = (await w.pool.query("select wording_record, printed_text from payment_document where id = $1", [id])).rows[0];
    expect(row).toEqual({ wording_record: null, printed_text: null });
  });

  it("both or neither; a one-item record of the 113 shape", async () => {
    expect(await tryInsert(REC, null)).toMatch(/wording_both_or_neither/);
    expect(await tryInsert(null, "text")).toMatch(/wording_both_or_neither/);
    const bad = (o: Record<string, unknown>) => JSON.stringify([{ ...JSON.parse(REC)[0], ...o }]);
    expect(await tryInsert("[]", "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(JSON.stringify([JSON.parse(REC)[0], JSON.parse(REC)[0]]), "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert('{"a":1}', "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(bad({ language: "fr" }), "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(bad({ fingerprint: "" }), "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(bad({ version: "1" }), "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(bad({ kind: 3 }), "t")).toMatch(/wording_record_shape/);
    expect(await tryInsert(bad({ docId: null }), "t")).toMatch(/wording_record_shape/);
  });

  it("the printed text carries no simulated marker or constant ID (the quoted-key rule is document_json's only)", async () => {
    for (const t of ["the word Simulated here", "see MNY-4 rate", "LAB-12"]) {
      expect(await tryInsert(REC, t), t).toMatch(/printed_text_internal/);
    }
    expect(await tryInsert(REC, 'text "margin": 1')).toBe("ok");
  });
});
