import { describe, expect, it } from "vitest";

import {
  creditMemoFromJson,
  invoiceFromJson,
  paymentDocumentToCanonical,
  receiptFromJson,
} from "../src/canonical";
import { entered } from "../src/labels";
import { buildCreditMemo, buildInvoice, buildReceipt } from "../src/payment-document";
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
