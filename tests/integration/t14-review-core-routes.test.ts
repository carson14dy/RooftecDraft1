import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { counts, executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today, type ExecutedAt } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review, core routes (findings F1, F2, F8, F14, F17, F19): small route rules in server/payments.ts and quotes.ts.
// The contract is $10,000.00 split 3000.00 / 3000.00 / 4000.00. Every value is synthetic.

const SPLIT = { deposit: "3000.00", progress: "3000.00", final: "4000.00" };

/** Cancel an executed agreement the way the Agreement screen does (hand delivery, both times in the past). */
async function cancel(w: World, e: ExecutedAt) {
  const page = await agreementOf(w, e.projectId);
  return w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
    customerSentAt: new Date(Date.now() - 3600_000).toISOString(),
    receivedAt: new Date(Date.now() - 1800_000).toISOString(),
    method: "hand_delivery",
    note: "Synthetic: the customer cancelled by hand",
    revision: page.agreement.revision,
  });
}

async function currentScheduleId(w: World, agreementId: string): Promise<string | null> {
  const { rows } = await w.pool.query<{ id: string }>("select id from payment_schedule where agreement_id = $1 order by schedule_number desc limit 1", [agreementId]);
  return rows[0]?.id ?? null;
}

describe.skipIf(!hasDatabase)("T14 review core routes: F1 refund owed after a received payment on a cancelled agreement", () => {
  let held: World;
  let plain: World;
  beforeAll(async () => {
    held = await paymentApiWorld("rvroutesh", { paymentSeams: { stopAfter: "received" } });
    plain = await paymentApiWorld("rvroutesp");
  });
  afterAll(async () => {
    await held?.close();
    await plain?.close();
  });

  it("F1a: a settled payment received but not applied keeps the refund owed unknown after cancellation", async () => {
    const e = await executedAt(held, "10000.00");
    expect((await postSchedule(held, e.agreementId, SPLIT)).status).toBe(201);
    const rec = await pay(held, e.agreementId, settled("3000.00", "deposit", await today(held)));
    expect(rec.status, JSON.stringify(rec.body)).toBe(202);
    const c = await cancel(held, e);
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    const page = await ledger(held, e.projectId);
    expect(page.body.agreement.state).toBe("cancelled");
    expect(page.body.refund.owed.known).toBe(false);
  });

  it("F1b: a pending deposit applied before cancellation keeps the refund owed unknown", async () => {
    const e = await executedAt(plain, "10000.00");
    expect((await postSchedule(plain, e.agreementId, SPLIT)).status).toBe(201);
    const p = await pay(plain, e.agreementId, settled("3000.00", "deposit", await today(plain), { kind: "pending" }));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    expect((await cancel(plain, e)).status).toBe(200);
    const page = await ledger(plain, e.projectId);
    expect(page.body.summary.pending).toBe("3000.00");
    expect(page.body.refund.owed.known).toBe(false);
  });

  it("F1c: a cancelled agreement with nothing collected owes a known $0.00", async () => {
    const e = await executedAt(plain, "10000.00");
    expect((await postSchedule(plain, e.agreementId, SPLIT)).status).toBe(201);
    expect((await cancel(plain, e)).status).toBe(200);
    const page = await ledger(plain, e.projectId);
    expect(page.body.refund.owed).toEqual({ known: true, value: "0.00" });
  });
});

describe.skipIf(!hasDatabase)("T14 review core routes: F2 credit memos in the summary", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvroutesc");
  });
  afterAll(async () => w?.close());

  it("F2: the summary and each installment carry the credited amount", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const { rows } = await w.pool.query<{ id: string }>("select id from payment_document where agreement_id = $1 and kind = 'invoice'", [e.agreementId]);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${rows[0]!.id}/credit-memos`, { idempotencyKey: key("memo"), amount: "500.00", reason: "Goodwill adjustment" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const page = await ledger(w, e.projectId);
    expect(page.body.summary.credited).toBe("500.00");
    expect(page.body.summary.perInstallment.deposit.credited).toBe("500.00");
    expect(page.body.summary.receivable).toBe("2500.00");
  });
});

describe.skipIf(!hasDatabase)("T14 review core routes: F8 occurredOn is a day from the agreement's first day to today", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvroutesd");
  });
  afterAll(async () => w?.close());

  it("F8: a future day and a day before the agreement are refused and store nothing; today is accepted", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    const future = await pay(w, e.agreementId, settled("100.00", "deposit", "2099-01-01"));
    expect(future.status, JSON.stringify(future.body)).toBe(400);
    expect(future.body.error).toBe("invalid");
    expect(future.body.message).toMatch(/occurredOn/);
    const past = await pay(w, e.agreementId, settled("100.00", "deposit", "2000-01-01"));
    expect(past.status, JSON.stringify(past.body)).toBe(400);
    expect(past.body.message).toMatch(/occurredOn/);
    expect((await counts(w, e.agreementId)).inbound).toBe(0);
    const ok = await pay(w, e.agreementId, settled("100.00", "deposit", await today(w)));
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });
});

describe.skipIf(!hasDatabase)("T14 review core routes: F14 a client key cannot take the receipt key space", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvroutesr", { paymentSeams: { stopAfter: "received" } });
  });
  afterAll(async () => w?.close());

  it("F14: an invoice posted with a receipt key is refused, and the received payment still applies", async () => {
    const e = await executedAt(w, "10000.00");
    expect((await postSchedule(w, e.agreementId, SPLIT)).status).toBe(201);
    const rec = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(rec.status, JSON.stringify(rec.body)).toBe(202);
    const inboundId = rec.body.inboundId as string;
    const bad = await invoice(w, e.agreementId, "progress", w.ownerA, `receipt:${inboundId}`);
    expect(bad.status, JSON.stringify(bad.body)).toBe(400);
    expect(bad.body.error).toBe("invalid");
    expect(bad.body.message).toMatch(/receipt:/);
    const applied = await w.request(w.ownerA, "POST", `/api/inbound-events/${inboundId}/apply`);
    expect(applied.body.status, JSON.stringify(applied.body)).toBe("applied");
  });
});

describe.skipIf(!hasDatabase)("T14 review core routes: F17 schedule concurrency token", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvroutest");
  });
  afterAll(async () => w?.close());

  it("F17: expectedCurrentScheduleId null on an agreement that has a schedule is 409 schedule_moved; the current id is accepted", async () => {
    const e = await executedAt(w, "10000.00");
    const first = await postSchedule(w, e.agreementId, SPLIT);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const stale = await postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "4000.00", final: "4000.00" }, w.ownerA, { expectedCurrentScheduleId: null });
    expect(stale.status, JSON.stringify(stale.body)).toBe(409);
    expect(stale.body.error).toBe("schedule_moved");
    const current = await currentScheduleId(w, e.agreementId);
    expect(current).not.toBeNull();
    const fresh = await postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "4000.00", final: "4000.00" }, w.ownerA, { expectedCurrentScheduleId: current });
    expect(fresh.status, JSON.stringify(fresh.body)).toBe(201);
  });

  it("concurrent: two posts with expected null on a fresh agreement give one 201 and one 409 schedule_moved, one row", async () => {
    const e = await executedAt(w, "10000.00");
    const a = postSchedule(w, e.agreementId, SPLIT, w.ownerA, { expectedCurrentScheduleId: null });
    const b = postSchedule(w, e.agreementId, { deposit: "2000.00", progress: "4000.00", final: "4000.00" }, w.ownerA, { expectedCurrentScheduleId: null });
    const [ra, rb] = await Promise.all([a, b]);
    expect([ra.status, rb.status].sort()).toEqual([201, 409]);
    const loser = ra.status === 409 ? ra : rb;
    expect(loser.body.error).toBe("schedule_moved");
    const { rows } = await w.pool.query<{ n: string }>("select count(*)::text as n from payment_schedule where agreement_id = $1", [e.agreementId]);
    expect(rows[0]!.n).toBe("1");
  });
});

describe.skipIf(!hasDatabase)("T14 review core routes: F19 schedule body shape", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("rvroutesb");
  });
  afterAll(async () => w?.close());

  it("F19: a non-object dueOn or dueUpon and an unknown key are refused; the normal body is accepted", async () => {
    const e = await executedAt(w, "10000.00");
    const dueOnString = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { dueOn: "2026-12-01" });
    expect(dueOnString.status, JSON.stringify(dueOnString.body)).toBe(400);
    expect(dueOnString.body.message).toBe("dueOn is an object with deposit, progress and final days.");
    const dueUponArray = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { dueUpon: ["At signing"] });
    expect(dueUponArray.status, JSON.stringify(dueUponArray.body)).toBe(400);
    expect(dueUponArray.body.message).toBe("dueUpon is an object with deposit, progress and final text.");
    const unknownKey = await postSchedule(w, e.agreementId, SPLIT, w.ownerA, { mode: "x" });
    expect(unknownKey.status, JSON.stringify(unknownKey.body)).toBe(400);
    expect(unknownKey.body.message).toBe("Unexpected field: mode.");
    expect((await counts(w, e.agreementId)).inbound).toBe(0);
    const ok = await postSchedule(w, e.agreementId, SPLIT);
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });
});
