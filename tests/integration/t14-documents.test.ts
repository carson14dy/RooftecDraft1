import { canonicalJson, creditMemoFromJson, invoiceFromJson, paymentDocumentToCanonical, receiptFromJson, formatDollars } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { COST_KEYS } from "../../server/draft-quote";
import { HttpError } from "../../server/authorize";
import { createCreditMemo, createInvoice, createReceipt, paymentDocumentPdf, paymentDocumentsView, receiptAfterApply } from "../../server/payment-documents";
import { seedContact, setS49, sha256 } from "./agreement-helpers";
import { hasDatabase, keysOf, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";
import { flat, pdfText } from "../pdf-text";

// T14 (P4, P18, C.2, R8): the payment documents library at function level, on the request role (rooftec_app under
// row-level security, inside withTenant). Every value is synthetic.

const evt = () => key("evt").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
const SENSITIVE = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/;

interface Setup {
  e: ExecutedAgreement;
  sid: string;
  amounts: { deposit: bigint; progress: bigint; final: bigint };
}
interface Pay {
  kind?: string;
  amount: bigint;
  installment?: string | null;
  tender?: string | null;
  reference?: string | null;
  payerContactId?: string | null;
  simulated?: boolean;
}

describe.skipIf(!hasDatabase)("T14: payment documents", () => {
  let w: World;
  const made: string[] = [];
  beforeAll(async () => {
    w = await paymentsWorld("t14docs");
  });
  afterAll(async () => w?.close());

  async function fresh(): Promise<Setup> {
    const e = await executedAgreement(w);
    const amounts = splitThree(e.totalCents);
    const sid = await asMember(w, w.ownerA, (c) => rawSchedule(c, { agreementId: e.agreementId, amounts }));
    return { e, sid, amounts };
  }

  /** An inbound row and its payment row (same id, the stage-3 convention) as the Owner/Admin; returns the payment id. */
  async function rawPayment(s: Setup, p: Pay): Promise<string> {
    return asMember(w, w.ownerA, async (c: pg.PoolClient) => {
      const kind = p.kind ?? "settled";
      const eventId = evt();
      const occurredOn = "2027-03-01";
      const payload = p.simulated
        ? canonicalJson({ kind, amount: p.amount, installment: p.installment ?? null, relatesTo: null, payerType: "homeowner", occurredOn, eventId })
        : canonicalJson({ kind, amount: p.amount, installment: p.installment ?? null, relatesTo: null, payerType: "homeowner", occurredOn, payerContactId: p.payerContactId ?? null, tender: p.tender ?? null, reference: p.reference ?? null });
      const source = p.simulated ? "simulated_provider" : "manual";
      const mode = p.simulated ? "simulated" : "manual";
      const { rows } = await c.query<{ id: string }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
         select a.company_id, $2::uuid, a.id, $3::inbound_source, $4, $5, $6, $7::capability_mode, app_user_id(), 0 from agreement a where a.id = $1 returning id`,
        [s.e.agreementId, s.e.projectId, source, eventId, payload, sha256(payload), mode],
      );
      const inboundId = rows[0]!.id;
      await c.query(
        `insert into payment_event (id, company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id, payer_type, payer_contact_id,
                                    occurred_on, tender, reference, capability_mode, recorded_by, recorded_xact)
         select $4::uuid, a.company_id, $2::uuid, a.id, $3::uuid, $4::uuid, $5::payment_event_kind, $6::bigint, $7::installment_kind, null, 'homeowner', $8::uuid,
                $9::date, $10, $11, $12::capability_mode, app_user_id(), 0 from agreement a where a.id = $1`,
        [s.e.agreementId, s.e.projectId, s.sid, inboundId, kind, p.amount.toString(), p.installment ?? null, p.payerContactId ?? null, occurredOn,
         p.simulated ? null : (p.tender ?? null), p.simulated ? null : (p.reference ?? null), mode],
      );
      return inboundId;
    });
  }

  const invoice = (s: Setup, installment: "deposit" | "progress" | "final", k = key("inv"), sha = sha256(k)) =>
    asMember(w, w.ownerA, (c) => createInvoice(c, s.e.agreementId, { installment, key: k, requestSha256: sha }));
  const attempt = async <T>(fn: () => Promise<T>): Promise<HttpError> => {
    try {
      await fn();
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      return err as HttpError;
    }
    throw new Error("expected a refusal");
  };
  const rowCount = async (s: Setup, kind?: string) =>
    Number((await w.pool.query("select count(*) from payment_document where agreement_id = $1 and ($2::text is null or kind::text = $2)", [s.e.agreementId, kind ?? null])).rows[0].count);
  const rowOf = async (id: string) => (await w.pool.query("select * from payment_document where id = $1", [id])).rows[0];

  it("1. an invoice for the deposit with nothing paid stores its JSON, PDF and hashes, with the number null and its reason", async () => {
    const s = await fresh();
    const r = await invoice(s, "deposit");
    expect(r.replayed).toBe(false);
    expect(r.document.dueNow).toBe(formatDollars(s.amounts.deposit));
    expect(r.document.paidToDate).toBe("0.00");
    expect(r.document.number).toBeNull();
    made.push(r.document.id);
    const row = await rowOf(r.document.id);
    expect(row.number).toBeNull();
    expect(row.number_unknown_reason).toBe("NUM-1 format unset");
    expect(row.sha256).toBe(sha256(row.pdf));
    expect(row.document_json_sha256).toBe(sha256(row.document_json));
    expect(paymentDocumentToCanonical(invoiceFromJson(row.document_json))).toBe(row.document_json);
    expect(row.document_json).not.toContain("NUM-1");
  });

  it("2. the same key and request replays; the same key with another request is key_reused", async () => {
    const s = await fresh();
    const k = key("inv");
    const first = await invoice(s, "deposit", k);
    const again = await invoice(s, "deposit", k);
    expect(again.replayed).toBe(true);
    expect(again.document.id).toBe(first.document.id);
    expect(await rowCount(s)).toBe(1);
    const err = await attempt(() => invoice(s, "deposit", k, sha256("other")));
    expect(err.code).toBe("key_reused");
    expect(err.status).toBe(409);
  });

  it("3. another key for the same installment warns (payment.second_invoice, gates 2) and names the first invoice", async () => {
    const s = await fresh();
    const first = await invoice(s, "deposit");
    const err = await attempt(() => invoice(s, "deposit"));
    expect(err.status).toBe(409);
    expect(err.code).toBe("acknowledge_required");
    expect((err.extra as { warnings: Array<{ key: string; values: Record<string, unknown> }> }).warnings.map((x: { key: string }) => x.key)).toEqual(["payment.second_invoice"]);
    expect((err.extra as { warnings: Array<{ key: string; values: Record<string, unknown> }> }).warnings[0]!.values.existingInvoiceId).toBe(first.document.id);
  });

  it("4. the progress invoice counts the settled deposit; a paid deposit has nothing due", async () => {
    const s = await fresh();
    await rawPayment(s, { amount: s.amounts.deposit, installment: "deposit" });
    const r = await invoice(s, "progress");
    expect(r.document.dueNow).toBe(formatDollars(s.amounts.progress));
    expect(r.document.paidToDate).toBe(formatDollars(s.amounts.deposit));
    made.push(r.document.id);
    const err = await attempt(() => invoice(s, "deposit"));
    expect(err.code).toBe("nothing_due");
  });

  it("5. without the contractor's legal name the invoice warns (payment_document.required_fields, gates 2) and names the field", async () => {
    const s = await fresh();
    await setS49(w, w.ownerA, { legalName: null });
    try {
      const err = await attempt(() => invoice(s, "deposit"));
      expect(err.status).toBe(409);
      expect(err.code).toBe("acknowledge_required");
      expect((err.extra as { warnings: Array<{ key: string; values: Record<string, unknown> }> }).warnings[0]).toMatchObject({ key: "payment_document.required_fields", values: { missing: ["legal name"] } });
    } finally {
      await setS49(w);
    }
  });

  it("6. a receipt for a settled manual payment: amounts, deliveries, reuse, round trip, no reference", async () => {
    const s = await fresh();
    const payId = await rawPayment(s, { amount: s.amounts.deposit, installment: "deposit", tender: "Check 1042", reference: "REF-77" });
    const r = await asMember(w, w.ownerA, (c) => createReceipt(c, payId));
    expect(r).not.toBeNull();
    const id = r!.document.id;
    made.push(id);
    const row = await rowOf(id);
    expect(row.kind).toBe("receipt");
    expect(row.amount_cents).toBe(s.amounts.deposit.toString());
    const collected = BigInt((await w.pool.query("select money_collected(company_id, id)::text as v from agreement where id = $1", [s.e.agreementId])).rows[0].v);
    expect(row.paid_to_date_cents).toBe(collected.toString());
    const doc = receiptFromJson(row.document_json);
    expect(doc.amounts.remaining).toBe(s.e.totalCents - collected);
    expect(doc.tender).toBe("Check 1042");
    expect(row.document_json).not.toContain("reference");
    const text = flat(pdfText(row.pdf));
    expect(text).toContain("Check 1042");
    expect(text).not.toContain("REF-77");
    const signers = Number((await w.pool.query("select count(*) from agreement_signer where agreement_id = $1", [s.e.agreementId])).rows[0].count);
    const dels = (await w.pool.query("select * from delivery where payment_document_id = $1", [id])).rows;
    expect(dels).toHaveLength(signers);
    expect(r!.deliveryIds).toHaveLength(signers);
    for (const d of dels) {
      expect(d.purpose).toBe("receipt");
      expect(d.channel).toBe("in_person");
      expect(d.status).toBe("draft");
      expect(d.files).toEqual([{ kind: "receipt", sha256: row.sha256 }]);
    }
    const again = await asMember(w, w.ownerA, (c) => createReceipt(c, payId));
    expect(again!.document.id).toBe(id);
    expect(again!.deliveryIds).toEqual(r!.deliveryIds);
    expect(await rowCount(s, "receipt")).toBe(1);
    expect((await w.pool.query("select count(*) from delivery where payment_document_id = $1", [id])).rows[0].count).toBe(String(signers));
  });

  it("7. a payer contact on the payment gets the only delivery", async () => {
    const s = await fresh();
    const payer = await seedContact(w, w.companyA, s.e.projectId, "Pat Payer", "payer");
    const payId = await rawPayment(s, { amount: s.amounts.deposit, installment: "deposit", payerContactId: payer.projectContactId });
    const r = await asMember(w, w.ownerA, (c) => createReceipt(c, payId));
    made.push(r!.document.id);
    const dels = (await w.pool.query("select project_contact_id from delivery where payment_document_id = $1", [r!.document.id])).rows;
    expect(dels).toEqual([{ project_contact_id: payer.projectContactId }]);
  });

  it("8. a pending row and a simulated settled row get no receipt", async () => {
    const s = await fresh();
    const pend = await rawPayment(s, { kind: "pending", amount: s.amounts.deposit, installment: "deposit" });
    const sim = await rawPayment(s, { amount: s.amounts.deposit, installment: "deposit", simulated: true });
    for (const id of [pend, sim]) {
      expect(await asMember(w, w.ownerA, (c) => createReceipt(c, id))).toBeNull();
    }
    await asMember(w, w.ownerA, async (c) => {
      await receiptAfterApply(c, { paymentEventId: pend, kind: "pending", mode: "manual" });
      await receiptAfterApply(c, { paymentEventId: sim, kind: "settled", mode: "simulated" });
    });
    expect(await rowCount(s)).toBe(0);
    expect((await w.pool.query("select count(*) from delivery where agreement_id = $1 and purpose = 'receipt'", [s.e.agreementId])).rows[0].count).toBe("0");
  });

  it("9. credit memos: within the due, over the rest, on a receipt, and a replayed key", async () => {
    const s = await fresh();
    const inv = await invoice(s, "deposit");
    made.push(inv.document.id);
    const due = s.amounts.deposit;
    const memo = (id: string, amount: bigint, reason = "Billing correction", k = key("memo"), sha = sha256(k)) =>
      asMember(w, w.ownerA, (c) => createCreditMemo(c, id, { amount, reason, key: k, requestSha256: sha }));
    const k = key("memo");
    const first = await memo(inv.document.id, due / 2n, "Billing correction", k);
    expect(first.replayed).toBe(false);
    made.push(first.document.id);
    expect(creditMemoFromJson((await rowOf(first.document.id)).document_json).amount).toBe(due / 2n);
    const replay = await memo(inv.document.id, due / 2n, "Billing correction", k);
    expect(replay.replayed).toBe(true);
    expect(replay.document.id).toBe(first.document.id);
    expect((await attempt(() => memo(inv.document.id, due / 2n, "Billing correction", k, sha256("different")))).code).toBe("key_reused");
    const over = await attempt(() => memo(inv.document.id, due - due / 2n + 1n));
    expect(over.code).toBe("exceeds_due");
    expect(over.status).toBe(409);
    expect((await attempt(() => memo(inv.document.id, due / 2n, "Simulated fix"))).status).toBe(400);
    const payId = await rawPayment(s, { amount: s.amounts.deposit, installment: "deposit" });
    const rec = await asMember(w, w.ownerA, (c) => createReceipt(c, payId));
    made.push(rec!.document.id);
    expect((await attempt(() => memo(rec!.document.id, 100n))).code).toBe("not_invoice");
    const view = await asMember(w, w.ownerA, (c) => paymentDocumentsView(c, s.e.agreementId));
    expect(view.find((d) => d.id === inv.document.id)!.credited).toBe(formatDollars(due / 2n));
  });

  it("10. no stored document carries a cost key, reference, mode or constant ID", async () => {
    expect(made.length).toBeGreaterThan(0);
    const { rows } = await w.pool.query("select id, document_json from payment_document where id = any($1)", [made]);
    expect(rows.length).toBe(made.length);
    for (const r of rows) {
      const keys = keysOf(JSON.parse(r.document_json));
      for (const bad of [...COST_KEYS, "reference", "capabilityMode", "mode"]) expect(keys.has(bad), `${r.id} ${bad}`).toBe(false);
      expect(r.document_json).not.toMatch(SENSITIVE);
      expect(r.document_json).not.toMatch(/simulated/i);
    }
  });

  it("11. the list shows the documents and the PDF bytes match the stored hash", async () => {
    const s = await fresh();
    const inv = await invoice(s, "deposit");
    const view = await asMember(w, w.ownerA, (c) => paymentDocumentsView(c, s.e.agreementId));
    expect(view.map((d) => d.id)).toEqual([inv.document.id]);
    expect(view[0]!.credited).toBe("0.00");
    expect(view[0]!.pdfUrl).toBe(`/api/payment-documents/${inv.document.id}/pdf`);
    const pdf = await asMember(w, w.ownerA, (c) => paymentDocumentPdf(c, inv.document.id));
    expect(sha256(pdf.bytes)).toBe((await rowOf(inv.document.id)).sha256);
    expect(pdf.sha256).toBe(view[0]!.sha256);
    expect(pdf.name).toBe(`invoice-${inv.document.id.slice(0, 8)}.pdf`);
    expect((await attempt(() => asMember(w, w.ownerA, (c) => paymentDocumentPdf(c, "00000000-0000-4000-8000-000000000000")))).status).toBe(404);
  });
});
