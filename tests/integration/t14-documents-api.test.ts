import { createHash } from "node:crypto";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { agreementOf, localDay, setS49 } from "./agreement-helpers";
import { hasDatabase, type World } from "./helpers";
import { executedAt, invoice, ledger, pay, paymentApiWorld, postSchedule, settled, today } from "./payment-api-helpers";
import { key, syntheticPayments } from "./quote-helpers";
import { flat, pdfText } from "../pdf-text";

// T14 stage 3 (O9): the money documents and work days over HTTP. Every value is synthetic. A fresh executed agreement per test.

const INTERNAL = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/;

async function scheduled(w: World, total: string, split: { deposit: string; progress: string; final: string }) {
  const e = await executedAt(w, total);
  const s = await postSchedule(w, e.agreementId, split);
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  return e;
}

async function pdfOf(w: World, url: string) {
  const r = await w.fetchBytes(w.ownerA, url);
  expect(r.status).toBe(200);
  return { ...r, text: flat(pdfText(new Uint8Array(r.bytes))) };
}

describe.skipIf(!hasDatabase)("T14 documents API: money documents and work days", () => {
  let w: World;
  beforeAll(async () => {
    w = await paymentApiWorld("t14docapi");
  });
  afterAll(async () => w?.close());

  it("1. T14-PROG-1: the progress invoice, its PDF headers and text, replay and nothing_due", async () => {
    const e = await scheduled(w, "9250.00", { deposit: "925.00", progress: "2775.00", final: "5550.00" });
    const day = await today(w);
    const dep = await pay(w, e.agreementId, settled("925.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);

    const k = key("inv");
    const made = await invoice(w, e.agreementId, "progress", w.ownerA, k);
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body.document).toMatchObject({
      kind: "invoice", dueNow: "2775.00", paidToDate: "925.00", contract: "9250.00", number: null, numberUnknownReason: "NUM-1 format unset",
    });

    const pdf = await pdfOf(w, made.body.document.pdfUrl);
    const sha = createHash("sha256").update(pdf.bytes).digest("hex");
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("etag")).toBe(`"${sha}"`);
    expect(pdf.headers.get("x-rooftec-document-sha256")).toBe(sha);
    expect(pdf.headers.get("cache-control")).toContain("no-store");
    for (const s of ["$9,250.00", "$925.00", "$2,775.00", "Invoice number: not assigned", "You may ask us for a lien waiver for this payment."]) expect(pdf.text).toContain(s);
    expect(pdf.text).not.toMatch(INTERNAL);
    expect(pdf.text).not.toMatch(/simulated/i);

    const again = await invoice(w, e.agreementId, "progress", w.ownerA, k);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
    const nothing = await invoice(w, e.agreementId, "deposit");
    expect(nothing.status).toBe(409);
    expect(nothing.body.error).toBe("nothing_due");
  });

  it("2. the receipt PDF shows the tender and the remaining balance, never the reference", async () => {
    const e = await scheduled(w, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    const day = await today(w);
    const r = await pay(w, e.agreementId, settled("3000.00", "deposit", day, { tender: "Check 1042", reference: "REF-77" }));
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.receipt.paymentEventId).toBe(r.body.payment.id);
    const pdf = await pdfOf(w, r.body.receipt.pdfUrl);
    for (const s of ["Check 1042", "$3,000.00", "$7,000.00"]) expect(pdf.text).toContain(s);
    expect(pdf.text).not.toContain("REF-77");
    expect(pdf.text).not.toMatch(INTERNAL);
    const page = await ledger(w, e.projectId);
    const listed = page.body.documents.find((d: { kind: string; paymentEventId: string | null }) => d.kind === "receipt" && d.paymentEventId === r.body.payment.id);
    expect(listed?.id).toBe(r.body.receipt.id);
  });

  it("3. credit memos: credited total, exceeds_due, not_invoice, a printable reason, replay", async () => {
    const e = await scheduled(w, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    const day = await today(w);
    const inv = await invoice(w, e.agreementId, "deposit");
    expect(inv.status, JSON.stringify(inv.body)).toBe(201);
    expect(inv.body.document.dueNow).toBe("3000.00");
    const id = inv.body.document.id;
    const k = key("credit");
    const credit = (docId: string, amount: string, reason: string, kk = key("credit")) =>
      w.request(w.ownerA, "POST", `/api/payment-documents/${docId}/credit-memos`, { idempotencyKey: kk, amount, reason });

    const first = await credit(id, "500.00", "Goodwill adjustment", k);
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    const page = await ledger(w, e.projectId);
    expect(page.body.documents.find((d: { id: string }) => d.id === id).credited).toBe("500.00");

    const over = await credit(id, "2600.00", "Goodwill adjustment");
    expect(over.status).toBe(409);
    expect(over.body.error).toBe("exceeds_due"); // still a stop: credits past the installments invoiced cannot be shown by the ledger

    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const notInvoice = await credit(dep.body.receipt.id, "10.00", "Goodwill adjustment");
    expect(notInvoice.status).toBe(409);
    expect(notInvoice.body.error).toBe("not_invoice");

    const bad = await credit(id, "10.00", "Simulated");
    expect(bad.status, JSON.stringify(bad.body)).toBe(400);

    const again = await credit(id, "500.00", "Goodwill adjustment", k);
    expect(again.status, JSON.stringify(again.body)).toBe(200);
    expect(again.body.replayed).toBe(true);
  });

  it("4. S49 cleared: invoice and settled payment warn (payment_document.required_fields); restored, the invoice succeeds", async () => {
    const e = await scheduled(w, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    const day = await today(w);
    await setS49(w, w.ownerA, { legalName: null });
    try {
      const inv = await invoice(w, e.agreementId, "deposit");
      expect(inv.status, JSON.stringify(inv.body)).toBe(409);
      // Gates 2 (Carson, 2026-12-16): missing document fields warn; the paper prints "not set" once acknowledged (gates2-payments.test.ts).
      expect(inv.body.error).toBe("acknowledge_required");
      expect(inv.body.warnings[0]).toMatchObject({ key: "payment_document.required_fields", values: { missing: ["legal name"] } });
      const p = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
      expect(p.status, JSON.stringify(p.body)).toBe(409);
      expect(p.body.error).toBe("acknowledge_required");
    } finally {
      await setS49(w);
    }
    const ok = await invoice(w, e.agreementId, "deposit");
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
  });

  it("5. work days: CLK-9 unset is unknown; a synthetic CLK-9 gives a provisional deadline; a future day is refused", async () => {
    const e = await scheduled(w, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    const day = await today(w);
    const r = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/work-days`, { idempotencyKey: key("wd"), day });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.lien.lienDeadline).toEqual({ known: false, reason: "lien deadline days not set (CLK-9)" });
    const page = await ledger(w, e.projectId);
    expect(page.body.lien.lienDeadline).toEqual({ known: false, reason: "lien deadline days not set (CLK-9)" });

    const w2 = await paymentApiWorld("t14docapi2", { paymentSettings: syntheticPayments("t14docapi2") });
    try {
      const e2 = await scheduled(w2, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
      const d2 = await today(w2);
      const ok = await w2.request(w2.ownerA, "POST", `/api/agreements/${e2.agreementId}/work-days`, { idempotencyKey: key("wd"), day: d2 });
      expect(ok.status, JSON.stringify(ok.body)).toBe(201);
      const { rows } = await w2.pool.query<{ d: string }>(
        "select to_char((now() at time zone time_zone)::date + 120, 'YYYY-MM-DD') as d from agreement where id = $1",
        [e2.agreementId],
      );
      expect(ok.body.lien.lienDeadline).toEqual({ known: true, value: rows[0]!.d });
      expect(ok.body.lien.lienDeadlineLabel).toBe("provisional - counsel");
      const future = await w2.request(w2.ownerA, "POST", `/api/agreements/${e2.agreementId}/work-days`, { idempotencyKey: key("wd"), day: await localDay(w2, 1) });
      expect(future.status, JSON.stringify(future.body)).toBe(400);
    } finally {
      await w2.close();
    }
  });

  it("6. cancellation: refund owed stays unknown with a due day; no new settled payment; a full refund leaves nothing collected", async () => {
    const e = await scheduled(w, "10000.00", { deposit: "3000.00", progress: "3000.00", final: "4000.00" });
    const day = await today(w);
    const dep = await pay(w, e.agreementId, settled("3000.00", "deposit", day));
    expect(dep.status, JSON.stringify(dep.body)).toBe(201);
    const a = await agreementOf(w, e.projectId);
    const cancelled = await w.request(w.ownerA, "POST", `/api/agreements/${e.agreementId}/cancellation`, {
      customerSentAt: new Date(Date.now() - 600_000).toISOString(),
      receivedAt: new Date(Date.now() - 300_000).toISOString(),
      method: "hand_delivery",
      revision: a.agreement.revision,
    });
    expect(cancelled.status, JSON.stringify(cancelled.body)).toBe(200);

    const page = await ledger(w, e.projectId);
    expect(page.body.agreement.state).toBe("cancelled");
    expect(page.body.refund.owed).toEqual({ known: false, reason: "restocking and emergency-repair amounts not set; pending counsel" });
    expect(page.body.agreement.refundDueBy).toBeTruthy();
    expect(page.body.refund.dueBy).toEqual({ known: true, value: page.body.agreement.refundDueBy });

    const more = await pay(w, e.agreementId, settled("100.00", "progress", day));
    expect(more.status, JSON.stringify(more.body)).toBe(409);
    expect([more.body.error, more.body.warnings.map((x: { key: string }) => x.key)]).toEqual(["acknowledge_required", ["payment.record_not_executed"]]); // gates 2: warns

    const refund = await pay(w, e.agreementId, { kind: "refund", amount: "3000.00", relatesTo: dep.body.payment.id, payerType: "homeowner", occurredOn: day });
    expect(refund.status, JSON.stringify(refund.body)).toBe(201);
    const after = await ledger(w, e.projectId);
    expect(after.body.summary.collected).toBe("0.00");
  });
});
