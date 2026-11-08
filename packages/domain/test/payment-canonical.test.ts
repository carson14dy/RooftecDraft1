import { describe, expect, it } from "vitest";

import {
  creditMemoFromJson,
  invoiceFromJson,
  paymentDocumentToCanonical,
  receiptFromJson,
} from "../src/canonical";
import { entered } from "../src/labels";
import { LIEN_WAIVER_LINE, buildCreditMemo, buildInvoice, buildReceipt } from "../src/payment-document";
import { TAXES_TERM } from "../src/quote-document";
import { AT } from "./fixture-input";

const e = (v: string) => entered(v, "company record", AT);
const S49 = {
  legalName: e("Synthetic Roofing Co"),
  address: e("1 Synthetic Way, Sioux Falls, SD 57104"),
  cityLicense: null,
  exciseLicense: null,
};

const invoice = buildInvoice({
  s49: S49,
  customer: e("Pat Example"),
  property: e("2 Example Street, Sioux Falls, SD 57104"),
  issuedDay: "2026-11-07",
  installment: "progress",
  dueUpon: e("start of tear-off"),
  contract: 925_000n,
  paidToDate: 92_500n,
  dueNow: 277_500n,
  lienWaiver: "progress",
});
const receipt = buildReceipt({
  s49: S49,
  customer: e("Pat Example"),
  property: e("2 Example Street, Sioux Falls, SD 57104"),
  payment: { amount: 277_500n, receivedOn: "2026-11-08", tender: e("check"), installment: "progress" },
  paidToDate: 370_000n,
  remaining: 555_000n,
});
const memo = buildCreditMemo({
  s49: S49,
  customer: e("Pat Example"),
  issuedDay: "2026-11-09",
  invoiceRef: { issuedOn: "2026-11-07", installment: "progress" },
  amount: 10_000n,
  reason: e("Priced a vent twice"),
});

const inv = paymentDocumentToCanonical(invoice);
const rec = paymentDocumentToCanonical(receipt);
const cm = paymentDocumentToCanonical(memo);
const insertFirst = (t: string) => `{"extra":1,${t.slice(1)}`;

describe("payment document canonical form (T14)", () => {
  it("round-trips each document with bigint amounts", () => {
    expect(invoiceFromJson(inv)).toEqual(invoice);
    expect(receiptFromJson(rec)).toEqual(receipt);
    expect(creditMemoFromJson(cm)).toEqual(memo);
    expect(typeof invoiceFromJson(inv).amounts.dueNow).toBe("bigint");
    expect(typeof receiptFromJson(rec).amounts.received).toBe("bigint");
    expect(typeof creditMemoFromJson(cm).amount).toBe("bigint");
  });

  it("refuses what is not exactly the stored form", () => {
    expect(() => invoiceFromJson(insertFirst(inv))).toThrow(/unexpected key/);
    expect(() => invoiceFromJson(inv.replace("rooftec.invoice/1", "rooftec.invoice/2"))).toThrow(/not one of/);
    expect(() => invoiceFromJson(` ${inv}`)).toThrow(/canonical form/);
    expect(() => invoiceFromJson(inv.replace('"dueNow":{"$n":"277500"}', '"dueNow":277500'))).toThrow(/not a whole number/);
    expect(() => invoiceFromJson(inv.replace('"dueNow":{"$n":"277500"}', '"dueNow":{"$n":"0"}'))).toThrow(/not more than 0/);
    expect(() => invoiceFromJson(inv.replace('"paidToDate":{"$n":"92500"}', '"paidToDate":{"$n":"900000"}'))).toThrow(/exceed/);
    expect(() => invoiceFromJson(inv.replace("2026-11-07", "Nov 7"))).toThrow(/YYYY-MM-DD/);
    expect(() => invoiceFromJson(inv.replace('"number":null', '"number":"INV-1"'))).toThrow(/not one of/);
    expect(() => invoiceFromJson(inv.replace('"installment":"progress"', '"installment":"retainage"'))).toThrow(/not one of/);
  });

  it("refuses a lien waiver point that does not fit the installment, and terms that do not match it", () => {
    const base = { s49: S49, customer: e("Pat Example"), property: e("2 Example Street, Sioux Falls, SD 57104"), issuedDay: "2026-11-07", dueUpon: e("start of tear-off"), contract: 925_000n, paidToDate: 0n, dueNow: 277_500n };
    const enc = (installment: "deposit" | "progress" | "final", lienWaiver: "none" | "progress" | "final") => paymentDocumentToCanonical(buildInvoice({ ...base, installment, lienWaiver }));
    // every built combination round-trips
    for (const [k, w] of [["deposit", "none"], ["progress", "none"], ["progress", "progress"], ["final", "none"], ["final", "final"]] as const) {
      const built = buildInvoice({ ...base, installment: k, lienWaiver: w });
      expect(invoiceFromJson(paymentDocumentToCanonical(built))).toEqual(built);
    }
    const dep = enc("deposit", "none");
    expect(() => invoiceFromJson(dep.replace('"lienWaiver":"none"', '"lienWaiver":"progress"'))).toThrow(/lien waiver/);
    const prog = enc("progress", "progress");
    expect(() => invoiceFromJson(prog.replace('"lienWaiver":"progress"', '"lienWaiver":"final"'))).toThrow(/lien waiver/);
    const fin = enc("final", "final");
    expect(() => invoiceFromJson(fin.replace('"lienWaiver":"final"', '"lienWaiver":"progress"'))).toThrow(/lien waiver/);
    const taxes = JSON.stringify(TAXES_TERM);
    const line = JSON.stringify(LIEN_WAIVER_LINE);
    expect(prog).toContain(`"terms":[${taxes},${line}]`);
    expect(() => invoiceFromJson(prog.replace(`"terms":[${taxes},${line}]`, `"terms":[${taxes}]`))).toThrow(/terms/);
    expect(() => invoiceFromJson(prog.replace(`"terms":[${taxes},${line}]`, `"terms":[${line},${taxes}]`))).toThrow(/terms/);
    expect(() => invoiceFromJson(prog.replace(`"terms":[${taxes},${line}]`, `"terms":[${taxes},${line},"Extra"]`))).toThrow(/terms/);
    expect(() => invoiceFromJson(dep.replace(`"terms":[${taxes}]`, `"terms":[${taxes},${line}]`))).toThrow(/terms/);
    expect(() => invoiceFromJson(dep.replace(`"terms":[${taxes}]`, `"terms":[]`))).toThrow(/terms/);
  });

  it("refuses another document's text and a receipt that received more than was paid", () => {
    expect(() => receiptFromJson(inv)).toThrow();
    expect(() => creditMemoFromJson(inv)).toThrow();
    expect(() => invoiceFromJson(rec)).toThrow();
    const bad = rec.replace('"paidToDate":{"$n":"370000"}', '"paidToDate":{"$n":"100000"}');
    expect(() => receiptFromJson(bad)).toThrow(/exceed|received/);
  });

  it("refuses to encode a document of another schema", () => {
    expect(() => paymentDocumentToCanonical({ schema: "rooftec.contract/1" } as never)).toThrow(TypeError);
  });
});
