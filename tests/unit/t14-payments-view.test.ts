import { describe, expect, it } from "vitest";
import {
  CAP_CHECK_TEXT,
  DOC_KIND_TEXT,
  type EventView,
  INSTALLMENT_TEXT,
  INSTALLMENTS,
  KIND_TEXT,
  lienWaiverChip,
  MONEY_FIGURES,
  amountText,
  newPaymentBody,
  PAYER_TEXT,
  PAYER_TYPES,
  payerContacts,
  relatedPaymentBody,
  rowActions,
  scheduleSum,
  waitText,
} from "../../app/components/payments/payments-view";
import * as fx from "./t14-payments-fixtures";

const [deposit, pending, held, simulated] = fx.events() as [EventView, EventView, EventView, EventView];
const related = (e: EventView, kind: EventView["kind"], amount: string, id = `r-${kind}-${amount}`): EventView => ({ ...e, id, kind, amount, relatesTo: e.id });

describe("labels", () => {
  it("cover every member with non-empty text", () => {
    const kinds = ["pending", "settled", "failed", "held_by_mortgagee", "released_by_mortgagee", "refund", "reversal"];
    expect(Object.keys(KIND_TEXT).sort()).toEqual([...kinds].sort());
    expect(Object.keys(PAYER_TEXT).sort()).toEqual([...PAYER_TYPES].sort());
    expect(Object.keys(INSTALLMENT_TEXT).sort()).toEqual([...INSTALLMENTS].sort());
    expect(Object.keys(CAP_CHECK_TEXT).sort()).toEqual(["no_cap", "not_checked_mny7_unset", "over_cap_acknowledged", "passed"]);
    expect(Object.keys(DOC_KIND_TEXT).sort()).toEqual(["credit_memo", "invoice", "receipt"]);
    for (const t of [KIND_TEXT, PAYER_TEXT, INSTALLMENT_TEXT, CAP_CHECK_TEXT, DOC_KIND_TEXT]) {
      for (const v of Object.values(t)) expect(v.length).toBeGreaterThan(0);
    }
    expect(KIND_TEXT.held_by_mortgagee).toBe("Held by mortgage company");
  });
  it("lien waiver chip", () => {
    expect(lienWaiverChip("none")).toBeNull();
    expect(lienWaiverChip("progress")).toBe("Lien waiver: to be attached - pending counsel");
    expect(lienWaiverChip("final")).toBe("Lien waiver: to be attached - pending counsel");
  });
});

describe("MONEY_FIGURES", () => {
  it("has the 14 keys in order, unique, covering the summary", () => {
    const keys = MONEY_FIGURES.map((f) => f.key);
    expect(keys).toEqual(["contract", "collected", "pending", "failed", "heldByMortgagee", "refunded", "reversed", "invoiced", "receivable", "remainingNotInvoiced", "outstanding", "overpaid", "simulated", "payout"]);
    expect(new Set(keys).size).toBe(14);
    expect([...keys].sort()).toEqual(Object.keys(fx.summary()).filter((k) => k !== "perInstallment").sort());
    expect(MONEY_FIGURES.find((f) => f.key === "simulated")?.note).toBe("not money");
    expect(MONEY_FIGURES.find((f) => f.key === "payout")?.note).toBe("not applicable - manual ledger");
  });
});

describe("amountText", () => {
  it("accepts well-formed positive amounts", () => {
    expect(amountText("925")).toBe("925");
    expect(amountText("$1,234.50")).toBe("1234.50");
    expect(amountText(" 0.10 ")).toBe("0.10");
  });
  it("refuses the rest", () => {
    for (const bad of ["0", "0.00", "-5", "1.234", "12,34", "1e3", "abc", ""]) expect(amountText(bad)).toBeNull();
  });
});

describe("scheduleSum", () => {
  it("sums in cents", () => {
    expect(scheduleSum("0.10", "0.20", "9249.70", "9250.00")).toEqual({ sum: "9250.00", matches: true });
    expect(scheduleSum("925.00", "2775.00", "5549.99", "9250.00")).toEqual({ sum: "9249.99", matches: false });
    expect(scheduleSum("x", "2775.00", "5549.99", "9250.00")).toBeNull();
  });
});

describe("rowActions", () => {
  const all = (...extra: EventView[]): EventView[] => [...fx.events(), ...extra];
  it("pending, held, simulated", () => {
    const p = rowActions(pending, all());
    expect(p.map((a) => a.label)).toEqual(["Settled", "Failed"]);
    expect(p.every((a) => a.fixedAmount && a.amount === "2775.00")).toBe(true);
    expect(p.map((a) => a.submit)).toEqual(["Record settled", "Record failed"]);
    const h = rowActions(held, all());
    expect(h.map((a) => [a.kind, a.label, a.amount, a.fixedAmount])).toEqual([["released_by_mortgagee", "Released", "500.00", true]]);
    expect(rowActions(simulated, all())).toEqual([]);
    expect(rowActions(pending, all(related(pending, "failed", "2775.00")))).toEqual([]);
    expect(rowActions(held, all(related(held, "released_by_mortgagee", "500.00")))).toEqual([]);
  });
  it("released row can be settled once", () => {
    const rel = related(held, "released_by_mortgagee", "500.00", "rel-1");
    expect(rowActions(rel, all(rel)).map((a) => a.kind)).toEqual(["settled"]);
    expect(rowActions(rel, all(rel, related(rel, "settled", "500.00")))).toEqual([]);
  });
  it("settled: refund and reversal follow the remaining amount", () => {
    const a = rowActions(deposit, all());
    expect(a.map((x) => [x.kind, x.label, x.amount, x.max, x.fixedAmount, x.submit])).toEqual([
      ["refund", "Refund", "925.00", "925.00", false, "Record the refund"],
      ["reversal", "Reverse", "925.00", null, true, "Record the reversal"],
    ]);
    const b = rowActions(deposit, all(related(deposit, "refund", "100.00")));
    expect(b.map((x) => [x.kind, x.amount, x.max])).toEqual([["refund", "825.00", "825.00"], ["reversal", "825.00", null]]);
    expect(rowActions(deposit, all(related(deposit, "reversal", "925.00")))).toEqual([]);
    expect(rowActions(deposit, all(related(deposit, "refund", "900.00", "r1"), related(deposit, "refund", "25.00", "r2")))).toEqual([]);
    expect(rowActions(related(deposit, "refund", "10.00"), all())).toEqual([]);
  });
});

describe("bodies", () => {
  it("relatedPaymentBody never carries installment", () => {
    const b = relatedPaymentBody(deposit, "refund", { amount: "100.00", occurredOn: "2026-11-07", tender: "", reference: "R-1" });
    expect(b).toEqual({ kind: "refund", amount: "100.00", relatesTo: deposit.id, payerType: "homeowner", occurredOn: "2026-11-07", payerContactId: fx.OWNER_CONTACT_ID, reference: "R-1" });
    expect("installment" in b).toBe(false);
    expect("tender" in b).toBe(false);
    const c = relatedPaymentBody(held, "released_by_mortgagee", { amount: "500.00", occurredOn: "2026-11-07" });
    expect("payerContactId" in c).toBe(false);
  });
  it("newPaymentBody omits null and empty keys, keeps installment", () => {
    const b = newPaymentBody({ kind: "pending", amount: "10.00", installment: "progress", payerType: "insurer", payerContactId: null, occurredOn: "2026-11-07", tender: "check", reference: "" });
    expect(b).toEqual({ kind: "pending", amount: "10.00", installment: "progress", payerType: "insurer", occurredOn: "2026-11-07", tender: "check" });
  });
});

describe("waitText and payerContacts", () => {
  it("maps reasons and falls back", () => {
    expect(waitText("related_event")).toBe("Waiting for the entry it relates to");
    expect(waitText("conflict: needs reconciliation")).toBe("Conflicts with an earlier entry: needs reconciliation");
    expect(waitText("mode_mismatch")).toBe("Refused: manual and simulated entries never mix");
    // T14 review F4: a reason without words is spelt out, never shown as a bare code.
    expect(waitText("something_new")).toBe("Not applied: something new");
    expect(waitText("toString")).toBe("Not applied: toString");
  });
  it("payerContacts drops the tenant", () => {
    expect(payerContacts(fx.contacts)).toEqual([{ projectContactId: fx.OWNER_CONTACT_ID, name: "Pat Example", role: "owner" }]);
  });
});
