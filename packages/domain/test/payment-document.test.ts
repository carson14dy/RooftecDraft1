import { describe, expect, it } from "vitest";

import { VERSION_COST_KEYS } from "../../../server/draft-quote";
import { canonicalJson } from "../src/canonical";
import { entered, inferred } from "../src/labels";
import {
  type CreditMemoDocument,
  PaymentDocumentError,
  buildCreditMemo,
  buildInvoice,
  buildReceipt,
  creditMemoLines,
  formatDocumentBalance,
  invoiceLines,
  paymentDocumentLines,
  receiptLines,
} from "../src/payment-document";
import { TAXES_TERM, formatDocumentMoney } from "../src/quote-document";
import { known } from "../src/unknown";
import { AT } from "./fixture-input";

const e = (v: string) => entered(v, "synthetic", AT);
const SET = {
  legalName: e("Synthetic Roofing Co"),
  address: e("1 Synthetic Way, Sioux Falls, SD 57104"),
  cityLicense: null,
  exciseLicense: null,
};
const joined = (lines: readonly { text: string }[]) => lines.map((l) => l.text).join("\n");

const invoiceInput = (over: Record<string, unknown> = {}) => ({
  s49: SET,
  customer: e("Pat Example"),
  property: e("100 Example Ave, Sioux Falls, SD 57104"),
  issuedDay: "2026-11-07",
  installment: "progress" as const,
  dueUpon: e("shingle delivery"),
  contract: 925_000n,
  paidToDate: 92_500n,
  dueNow: 277_500n,
  lienWaiver: "progress" as const,
  ...over,
});
const receiptInput = (over: Record<string, unknown> = {}) => ({
  s49: SET,
  customer: e("Pat Example"),
  property: e("100 Example Ave, Sioux Falls, SD 57104"),
  payment: { amount: 300_000n, receivedOn: "2026-11-08", tender: e("Check") as ReturnType<typeof e> | null, installment: "deposit" as const },
  paidToDate: 300_000n,
  remaining: 700_000n,
  ...over,
});
const memoInput = (over: Record<string, unknown> = {}) => ({
  s49: SET,
  customer: e("Pat Example"),
  issuedDay: "2026-11-09",
  invoiceRef: { issuedOn: "2026-11-07", installment: "deposit" as const },
  amount: 50_000n,
  reason: e("Synthetic: billing correction"),
  ...over,
});

describe("payment documents (T14)", () => {
  it("T14-PROG-1: a progress invoice prints its figures, number line, lien waiver and footnote", () => {
    const text = joined(invoiceLines(buildInvoice(invoiceInput())));
    for (const s of [
      "Contract total: $9,250.00",
      "Paid to date: $925.00",
      "Due now: $2,775.00",
      "Number: not yet assigned",
      "Lien waiver: to be attached - pending counsel",
      TAXES_TERM,
      "Lines marked pending counsel are not reviewed by counsel and are not final terms.",
      "City license no.: not set",
    ]) {
      expect(text).toContain(s);
    }
  });

  it("a deposit invoice with nothing paid prints $0.00 and no lien waiver or footnote", () => {
    const d = buildInvoice(invoiceInput({ installment: "deposit", paidToDate: 0n, dueNow: 277_500n, lienWaiver: "none" }));
    const text = joined(invoiceLines(d));
    expect(text).toContain("Paid to date: $0.00");
    expect(text).not.toContain("Lien waiver");
    expect(text).not.toContain("not reviewed by counsel");
    expect(d.terms).toEqual([TAXES_TERM]);
  });

  it("formatDocumentBalance prints zero and refuses a negative; formatDocumentMoney still refuses zero", () => {
    expect(formatDocumentBalance(0n)).toBe("$0.00");
    expect(formatDocumentBalance(123_456n)).toBe("$1,234.56");
    expect(() => formatDocumentBalance(-1n)).toThrow(RangeError);
    expect(() => formatDocumentMoney(known(0n))).toThrow(RangeError);
  });

  it("S49 legal name and address are required by all three builders", () => {
    const builders = [
      (s49: typeof SET) => buildInvoice(invoiceInput({ s49 })),
      (s49: typeof SET) => buildReceipt(receiptInput({ s49 })),
      (s49: typeof SET) => buildCreditMemo(memoInput({ s49 })),
    ];
    for (const b of builders) {
      for (const [s49, missing] of [
        [{ ...SET, legalName: null }, ["legal name"]],
        [{ ...SET, legalName: null, address: null }, ["legal name", "address"]],
        [{ ...SET, address: e("   ") }, ["address"]],
      ] as const) {
        let err: unknown;
        try {
          b(s49 as unknown as typeof SET);
        } catch (x) {
          err = x;
        }
        expect(err).toBeInstanceOf(PaymentDocumentError);
        expect((err as PaymentDocumentError).code).toBe("required_fields");
        expect((err as PaymentDocumentError).missing).toEqual(missing);
        expect((err as PaymentDocumentError).name).toBe("PaymentDocumentError");
      }
    }
  });

  it("R8: an inferred customer is refused by type and at run time", () => {
    const base = invoiceInput() as unknown as Parameters<typeof buildInvoice>[0];
    // @ts-expect-error an inferred value is not an Entered<string>
    const bad: Parameters<typeof buildInvoice>[0] = { ...base, customer: inferred("Pat Example", "x", AT) };
    expect(() => buildInvoice(bad)).toThrow(/R8/);
    expect(() => buildReceipt(receiptInput({ customer: inferred("Pat Example", "x", AT) as never }))).toThrow(/R8/);
    expect(() => buildCreditMemo(memoInput({ reason: inferred("x", "x", AT) as never }))).toThrow(/R8/);
  });

  it("amount, lien waiver and installment guards throw RangeError", () => {
    expect(() => buildInvoice(invoiceInput({ dueNow: 0n }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ contract: 0n }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ paidToDate: -1n }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ paidToDate: 700_000n, dueNow: 300_000n }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ installment: "deposit", lienWaiver: "progress" }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ installment: "progress", lienWaiver: "final" }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ installment: "final", lienWaiver: "final" }))).not.toThrow();
    expect(() => buildInvoice(invoiceInput({ installment: "other" }))).toThrow(RangeError);
    for (const k of ["constructor", "toString", "__proto__"]) expect(() => buildInvoice(invoiceInput({ installment: k, lienWaiver: "none" })), k).toThrow(/Unknown installment kind/);
    expect(() => buildReceipt(receiptInput({ paidToDate: 100_000n }))).toThrow(RangeError);
    expect(() => buildReceipt(receiptInput({ remaining: -1n }))).toThrow(RangeError);
    expect(() => buildReceipt(receiptInput({ payment: { amount: 0n, receivedOn: "2026-11-08", tender: null, installment: "deposit" } }))).toThrow(RangeError);
    expect(() => buildCreditMemo(memoInput({ amount: 0n }))).toThrow(RangeError);
  });

  it("unprintable or empty typed text and bad days throw RangeError naming the field", () => {
    expect(() => buildInvoice(invoiceInput({ customer: e("Pat \u0001Example") }))).toThrow(/customer/);
    expect(() => buildInvoice(invoiceInput({ customer: e("Pat \u{1F600}") }))).toThrow(RangeError);
    expect(() => buildInvoice(invoiceInput({ property: e("  ") }))).toThrow(/property/);
    expect(() => buildInvoice(invoiceInput({ issuedDay: "Nov 7" }))).toThrow(RangeError);
    expect(() => buildReceipt(receiptInput({ payment: { amount: 1n, receivedOn: "Nov 7", tender: null, installment: "deposit" } }))).toThrow(RangeError);
    expect(() => buildCreditMemo(memoInput({ invoiceRef: { issuedOn: "x", installment: "deposit" } }))).toThrow(RangeError);
  });

  it("C.2: nothing internal is stored or printed", () => {
    const docs = [
      { d: buildInvoice(invoiceInput()), l: invoiceLines(buildInvoice(invoiceInput())) },
      { d: buildReceipt(receiptInput()), l: receiptLines(buildReceipt(receiptInput())) },
      { d: buildCreditMemo(memoInput()), l: creditMemoLines(buildCreditMemo(memoInput())) },
    ];
    for (const { d, l } of docs) {
      const json = canonicalJson(d);
      for (const k of VERSION_COST_KEYS) expect(json).not.toContain(`"${k}"`);
      const all = json + joined(l);
      expect(all).not.toMatch(/(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-\d/);
      expect(all).not.toMatch(/simulated|capability|mortgage|reference|margin/i);
      // ASCII generated wording
      expect(joined(l)).toMatch(/^[\x20-\x7e\n]*$/);
    }
    const hasKey = (v: unknown, k: string): boolean =>
      typeof v === "object" && v !== null && Object.entries(v).some(([key, x]) => key === k || hasKey(x, k));
    expect(hasKey(docs[1]?.d, "reference")).toBe(false);
  });

  it("receipt lines", () => {
    const text = joined(receiptLines(buildReceipt(receiptInput())));
    for (const s of ["Amount received: $3,000.00", "Tender: Check", "Applied to: Deposit", "Paid to date: $3,000.00", "Remaining: $7,000.00", "Number: not yet assigned"]) {
      expect(text).toContain(s);
    }
    const none = joined(receiptLines(buildReceipt(receiptInput({ payment: { amount: 300_000n, receivedOn: "2026-11-08", tender: null, installment: "deposit" } }))));
    expect(none).not.toContain("Tender:");
    const paid = joined(receiptLines(buildReceipt(receiptInput({ paidToDate: 1_000_000n, remaining: 0n }))));
    expect(paid).toContain("Remaining: $0.00");
  });

  it("credit memo lines", () => {
    const text = joined(creditMemoLines(buildCreditMemo(memoInput())));
    for (const s of ["Corrects: the Deposit invoice issued November 7, 2026", "Credit: $500.00", "Reason: Synthetic: billing correction", "Issued: November 9, 2026"]) {
      expect(text).toContain(s);
    }
  });

  it("A12b (A9 note j): a credit memo carries and prints no contract total, so a superseded schedule's total cannot reach the page", () => {
    const memo = buildCreditMemo(memoInput());
    expect(Object.keys(memo).sort()).toEqual(["amount", "contractor", "corrects", "issuedOn", "number", "reason", "customer", "schema"].sort());
    expect(joined(creditMemoLines(memo))).not.toMatch(/contract/i);
  });

  it("is deterministic and canonical-friendly", () => {
    expect(canonicalJson(buildInvoice(invoiceInput()))).toBe(canonicalJson(buildInvoice(invoiceInput())));
    expect(canonicalJson(buildReceipt(receiptInput()))).toBe(canonicalJson(buildReceipt(receiptInput())));
    expect(canonicalJson(buildCreditMemo(memoInput()))).toBe(canonicalJson(buildCreditMemo(memoInput())));
    expect(buildInvoice(invoiceInput()).number).toBeNull();
  });

  it("paymentDocumentLines dispatches all three and refuses another schema", () => {
    const inv = buildInvoice(invoiceInput());
    const rec = buildReceipt(receiptInput());
    const memo: CreditMemoDocument = buildCreditMemo(memoInput());
    expect(paymentDocumentLines(inv)).toEqual(invoiceLines(inv));
    expect(paymentDocumentLines(rec)).toEqual(receiptLines(rec));
    expect(paymentDocumentLines(memo)).toEqual(creditMemoLines(memo));
    expect(() => paymentDocumentLines({ schema: "rooftec.contract/1" } as never)).toThrow(TypeError);
  });
});

describe("payment documents: acknowledged required fields (Carson, 2026-12-16)", () => {
  const ACK = { acknowledged: ["required_fields"] } as const;
  const noS49 = { ...SET, legalName: null, address: null };
  const inv = (over: Record<string, unknown> = {}, o?: Parameters<typeof buildInvoice>[1]) => buildInvoice(invoiceInput(over) as never, o);
  const rec = (over: Record<string, unknown> = {}, o?: Parameters<typeof buildReceipt>[1]) => buildReceipt(receiptInput(over) as never, o);
  const memo = (over: Record<string, unknown> = {}, o?: Parameters<typeof buildCreditMemo>[1]) => buildCreditMemo(memoInput(over) as never, o);

  it("without the acknowledgement missing fields still stop each builder", () => {
    expect(() => inv({ s49: noS49 })).toThrow(PaymentDocumentError);
    expect(() => rec({ s49: noS49 })).toThrow(PaymentDocumentError);
    expect(() => memo({ s49: noS49 })).toThrow(PaymentDocumentError);
    expect(() => inv({ customer: null })).toThrow();
    expect(() => rec({ property: null })).toThrow();
    expect(() => memo({ customer: null })).toThrow();
    expect(() => inv({ s49: noS49 }, {})).toThrow(PaymentDocumentError);
  });

  it("with it, each document builds and prints not set where the value is missing", () => {
    const i = inv({ s49: noS49, customer: null, property: null }, ACK);
    const r = rec({ s49: noS49, customer: null, property: null }, ACK);
    const m = memo({ s49: noS49, customer: null }, ACK);
    for (const t of [joined(invoiceLines(i)), joined(receiptLines(r)), joined(creditMemoLines(m))]) {
      expect(t).toContain("Contractor: legal name not set");
      expect(t).toContain("Address: not set");
      expect(t).toContain("Customer: not set");
      expect(t).not.toContain("$0.00");
    }
    expect(joined(invoiceLines(i))).toContain("Property: not set");
    expect(joined(receiptLines(r))).toContain("Property: not set");
  });

  it("a blank customer or property prints not set when acknowledged, and still stops without it", () => {
    expect(() => inv({ customer: e(" ") })).toThrow(RangeError);
    const t = joined(invoiceLines(inv({ customer: e(" "), property: e("") }, ACK)));
    expect(t).toContain("Customer: not set");
    expect(t).toContain("Property: not set");
  });

  it("amount rules are not acknowledgeable", () => {
    expect(() => inv({ dueNow: 0n }, ACK)).toThrow(RangeError);
    expect(() => rec({ remaining: -1n }, ACK)).toThrow(RangeError);
    expect(() => memo({ amount: 0n }, ACK)).toThrow(RangeError);
  });

  it("known inputs are byte-identical with or without the acknowledgement", () => {
    expect(canonicalJson(inv({}, ACK))).toBe(canonicalJson(inv()));
    expect(canonicalJson(rec({}, ACK))).toBe(canonicalJson(rec()));
    expect(canonicalJson(memo({}, ACK))).toBe(canonicalJson(memo()));
    expect(invoiceLines(inv({}, ACK))).toEqual(invoiceLines(inv()));
  });
});
