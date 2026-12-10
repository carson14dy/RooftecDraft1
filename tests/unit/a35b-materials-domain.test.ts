import { creditRoom, receiptTotalsAgree, supplierCost } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

// A35b: the two small pure helpers the Costs sheets check with before a request is sent (the server checks again and says 409 / 400).
describe("creditRoom: what is left to credit on a supplier invoice", () => {
  it("is the invoice less the credits already against it, and nothing once they reach it", () => {
    expect(creditRoom(400000n, 0n)).toBe(400000n);
    expect(creditRoom(400000n, 150000n)).toBe(250000n);
    expect(creditRoom(400000n, 400000n)).toBe(0n);
    expect(creditRoom(400000n, 400001n)).toBe(0n);
  });
  it("refuses an invoice that is not above zero and negative credits", () => {
    expect(() => creditRoom(0n, 0n)).toThrow(RangeError);
    expect(() => creditRoom(100n, -1n)).toThrow(RangeError);
  });
  it("agrees with supplierCost: a credit of exactly the room is allowed, one cent more is not", () => {
    const invoice = { id: "i1", kind: "supplier_invoice" as const, amount: 400000n, invoiceId: null };
    const credit = (id: string, amount: bigint) => ({ id, kind: "supplier_credit" as const, amount, invoiceId: "i1" });
    const room = creditRoom(400000n, 150000n);
    expect(supplierCost([invoice, credit("c1", 150000n), credit("c2", room)]).ok).toBe(true);
    expect(supplierCost([invoice, credit("c1", 150000n), credit("c2", room + 1n)])).toEqual({ ok: false, code: "credit_exceeds_invoice" });
  });
});

describe("receiptTotalsAgree: the total is the subtotal plus the tax", () => {
  it("accepts a tax of zero and rejects a sum that differs by a cent", () => {
    expect(receiptTotalsAgree(125000n, 8750n, 133750n)).toBe(true);
    expect(receiptTotalsAgree(125000n, 0n, 125000n)).toBe(true);
    expect(receiptTotalsAgree(125000n, 8750n, 133749n)).toBe(false);
    expect(receiptTotalsAgree(125000n, 8750n, 133751n)).toBe(false);
  });
  it("needs a subtotal and a total above zero", () => {
    expect(receiptTotalsAgree(0n, 0n, 0n)).toBe(false);
    expect(receiptTotalsAgree(100n, -1n, 99n)).toBe(false);
  });
});
