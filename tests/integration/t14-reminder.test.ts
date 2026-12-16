import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedContact } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { fixture, key } from "./quote-helpers";

// T14 stage 3 (O5): money documents are handed over in person (invoice, receipt, payment_reminder). Each starts as a
// draft for Owner/Admin review; the pre-send check reads the installment again (FX15-e5); the Estimator sees no
// money rows. Every value is synthetic.

const FX15 = fixture<{ cases: Array<{ id: string; expect: Record<string, unknown> }> }>("fx15-communications.json");
const expected = (id: string) => FX15.cases.find((c) => c.id === id)!.expect;

describe.skipIf(!hasDatabase)("T14: money deliveries and the payment reminder", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14rem");
  });
  afterAll(async () => w?.close());

  /** An executed agreement at $10,000.00, a 3000/3000/4000 schedule and the deposit's invoice. */
  async function setup() {
    const ea = await executedAt(w, "10000.00");
    const s = await postSchedule(w, ea.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const inv = await invoice(w, ea.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    return { ea, invoiceId: inv.body.document.id as string, invoiceSha: inv.body.document.sha256 as string };
  }

  const queueMoney = (ea: ExecutedAt, purpose: string, paymentDocumentId: string, over: Record<string, unknown> = {}, contact = ea.owner.projectContactId) =>
    w.request(w.ownerA, "POST", "/api/deliveries", {
      idempotencyKey: key("mon"),
      purpose,
      paymentDocumentId,
      mode: "manual",
      recipients: [{ projectContactId: contact, channel: "in_person" }],
      ...over,
    });
  const approve = (id: string) => w.request(w.ownerA, "POST", `/api/deliveries/${id}/approve`, {});
  const handoff = (id: string) => w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, {});
  const payDeposit = async (ea: ExecutedAt) => {
    const p = await pay(w, ea.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    return p;
  };

  it("1. FX15-e5: a reminder for a paid installment is suppressed already_paid", async () => {
    const { ea, invoiceId, invoiceSha } = await setup();
    const q = await queueMoney(ea, "payment_reminder", invoiceId);
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const d = q.body.deliveries[0];
    expect(d.status).toBe("draft");
    expect(d.files).toEqual([{ kind: "invoice", sha256: invoiceSha }]);
    expect(d.paymentDocumentId).toBe(invoiceId);
    expect((await approve(d.id)).body.delivery.status).toBe("queued");
    await payDeposit(ea);
    const sql = await w.pool.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where id = $1", [d.id]);
    expect(sql.rows[0]!.r).toBe((expected("FX15-e5") as { suppressed: string }).suppressed);
    const h = await handoff(d.id);
    expect(h.status, JSON.stringify(h.body)).toBe(200);
    expect(h.body.status).toBe("suppressed");
    expect(h.body.reason).toBe("already_paid");
  });

  it("2. a reversal re-opens the installment: a new reminder is sent", async () => {
    const { ea, invoiceId } = await setup();
    const p = await payDeposit(ea);
    const rev = await pay(w, ea.agreementId, { kind: "reversal", amount: "3000.00", relatesTo: p.body.payment.id, payerType: "homeowner", occurredOn: await today(w) });
    expect(rev.status, JSON.stringify(rev.body)).toBe(201);
    const q = await queueMoney(ea, "payment_reminder", invoiceId);
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const id = q.body.deliveries[0].id as string;
    expect((await approve(id)).status).toBe(200);
    const sql = await w.pool.query<{ r: string | null }>("select delivery_recheck(d) as r from delivery d where id = $1", [id]);
    expect(sql.rows[0]!.r).toBeNull();
    const h = await handoff(id);
    expect(h.body.status, JSON.stringify(h.body)).toBe("sent");
    expect(h.body.uri).toBeNull();
  });

  it("3. a receipt is exempt from already_paid", async () => {
    const { ea } = await setup();
    const p = await payDeposit(ea);
    const rd = p.body.receiptDeliveries[0];
    expect(rd.status).toBe("draft");
    expect((await approve(rd.id)).status).toBe(200);
    const h = await handoff(rd.id);
    expect(h.body.status, JSON.stringify(h.body)).toBe("sent");
  });

  it("4. an invoice for an unpaid installment is delivered in person", async () => {
    const { ea } = await setup();
    const prog = await invoice(w, ea.agreementId, "progress");
    expect(prog.status, JSON.stringify(prog.body)).toBe(201);
    const q = await queueMoney(ea, "invoice", prog.body.document.id);
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const d = q.body.deliveries[0];
    expect(d).toMatchObject({ purpose: "invoice", status: "draft", channel: "in_person", paymentDocumentId: prog.body.document.id });
    expect((await approve(d.id)).body.delivery.status).toBe("queued");
    const h = await handoff(d.id);
    expect(h.body.status, JSON.stringify(h.body)).toBe("sent");
    expect(h.body.delivery.paymentDocumentId).toBe(prog.body.document.id);
    expect(h.body.delivery.link).toBeNull();
  });

  it("5. refusals, and a cancelled agreement", async () => {
    const { ea, invoiceId } = await setup();
    const p = await payDeposit(ea);
    const receiptId = p.body.receipt.id as string;
    const sms = await queueMoney(ea, "payment_reminder", invoiceId, { recipients: [{ projectContactId: ea.owner.projectContactId, channel: "sms_carson_phone", contactPointId: ea.owner.phonePointId }] });
    // A38a: an SMS reminder is no longer refused for its channel (it goes by link); it is refused for want of the day its link stops.
    expect(sms.status, JSON.stringify(sms.body)).toBe(400);
    expect(JSON.stringify(sms.body)).toContain("linkExpiresOn");
    expect((await queueMoney(ea, "payment_reminder", invoiceId, { mode: "simulated" })).status).toBe(400);
    expect((await queueMoney(ea, "invoice", receiptId)).status).toBe(400);
    expect((await queueMoney(ea, "receipt", invoiceId)).status).toBe(400);
    const other = await seedContact(w, w.companyA, ea.projectId, "Olly Other", "other" as never);
    expect((await queueMoney(ea, "payment_reminder", invoiceId, {}, other.projectContactId)).status).toBe(400);
    expect((await queueMoney(ea, "payment_reminder", "00000000-0000-4000-8000-000000000000")).status).toBe(404);

    const prog = await invoice(w, ea.agreementId, "progress");
    const q = await queueMoney(ea, "payment_reminder", prog.body.document.id);
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const id = q.body.deliveries[0].id as string;
    expect((await approve(id)).status).toBe(200);
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${ea.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: (await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/agreement`)).body.agreement.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    // Gates 2: the agreement was approved when the row was queued and is cancelled now; the handoff warns with the state it is in now (nothing is written),
    // and once that state is acknowledged the row goes (an acknowledgement given for another state would not count: gates2-sending.test.ts).
    const h = await handoff(id);
    expect([h.status, h.body.error], JSON.stringify(h.body)).toEqual([409, "acknowledge_required"]);
    expect(h.body.warnings.map((x: { key: string; values: unknown }) => [x.key, x.values])).toEqual([["delivery.money_document_not_executed", { agreementState: "cancelled" }]]);
    expect((await w.pool.query("select status from delivery where id = $1", [id])).rows[0].status).toBe("queued");
    // Gates 2: a money document on an agreement that is not executed warns; it is no longer refused (gates2-sending.test.ts has the acknowledged path). Asked before the press: once acknowledged, the same facts are not asked twice.
    const late = await queueMoney(ea, "payment_reminder", prog.body.document.id);
    expect(late.status).toBe(409);
    expect(late.body.error).toBe("acknowledge_required");
    expect(late.body.warnings.map((x: { key: string }) => x.key)).toEqual(["delivery.money_document_not_executed"]);
    const acked = await w.request(w.ownerA, "POST", `/api/deliveries/${id}/handoff`, { acknowledge: h.body.warnings.map((x: { fingerprint: string }) => x.fingerprint) });
    expect([acked.status, acked.body.status], JSON.stringify(acked.body)).toEqual([200, "sent"]);
  });

  it("6. a payer contact can be the recipient", async () => {
    const { ea, invoiceId } = await setup();
    const payer = await seedContact(w, w.companyA, ea.projectId, "Pat Payer", "payer");
    const q = await queueMoney(ea, "payment_reminder", invoiceId, {}, payer.projectContactId);
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    const id = q.body.deliveries[0].id as string;
    expect((await approve(id)).status).toBe(200);
    const h = await handoff(id);
    expect(h.body.status, JSON.stringify(h.body)).toBe("sent");
  });

  it("7. the delivery log hides money rows from the Estimator", async () => {
    const { ea, invoiceId } = await setup();
    const q = await queueMoney(ea, "payment_reminder", invoiceId);
    const id = q.body.deliveries[0].id as string;
    const mine = await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/deliveries`);
    expect(mine.status).toBe(200);
    expect(mine.body.deliveries.find((d: { id: string }) => d.id === id)).toMatchObject({ purpose: "payment_reminder", paymentDocumentId: invoiceId });
    const theirs = await w.request(w.estimatorA, "GET", `/api/projects/${ea.projectId}/deliveries`);
    expect(theirs.status, JSON.stringify(theirs.body)).toBe(200);
    expect(theirs.body.deliveries.filter((d: { purpose: string }) => ["invoice", "receipt", "payment_reminder"].includes(d.purpose))).toEqual([]);
    expect(mine.body.deliveries.length).toBeGreaterThan(theirs.body.deliveries.length);
  });

  it("8. the Agreement page: can.payment and the Payments line", async () => {
    const { ea } = await setup();
    const before = await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/agreement`);
    expect(before.body.can.payment).toBe(true);
    expect(before.body.payments).toEqual({ collected: "0.00", outstanding: "10000.00", refunded: "0.00", reversed: "0.00", state: "executed" });
    await payDeposit(ea);
    const owner = await w.request(w.ownerA, "GET", `/api/projects/${ea.projectId}/agreement`);
    expect(owner.body.can.payment).toBe(true);
    expect(owner.body.payments).toEqual({ collected: "3000.00", outstanding: "7000.00", refunded: "0.00", reversed: "0.00", state: "executed" });
    const est = await w.request(w.estimatorA, "GET", `/api/projects/${ea.projectId}/agreement`);
    expect(est.status, JSON.stringify(est.body)).toBe(200);
    expect(est.body.can.payment).toBe(false);
    expect(est.body.payments).toBeNull();
  });

  it("9. the same key replays; another body under it is refused", async () => {
    const { ea, invoiceId } = await setup();
    const k = key("rep");
    const first = await queueMoney(ea, "payment_reminder", invoiceId, { idempotencyKey: k });
    expect(first.status).toBe(201);
    const again = await queueMoney(ea, "payment_reminder", invoiceId, { idempotencyKey: k });
    expect(again.status).toBe(200);
    expect(again.body.deliveries.map((d: { id: string }) => d.id)).toEqual(first.body.deliveries.map((d: { id: string }) => d.id));
    const other = await queueMoney(ea, "invoice", invoiceId, { idempotencyKey: k });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("key_reused");
    const n = await w.pool.query<{ n: string }>("select count(*) as n from delivery where idempotency_key like $1", [`${k}:%`]);
    expect(Number(n.rows[0]!.n)).toBe(1);
  });
});
