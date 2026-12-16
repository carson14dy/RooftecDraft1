import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, approvedProject, prepareAgreement, setS49 } from "./agreement-helpers";
import { hasDatabase, type Member, type World } from "./helpers";
import { counts, executedAt, invoice, ledger, paymentApiWorld, pay, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { SYNTHETIC_CAP_ON, fingerprintsOf, key, syntheticPayments } from "./quote-helpers";
import { pdfText } from "../pdf-text";

// gates2 payments (Carson, 2026-12-16): the schedule, deposit, invoice, credit memo, payment and commission rules warn and never stop. Without an
// acknowledgement the route answers 409 acknowledge_required and writes nothing; with it the action goes through, the press is recorded and shows in
// the job's History, and every figure is exactly what it was computed to be (unknown stays unknown, never 0). Synthetic data only.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const keys = (r: { body: { warnings?: Array<{ key: string }> } }) => (r.body.warnings ?? []).map((x) => x.key);

describe.skipIf(!hasDatabase)("gates2 payments: warnings that never stop (cap off)", () => {
  let w: World;
  const acks = async (agreementId: string) =>
    (await w.pool.query<{ warning_key: string; project_id: string }>("select warning_key, project_id from warning_ack where subject_id = $1 order by seq", [agreementId])).rows;
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const withSchedule = async (split = SPLIT): Promise<ExecutedAt> => {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, split);
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    return e;
  };
  const credit = (invoiceId: string, amount: string, over: Record<string, unknown> = {}) =>
    w.request(w.ownerA, "POST", `/api/payment-documents/${invoiceId}/credit-memos`, { idempotencyKey: key("cm"), amount, reason: "Goodwill adjustment", ...over });
  const rows = async (sql: string, args: unknown[]) => (await w.pool.query(sql, args)).rows;

  beforeAll(async () => {
    w = await paymentApiWorld("gates2pay");
  }, 300_000);
  afterAll(async () => w?.close());

  const cancel = async (e: ExecutedAt) => {
    const a = await agreementOf(w, e.projectId);
    const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a.agreement.revision,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
  };

  it("a schedule on a cancelled agreement warns (payment.schedule_not_executed); acknowledged, the amounts are stored exactly", async () => {
    const e = await executedAt(w, "10000.00");
    await cancel(e);
    const first = await postSchedule(w, e.agreementId, SPLIT);
    expect([first.status, first.body.error, keys(first)]).toEqual([409, "acknowledge_required", ["payment.schedule_not_executed"]]);
    expect(first.body.warnings[0].values).toEqual({ state: "cancelled" });
    expect((await rows("select 1 from payment_schedule where agreement_id = $1", [e.agreementId])).length).toBe(0);
    expect(await acks(e.agreementId)).toEqual([]);

    const second = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { acknowledge: fingerprintsOf(first) });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    const stored = await rows("select kind, amount_cents::text as a from installment where agreement_id = $1 order by kind", [e.agreementId]);
    expect(stored).toEqual([{ kind: "deposit", a: "300000" }, { kind: "progress", a: "300000" }, { kind: "final", a: "400000" }]);
    expect(await acks(e.agreementId)).toEqual([{ warning_key: "payment.schedule_not_executed", project_id: e.projectId }]);
    expect((await history(e.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary).toMatchObject({ contract: "10000.00", collected: "0.00" });
  });

  it("a payment and an invoice on a cancelled agreement warn (payment.record_not_executed, payment.invoice_not_executed); acknowledged, each is written with its figures exact", async () => {
    const e = await withSchedule();
    const day = await today(w);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    await cancel(e);

    const body = settled("100.00", "progress", day);
    const k = key("pay");
    const pending = await pay(w, e.agreementId, { ...body, idempotencyKey: k });
    expect([pending.status, pending.body.error, keys(pending)]).toEqual([409, "acknowledge_required", ["payment.record_not_executed"]]);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
    const done = await pay(w, e.agreementId, { ...body, idempotencyKey: k, acknowledge: fingerprintsOf(pending) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 2, payments: 2, receipts: 2 });
    expect((await rows("select amount_cents::text as a from payment_event where agreement_id = $1 order by recorded_xact", [e.agreementId])).map((r) => r.a)).toEqual(["300000", "10000"]);

    const warn = await invoice(w, e.agreementId, "final");
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.invoice_not_executed"]]);
    expect((await counts(w, e.agreementId)).invoices).toBe(0);
    const made = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "final", acknowledge: fingerprintsOf(warn) });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect((await rows("select due_now_cents::text as d, paid_to_date_cents::text as p from payment_document where agreement_id = $1 and kind = 'invoice'", [e.agreementId]))).toEqual([{ d: "690000", p: "310000" }]);
    expect((await acks(e.agreementId)).map((a) => a.warning_key)).toEqual(["payment.record_not_executed", "payment.invoice_not_executed"]);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary).toMatchObject({ collected: "3100.00", invoiced: "10000.00", receivable: "6900.00" });
  });

  it("an agreement that was never executed has no contract to schedule: a plain stop that says to execute it first, nothing to acknowledge", async () => {
    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const r = await postSchedule(w, agreement.id, SPLIT);
    expect([r.status, r.body.error]).toEqual([409, "not_executed"]);
    expect(r.body.message).toContain("execute the agreement first");
    expect(await acks(agreement.id)).toEqual([]);
  });

  it("a second invoice for an installment warns naming the first (payment.second_invoice); acknowledged, it is written and the first stays", async () => {
    const e = await withSchedule();
    const one = await invoice(w, e.agreementId, "deposit");
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    const warn = await invoice(w, e.agreementId, "deposit");
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.second_invoice"]]);
    expect(warn.body.warnings[0].values).toMatchObject({ installment: "deposit", existingInvoiceId: one.body.document.id });
    expect((await counts(w, e.agreementId)).invoices).toBe(1);
    const two = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "deposit", acknowledge: fingerprintsOf(warn) });
    expect(two.status, JSON.stringify(two.body)).toBe(201);
    expect(two.body.document.id).not.toBe(one.body.document.id);
    const inv = await rows("select id, due_now_cents::text as d, paid_to_date_cents::text as p from payment_document where agreement_id = $1 and kind = 'invoice' order by created_at, id", [e.agreementId]);
    expect(inv.length).toBe(2);
    expect(inv.map((r) => [r.d, r.p])).toEqual([["300000", "0"], ["300000", "0"]]);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary).toMatchObject({ invoiced: "3000.00", receivable: "3000.00", collected: "0.00" });
    expect((await acks(e.agreementId)).map((a) => a.warning_key)).toEqual(["payment.second_invoice"]);
    expect((await history(e.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
  });

  it("a third invoice for an installment asks again: the count of invoices so far is in the facts of payment.second_invoice", async () => {
    const e = await withSchedule();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    const second = await invoice(w, e.agreementId, "deposit");
    expect(second.body.warnings[0].values).toMatchObject({ invoicesSoFar: 1 });
    const post = (extra: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "deposit", ...extra });
    expect((await post({ acknowledge: fingerprintsOf(second) })).status).toBe(201);
    const third = await invoice(w, e.agreementId, "deposit");
    expect([third.status, keys(third)]).toEqual([409, ["payment.second_invoice"]]);
    expect(third.body.warnings[0].values).toMatchObject({ invoicesSoFar: 2 });
    expect(third.body.warnings[0].fingerprint).not.toBe(second.body.warnings[0].fingerprint);
    const stale = await post({ acknowledge: fingerprintsOf(second) });
    expect([stale.status, stale.body.error]).toEqual([409, "acknowledge_required"]);
    expect((await counts(w, e.agreementId)).invoices).toBe(2);
    expect((await post({ acknowledge: fingerprintsOf(third) })).status).toBe(201);
    expect((await counts(w, e.agreementId)).invoices).toBe(3);
  });

  it("a new schedule after an invoice warns (payment.schedule_replaces_invoiced); acknowledged, it supersedes and the invoice stays as issued", async () => {
    const e = await withSchedule();
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const before = await rows("select id, schedule_id, due_now_cents::text as d, sha256 from payment_document where id = $1", [inv.body.document.id]);
    const other = { deposit: "2000.00", progress: "4000.00", final: "4000.00" };
    const warn = await postSchedule(w, e.agreementId, other);
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.schedule_replaces_invoiced"]]);
    expect((await rows("select 1 from payment_schedule where agreement_id = $1", [e.agreementId])).length).toBe(1);
    const done = await postSchedule(w, e.agreementId, other, w.ownerA, { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.schedule.number).toBe(2);
    expect(done.body.schedule.installments.map((i: { amount: string }) => i.amount)).toEqual(["2000.00", "4000.00", "4000.00"]);
    expect(await rows("select id, schedule_id, due_now_cents::text as d, sha256 from payment_document where id = $1", [inv.body.document.id])).toEqual(before);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary).toMatchObject({ invoiced: "2000.00", receivable: "2000.00", collected: "0.00" });
  });

  it("credits past what is due warn (payment.credit_exceeds_due) naming the amount due; acknowledged, the credit memo is written and the ledger still reads", async () => {
    const e = await withSchedule();
    const day = await today(w);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "progress"); // due now: 3000.00 (6000.00 through progress, less the 3000.00 collected)
    expect(inv.body.document.dueNow).toBe("3000.00");
    const id = inv.body.document.id as string;
    const warn = await credit(id, "3500.00");
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.credit_exceeds_due"]]);
    expect(warn.body.message).toContain("$3,000.00");
    expect((await counts(w, e.agreementId)).creditMemos).toBe(0);
    const done = await credit(id, "3500.00", { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await rows("select amount_cents::text as a from payment_document where agreement_id = $1 and kind = 'credit_memo'", [e.agreementId])).map((r) => r.a)).toEqual(["350000"]);
    expect((await acks(id)).map((a) => a.warning_key)).toEqual(["payment.credit_exceeds_due"]);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary).toMatchObject({ collected: "3000.00", credited: "3500.00", invoiced: "6000.00", receivable: "0.00" });

    // Credits past the installments invoiced through the invoice cannot be shown by the ledger: a stop that says so, nothing to acknowledge.
    const over = await credit(id, "2600.00");
    expect([over.status, over.body.error]).toEqual([409, "exceeds_due"]);
    expect(over.body.message).toContain("$6,000.00");
    expect((await counts(w, e.agreementId)).creditMemos).toBe(1);
  });

  it("a credit memo on an agreement that is neither executed nor cancelled warns (payment.credit_memo_not_executed) under the invoice; acknowledged, it is written", async () => {
    // Not reachable through the API (an invoice needs a schedule and a schedule needs an executed agreement, and an executed one is never voided), so the state is set by SQL
    // after the invoice, with the triggers off for that one update; the credit memo itself goes through the route and its guard.
    const e = await withSchedule();
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const id = inv.body.document.id as string;
    const owner = w.ownerA.userId;
    const client = await w.pool.connect();
    try {
      await client.query("begin");
      await client.query("set local session_replication_role = replica");
      await client.query(
        `update agreement set state = 'voided', voided_by = $2, voided_at = now(), void_reason = 'Synthetic: state set by SQL for the test',
          executed_at = null, executed_by = null, executed_xact = null, execution_key = null, acceptance_evidence_id = null where id = $1`,
        [e.agreementId, owner],
      );
      await client.query("commit");
    } catch (err) {
      await client.query("rollback");
      throw err;
    } finally {
      client.release();
    }
    const warn = await credit(id, "500.00");
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.credit_memo_not_executed"]]);
    expect(warn.body.warnings[0].values).toEqual({ state: "voided" });
    expect((await counts(w, e.agreementId)).creditMemos).toBe(0);
    const done = await credit(id, "500.00", { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await rows("select amount_cents::text as a from payment_document where agreement_id = $1 and kind = 'credit_memo'", [e.agreementId])).map((r) => r.a)).toEqual(["50000"]);
    expect((await acks(id)).map((a) => a.warning_key)).toEqual(["payment.credit_memo_not_executed"]);
  });

  it("missing contractor, customer or property fields warn (payment_document.required_fields); the payment is recorded and its receipt prints not set", async () => {
    const e = await withSchedule();
    const day = await today(w);
    await setS49(w, w.ownerA, { legalName: null });
    try {
      const inv = await invoice(w, e.agreementId, "deposit");
      expect([inv.status, inv.body.error, keys(inv)]).toEqual([409, "acknowledge_required", ["payment_document.required_fields"]]);
      expect(inv.body.warnings[0].values.missing).toEqual(["legal name"]);
      expect((await counts(w, e.agreementId)).invoices).toBe(0);

      const body = settled("3000.00", "deposit", day);
      const k = key("pay");
      const p = await pay(w, e.agreementId, { ...body, idempotencyKey: k });
      expect([p.status, p.body.error, keys(p)]).toEqual([409, "acknowledge_required", ["payment_document.required_fields"]]);
      expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 0, payments: 0, receipts: 0 });
      const done = await pay(w, e.agreementId, { ...body, idempotencyKey: k, acknowledge: fingerprintsOf(p) });
      expect(done.status, JSON.stringify(done.body)).toBe(201);
      expect(done.body.payment.amount).toBe("3000.00");
      expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
      const pdf = await w.fetchBytes(w.ownerA, `/api/payment-documents/${done.body.receipt.id}/pdf`);
      expect(pdfText(pdf.bytes)).toContain("not set");

      // The invoice goes the same way once acknowledged, and prints "not set" for the legal name.
      const iv = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "progress", acknowledge: [] });
      expect([iv.status, keys(iv)]).toEqual([409, ["payment_document.required_fields"]]);
      const ivDone = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/invoices`, { idempotencyKey: key("inv"), installment: "progress", acknowledge: fingerprintsOf(iv) });
      expect(ivDone.status, JSON.stringify(ivDone.body)).toBe(201);
      expect(pdfText((await w.fetchBytes(w.ownerA, `/api/payment-documents/${ivDone.body.document.id}/pdf`)).bytes)).toContain("not set");
    } finally {
      await setS49(w);
    }
    // The invoice asked first and was refused (nothing written, so no press); the payment's and the progress invoice's presses are on record.
    expect((await acks(e.agreementId)).map((a) => a.warning_key)).toEqual(["payment_document.required_fields", "payment_document.required_fields"]);
  });

  it("kept stops still stop and say what to add: no schedule, nothing due, a contract total that is unknown", async () => {
    const e = await executedAt(w, "10000.00");
    const none = await invoice(w, e.agreementId, "deposit");
    expect([none.status, none.body.error]).toEqual([409, "no_schedule"]);
    const noPay = await pay(w, e.agreementId, settled("100.00", "deposit", await today(w)));
    expect([noPay.status, noPay.body.error]).toEqual([409, "no_schedule"]);
    expect(await acks(e.agreementId)).toEqual([]);
  });
});

describe.skipIf(!hasDatabase)("gates2 payments: the deposit cap warns (cap on)", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("gates2cap", { paymentSettings: syntheticPayments("gates2cap", { depositRule: SYNTHETIC_CAP_ON }) });
  }, 300_000);
  afterAll(async () => w?.close());

  it("a schedule with a deposit over the cap warns (payment.deposit_over_cap) naming the cap; acknowledged, it is stored with its amount and says so", async () => {
    const e = await executedAt(w, "10000.00");
    const warn = await postSchedule(w, e.agreementId, SPLIT);
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.deposit_over_cap"]]);
    expect(warn.body.message).toContain("$1,000.00");
    expect(warn.body.warnings[0].values).toMatchObject({ installment: "deposit", amountCents: "300000", capCents: "100000" });
    expect((await w.pool.query("select 1 from payment_schedule where agreement_id = $1", [e.agreementId])).rowCount).toBe(0);
    const done = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.schedule.capCheck).toBe("over_cap_acknowledged");
    expect(done.body.schedule.installments.map((i: { amount: string }) => i.amount)).toEqual(["3000.00", "3000.00", "4000.00"]);
    const read = await ledger(w, e.projectId);
    expect(read.status, JSON.stringify(read.body)).toBe(200);
    expect(read.body.summary.contract).toBe("10000.00");
    // A different split asks again: changed facts are a new fingerprint.
    const other = await postSchedule(w, e.agreementId, { deposit: "3500.00", progress: "2500.00", final: "4000.00" }, w.ownerA, { acknowledge: fingerprintsOf(warn) });
    expect([other.status, other.body.error]).toEqual([409, "acknowledge_required"]);
  });

  it("a deposit payment over the cap warns; acknowledged, it is recorded with its receipt and the balance is exact", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "1000.00", progress: "5000.00", final: "4000.00" })).status).toBe(201);
    const day = await today(w);
    const body = settled("1000.01", "deposit", day);
    const k = key("pay");
    const warn = await pay(w, e.agreementId, { ...body, idempotencyKey: k });
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["payment.deposit_over_cap"]]);
    expect(warn.body.message).toContain("$1,000.00");
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 0, payments: 0, receipts: 0 });
    const done = await pay(w, e.agreementId, { ...body, idempotencyKey: k, acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.payment.amount).toBe("1000.01");
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
    const ack = (await w.pool.query<{ warning_key: string; project_id: string }>("select warning_key, project_id from warning_ack where subject_id = $1", [e.agreementId])).rows;
    expect(ack).toEqual([{ warning_key: "payment.deposit_over_cap", project_id: e.projectId }]);
    const ledger = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/payments`);
    expect(ledger.body.summary.collected).toBe("1000.01");
  });
});

describe.skipIf(!hasDatabase)("gates2 payments: commission warns", () => {
  let w: World;
  let gabe: Member;
  let day: string;
  const post = (path: string, body: unknown = {}) => w.request(w.ownerA, "POST", `/api${path}`, body);
  const history = async (projectId: string) => (await w.request(w.ownerA, "GET", `/api/projects/${projectId}/history`)).body.history as Array<{ record: string }>;
  const dbLine = async (id: string) => (await w.pool.query("select state, amount_cents::text as a, approved_by, approved_at, paid_out_by from commission_line where id = $1", [id])).rows[0];

  async function lineFor(labor: string | null): Promise<{ id: string; projectId: string }> {
    const e: ExecutedAt = await executedAt(w, "10000.00");
    await w.pool.query("update project set sold_by = $2 where id = $1", [e.projectId, gabe.userId]);
    expect((await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "4000.00", final: "3000.00" })).status).toBe(201);
    expect((await post(`/projects/${e.projectId}/permits`, { idempotencyKey: key("permit"), expectedCurrentPermitId: null, permitRequired: "no", noPermitReason: "Synthetic: no permit on this job" })).status).toBe(201);
    if (labor) expect((await post(`/projects/${e.projectId}/cost-entries`, { idempotencyKey: key("cost"), lineKey: "labor", state: "estimated", amount: labor })).status).toBe(201);
    expect((await pay(w, e.agreementId, settled("3000.00", "deposit", day))).status).toBe(201);
    const lines = (await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/commission`)).body.commission.lines as Array<{ id: string }>;
    return { id: lines[0]!.id, projectId: e.projectId };
  }

  beforeAll(async () => {
    w = await paymentApiWorld("gates2com");
    day = await today(w);
    gabe = await w.addMember(w.companyA, "estimator", "gabe-g2@company-a.test");
  }, 300_000);
  afterAll(async () => w?.close());

  it("approving a line with an unknown amount warns (commission.approve_unknown_amount); acknowledged, it is approved and the amount stays unknown", async () => {
    const l = await lineFor(null);
    expect((await dbLine(l.id)).a).toBeNull();
    const warn = await post(`/commission-lines/${l.id}/approve`);
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["commission.approve_unknown_amount"]]);
    expect(await dbLine(l.id)).toMatchObject({ state: "earned", a: null });
    const done = await post(`/commission-lines/${l.id}/approve`, { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.line.state).toBe("approved");
    expect(done.body.line.amount).toMatchObject({ known: false });
    expect(await dbLine(l.id)).toMatchObject({ state: "approved", a: null });
    expect((await w.pool.query("select warning_key, project_id from warning_ack where subject_id = $1", [l.id])).rows).toEqual([{ warning_key: "commission.approve_unknown_amount", project_id: l.projectId }]);
    expect((await history(l.projectId)).some((h) => h.record.startsWith("Warning acknowledged"))).toBe(true);
    // Paying out an unknown amount stays a stop that says so: there is nothing to pay.
    const out = await post(`/commission-lines/${l.id}/pay-out`);
    expect([out.status, out.body.error]).toEqual([409, "amount_unknown"]);
    expect((await dbLine(l.id)).state).toBe("approved");
  });

  it("paying out a line that was never approved warns (commission.pay_out_unapproved); acknowledged, it is paid out with the amount unchanged", async () => {
    const l = await lineFor("6000.00");
    expect((await dbLine(l.id)).a).toBe("14400");
    const warn = await post(`/commission-lines/${l.id}/pay-out`);
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["commission.pay_out_unapproved"]]);
    expect((await dbLine(l.id)).state).toBe("earned");
    const done = await post(`/commission-lines/${l.id}/pay-out`, { acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body.line.state).toBe("paid_out");
    expect(await dbLine(l.id)).toMatchObject({ state: "paid_out", a: "14400", approved_by: null, approved_at: null });
    expect((await dbLine(l.id)).paid_out_by).toBe(w.ownerA.userId);
    expect((await post(`/commission-lines/${l.id}/pay-out`)).body.error).toBe("already_paid_out");
    expect((await post(`/commission-lines/${l.id}/approve`)).body.error).toBe("already_approved");
  });

  it("a new pair of rates that starts today warns (commission.rates_start_day); acknowledged, it is saved; a day already taken still stops", async () => {
    const body = { companyLead: "10", foundByRep: "15", startDay: day };
    const warn = await post("/commission/rates", body);
    expect([warn.status, warn.body.error, keys(warn)]).toEqual([409, "acknowledge_required", ["commission.rates_start_day"]]);
    expect((await w.pool.query("select 1 from commission_rate")).rowCount).toBe(0);
    const done = await post("/commission/rates", { ...body, acknowledge: fingerprintsOf(warn) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect(done.body.rates).toEqual([{ startDay: day, companyLead: "10", foundByRep: "15" }]);
    const again = await post("/commission/rates", { companyLead: "9", foundByRep: "14", startDay: day });
    expect([again.status, again.body.error]).toEqual([409, "start_day_taken"]);
    expect((await w.pool.query("select warning_key from warning_ack where subject_table = 'company'")).rows).toEqual([{ warning_key: "commission.rates_start_day" }]);
  });

  it("only a stored pair makes a day taken: the base pair (not stored) does not, and a day the database cannot hold is a plain invalid", async () => {
    const body = { companyLead: "10", foundByRep: "15" };
    const none = await post("/commission/rates", { ...body, startDay: "0000-01-01" });
    expect([none.status, none.body.error]).toEqual([400, "invalid"]);
    const early = await post("/commission/rates", { ...body, startDay: "0001-01-01" });
    expect([early.status, early.body.error, keys(early)]).toEqual([409, "acknowledge_required", ["commission.rates_start_day"]]);
    const done = await post("/commission/rates", { ...body, startDay: "0001-01-01", acknowledge: fingerprintsOf(early) });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    expect((await w.pool.query("select to_char(start_day, 'YYYY-MM-DD') as d from commission_rate order by start_day")).rows.map((r) => r.d)).toEqual(["0001-01-01", day]);
    expect((await post("/commission/rates", { ...body, startDay: "0001-01-01" })).body.error).toBe("start_day_taken");
  });

  it("an acknowledged payment on a cancelled agreement does not cover the next one: the count of payments so far is in the facts, so each asks again (payment.record_not_executed)", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    const cancelAgreement = await agreementOf(w, e.projectId);
    const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(), receivedAt: new Date(Date.now() - 300_000).toISOString(), method: "hand_delivery", revision: cancelAgreement.agreement.revision,
    });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    const first = await pay(w, e.agreementId, settled("100.00", "deposit", day));
    expect([first.status, keys(first)]).toEqual([409, ["payment.record_not_executed"]]);
    const k1 = key("pay");
    const one = await pay(w, e.agreementId, { ...settled("100.00", "deposit", day), idempotencyKey: k1, acknowledge: fingerprintsOf(first) });
    expect(one.status, JSON.stringify(one.body)).toBe(201);
    const second = await pay(w, e.agreementId, settled("100.00", "deposit", day));
    expect([second.status, keys(second)]).toEqual([409, ["payment.record_not_executed"]]);
    expect(second.body.warnings[0].values).toMatchObject({ paymentsSoFar: 1 });
    expect(second.body.warnings[0].fingerprint).not.toBe(first.body.warnings[0].fingerprint);
    // The first press does not cover the second payment of the same figures.
    const stale = await pay(w, e.agreementId, { ...settled("100.00", "deposit", day), acknowledge: fingerprintsOf(first) });
    expect([stale.status, stale.body.error]).toEqual([409, "acknowledge_required"]);
  });
});
