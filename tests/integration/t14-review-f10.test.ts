import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";

// T14 review F10: the Agreement page's payments object carries the agreement state. Synthetic values only.

describe.skipIf(!hasDatabase)("T14 review F10: payments state on the Agreement page", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14rf10");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("executed, then cancelled", async () => {
    const e = await executedAt(w, "9250.00");
    expect((await postSchedule(w, e.agreementId, { deposit: "925.00", progress: "2775.00", final: "5550.00" })).status).toBe(201);
    const p = await pay(w, e.agreementId, settled("925.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const before = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/agreement`);
    expect(before.body.payments).toEqual({ collected: "925.00", outstanding: "8325.00", refunded: "0.00", reversed: "0.00", state: "executed" });
    const a = await agreementOf(w, e.projectId);
    const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a.agreement.revision,
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);
    const after = await w.request(w.ownerA, "GET", `/api/projects/${e.projectId}/agreement`);
    expect(after.body.payments).toEqual({ collected: "925.00", outstanding: "8325.00", refunded: "0.00", reversed: "0.00", state: "cancelled" });
  });
});
