import { randomBytes } from "node:crypto";

import {
  buildInvoice,
  buildReceipt,
  canonicalJson,
  entered,
  paymentDocumentToCanonical,
  type S49Block,
} from "@rooftec/domain";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attemptWithMessage, seedContact, sha256 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { asMember, executedAgreement, paymentsWorld, rawSchedule, splitThree, type ExecutedAgreement } from "./payment-sql-helpers";
import { key } from "./quote-helpers";

// T14 (P4, invariant 2): money deliveries at the database layer. An invoice, a payment reminder or a receipt is handed
// over in person only, starts as a draft for Owner/Admin review, carries exactly its stored document, and an invoice or
// reminder is suppressed once its installment is paid (already_paid). All SQL runs as a request session (role
// rooftec_app, row-level security applies). Every value is synthetic.

const PDF = Buffer.from("%PDF-1.4\n% synthetic\n%%EOF\n", "latin1");
const DAY = "2026-11-07";
const ent = (v: string) => entered(v, "synthetic test", "");
const S49: S49Block = { legalName: ent("Synthetic Roofing LLC"), address: ent("200 Example St, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const REASON = "NUM-1 format not set";
type Kind = "deposit" | "progress" | "final";
type Money = "invoice" | "receipt" | "payment_reminder";

interface Setup {
  e: ExecutedAgreement;
  amt: { deposit: bigint; progress: bigint; final: bigint };
  scheduleId: string;
}

describe.skipIf(!hasDatabase)("T14: money deliveries", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentsWorld("t14dlv");
  });
  afterAll(async () => w?.close());

  const asOwner = <T>(fn: (c: pg.PoolClient) => Promise<T>) => asMember(w, w.ownerA, fn);
  const fresh = async (): Promise<Setup> => {
    const e = await executedAgreement(w);
    const amt = splitThree(e.totalCents);
    const scheduleId = await asOwner((c) => rawSchedule(c, { agreementId: e.agreementId, amounts: amt }));
    return { e, amt, scheduleId };
  };

  // ---------- ledger rows (local helpers) ----------
  async function record(c: pg.PoolClient, s: Setup, p: { kind?: "settled" | "reversal"; amount: bigint; installment?: Kind; relatesTo?: string }): Promise<string> {
    const kind = p.kind ?? "settled";
    const eventId = key("ev").replace(/[0-9]/g, (d) => "ghijklmnop"[Number(d)]!);
    const payload = canonicalJson({
      kind, amount: p.amount, installment: p.installment ?? null, relatesTo: p.relatesTo ?? null, payerType: "homeowner", payerContactId: null,
      occurredOn: DAY, tender: "check", reference: null,
    });
    const inb = await c.query<{ id: string }>(
      `insert into inbound_event (company_id, project_id, agreement_id, source, event_id, payload_canonical, payload_sha256, capability_mode, received_by, received_xact)
       values (app_company_id(), $1, $2, 'manual', $3, $4, encode(sha256(convert_to($4::text, 'UTF8')), 'hex'), 'manual', app_user_id(), 0) returning id`,
      [s.e.projectId, s.e.agreementId, eventId, payload],
    );
    const r = await c.query<{ id: string }>(
      `insert into payment_event (company_id, project_id, agreement_id, schedule_id, inbound_event_id, kind, amount_cents, installment_kind, relates_to_id, payer_type,
                                  occurred_on, tender, capability_mode, recorded_by, recorded_xact)
       values (app_company_id(), $1, $2, $3, $4, $5::payment_event_kind, $6::bigint, $7::installment_kind, $8::uuid, 'homeowner', $9::date, 'check', 'manual', app_user_id(), 0) returning id`,
      [s.e.projectId, s.e.agreementId, s.scheduleId, inb.rows[0]!.id, kind, p.amount.toString(), p.installment ?? null, p.relatesTo ?? null, DAY],
    );
    return r.rows[0]!.id;
  }
  const settle = (s: Setup, k: Kind, amount: bigint) => asOwner((c) => record(c, s, { amount, installment: k }));
  const reverse = (s: Setup, eventId: string, amount: bigint) => asOwner((c) => record(c, s, { kind: "reversal", amount, relatesTo: eventId }));

  // ---------- documents (local helpers) ----------
  const DUE_UPON: Record<Kind, string> = { deposit: "at signing", progress: "at material delivery", final: "at completion" };
  async function putDoc(
    c: pg.PoolClient,
    s: Setup,
    p: { kind: "invoice" | "receipt"; installment: Kind; json: string; paid: bigint; due?: bigint; amount?: bigint; eventId?: string },
  ): Promise<string> {
    const idem = key("doc");
    const r = await c.query<{ id: string }>(
      `insert into payment_document (company_id, project_id, agreement_id, schedule_id, kind, installment_kind, payment_event_id, schema,
                                     contract_cents, paid_to_date_cents, due_now_cents, amount_cents, number, number_unknown_reason,
                                     document_json, document_json_sha256, pdf, byte_size, sha256, idempotency_key, request_sha256, created_by, created_xact)
       values (app_company_id(), $1, $2, $3, $4::payment_document_kind, $5::installment_kind, $6::uuid, $7,
               $8::bigint, $9::bigint, $10::bigint, $11::bigint, null, $12,
               $13::text, encode(sha256(convert_to($13::text, 'UTF8')), 'hex'), $14::bytea, octet_length($14::bytea),
               encode(sha256($14::bytea), 'hex'), $15, encode(sha256(convert_to($15::text, 'UTF8')), 'hex'), app_user_id(), 0)
       returning id`,
      [
        s.e.projectId, s.e.agreementId, s.scheduleId, p.kind, p.installment, p.eventId ?? null, p.kind === "invoice" ? "rooftec.invoice/1" : "rooftec.receipt/1",
        s.e.totalCents.toString(), p.paid.toString(), p.due?.toString() ?? null, p.amount?.toString() ?? null, REASON, p.json, PDF, idem,
      ],
    );
    return r.rows[0]!.id;
  }
  const cum = (s: Setup, k: Kind): bigint => (k === "deposit" ? s.amt.deposit : k === "progress" ? s.amt.deposit + s.amt.progress : s.e.totalCents);
  /** A truthful invoice for installment k with nothing yet collected. */
  const invoice = (s: Setup, k: Kind = "deposit") =>
    asOwner((c) => {
      const due = cum(s, k);
      const doc = buildInvoice({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"), issuedDay: DAY, installment: k,
        dueUpon: ent(DUE_UPON[k]), contract: s.e.totalCents, paidToDate: 0n, dueNow: due, lienWaiver: "none",
      });
      return putDoc(c, s, { kind: "invoice", installment: k, json: paymentDocumentToCanonical(doc), paid: 0n, due });
    });
  /** A truthful receipt for a settled payment of `amount` on installment k (the first payment of the agreement). */
  const receipt = (s: Setup, eventId: string, k: Kind, amount: bigint) =>
    asOwner((c) => {
      const doc = buildReceipt({
        s49: S49, customer: ent("Synthetic Customer"), property: ent("1 Example Ave, Sioux Falls, SD"),
        payment: { amount, receivedOn: DAY, tender: ent("check"), installment: k }, paidToDate: amount, remaining: s.e.totalCents - amount,
      });
      return putDoc(c, s, { kind: "receipt", installment: k, json: paymentDocumentToCanonical(doc), paid: amount, amount, eventId });
    });

  // ---------- deliveries (raw request SQL) ----------
  interface Dlv {
    purpose: string;
    doc: string | null;
    contact?: string;
    status?: string;
    channel?: string;
    /** The contact point an SMS or email delivery goes to; a link delivery also names the day its link stops. */
    point?: string | null;
    expiresOn?: string | null;
    files?: unknown;
  }
  /** One delivery insert, files from the bound-files function unless overridden. */
  async function insertDelivery(c: pg.PoolClient, s: Setup, d: Dlv): Promise<string> {
    const idem = `t14-dlv-${randomBytes(8).toString("hex")}`;
    const r = await c.query<{ id: string }>(
      `insert into delivery (company_id, project_id, version_id, agreement_id, purpose, channel, capability_mode, project_contact_id, contact_point_id,
         recipient_snapshot, files, payment_document_id, status, idempotency_key, request_sha256, link_expires_on)
       values (app_company_id(), $1, $2, $3, $4::delivery_purpose, $5::delivery_channel, 'manual', $6, $12::uuid, '-',
               coalesce($7::jsonb, delivery_bound_files(app_company_id(), $4::delivery_purpose, $2, $3, $8::uuid)), $8::uuid, $9::delivery_status, $10, $11, $13::date)
       returning id`,
      [
        s.e.projectId, s.e.versionId, s.e.agreementId, d.purpose, d.channel ?? "in_person", d.contact ?? s.e.ownerProjectContactId,
        d.files === undefined ? null : JSON.stringify(d.files), d.doc, d.status ?? "draft", idem, sha256(idem),
        d.point ?? null, d.expiresOn ?? null,
      ],
    );
    return r.rows[0]!.id;
  }
  const move = (c: pg.PoolClient, id: string, set: string) => c.query(`update delivery set ${set} where id = $1`, [id]);
  /** A delivery approved into the queue (draft, then queued). */
  const queued = async (s: Setup, purpose: Money, doc: string): Promise<string> =>
    asOwner(async (c) => {
      const id = await insertDelivery(c, s, { purpose, doc });
      await move(c, id, "status = 'queued'");
      return id;
    });
  const recheck = async (id: string): Promise<string | null> =>
    (await asOwner((c) => c.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where d.id = $1", [id]))).rows[0]!.r;
  const status = async (id: string) => (await w.pool.query<{ status: string }>("select status from delivery where id = $1", [id])).rows[0]!.status;

  it("1. a draft in-person invoice delivery is accepted; every malformed one is refused with its code", async () => {
    const s = await fresh();
    const inv = await invoice(s);
    const other = await fresh();
    const otherInv = await invoice(other);
    const rec = await settle(s, "deposit", s.amt.deposit);
    const rcpt = await receipt(s, rec, "deposit", s.amt.deposit);
    const shaOf = async (id: string) => (await w.pool.query<{ sha256: string }>("select sha256 from payment_document where id = $1", [id])).rows[0]!.sha256;
    const texter = await seedContact(w, w.companyA, s.e.projectId, "Synthetic Texter", "payer");
    await asOwner(async (c) => {
      const id = await insertDelivery(c, s, { purpose: "invoice", doc: inv });
      const row = (await c.query("select status, approved_by, channel, payment_document_id, files from delivery where id = $1", [id])).rows[0];
      expect(row).toMatchObject({ status: "draft", approved_by: null, channel: "in_person", payment_document_id: inv });
      expect(row.files).toEqual([{ kind: "invoice", sha256: await shaOf(inv) }]);
      const t = (d: Dlv) => attemptWithMessage(c, () => insertDelivery(c, s, d));
      expect(await t({ purpose: "invoice", doc: inv, status: "queued" })).toMatch(/^42501: /);
      // A38a: an SMS invoice goes by link, so it is not refused for its channel; it names one of the contact's own contact points.
      expect(await t({ purpose: "invoice", doc: inv, channel: "sms_carson_phone" })).toMatch(/^23514: an SMS or email goes to one of the contact/);
      expect(await t({ purpose: "invoice", doc: inv, channel: "in_person", point: texter.phonePointId, contact: texter.projectContactId })).toMatch(/^23514: /);
      expect(await t({ purpose: "invoice", doc: inv, channel: "sms_carson_phone", point: texter.phonePointId, contact: texter.projectContactId, expiresOn: "2099-01-01" })).toBe("no error");
      expect(await t({ purpose: "invoice", doc: null })).toMatch(/^23514: /);
      expect(await t({ purpose: "quote", doc: inv, status: "queued" })).toMatch(/^23514: /);
      expect(await t({ purpose: "invoice", doc: inv, files: [{ kind: "invoice", sha256: "0".repeat(64) }] })).toMatch(/^42501: /);
      expect(await t({ purpose: "receipt", doc: inv })).toMatch(/^42501: /);
      expect(await t({ purpose: "invoice", doc: otherInv })).toMatch(/^42501: /);
      expect(await t({ purpose: "payment_reminder", doc: rcpt })).toMatch(/^42501: /);
      // the same documents on the right purposes go in
      expect(await t({ purpose: "payment_reminder", doc: inv })).toBe("no error");
      expect(await t({ purpose: "receipt", doc: rcpt })).toBe("no error");
    });
  });

  it("2. a cancelled agreement: the delivery re-checks as agreement_cancelled and a new money delivery is refused agreement_closed", async () => {
    const s = await fresh();
    const inv = await invoice(s);
    const id = await queued(s, "invoice", inv);
    expect(await recheck(id)).toBeNull();
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${s.e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
      receivedAt: new Date(Date.now() - 1800_000).toISOString(),
      method: "mail",
      note: "Synthetic: signed notice copy arrived by mail",
      revision: s.e.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.agreement.state).toBe("cancelled");
    expect(await recheck(id)).toBe("agreement_cancelled");
    await asOwner(async (cl) => {
      expect(await attemptWithMessage(cl, () => insertDelivery(cl, s, { purpose: "invoice", doc: inv }))).toMatch(/^RT409: agreement_closed: /);
      expect(await attemptWithMessage(cl, () => move(cl, id, "status = 'sent'"))).toMatch(/^RT409: agreement_cancelled: /);
    });
  });

  it("3. the re-check is already_paid once the installment is paid, null again after a full reversal; a receipt is exempt", async () => {
    const s = await fresh();
    const inv = await invoice(s);
    const inD = await queued(s, "invoice", inv);
    const remD = await queued(s, "payment_reminder", inv);
    expect(await recheck(inD)).toBeNull();
    expect(await recheck(remD)).toBeNull();
    const paid = await settle(s, "deposit", s.amt.deposit);
    expect(await recheck(inD)).toBe("already_paid");
    expect(await recheck(remD)).toBe("already_paid");
    // a receipt for that payment goes although the installment is paid
    const rcpt = await receipt(s, paid, "deposit", s.amt.deposit);
    const rcD = await queued(s, "receipt", rcpt);
    expect(await recheck(rcD)).toBeNull();
    await reverse(s, paid, s.amt.deposit);
    expect(await recheck(inD)).toBeNull();
    expect(await recheck(remD)).toBeNull();
    expect(await recheck(rcD)).toBeNull();
  });

  it("4. draft to queued to sent in person while unpaid; once paid the move to sent is refused already_paid, and queued to suppressed is accepted", async () => {
    const s = await fresh();
    const inv = await invoice(s);
    const ok = await queued(s, "invoice", inv);
    await asOwner((c) => move(c, ok, "status = 'sent'"));
    expect(await status(ok)).toBe("sent");

    const t = await fresh();
    const inv2 = await invoice(t);
    const id = await queued(t, "invoice", inv2);
    const sup = await queued(t, "payment_reminder", inv2);
    await settle(t, "deposit", t.amt.deposit);
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => move(c, id, "status = 'sent'"))).toMatch(/^RT409: already_paid: /);
      expect(await attemptWithMessage(c, () => move(c, sup, "status = 'suppressed', suppressed_reason = 'already_paid'"))).toBe("no error");
    });
    await asOwner((c) => move(c, sup, "status = 'suppressed', suppressed_reason = 'already_paid'"));
    expect(await status(sup)).toBe("suppressed");
    expect(await status(id)).toBe("queued");
  });

  it("5. a receipt goes to a payer contact on the project, who signs nothing; a contact on another project is refused", async () => {
    const s = await fresh();
    const rec = await settle(s, "deposit", s.amt.deposit);
    const rcpt = await receipt(s, rec, "deposit", s.amt.deposit);
    const payer = await seedContact(w, w.companyA, s.e.projectId, "Synthetic Payer", "payer");
    const stranger = await fresh();
    const rcD = await asOwner((c) => insertDelivery(c, s, { purpose: "receipt", doc: rcpt, contact: payer.projectContactId }));
    await asOwner((c) => move(c, rcD, "status = 'queued'"));
    expect(await recheck(rcD)).toBeNull();
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, () => insertDelivery(c, s, { purpose: "receipt", doc: rcpt, contact: stranger.e.ownerProjectContactId }))).toMatch(/^23514: /);
    });
  });

  it("6. the 4-argument delivery_bound_files binds no money purpose; the 5-argument one binds the stored document", async () => {
    const s = await fresh();
    const inv = await invoice(s);
    const sha = (await w.pool.query<{ sha256: string }>("select sha256 from payment_document where id = $1", [inv])).rows[0]!.sha256;
    const four = await w.pool.query("select delivery_bound_files($1, 'invoice', $2, $3) as f", [w.companyA, s.e.versionId, s.e.agreementId]);
    expect(four.rows[0].f).toBeNull();
    const five = await w.pool.query("select delivery_bound_files($1, 'invoice', $2, $3, $4) as f", [w.companyA, s.e.versionId, s.e.agreementId, inv]);
    expect(five.rows[0].f).toEqual([{ kind: "invoice", sha256: sha }]);
    const rem = await w.pool.query("select delivery_bound_files($1, 'payment_reminder', $2, $3, $4) as f", [w.companyA, s.e.versionId, s.e.agreementId, inv]);
    expect(rem.rows[0].f).toEqual([{ kind: "invoice", sha256: sha }]);
    // T13's purposes are unchanged: an agreement binds its contract and notice
    const agr = await w.pool.query("select jsonb_array_length(delivery_bound_files($1, 'agreement', $2, $3, null)) as n", [w.companyA, s.e.versionId, s.e.agreementId]);
    expect(agr.rows[0].n).toBe(2);
  });

  it("7. money evidence kinds are refused in user sessions (42501); a photo is not refused for the money reason", async () => {
    const sql = (kind: string) =>
      `insert into evidence (company_id, kind, capability_mode, captured_by, detail) values (app_company_id(), '${kind}', 'manual', app_user_id(), '{}')`;
    await asMember(w, w.crewA, async (c) => {
      expect(await attemptWithMessage(c, sql("payment_settled"))).toMatch(/^42501: money is recorded in the payment ledger/);
      expect(await attemptWithMessage(c, sql("photo"))).not.toMatch(/money is recorded/);
    });
    await asOwner(async (c) => {
      expect(await attemptWithMessage(c, sql("invoice_paid"))).toMatch(/^42501: money is recorded in the payment ledger/);
      expect(await attemptWithMessage(c, sql("receipt_x"))).toMatch(/^42501: money is recorded in the payment ledger/);
      expect(await attemptWithMessage(c, sql("photo"))).toBe("no error");
    });
  });
});
