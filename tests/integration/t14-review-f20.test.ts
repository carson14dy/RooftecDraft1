import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, ledger, paymentApiWorld, pay, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review F20: a credit memo on a sent invoice is accepted after the agreement is cancelled. Synthetic values only.

describe.skipIf(!hasDatabase)("T14 review F20: credit memo on a cancelled agreement", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14rf20");
  }, 120_000);
  afterAll(async () => {
    await w?.close();
  });

  it("issues a credit memo against an invoice after cancellation and lists it", async () => {
    const e = await executedAt(w, "9250.00");
    const s = await postSchedule(w, e.agreementId, { deposit: "925.00", progress: "2775.00", final: "5550.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const p = await pay(w, e.agreementId, settled("925.00", "deposit", await today(w)));
    expect(p.status, JSON.stringify(p.body)).toBe(201);
    const inv = await invoice(w, e.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const invoiceId = inv.body.document.id as string;

    const a = await agreementOf(w, e.projectId);
    const c = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a.agreement.revision,
    });
    expect(c.status, JSON.stringify(c.body)).toBe(200);
    expect(c.body.agreement.state).toBe("cancelled");

    const m = await w.request(w.ownerA, "POST", `/api/payment-documents/${invoiceId}/credit-memos`, { idempotencyKey: key("memo"), amount: "75.00", reason: "Goodwill" });
    expect(m.status, JSON.stringify(m.body)).toBe(201);
    const page = await ledger(w, e.projectId);
    expect(page.status).toBe(200);
    expect(JSON.stringify(page.body.documents)).toContain("credit_memo");
    expect(page.body.documents.filter((d: { kind: string }) => d.kind === "credit_memo")).toHaveLength(1);
  });
});
