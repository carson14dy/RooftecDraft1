import { describe, expect, it } from "vitest";

import { canonicalJson, invoiceFromJson, paymentDocumentToCanonical, receiptFromJson } from "../src/canonical";
import { entered } from "../src/labels";
import { buildCreditMemo, buildInvoice, buildReceipt, creditMemoLines, invoiceLines, receiptLines } from "../src/payment-document";
import { AT } from "./fixture-input";

const e = (v: string) => entered(v, "synthetic", AT);
const S49 = { legalName: e("Synthetic Roofing Co"), address: e("1 Synthetic Way, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const texts = (l: readonly { text: string }[]) => l.map((x) => x.text);
const inv = (over: Record<string, unknown> = {}) =>
  buildInvoice({
    s49: S49, customer: e("Pat Example"), property: e("100 Example Ave"), issuedDay: "2026-11-07", installment: "progress",
    dueUpon: e("delivery"), contract: 1_000_000n, paidToDate: 250_000n, dueNow: 300_000n, lienWaiver: "none", ...over,
  });
const rec = (over: Record<string, unknown> = {}) =>
  buildReceipt({
    s49: S49, customer: e("Pat Example"), property: e("100 Example Ave"),
    payment: { amount: 300_000n, receivedOn: "2026-11-08", tender: e("Check"), installment: "final" },
    paidToDate: 1_300_000n, remaining: 0n, ...over,
  });
const ok = (s: string) => /^[\x20-\x7e]*$/.test(s) && !/simulated|MNY-|CLK-|NUM-/i.test(s);

describe("T14 review: credits and overpayment on documents", () => {
  it("invoice prints credits between paid to date and due now", () => {
    const d = inv({ credits: 50_000n });
    const t = texts(invoiceLines(d));
    const i = t.indexOf("Paid to date: $2,500.00");
    expect(t[i + 1]).toBe("Credits applied: $500.00");
    expect(t[i + 2]).toBe("Due now: $3,000.00");
    expect(canonicalJson(d)).toContain('"credits":{"$n":"50000"}');
    expect(invoiceFromJson(paymentDocumentToCanonical(d))).toEqual(d);
  });
  it("zero credits equals a build without the input", () => {
    const a = inv({ credits: 0n });
    const b = inv();
    expect(canonicalJson(a)).toBe(canonicalJson(b));
    expect(texts(invoiceLines(a))).toEqual(texts(invoiceLines(b)));
    expect("credits" in a.amounts).toBe(false);
  });
  it("refuses overflow and negative credits", () => {
    expect(() => inv({ credits: 460_000n })).toThrow(RangeError);
    expect(() => inv({ credits: -1n })).toThrow(RangeError);
    expect(() => inv({ credits: 450_000n })).not.toThrow();
  });
  it("receipt prints overpaid after remaining", () => {
    const d = rec({ overpaid: 300_000n });
    const t = texts(receiptLines(d));
    const i = t.indexOf("Remaining: $0.00");
    expect(i).toBeGreaterThan(0);
    expect(t[i + 1]).toBe("Paid over the contract total: $3,000.00");
    expect(receiptFromJson(paymentDocumentToCanonical(d))).toEqual(d);
  });
  it("receipt prints credits and refuses bad combinations", () => {
    const d = rec({ credits: 50_000n, paidToDate: 300_000n, remaining: 650_000n });
    const t = texts(receiptLines(d));
    expect(t[t.indexOf("Paid to date: $3,000.00") + 1]).toBe("Credits applied: $500.00");
    expect(receiptFromJson(paymentDocumentToCanonical(d))).toEqual(d);
    expect(() => rec({ remaining: 1n, overpaid: 1n })).toThrow(RangeError);
    expect(() => rec({ overpaid: -1n })).toThrow(RangeError);
    expect(() => rec({ credits: -1n })).toThrow(RangeError);
    const plain = rec();
    expect("overpaid" in plain.amounts || "credits" in plain.amounts).toBe(false);
  });
  it("decoders refuse zero, negative and unknown keys", () => {
    const base = canonicalJson(inv({ credits: 50_000n }));
    expect(() => invoiceFromJson(base.replace('"credits":{"$n":"50000"}', '"credits":{"$n":"0"}'))).toThrow();
    expect(() => invoiceFromJson(base.replace('"credits":{"$n":"50000"}', '"credits":{"$n":"-5"}'))).toThrow();
    expect(() => invoiceFromJson(base.replace('"credits":', '"bonus":'))).toThrow();
    const r = canonicalJson(rec({ overpaid: 300_000n }));
    expect(() => receiptFromJson(r.replace('"overpaid":{"$n":"300000"}', '"overpaid":{"$n":"0"}'))).toThrow();
    expect(() => receiptFromJson(r.replace('"overpaid":', '"owed":'))).toThrow();
  });
  it("credit memo states what the credit does; new wording is plain ASCII", () => {
    const m = buildCreditMemo({ s49: S49, customer: e("Pat Example"), issuedDay: "2026-11-09", invoiceRef: { issuedOn: "2026-11-07", installment: "deposit" }, amount: 50_000n, reason: e("Correction") });
    const t = texts(creditMemoLines(m));
    expect(t[t.findIndex((x) => x.startsWith("Credit: ")) + 1]).toBe("This credit lowers the balance owed.");
    for (const x of [...texts(invoiceLines(inv({ credits: 1n }))), ...texts(receiptLines(rec({ credits: 1n, overpaid: 1n }))), ...t]) expect(ok(x)).toBe(true);
  });
});
