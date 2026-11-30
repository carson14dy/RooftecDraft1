import { buildCreditMemo, buildInvoice, buildReceipt, canonicalJson, entered, paymentDocumentToCanonical, type S49Block } from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 review F25 and F26: the payment_document guard clauses (018) for an executed agreement, the current schedule,
// a receipt's day and a credit memo's invoice day, and the payment_schedule guard's project/version clause (016).
// Each refusal is checked against the message only that clause raises, with a positive control and an unchanged count.
// Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const DAY = "2026-11-07";
const OTHER_DAY = "2026-11-06";
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const REASON = "NUM-1 format not set";
const SCHEMA = { invoice: "rooftec.invoice/1", receipt: "rooftec.receipt/1", credit_memo: "rooftec.credit-memo/1" } as const;

interface Setup {
  e: ExecutedAgreement;
  amt: { deposit: bigint; progress: bigint; final: bigint };
  scheduleId: string;
}

describe.skipIf(!hasDatabase)("T14 review F25/F26: document and schedule guard clauses", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14revf25");
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const fresh = async (): Promise<Setup> => {
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    const scheduleId = await asOwner((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: amt }));
    return { e, amt, scheduleId };
  };
  const docCount = async (s: Setup) => Number((await w.pool.query("select count(*)::int as n from payment_document where agreement_id = $1", [s.e.agreementId])).rows[0].n);
  const schedCount = async (agreementId: string) =>
    Number((await w.pool.query("select count(*)::int as n from payment_schedule where agreement_id = $1", [agreementId])).rows[0].n);

  async function putDoc(
    c: pg.PoolClient,
    s: Setup,
    p: {
      kind: "invoice" | "receipt" | "credit_memo";
      installment: "deposit" | "progress" | "final";
      json: string;
      scheduleId?: string;
      paid?: bigint | null;
      due?: bigint | null;
      amount?: bigint | null;
      eventId?: string | null;
      correctsId?: string | null;
    },
  ): Promise<string> {
    const idem = key("doc");
    const big = (v: bigint | null | undefined) => (v === undefined || v === null ? null : v.toString());
    const r = await c.query<{ id: string }>(
      `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema,
                                     contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason,
                                     document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
       values (app_company_id(), $1, $2, $3, $4::payment_document_kind, $5::installment_kind, $6::uuid, $7::uuid, $8,
               $9::bigint, $10::bigint, $11::bigint, $12::bigint, null, $13::text,
               $14::text, encode(sha256(convert_to($14::text, 'UTF8')), 'hex'), $15::bytea, octet_length($15::bytea),
               encode(sha256($15::bytea), 'hex'), $16, encode(sha256(convert_to($16::text, 'UTF8')), 'hex'), app_user_id(), 0)
       returning id`,
      [
        s.e.projectId, s.e.agreementId, p.scheduleId ?? s.scheduleId, p.kind, p.installment, p.eventId ?? null, p.correctsId ?? null, SCHEMA[p.kind],
        s.e.totalCents.toString(), big(p.paid), big(p.due), big(p.amount), REASON, p.json, PDF, idem,
      ],
    );
    return r.rows[0]!.id;
  }

  const invoiceJson = (s: Setup) =>
    paymentDocumentToCanonical(
      buildInvoice({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: DAY, installment: "deposit",
        dueUpon: ent("at signing"), contract: s.e.totalCents, paidToDate: 0n, dueNow: s.amt.deposit, lienWaiver: "none",
      }),
    );
  const invoice = (c: pg.PoolClient, s: Setup, scheduleId?: string) =>
    putDoc(c, s, { kind: "invoice", installment: "deposit", json: invoiceJson(s), paid: 0n, due: s.amt.deposit, scheduleId });

  async function settledPayment(s: Setup): Promise<string> {
    const D = s.amt.deposit;
    // no digits: a random hex key can hold 12 in a row, which the card-like guard refuses
    const eventId = key("ev").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
    const payload = canonicalJson({
      kind: "settled", amount: D, installment: "deposit", relatesTo: null, payerType: "homeowner", payerContactId: null,
      occurredOn: DAY, tender: "check", reference: null,
    });
    return asOwner(async (c) => {
      const inb = await c.query<{ id: string }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
         values (app_company_id(), $1, $2, 'manual'::inbound_source, $3, $4, encode(sha256(convert_to($4::text, 'UTF8')), 'hex'), 'manual'::capability_mode, app_user_id(), 0) returning id`,
        [s.e.projectId, s.e.agreementId, eventId, payload],
      );
      const pay = await c.query<{ id: string }>(
        `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type, occurred_on,
                                    tender, capability_mode, recorded_by, recorded_xact)
         values (app_company_id(), $1, $2, $3, $4, 'settled'::payment_event_kind, $5::bigint, 'deposit'::installment_kind, 'homeowner', $6::date,
                 'check', 'manual'::capability_mode, app_user_id(), 0) returning id`,
        [s.e.projectId, s.e.agreementId, s.scheduleId, inb.rows[0]!.id, D.toString(), DAY],
      );
      return pay.rows[0]!.id;
    });
  }
  const receiptJson = (s: Setup, receivedOn: string) =>
    paymentDocumentToCanonical(
      buildReceipt({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"),
        payment: { amount: s.amt.deposit, receivedOn, tender: ent("check"), installment: "deposit" },
        paidToDate: s.amt.deposit, remaining: s.e.totalCents - s.amt.deposit,
      }),
    );
  const receipt = (c: pg.PoolClient, s: Setup, eventId: string, receivedOn: string) =>
    putDoc(c, s, { kind: "receipt", installment: "deposit", json: receiptJson(s, receivedOn), paid: s.amt.deposit, amount: s.amt.deposit, eventId });
  const memoJson = (s: Setup, invoiceIssuedOn: string) =>
    paymentDocumentToCanonical(
      buildCreditMemo({
        s49: S49, customer: ent("Synthetic Customer"), issuedDay: DAY, invoiceRef: { issuedOn: invoiceIssuedOn, installment: "deposit" },
        amount: 1n, reason: ent("Corrected quantity"),
      }),
    );
  const memo = (c: pg.PoolClient, s: Setup, invoiceId: string, invoiceIssuedOn: string) =>
    putDoc(c, s, { kind: "credit_memo", installment: "deposit", json: memoJson(s, invoiceIssuedOn), amount: 1n, correctsId: invoiceId });

  it("1. an invoice on a cancelled agreement is refused not_executed (018, invoice-only clause)", async () => {
    const s = await fresh();
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => invoice(c, s)), "control: the same invoice on the executed agreement").toBe("no error");
    });
    const before = await docCount(s);
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${s.e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
      receivedAt: new Date(Date.now() - 1800_000).toISOString(),
      method: "mail",
      note: "Synthetic: signed notice copy arrived by mail",
      revision: s.e.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.agreement.state).toBe("cancelled");
    await asOwner(async (cl) => {
      const out = await attemptWithMessage(cl, () => invoice(cl, s));
      // only the invoice clause says "an invoice is written on an executed agreement"
      expect(out).toMatch(/^RT409: not_executed: an invoice is written on an executed agreement/);
    });
    expect(await docCount(s)).toBe(before);
  });

  it("2. an invoice on a superseded schedule is refused: a document is for the current schedule (23514)", async () => {
    const s = await fresh();
    const second = await asOwner((c) => rawSchedule(c, { agreementId: s.e.agreementId, amounts: s.amt, scheduleNumber: 2, supersedesId: s.scheduleId }));
    expect(await docCount(s)).toBe(0);
    await asOwner(async (c) => {
      const out = await attemptWithMessage(c, () => invoice(c, s, s.scheduleId));
      expect(out).toBe("23514: a payment document is for the agreement's current schedule");
    });
    expect(await docCount(s)).toBe(0);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => invoice(c, s, second)), "control: the same invoice on the current schedule").toBe("no error");
    });
  });

  it("3. a receipt whose receivedOn differs from the payment's occurred_on is refused 42501", async () => {
    const s = await fresh();
    const ev = await settledPayment(s);
    expect(await docCount(s)).toBe(0);
    await asOwner(async (c) => {
      const out = await attemptWithMessage(c, () => receipt(c, s, ev, OTHER_DAY));
      expect(out).toBe("42501: the stored document's installment and day are the ones the ledger holds");
    });
    expect(await docCount(s)).toBe(0);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => receipt(c, s, ev, DAY)), "control: receivedOn equals occurred_on").toBe("no error");
    });
  });

  it("4. a credit memo whose corrects.issuedOn differs from the invoice's issuedOn is refused 42501", async () => {
    const s = await fresh();
    const inv = await asOwner((c) => invoice(c, s));
    const before = await docCount(s);
    expect(before).toBe(1);
    await asOwner(async (c) => {
      const out = await attemptWithMessage(c, () => memo(c, s, inv, OTHER_DAY));
      expect(out).toBe("42501: the stored document's amount and the invoice it corrects are the ones the database computes");
    });
    expect(await docCount(s)).toBe(before);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => memo(c, s, inv, DAY)), "control: corrects.issuedOn equals the invoice's").toBe("no error");
    });
  });

  it("5. a schedule is for its agreement's project and accepted version (016, F26)", async () => {
    const a = await executedAgreement(w);
    const other = await executedAgreement(w);
    expect(other.projectId).not.toBe(a.projectId);
    expect(other.versionId).not.toBe(a.versionId);
    const amounts = splitThree(a.totalCents);
    // Since T15 (027) the schedule binds to the agreement's contract version (the accepted root until a change is accepted).
    const MSG = "23514: a schedule is for its agreement's project and contract version";
    const before = await schedCount(a.agreementId);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => rawSchedule(c, { agreementId: a.agreementId, amounts, projectId: other.projectId })), "other project").toBe(MSG);
      expect(await attemptWithMessage(c, () => rawSchedule(c, { agreementId: a.agreementId, amounts, versionId: other.versionId })), "other version").toBe(MSG);
    });
    expect(await schedCount(a.agreementId)).toBe(before);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => rawSchedule(c, { agreementId: a.agreementId, amounts })), "control: its own project and version").toBe("no error");
    });
  });
});
