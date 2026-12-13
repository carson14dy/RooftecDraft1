import { buildCreditMemo, buildInvoice, buildReceipt, entered } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { HttpError } from "../../server/authorize";
import { documentText } from "../../server/payment-documents";
import { renderPaymentPdf } from "../../server/payment-pdf";
import { flat, pdfText } from "../pdf-text";

// T14 (P4, P18, R8, C.2): the payment PDFs and the text guard. Synthetic values only.

const AT = "2026-11-06T15:00:00Z";
const e = (v: string) => entered(v, "synthetic", AT);
const S49 = { legalName: e("Synthetic Roofing Co"), address: e("1 Synthetic Way, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const base = { s49: S49, customer: e("Pat Example"), property: e("100 Example Ave, Sioux Falls, SD 57104") };

const invoice = () =>
  buildInvoice({ ...base, issuedDay: "2026-11-07", installment: "progress", dueUpon: e("shingle delivery"), contract: 925_000n, paidToDate: 92_500n, dueNow: 277_500n, lienWaiver: "progress" });
const receipt = () =>
  buildReceipt({ ...base, payment: { amount: 300_000n, receivedOn: "2026-11-08", tender: e("Check 1042"), installment: "deposit" }, paidToDate: 300_000n, remaining: 700_000n });
const memo = () =>
  buildCreditMemo({ s49: S49, customer: e("Pat Example"), issuedDay: "2026-11-09", invoiceRef: { issuedOn: "2026-11-07", installment: "deposit" }, amount: 50_000n, reason: e("Billing correction") });

describe("T14: payment PDFs", () => {
  it("renders the same bytes twice, as a PDF", () => {
    const a = renderPaymentPdf(invoice());
    const b = renderPaymentPdf(invoice());
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(Buffer.from(a).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("the progress invoice prints its figures, the number line and the lien waiver line, and nothing internal", () => {
    const text = flat(pdfText(renderPaymentPdf(invoice())));
    for (const s of ["$9,250.00", "$925.00", "$2,775.00", "Invoice number: not assigned", "You may ask us for a lien waiver for this payment."]) expect(text).toContain(s);
    expect(text).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
    expect(text).not.toMatch(/simulated/i);
  });

  it("a receipt and a credit memo render with their own titles and no internal text", () => {
    const r = flat(pdfText(renderPaymentPdf(receipt())));
    expect(r).toContain("Check 1042");
    expect(r).toContain("Receipt - page 1 of 1");
    const m = flat(pdfText(renderPaymentPdf(memo())));
    expect(m).toContain("Billing correction");
    expect(m).toContain("Credit memo - page 1 of 1");
    expect(flat(pdfText(renderPaymentPdf(invoice())))).toContain("Invoice - page 1 of 2");
    for (const t of [r, m]) {
      expect(t).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
      expect(t).not.toMatch(/simulated/i);
    }
  });
});

describe("T14: documentText", () => {
  const refused = (v: string, field = "tender") => {
    try {
      documentText(v, field);
    } catch (err) {
      expect(err).toBeInstanceOf(HttpError);
      expect((err as HttpError).status).toBe(400);
      return (err as HttpError).message;
    }
    throw new Error("expected a refusal");
  };

  it("passes ordinary text, trimmed", () => {
    expect(documentText("  Check 1042 ", "tender")).toBe("Check 1042");
  });
  it("refuses empty text, the word simulated, a constant ID and an unprintable character", () => {
    expect(refused("   ")).toContain("tender is required");
    expect(refused("Simulated check")).toContain("simulated");
    expect(refused("per MNY-7")).toContain("constant ID");
    expect(refused("bad\u0007text")).toContain("tender");
  });
});
