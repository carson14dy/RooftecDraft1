import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, paymentApiWorld, postSchedule, pay, settled, today } from "./payment-api-helpers";
import { key, SYNTHETIC_CAP_ON, syntheticPayments } from "./quote-helpers";

// T14 review F21: the server's refusals print grouped dollars like the rest of the page.

describe.skipIf(!hasDatabase)("T14 review F21: grouped dollars in refusals", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14f21");
  });
  afterAll(async () => w?.close());

  it("sum_mismatch prints $9,249.99 and $9,250.00", async () => {
    const e = await executedAt(w, "9250.00");
    const r = await postSchedule(w, e.agreementId, { deposit: "925.00", progress: "2775.00", final: "5549.99" });
    expect(r.status, JSON.stringify(r.body)).toBe(400);
    expect(r.body.error).toBe("sum_mismatch");
    expect(r.body.message).toContain("$9,249.99");
    expect(r.body.message).toContain("$9,250.00");
    expect(r.body.message).not.toContain("$9249.99");
  });

  it("exceeds_due on the schedule's installments prints a grouped figure", async () => {
    const e = await executedAt(w, "9250.00");
    const s = await postSchedule(w, e.agreementId, { deposit: "925.00", progress: "2775.00", final: "5550.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const day = await today(w);
    expect((await pay(w, e.agreementId, settled("925.00", "deposit", day))).status).toBe(201);
    const inv = await invoice(w, e.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, {
      idempotencyKey: key("credit"), amount: "3000.00", reason: "Goodwill adjustment",
    });
    expect(memo.status, JSON.stringify(memo.body)).toBe(409);
    // Gates 2 (Carson, 2026-12-16): credits past what is due warn; the sentence still prints the grouped figure.
    expect([memo.body.error, memo.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.credit_exceeds_due"]]);
    expect(memo.body.message).toContain("$2,775.00");
    expect(memo.body.message).not.toContain("$2775.00");
  });
});

describe.skipIf(!hasDatabase)("T14 review F21: grouped dollars in the deposit cap refusal", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14f21c", { paymentSettings: syntheticPayments("t14f21c", { depositRule: SYNTHETIC_CAP_ON }) });
  });
  afterAll(async () => w?.close());

  it("deposit_over_cap prints the cap as $1,000.00", async () => {
    const e = await executedAt(w, "10000.00");
    const r = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(r.status, JSON.stringify(r.body)).toBe(409);
    expect([r.body.error, r.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.deposit_over_cap"]]); // gates 2: warns
    expect(r.body.message).toContain("the cap of $1,000.00 ");
    expect(r.body.message).not.toContain("$1000.00");
  });
});
