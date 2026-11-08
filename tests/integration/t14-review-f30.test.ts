import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { key } from "./quote-helpers";

// T14 review F30: the payment PDF route's response headers (nosniff, inline filename, private no-store). Synthetic values.

describe.skipIf(!hasDatabase)("T14 review F30: payment PDF headers", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14rf30");
  });
  afterAll(async () => w?.close());

  it("serves the invoice, receipt and credit memo inline, private, no-store and nosniff", async () => {
    const e = await executedAt(w, "10000.00");
    const s = await postSchedule(w, e.agreementId, { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", await today(w)));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const inv = await invoice(w, e.agreementId, "progress");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    const memo = await w.request(w.ownerA, "POST", `/api/payment-documents/${inv.body.document.id}/credit-memos`, { idempotencyKey: key("credit"), amount: "75.00", reason: "Goodwill" });
    expect(memo.status, JSON.stringify(memo.body)).toBe(201);
    const urls: [string, string][] = [
      ["invoice", inv.body.document.pdfUrl],
      ["receipt", dep.body.receipt.pdfUrl],
      ["credit-memo", memo.body.document.pdfUrl],
    ];
    for (const [kind, url] of urls) {
      const r = await w.fetchBytes(w.ownerA, url);
      expect(r.status, kind).toBe(200);
      expect(r.headers.get("content-type"), kind).toBe("application/pdf");
      expect(r.headers.get("x-content-type-options"), kind).toBe("nosniff");
      expect(r.headers.get("content-disposition"), kind).toMatch(/^inline; filename="(invoice|receipt|credit-memo)-[0-9a-f]{8}\.pdf"$/);
      expect(r.headers.get("content-disposition"), kind).toContain(`filename="${kind}-`);
      const cc = r.headers.get("cache-control") ?? "";
      expect(cc, kind).toContain("private");
      expect(cc, kind).toContain("no-store");
    }
  });
});
