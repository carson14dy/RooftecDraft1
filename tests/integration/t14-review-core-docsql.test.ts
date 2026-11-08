import { randomBytes } from "node:crypto";

import {
  buildCreditMemo,
  buildInvoice,
  buildReceipt,
  canonicalJson,
  entered,
  paymentDocumentToCanonical,
  type CreditMemoDocument,
  type InvoiceDocument,
  type ReceiptDocument,
  type S49Block,
} from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 review (F2, F7): the database backstops agree with the credit rule. The credits of a schedule are the credit
// memos whose corrected invoice is on it; a later invoice nets them, a receipt shows remaining net of them and an
// overpaid line when more was paid than the contract holds, and a money delivery is already_paid once paid plus
// credited covers the installment. All SQL runs through the request role. Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const DAY = "2026-11-07";
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const REASON = "NUM-1 format not set";
const CREDIT = 50000n;

type Kind = "deposit" | "progress" | "final";
interface Setup {
  e: ExecutedAgreement;
  amt: { deposit: bigint; progress: bigint; final: bigint };
  scheduleId: string;
}

describe.skipIf(!hasDatabase)("T14 review: credits in the SQL backstops", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14rcd");
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const fresh = async (): Promise<Setup> => {
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    const scheduleId = await asOwner((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: amt }));
    return { e, amt, scheduleId };
  };
  const T = (s: Setup) => s.e.totalCents;

  async function settle(s: Setup, k: Kind, amount: bigint): Promise<string> {
    return asOwner(async (c) => {
      const eventId = key("ev").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
      const payload = canonicalJson({
        kind: "settled", amount, installment: k, relatesTo: null, payerType: "homeowner", payerContactId: null, occurredOn: DAY, tender: "check", reference: null,
      });
      const inb = await c.query<{ id: string }>(
        `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
         values (app_company_id(), $1, $2, 'manual', $3, $4, encode(sha256(convert_to($4::text, 'UTF8')), 'hex'), 'manual', app_user_id(), 0) returning id`,
        [s.e.projectId, s.e.agreementId, eventId, payload],
      );
      const r = await c.query<{ id: string }>(
        `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, payer_type,
                                    occurred_on, tender, capability_mode, recorded_by, recorded_xact)
         values (app_company_id(), $1, $2, $3, $4, 'settled', $5::bigint, $6::installment_kind, 'homeowner', $7::date, 'check', 'manual', app_user_id(), 0) returning id`,
        [s.e.projectId, s.e.agreementId, s.scheduleId, inb.rows[0]!.id, amount.toString(), k, DAY],
      );
      return r.rows[0]!.id;
    });
  }

  interface Put {
    kind: "invoice" | "receipt" | "credit_memo";
    installment: Kind;
    doc: InvoiceDocument | ReceiptDocument | CreditMemoDocument;
    paid?: bigint;
    due?: bigint;
    amount?: bigint;
    eventId?: string;
    correctsId?: string;
    rewrite?: (json: string) => string;
  }
  const SCHEMA = { invoice: "rooftec.invoice/1", receipt: "rooftec.receipt/1", credit_memo: "rooftec.credit-memo/1" } as const;
  async function put(c: pg.PoolClient, s: Setup, p: Put): Promise<string> {
    const json = (p.rewrite ?? ((j: string) => j))(paymentDocumentToCanonical(p.doc));
    const idem = key("doc");
    const r = await c.query<{ id: string }>(
      `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, corrects_document_id, schema,
                                     contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason,
                                     document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
       values (app_company_id(), $1, $2, $3, $4::payment_document_kind, $5::installment_kind, $6::uuid, $7::uuid, $8,
               $9::bigint, $10::bigint, $11::bigint, $12::bigint, null, $13,
               $14::text, encode(sha256(convert_to($14::text, 'UTF8')), 'hex'), $15::bytea, octet_length($15::bytea),
               encode(sha256($15::bytea), 'hex'), $16, encode(sha256(convert_to($16::text, 'UTF8')), 'hex'), app_user_id(), 0)
       returning id`,
      [
        s.e.projectId, s.e.agreementId, s.scheduleId, p.kind, p.installment, p.eventId ?? null, p.correctsId ?? null, SCHEMA[p.kind],
        T(s).toString(), p.paid?.toString() ?? null, p.due?.toString() ?? null, p.amount?.toString() ?? null, REASON, json, PDF, idem,
      ],
    );
    return r.rows[0]!.id;
  }

  const DUE_UPON: Record<Kind, string> = { deposit: "at signing", progress: "at material delivery", final: "at completion" };
  const invoice = (c: pg.PoolClient, s: Setup, k: Kind, o: { paid: bigint; due: bigint; credits?: bigint; rewrite?: (j: string) => string }) =>
    put(c, s, {
      kind: "invoice", installment: k, paid: o.paid, due: o.due, rewrite: o.rewrite,
      doc: buildInvoice({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: DAY, installment: k,
        dueUpon: ent(DUE_UPON[k]), contract: T(s), paidToDate: o.paid, dueNow: o.due, lienWaiver: "none", ...(o.credits === undefined ? {} : { credits: o.credits }),
      }),
    });
  const receipt = (c: pg.PoolClient, s: Setup, eventId: string, k: Kind, amount: bigint, paid: bigint, remaining: bigint, extra: { credits?: bigint; overpaid?: bigint } = {}) =>
    put(c, s, {
      kind: "receipt", installment: k, paid, amount, eventId,
      doc: buildReceipt({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"),
        payment: { amount, receivedOn: DAY, tender: ent("check"), installment: k }, paidToDate: paid, remaining, ...extra,
      }),
    });
  const memo = (c: pg.PoolClient, s: Setup, invoiceId: string, k: Kind, amount: bigint) =>
    put(c, s, {
      kind: "credit_memo", installment: k, amount, correctsId: invoiceId,
      doc: buildCreditMemo({ s49: S49, customer: ent("Synthetic Customer"), issuedDay: DAY, invoiceRef: { issuedOn: DAY, installment: k }, amount, reason: ent("Corrected quantity") }),
    });

  /** Deposit invoice, a credit memo of CREDIT on it, and a settled payment of deposit - CREDIT. */
  async function credited(): Promise<Setup & { inv: string; payEvent: string }> {
    const s = await fresh();
    const inv = await asOwner((c) => invoice(c, s, "deposit", { paid: 0n, due: s.amt.deposit }));
    await asOwner((c) => memo(c, s, inv, "deposit", CREDIT));
    const payEvent = await settle(s, "deposit", s.amt.deposit - CREDIT);
    return { ...s, inv, payEvent };
  }

  it("1. an invoice after a credit nets it: due = cumulative - credits - collected, amounts.credits present and exact", async () => {
    const s = await credited();
    const paid = s.amt.deposit - CREDIT;
    const D2 = s.amt.deposit + s.amt.progress;
    const good = D2 - CREDIT - paid;
    await asOwner(async (c) => {
      // ignores the credit: refused
      const ignored = D2 - paid;
      expect(await attemptWithMessage(c, () => invoice(c, s, "progress", { paid, due: ignored, credits: CREDIT }))).toMatch(/^42501: the stored amount due/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "progress", { paid, due: ignored }))).toMatch(/^42501: the stored amount due/);
      // right amount, credits omitted or forged: refused
      expect(await attemptWithMessage(c, () => invoice(c, s, "progress", { paid, due: good }))).toMatch(/^42501: .*credits/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "progress", { paid, due: good, credits: CREDIT + 1n }))).toMatch(/^42501: .*credits/);
      // right amount and credits: accepted
      expect(await attemptWithMessage(c, () => invoice(c, s, "progress", { paid, due: good, credits: CREDIT }))).toBe("no error");
    });
  });

  it("2. with no credit on the schedule, amounts.credits must be absent", async () => {
    const s = await fresh();
    await asOwner(async (c) => {
      const forged = (j: string) => JSON.stringify({ ...JSON.parse(j), amounts: { ...JSON.parse(j).amounts, credits: { $n: "100" } } });
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", { paid: 0n, due: s.amt.deposit, rewrite: forged }))).toMatch(/^42501: .*credits/);
      expect(await attemptWithMessage(c, () => invoice(c, s, "deposit", { paid: 0n, due: s.amt.deposit }))).toBe("no error");
    });
  });

  it("3. a receipt after a credit shows remaining = contract - credits - paid, with the credits line", async () => {
    const s = await credited();
    const paid = s.amt.deposit - CREDIT;
    const remaining = T(s) - CREDIT - paid;
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => receipt(c, s, s.payEvent, "deposit", paid, paid, T(s) - paid, { credits: CREDIT }))).toMatch(/^42501: .*amounts/);
      expect(await attemptWithMessage(c, () => receipt(c, s, s.payEvent, "deposit", paid, paid, remaining))).toMatch(/^42501: .*credits/);
      expect(await attemptWithMessage(c, () => receipt(c, s, s.payEvent, "deposit", paid, paid, remaining, { credits: CREDIT - 1n }))).toMatch(/^42501: .*credits/);
      expect(await attemptWithMessage(c, () => receipt(c, s, s.payEvent, "deposit", paid, paid, remaining, { credits: CREDIT }))).toBe("no error");
    });
  });

  it("4. a receipt after an overpayment carries amounts.overpaid with the exact value; missing or forged is refused", async () => {
    const s = await fresh();
    await settle(s, "deposit", s.amt.deposit);
    const last = await settle(s, "final", T(s));
    const paid = s.amt.deposit + T(s);
    const over = paid - T(s);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => receipt(c, s, last, "final", T(s), paid, 0n))).toMatch(/^42501: .*overpaid/);
      expect(await attemptWithMessage(c, () => receipt(c, s, last, "final", T(s), paid, 0n, { overpaid: over + 1n }))).toMatch(/^42501: .*overpaid/);
      expect(await attemptWithMessage(c, () => receipt(c, s, last, "final", T(s), paid, 0n, { overpaid: over }))).toBe("no error");
    });
  });

  it("5. a receipt with nothing overpaid refuses an overpaid line", async () => {
    const s = await fresh();
    const ev = await settle(s, "deposit", s.amt.deposit);
    await asOwner(async (c) => {
      const forged = (j: string) => JSON.stringify({ ...JSON.parse(j), amounts: { ...JSON.parse(j).amounts, overpaid: { $n: "1" } } });
      expect(await attemptWithMessage(c, () => put(c, s, {
        kind: "receipt", installment: "deposit", paid: s.amt.deposit, amount: s.amt.deposit, eventId: ev, rewrite: forged,
        doc: buildReceipt({
          s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"),
          payment: { amount: s.amt.deposit, receivedOn: DAY, tender: ent("check"), installment: "deposit" }, paidToDate: s.amt.deposit, remaining: T(s) - s.amt.deposit,
        }),
      }))).toMatch(/^42501: .*overpaid/);
    });
  });

  it("6. delivery_recheck: a reminder for a credited invoice is already_paid once paid + credit covers the installment", async () => {
    const s = await fresh();
    const inv = await asOwner((c) => invoice(c, s, "deposit", { paid: 0n, due: s.amt.deposit }));
    const queue = () =>
      asOwner(async (c) => {
        const idem = `t14-rcd-${randomBytes(8).toString("hex")}`;
        const r = await c.query<{ id: string }>(
          `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
             recipient_snapshot, files, payment_document_id, status, idempotency_key, request_sha256)
           values (app_company_id(), $1, $2, $3, 'payment_reminder', 'in_person', 'manual', $4, null, '-',
                   delivery_bound_files(app_company_id(), 'payment_reminder', $2, $3, $5::uuid), $5::uuid, 'draft', $6, $7) returning id`,
          [s.e.projectId, s.e.versionId, s.e.agreementId, s.e.ownerProjectContactId, inv, idem, sha256(idem)],
        );
        await c.query("update delivery set status = 'queued' where id = $1", [r.rows[0]!.id]);
        return r.rows[0]!.id;
      });
    const recheck = async (id: string) =>
      (await asOwner((c) => c.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where d.id = $1", [id]))).rows[0]!.r;
    const d1 = await queue();
    expect(await recheck(d1)).toBeNull();
    await asOwner((c) => memo(c, s, inv, "deposit", CREDIT));
    expect(await recheck(d1)).toBeNull(); // credit alone does not cover it
    await settle(s, "deposit", s.amt.deposit - CREDIT - 1n);
    expect(await recheck(d1)).toBeNull(); // one cent short
    await settle(s, "deposit", 1n);
    expect(await recheck(d1)).toBe("already_paid");
  });

  it("7. the two credit functions are not callable by public", async () => {
    const r = await w.pool.query(
      `select has_function_privilege('public', 'schedule_credit_cents(uuid, uuid)', 'execute') as a,
              has_function_privilege('public', 'installment_credit_cents(uuid, uuid, installment_kind)', 'execute') as b,
              has_function_privilege('rooftec_app', 'schedule_credit_cents(uuid, uuid)', 'execute') as c,
              has_function_privilege('rooftec_app', 'installment_credit_cents(uuid, uuid, installment_kind)', 'execute') as d`,
    );
    expect(r.rows[0]).toEqual({ a: false, b: false, c: true, d: true });
  });
  it("8. the schedule's credits never pass the installments through the corrected invoice (no double credit on a running balance)", async () => {
    const s = await fresh();
    const dep = await asOwner((c) => invoice(c, s, "deposit", { paid: 0n, due: s.amt.deposit }));
    const prog = await asOwner((c) => invoice(c, s, "progress", { paid: 0n, due: s.amt.deposit + s.amt.progress }));
    await asOwner((c) => memo(c, s, dep, "deposit", s.amt.deposit));
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => memo(c, s, prog, "progress", s.amt.deposit + s.amt.progress))).toMatch(/^RT409: exceeds_due: /);
      expect(await attemptWithMessage(c, () => memo(c, s, prog, "progress", s.amt.progress + 1n))).toMatch(/^RT409: exceeds_due: /);
    });
    await asOwner((c) => memo(c, s, prog, "progress", s.amt.progress));
  });
});
