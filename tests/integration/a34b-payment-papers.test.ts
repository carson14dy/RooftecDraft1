import { createHash } from "node:crypto";

import { buildInvoice, entered, paymentDocumentToCanonical } from "@rooftec/domain";
import { DOCUMENT_WORDING_MANIFEST, fingerprintMatches } from "@rooftec/domain/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { localDay, seedContact } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, pay, postSchedule, settled } from "./payment-api-helpers";
import { asMember, rawSchedule, splitThree } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { flat, pdfText } from "../pdf-text";

// A34b T3: the invoice, receipt and credit memo print from the templates in the sale's language, and each stored paper records the
// wording that printed and its exact text. Every value is synthetic.

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

describe.skipIf(!hasDatabase)("A34b: payment papers from the templates", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("a34bpapers");
  }, 180_000);
  afterAll(async () => w?.close());

  async function job(language: "en" | "es") {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" })).status).toBe(201);
    if (language === "es") await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
    return e;
  }
  const row = async (id: string) =>
    (await w.pool.query<{ wording_record: { kind: string; docId: string; language: string; version: number; fingerprint: string }[] | null; printed_text: string | null; kind: string; sha256: string }>(
      "select wording_record, printed_text, kind, sha256 from payment_document where id = $1", [id])).rows[0]!;
  const textOf = async (url: string) => {
    const r = await w.fetchBytes(w.ownerA, url);
    expect(r.status).toBe(200);
    return flat(pdfText(new Uint8Array(r.bytes)));
  };

  async function checkStored(id: string, kind: string, language: "en" | "es") {
    const r = await row(id);
    expect(r.kind).toBe(kind);
    expect(r.wording_record).toHaveLength(1);
    const rec = r.wording_record![0]!;
    const manifest = DOCUMENT_WORDING_MANIFEST.find((m) => m.kind === kind && m.language === language)!;
    expect(rec).toMatchObject({ kind, language, version: manifest.version, fingerprint: manifest.fingerprint });
    const printed = r.printed_text!;
    const fp = printed.match(/[0-9a-f]{64}/)![0];
    expect(fingerprintMatches(printed, fp, sha)).toBe(true);
    expect(printed).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
    expect(printed).not.toMatch(/simulated/i);
    return printed;
  }

  for (const language of ["en", "es"] as const) {
    it(`${language}: invoice, receipt and credit memo are stored with wording record and printed text, no phone, email, payer, clock or change order`, async () => {
      const e = await job(language);
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(201);
      const invText = await checkStored(inv.body.document.id, "invoice", language);
      expect(invText).toContain("$3,000.00");
      expect(invText).not.toMatch(/pay link/i);
      const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await localDay(w)));
      expect(p.status, JSON.stringify(p.body)).toBe(201);
      const recText = await checkStored(p.body.receipt.id, "receipt", language);
      expect(recText).toContain("$3,000.00");
      const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "100.00", reason: "Goodwill adjustment" });
      expect(memo.status, JSON.stringify(memo.body)).toBe(201);
      const memoText = await checkStored(memo.body.document.id, "credit_memo", language);
      expect(memoText).toContain("Goodwill adjustment");
      expect(memoText).toContain("$100.00");
      // The PDF prints the same paper with the page number in its footer.
      expect(await textOf(p.body.receipt.pdfUrl)).toContain(language === "es" ? "página 1 de 1" : "page 1 of 1");
    });
  }

  it("replay after the sale's language changed returns the stored bytes and language", async () => {
    const e = await job("en");
    const k = key("inv");
    const first = await invoice(w, e.agreementId, "deposit", w.ownerA, k);
    expect(first.status).toBe(201);
    const before = await row(first.body.document.id);
    await w.pool.query("update project set sales_language = 'es' where id = $1", [e.projectId]);
    const again = await invoice(w, e.agreementId, "deposit", w.ownerA, k);
    expect([again.status, again.body.replayed]).toEqual([200, true]);
    expect(again.body.document.sha256).toBe(first.body.document.sha256);
    expect((await row(first.body.document.id)).printed_text).toBe(before.printed_text);
    expect(before.wording_record![0]!.language).toBe("en");
  });

  it("an old row with no wording record stays readable and serves its stored bytes", async () => {
    const e = await executedAt(w, "10000.00");
    const amt = splitThree(e.totalCents);
    const ent = (v: string) => entered(v, "synthetic test", "");
    const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
    // A row stored before migration 171 has both columns null (direct seeds and restores look the same).
    const id = await asMember(w, w.ownerA, async (c) => {
      const sid = await rawSchedule(c, { agreementId: e.agreementId, amounts: amt });
      const json = paymentDocumentToCanonical(
        buildInvoice({
          s49: { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null },
          customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: "2026-11-07", installment: "deposit",
          dueUpon: ent("at signing"), contract: e.totalCents, paidToDate: 0n, dueNow: amt.deposit, lienWaiver: "none",
        }),
      );
      const idem = key("old");
      const r = await c.query<{ id: string }>(
        `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, schema, contract_cents, paid_to_date_cents, due_now_cents,
                                       number_unknown_reason, document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
         values (app_company_id(), $1, $2, $3, 'invoice', 'deposit', 'rooftec.invoice/1', $4::bigint, 0, $5::bigint, 'NUM-1 format not set',
                 $6, encode(sha256(convert_to($6::text, 'UTF8')), 'hex'), $7::bytea, octet_length($7::bytea), encode(sha256($7::bytea), 'hex'), $8,
                 encode(sha256(convert_to($8::text, 'UTF8')), 'hex'), app_user_id(), 0) returning id`,
        [e.projectId, e.agreementId, sid, e.totalCents.toString(), amt.deposit.toString(), json, PDF, idem],
      );
      return r.rows[0]!.id;
    });
    expect(await row(id)).toMatchObject({ wording_record: null, printed_text: null });
    const served = await w.fetchBytes(w.ownerA, `/api/payment-documents/${id}/pdf`);
    expect(served.status).toBe(200);
    expect(Buffer.from(served.bytes).equals(PDF)).toBe(true);
  });

  // A text that trips only printed_text_internal (an internal-looking quoted key; document_json escapes its quotes) must not fail a payment.
  const TRIP = 'Acme "mode": x';
  for (const language of ["en", "es"] as const) {
    it(`${language}: a company, payer or customer name that reads as an internal key prints "not set" and the payment still records`, async () => {
      const e = await job(language);
      const was = (await w.pool.query<{ name: string }>("select name from company where id = $1", [w.companyA])).rows[0]!.name;
      const payer = await seedContact(w, w.companyA, e.projectId, TRIP, "payer");
      await w.pool.query("update company set name = $2 where id = $1", [w.companyA, TRIP]);
      // The signer's name is the contact's name when the agreement was prepared; set it as it would read had the contact carried the text then.
      // (The table is append-only; the owner's pool lifts its triggers for this one backdated seed.)
      await w.pool.query("alter table agreement_signer disable trigger user");
      try {
        await w.pool.query("update agreement_signer set display_name = $2 where agreement_id = $1", [e.agreementId, TRIP]);
        await w.pool.query("alter table agreement_signer enable trigger user");
        const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await localDay(w), { payerContactId: payer.projectContactId }));
        expect(p.status, JSON.stringify(p.body)).toBe(201);
        const printed = (await row(p.body.receipt.id)).printed_text!;
        const notSet = language === "es" ? "no definido" : "not set";
        expect(printed).not.toMatch(/"mode"/);
        expect(printed).toContain(notSet);
        expect(printed).toContain("$3,000.00");
        expect(await textOf(p.body.receipt.pdfUrl)).not.toContain('"mode"');
        const fp = printed.match(/[0-9a-f]{64}/)![0];
        expect(fingerprintMatches(printed, fp, sha)).toBe(true);
        expect((await w.pool.query("select 1 from payment_event where id = $1", [p.body.payment.id])).rowCount).toBe(1);
        // The same texts reach an invoice's printed text only as "not set" too.
        const inv = await invoice(w, e.agreementId, "progress");
        expect(inv.status, JSON.stringify(inv.body)).toBe(201);
        expect((await row(inv.body.document.id)).printed_text).not.toMatch(/"mode"/);
      } finally {
        await w.pool.query("alter table agreement_signer enable trigger user");
        await w.pool.query("update company set name = $2 where id = $1", [w.companyA, was]);
      }
    });
  }

  it("a tender or credit reason that reads as an internal key still records and prints \"not set\" in its place", async () => {
    const e = await job("en");
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status).toBe(201);
    const p = await pay(w, e.agreementId, settled("3000.00", "deposit", await localDay(w), { tender: 'Check "mode": x' }));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const receipt = (await row(p.body.receipt.id)).printed_text!;
    expect(receipt).not.toMatch(/"mode"/);
    expect(receipt).toMatch(/not set/);
    expect(fingerprintMatches(receipt, receipt.match(/[0-9a-f]{64}/)![0], sha)).toBe(true);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "100.00", reason: 'Fix "mode": x' });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const memoText = (await row(memo.body.document.id)).printed_text!;
    expect(memoText).not.toMatch(/"mode"/);
    expect(memoText).toMatch(/not set/);
    expect(fingerprintMatches(memoText, memoText.match(/[0-9a-f]{64}/)![0], sha)).toBe(true);
  });

  it("the Spanish money-paper link refusal is unchanged", async () => {
    const e = await job("es");
    const inv = await invoice(w, e.agreementId, "deposit");
    const r = await w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: key("dlv"), mode: "manual", purpose: "invoice", paymentDocumentId: inv.body.document.id,
      recipients: [{ projectContactId: e.owner.projectContactId, channel: "sms_carson_phone", contactPointId: e.owner.phonePointId }], linkExpiresOn: await localDay(w, 7),
    });
    expect([r.status, r.body.error]).toEqual([409, "spanish_papers_not_built"]);
  });
});
