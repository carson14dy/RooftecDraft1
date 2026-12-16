import { CARD_LIKE_MESSAGE } from "@rooftec/domain";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { approvedProject, prepareAgreement } from "./agreement-helpers";
import { resumePayments } from "../../server/payments";
import { hasDatabase, runtimeOn, type World } from "./helpers";
import { counts, executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { SYNTHETIC_CAP_ON, key, syntheticPayments } from "./quote-helpers";

// T14 stage 3 (O4): the payment routes over HTTP, plan section 10 t14-ledger-api. The contract is $10,000.00 split
// 3000.00 / 3000.00 / 4000.00 unless a test says otherwise. Three worlds: MNY-7 unset, a synthetic cap off, a synthetic cap on.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };
const MNY7_SENTENCE = "Deposit cap not checked: installment amounts, milestones and due dates are not set (MNY-7)";

async function withSchedule(w: World, split = SPLIT): Promise<ExecutedAt> {
  const e = await executedAt(w, "10000.00");
  const s = await postSchedule(w, e.agreementId, split);
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  return e;
}

describe.skipIf(!hasDatabase)("T14 ledger API: MNY-7 unset", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14apiu");
  });
  afterAll(async () => w?.close());

  it("1. reads before a schedule, enters one (capCheck not_checked, rule unset) and replays it", async () => {
    const e = await executedAt(w, "10000.00");
    const before = await ledger(w, e.projectId);
    expect(before.status, JSON.stringify(before.body)).toBe(200);
    expect(before.body.schedule).toEqual({ known: false, reason: "installment amounts not set (MNY-7)" });
    expect(before.body.capNotice).toBe(MNY7_SENTENCE);
    expect(before.body.summary.collected).toBe("0.00");
    expect(before.body.summary.contract).toBe("10000.00");
    expect(before.body.summary.perInstallment.deposit.amount.known).toBe(false);
    expect(before.body.can).toEqual({ manage: true });
    expect(before.body.agreement.id).toBe(e.agreementId);

    const k = key("sched");
    const made = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { idempotencyKey: k });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.replayed).toBe(false);
    expect(made.body.schedule.capCheck).toBe("not_checked_mny7_unset");
    expect(made.body.schedule.number).toBe(1);
    expect(made.body.schedule.installments.map((i: { kind: string; amount: string }) => [i.kind, i.amount])).toEqual([["deposit", "3000.00"], ["progress", "3000.00"], ["final", "4000.00"]]);
    const row = await w.pool.query<{ deposit_rule: unknown }>("select deposit_rule from payment_schedule where agreement_id = $1", [e.agreementId]);
    expect(row.rows[0]!.deposit_rule).toEqual({ rule: "unset" });

    const again = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { idempotencyKey: k });
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    expect(again.body.schedule.id).toBe(made.body.schedule.id);
    const other = await postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "4000.00", final: "4000.00" }, w.ownerA, { idempotencyKey: k });
    expect(other.status).toBe(409);
    expect(other.body.error).toBe("key_reused");

    const after = await ledger(w, e.projectId);
    expect(after.body.schedule.known).toBe(true);
    expect(after.body.summary.perInstallment.deposit.amount).toEqual({ known: true, value: "3000.00" });
    expect(after.body.capNotice).toBe(MNY7_SENTENCE);
  });

  it("2. FX09-a: installments that miss the contract by a cent answer 400 sum_mismatch; a bad amount names its field", async () => {
    const e = await executedAt(w, "10000.00");
    for (const final of ["3999.99", "4000.01"]) {
      const r = await postSchedule(w, e.agreementId, { ...SPLIT, final });
      expect(r.status, JSON.stringify(r.body)).toBe(400);
      expect(r.body.error).toBe("sum_mismatch");
    }
    const bad = await postSchedule(w, e.agreementId, { ...SPLIT, progress: "3000.001" });
    expect(bad.status).toBe(400);
    expect(bad.body).toMatchObject({ error: "invalid", field: "progress" });
    const short = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { idempotencyKey: "short" });
    expect(short.status).toBe(400);
    expect((await counts(w, e.agreementId)).inbound).toBe(0);
  });

  it("9. the simulated provider route does not exist without the seam", async () => {
    const e = await withSchedule(w);
    const r = await w.request(w.ownerA, "POST", "/api/simulated-provider/events", { agreementId: e.agreementId, eventId: "evt-nope-0001", kind: "settled", amount: "100.00", installment: "deposit", payerType: "homeowner", occurredOn: await today(w) });
    expect(r.status).toBe(404);
    expect(r.body.error).toBe("not_found");
  });

  it("work days: the lien deadline names CLK-9 while it is unset, and an Estimator is refused", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.lien.lastWorkDay).toEqual({ known: true, value: day });
    expect(r.body.lien.lienDeadline.known).toBe(false);
    expect(r.body.lien.lienDeadline.reason).toMatch(/CLK-9/);
    const denied = await w.request(w.estimatorA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day });
    expect(denied.status).toBe(403);
    const page = await ledger(w, e.projectId);
    expect(page.body.lien.workDays).toHaveLength(1);
  });
});

describe.skipIf(!hasDatabase)("T14 ledger API: synthetic cap off", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14apio", { paymentSettings: syntheticPayments("t14apio") });
  });
  afterAll(async () => w?.close());

  it("3. FX09-b: a settled deposit gets a receipt and a draft delivery; a refund gets none; the figures follow", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const first = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.status).toBe("applied");
    expect(first.body.replayed).toBe(false);
    expect(first.body.receipt).toMatchObject({ kind: "receipt", amount: "3000.00", paymentEventId: first.body.payment.id });
    expect(first.body.receiptDeliveries).toHaveLength(1);
    expect(first.body.receiptDeliveries[0].status).toBe("draft");
    expect(first.body.payment).toMatchObject({ kind: "settled", amount: "3000.00", mode: "manual", modeLabel: "Manual", installment: "deposit", tender: "Check 1042" });

    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "500.00", relatesTo: first.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    expect(refund.body.receipt).toBeNull();
    expect(refund.body.receiptDeliveries).toEqual([]);

    const page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ collected: "2500.00", outstanding: "7500.00", refunded: "500.00", receivable: "0.00" });
    expect(page.body.events.map((x: { kind: string }) => x.kind)).toEqual(["settled", "refund"]);
    expect(page.body.events[0].recorded.userId).toBe(w.ownerA.userId);
    expect(page.body.waiting).toEqual([]);
    expect(page.body.documents.filter((d: { kind: string }) => d.kind === "receipt")).toHaveLength(1);
    expect(page.body.summary.payout).toEqual({ known: false, reason: "no payment provider: MNY-8 off" });
    const c = await counts(w, e.agreementId);
    expect(c).toMatchObject({ inbound: 2, payments: 2, receipts: 1, moneyDeliveries: 1 });
  });

  it("3b. the receipt PDF is served as stored to Owner/Admin and refused to Crew and an Estimator", async () => {
    const e = await withSchedule(w);
    const paid = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    const url = paid.body.receipt.pdfUrl as string;
    const ok = await w.fetchBytes(w.ownerA, url);
    expect(ok.status).toBe(200);
    expect(ok.headers.get("content-type")).toBe("application/pdf");
    expect(ok.headers.get("x-rooftec-document-sha256")).toBe(paid.body.receipt.sha256);
    expect(ok.headers.get("cache-control")).toBe("private, no-store");
    expect(ok.bytes.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect((await w.fetchBytes(w.crewA, url)).status).toBe(403);
    expect((await w.fetchBytes(w.estimatorA, url)).status).toBe(403);
    expect((await w.fetchBytes(w.ownerB, url)).status).toBe(404);
  });

  it("3c. a payment replays on its key (200, replayed, no new rows); the same key with another body is 409 key_reused", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const k = key("pay");
    const body = settled("1000.00", "deposit", day, { idempotencyKey: k });
    const a = await pay(w, e.agreementId, body);
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    const b = await pay(w, e.agreementId, body);
    expect(b.status).toBe(200);
    expect(b.body.replayed).toBe(true);
    expect(b.body.payment.id).toBe(a.body.payment.id);
    expect(b.body.receipt.id).toBe(a.body.receipt.id);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1 });
    const c = await pay(w, e.agreementId, settled("1000.01", "deposit", day, { idempotencyKey: k }));
    expect(c.status).toBe(409);
    expect(c.body.error).toBe("key_reused");
    const noKey = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/payments`, settled("1.00", "deposit", day));
    expect(noKey.status).toBe(400);
  });

  it("4. C.5: an invoice with no payment: due now is the deposit, receivable and invoiced follow, and it replays", async () => {
    const e = await withSchedule(w);
    const k = key("inv");
    const r = await invoice(w, e.agreementId, "deposit", w.ownerA, k);
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.replayed).toBe(false);
    expect(r.body.document).toMatchObject({ kind: "invoice", installment: "deposit", dueNow: "3000.00" });
    const page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ receivable: "3000.00", collected: "0.00", invoiced: "3000.00" });
    const again = await invoice(w, e.agreementId, "deposit", w.ownerA, k);
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    const dup = await invoice(w, e.agreementId, "deposit");
    expect(dup.status).toBe(409);
    // Gates 2 (Carson, 2026-12-16): a second invoice for an installment warns; the Acknowledge writes it (gates2-payments.test.ts).
    expect([dup.body.error, dup.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.second_invoice"]]);
    expect((await invoice(w, e.agreementId, "later")).status).toBe(400);
  });

  it("4b. a credit memo against an invoice: 201, replays, and passing the amount due is 409", async () => {
    const e = await withSchedule(w);
    const inv = await invoice(w, e.agreementId, "deposit");
    const k = key("memo");
    const post = (over: Record<string, unknown>) => w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: k, amount: "100.00", reason: "Goodwill adjustment", ...over });
    const a = await post({});
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.document).toMatchObject({ kind: "credit_memo", amount: "100.00", correctsDocumentId: inv.body.document.id });
    expect((await post({})).status).toBe(200);
    expect((await post({ amount: "101.00" })).body.error).toBe("key_reused");
    expect((await post({ idempotencyKey: key("memo"), amount: "3000.00" })).body.error).toBe("exceeds_due"); // still a stop (credits past the installments invoiced cannot be shown by the ledger)
    expect((await post({ idempotencyKey: key("memo"), amount: "0.00" })).status).toBe(400);
    expect((await post({ idempotencyKey: key("memo"), reason: "" })).status).toBe(400);
    expect((await post({ idempotencyKey: key("memo"), reason: "A simulated reason" })).status).toBe(400);
    expect(await counts(w, e.agreementId)).toMatchObject({ creditMemos: 1 });
  });

  it("6. FX09-d: a pending deposit is not collected; a failure moves it out of pending", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const p = await pay(w, e.agreementId, { kind: "pending", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day });
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect(p.body.receipt).toBeNull();
    let page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ pending: "3000.00", collected: "0.00" });
    const f = await pay(w, e.agreementId, { kind: "failed", amount: "3000.00", relatesTo: p.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(f.status, JSON.stringify(f.body)).toBe(201);
    page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ pending: "0.00", failed: "3000.00", collected: "0.00" });
  });

  it("7. FX09-g (CG11): money held by a mortgagee is not collected until it is released and settled", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const held = await pay(w, e.agreementId, { kind: "held_by_mortgagee", amount: "4000.00", installment: "final", payerType: "mortgagee", occurredOn: day });
    expect(held.status, JSON.stringify(held.body)).toBe(201);
    let page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ heldByMortgagee: "4000.00", collected: "0.00" });
    const released = await pay(w, e.agreementId, { kind: "released_by_mortgagee", amount: "4000.00", relatesTo: held.body.payment.id, payerType: "mortgagee", occurredOn: day });
    expect(released.status, JSON.stringify(released.body)).toBe(201);
    page = await ledger(w, e.projectId);
    expect(page.body.summary).toMatchObject({ heldByMortgagee: "0.00", collected: "0.00" });
    const done = await pay(w, e.agreementId, { kind: "settled", amount: "4000.00", relatesTo: released.body.payment.id, payerType: "mortgagee", occurredOn: day, tender: "Lender check" });
    expect(done.status, JSON.stringify(done.body)).toBe(201);
    page = await ledger(w, e.projectId);
    expect(page.body.summary.collected).toBe("4000.00");
  });

  it("8. a second schedule supersedes the first until an invoice exists; then it is 409 schedule_invoiced", async () => {
    const e = await withSchedule(w);
    const second = await postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "4000.00", final: "4000.00" });
    expect(second.status, JSON.stringify(second.body)).toBe(201);
    expect(second.body.schedule.number).toBe(2);
    expect(second.body.schedule.supersedesId).not.toBeNull();
    expect((await invoice(w, e.agreementId, "deposit")).status).toBe(201);
    const third = await postSchedule(w, e.agreementId, SPLIT);
    expect(third.status).toBe(409);
    // Gates 2 (Carson, 2026-12-16): it warns; the Acknowledge enters the schedule that replaces the invoiced one (gates2-payments.test.ts).
    expect([third.body.error, third.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.schedule_replaces_invoiced"]]);
  });

  it("10. refusals: tender with 'simulated', a card-like reference, and an unexecuted agreement", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const t = await pay(w, e.agreementId, settled("100.00", "deposit", day, { tender: "Simulated check" }));
    expect(t.status).toBe(400);
    expect(t.body.error).toBe("invalid");
    const card = await pay(w, e.agreementId, settled("100.00", "deposit", day, { reference: "4111111111111111" }));
    expect(card.status).toBe(400);
    expect(card.body.message).toBe(CARD_LIKE_MESSAGE);
    expect(card.body.field).toBe("reference");
    const cardTender = await pay(w, e.agreementId, settled("100.00", "deposit", day, { tender: "Card 4111111111111111" }));
    expect(cardTender.body.message).toBe(CARD_LIKE_MESSAGE);
    const extra = await pay(w, e.agreementId, settled("100.00", "deposit", day, { mode: "simulated" }));
    expect(extra.status).toBe(400);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 0, payments: 0 });

    const p = await approvedProject(w, false);
    const agreement = await prepareAgreement(w, p.versionId, [{ projectContactId: p.owner.projectContactId }]);
    const open = await pay(w, agreement.id, settled("100.00", "deposit", day));
    expect(open.status, JSON.stringify(open.body)).toBe(409);
    // No schedule is entered on this agreement: nothing to record against, so the answer says what to add (gates 2; the not-executed warning is in gates2-payments.test.ts).
    expect(open.body.error).toBe("no_schedule");
    const page = await ledger(w, p.projectId);
    expect(page.status).toBe(200);
    expect(page.body.agreement).toBeNull();
    expect(page.body.reason).toBe("no executed agreement on this project");
  });

  it("11. Crew and an Estimator get 403 on every payment route; another company's ids are 404", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    for (const m of [w.crewA, w.estimatorA]) {
      expect((await ledger(w, e.projectId, m)).status).toBe(403);
      expect((await postSchedule(w, e.agreementId, SPLIT, m)).status).toBe(403);
      expect((await pay(w, e.agreementId, settled("1.00", "deposit", day), m)).status).toBe(403);
      expect((await invoice(w, e.agreementId, "deposit", m)).status).toBe(403);
      expect((await w.request(m, "POST", `/api/inbound-events/${e.agreementId}/apply`, {})).status).toBe(403);
    }
    expect((await ledger(w, e.projectId, null)).status).toBe(401);
    expect((await ledger(w, e.projectId, w.ownerB)).status).toBe(404);
    expect((await postSchedule(w, e.agreementId, SPLIT, w.ownerB)).status).toBe(404);
    expect((await pay(w, e.agreementId, settled("1.00", "deposit", day), w.ownerB)).status).toBe(404);
    expect((await invoice(w, e.agreementId, "deposit", w.ownerB)).status).toBe(404);
    expect((await w.request(w.ownerB, "POST", `/api/inbound-events/${e.agreementId}/apply`, {})).status).toBe(404);
    expect((await counts(w, e.agreementId)).payments).toBe(0);
  });

  it("apply on a row that does not exist is 404", async () => {
    const r = await w.request(w.ownerA, "POST", "/api/inbound-events/00000000-0000-4000-8000-000000000000/apply", {});
    expect(r.status).toBe(404);
  });
});

describe.skipIf(!hasDatabase)("T14 ledger API: synthetic cap on", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14apic", { paymentSettings: syntheticPayments("t14apic", { depositRule: SYNTHETIC_CAP_ON }) });
  });
  afterAll(async () => w?.close());

  it("5. FX09-f: a deposit over the cap is 409 deposit_over_cap; one within it passes the check", async () => {
    const e = await executedAt(w, "10000.00");
    const over = await postSchedule(w, e.agreementId, SPLIT);
    expect(over.status, JSON.stringify(over.body)).toBe(409);
    expect([over.body.error, over.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.deposit_over_cap"]]); // gates 2: warns, writes nothing
    const ok = await postSchedule(w, e.agreementId, { deposit: "1000.00", progress: "5000.00", final: "4000.00" });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    expect(ok.body.schedule.capCheck).toBe("passed");
    const page = await ledger(w, e.projectId);
    expect(page.body.capNotice).toBeNull();
    const toomuch = await pay(w, e.agreementId, settled("1000.01", "deposit", await today(w)));
    expect(toomuch.status).toBe(409);
    expect([toomuch.body.error, toomuch.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.deposit_over_cap"]]);
  });

  it("work days: the synthetic CLK-9 gives a provisional deadline; a correction replaces a day; a replay is 200", async () => {
    const e = await withSchedule(w, { deposit: "1000.00", progress: "5000.00", final: "4000.00" });
    const day = await today(w);
    const k = key("wd");
    const a = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: k, day, note: "Tear-off" });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect(a.body.lien.lienDeadline.known).toBe(true);
    expect(a.body.lien.lienDeadlineLabel).toBe("provisional - counsel");
    const again = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: k, day, note: "Tear-off" });
    expect(again.status).toBe(200);
    expect(again.body.replayed).toBe(true);
    const reuse = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: k, day, note: "Other" });
    expect(reuse.status).toBe(409);
    const fix = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day, correctsId: a.body.workDay.id });
    expect(fix.status, JSON.stringify(fix.body)).toBe(201);
    expect((await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day: "2020-01-01" })).status).toBe(400);
  });
});

describe.skipIf(!hasDatabase)("T14 ledger API: seams on a second runtime and the resumer", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14apis", { paymentSettings: syntheticPayments("t14apis") });
  });
  afterAll(async () => w?.close());

  it("12. stopAfter received leaves a recorded row (202); the resumer applies it with its receipt, once", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const r2 = await runtimeOn(w, { paymentSettings: syntheticPayments("t14apis"), paymentSeams: { stopAfter: "received" } });
    try {
      const got = await r2.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/payments`, { idempotencyKey: key("pay"), ...settled("3000.00", "deposit", day) });
      expect(got.status, JSON.stringify(got.body)).toBe(202);
      expect(got.body.status).toBe("received");
    } finally {
      await r2.close();
    }
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 0, receipts: 0 });
    const page = await ledger(w, e.projectId);
    expect(page.body.waiting).toHaveLength(1);
    expect(page.body.summary.collected).toBe("0.00");
    const ran = await resumePayments(w.pool, w.requests);
    expect(ran.applied).toBeGreaterThanOrEqual(1);
    expect(await counts(w, e.agreementId)).toMatchObject({ inbound: 1, payments: 1, receipts: 1, moneyDeliveries: 1 });
    const after = await ledger(w, e.projectId);
    expect(after.body.summary.collected).toBe("3000.00");
    expect(after.body.waiting).toEqual([]);
    const again = await resumePayments(w.pool, w.requests);
    expect(again.applied).toBe(0);
    expect(await counts(w, e.agreementId)).toMatchObject({ payments: 1, receipts: 1 });
  });

  it("13. the simulated provider (seam on): a settled event applies, never counts and gets no receipt; a replay is a duplicate; a changed replay needs reconciliation", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const r2 = await runtimeOn(w, { paymentSettings: syntheticPayments("t14apis"), paymentSeams: { simulatedProvider: true } });
    try {
      const body = { agreementId: e.agreementId, eventId: `evt-${key("sim")}`, kind: "settled", amount: "3000.00", installment: "deposit", payerType: "homeowner", occurredOn: day };
      const a = await r2.request(w.ownerA, "POST", "/api/simulated-provider/events", body);
      expect(a.status, JSON.stringify(a.body)).toBe(201);
      expect(a.body.status).toBe("applied");
      const dup = await r2.request(w.ownerA, "POST", "/api/simulated-provider/events", body);
      expect(dup.status).toBe(200);
      expect(dup.body.status).toBe("duplicate");
      const changed = await r2.request(w.ownerA, "POST", "/api/simulated-provider/events", { ...body, amount: "2999.00" });
      expect(changed.status).toBe(202);
      expect(changed.body.status).toBe("needs_reconciliation");
      expect(changed.body.conflictsWith).toBe(a.body.inboundId);
      expect((await r2.request(w.crewA, "POST", "/api/simulated-provider/events", body)).status).toBe(403);
      const bad = await r2.request(w.ownerA, "POST", "/api/simulated-provider/events", { ...body, tender: "Check" });
      expect(bad.status).toBe(400);
    } finally {
      await r2.close();
    }
    const page = await ledger(w, e.projectId);
    expect(page.body.summary.collected).toBe("0.00");
    expect(page.body.summary.simulated).toBe("3000.00");
    expect(page.body.events[0]).toMatchObject({ mode: "simulated", modeLabel: "Simulated - not money" });
    // States kept apart: the conflict row is listed under conflicts only, never as a waiting row.
    expect(page.body.conflicts).toHaveLength(1);
    expect(page.body.conflicts[0]).toMatchObject({ conflictsWith: page.body.events[0].id, reason: "conflict: needs reconciliation" });
    expect(page.body.waiting).toEqual([]);
    expect(await counts(w, e.agreementId)).toMatchObject({ payments: 1, receipts: 0, moneyDeliveries: 0 });
  });

  it("14. POST /inbound-events/:id/apply applies a waiting row and answers its status", async () => {
    const e = await withSchedule(w);
    const day = await today(w);
    const r2 = await runtimeOn(w, { paymentSettings: syntheticPayments("t14apis"), paymentSeams: { stopAfter: "received" } });
    let inboundId: string;
    try {
      const got = await r2.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/payments`, { idempotencyKey: key("pay"), ...settled("500.00", "deposit", day) });
      inboundId = got.body.inboundId;
    } finally {
      await r2.close();
    }
    const done = await w.request(w.ownerA, "POST", `/api/inbound-events/${inboundId}/apply`, {});
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect(done.body).toMatchObject({ status: "applied", replayed: false, paymentEventId: inboundId });
    const again = await w.request(w.ownerA, "POST", `/api/inbound-events/${inboundId}/apply`, {});
    expect(again.body).toMatchObject({ status: "applied", replayed: true });
    expect(await counts(w, e.agreementId)).toMatchObject({ payments: 1, receipts: 1 });
  });
});
