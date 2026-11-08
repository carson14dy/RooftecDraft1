import { describe, expect, it } from "vitest";

import {
  type InstallmentAmounts,
  type LedgerEvent,
  type LedgerSummary,
  type PaymentEventKind,
  type PayerType,
  type InstallmentKind,
  type DepositRule,
  checkSchedule,
  depositCap,
  installmentPaid,
  invoiceDue,
  ledgerSummary,
  MNY7_UNSET,
  refundObligation,
  splitByCumulative,
} from "../src/payments";
import * as domain from "../src/index";
import * as domainServer from "../src/server";
import { HUNDRED_PERCENT } from "../src/units";
import { known, unknown } from "../src/unknown";

const on = (maxCents: bigint): DepositRule => ({ cap: "on", percent: 100_000n, maxCents });
const amts = (d: bigint, p: bigint, f: bigint): InstallmentAmounts => ({ deposit: d, progress: p, final: f });
const A = amts(300_000n, 300_000n, 400_000n);

describe("depositCap", () => {
  it("null rule is unknown naming MNY-7", () => {
    expect(depositCap(1_000_000n, null)).toEqual(unknown("deposit rule not set (MNY-7)"));
  });
  it("off is no_cap", () => {
    expect(depositCap(1_000_000n, { cap: "off" })).toEqual(known("no_cap"));
  });
  it("lesser of percent and dollar cap", () => {
    expect(depositCap(1_000_000n, on(100_000n))).toEqual(known(100_000n));
    expect(depositCap(500_000n, on(100_000n))).toEqual(known(50_000n));
    expect(depositCap(999_999n, on(100_000n))).toEqual(known(100_000n));
    expect(depositCap(999_999n, on(150_000n))).toEqual(known(100_000n));
    // the dollar cap binds when it is the lesser: 10% of 20,000.00 is 2,000.00, capped at 1,000.00
    expect(depositCap(2_000_000n, on(100_000n))).toEqual(known(100_000n));
  });
  it("contract 0 throws RangeError", () => {
    expect(() => depositCap(0n, null)).toThrow(RangeError);
  });
});

describe("checkSchedule", () => {
  const base = { contract: 1_000_000n, amounts: A };
  it("FX09-a rule null / off", () => {
    expect(checkSchedule({ ...base, rule: null })).toEqual({ ok: true, capCheck: "not_checked_mny7_unset" });
    expect(checkSchedule({ ...base, rule: { cap: "off" } })).toEqual({ ok: true, capCheck: "no_cap" });
  });
  it("sum mismatch", () => {
    for (const f of [399_999n, 400_001n]) {
      expect(checkSchedule({ ...base, amounts: amts(300_000n, 300_000n, f), rule: null })).toEqual({ ok: false, reason: "sum_mismatch" });
    }
  });
  it("not_positive wins over sum_mismatch", () => {
    expect(checkSchedule({ ...base, amounts: amts(0n, 300_000n, 400_000n), rule: null })).toEqual({ ok: false, reason: "not_positive" });
  });
  it("FX09-f cap on", () => {
    const r = on(100_000n);
    expect(checkSchedule({ ...base, amounts: amts(300_000n, 300_000n, 400_000n), rule: r })).toEqual({ ok: false, reason: "deposit_over_cap" });
    for (const d of [100_000n, 500_000n, 400_000n]) {
      const rest = 1_000_000n - d;
      expect(checkSchedule({ ...base, amounts: amts(d, rest / 2n, rest - rest / 2n), rule: r }).ok).toBe(d === 100_000n);
    }
    expect(checkSchedule({ ...base, amounts: amts(100_000n, 500_000n, 400_000n), rule: r })).toEqual({ ok: true, capCheck: "passed" });
  });
});

describe("splitByCumulative", () => {
  it("925_000 vector", () => {
    expect(splitByCumulative(925_000n, [100_000n, 400_000n, 1_000_000n])).toEqual([92_500n, 277_500n, 555_000n]);
  });
  it("RangeErrors", () => {
    expect(() => splitByCumulative(1000n, [400_000n, 400_000n, HUNDRED_PERCENT])).toThrow(RangeError);
    expect(() => splitByCumulative(1000n, [100_000n, 400_000n, 999_999n])).toThrow(RangeError);
    expect(() => splitByCumulative(1000n, [0n, 400_000n, HUNDRED_PERCENT])).toThrow(RangeError);
    expect(() => splitByCumulative(0n, [100_000n, 400_000n, HUNDRED_PERCENT])).toThrow(RangeError);
  });
  it("randomized sums are exact", () => {
    let s = 12345n;
    const next = (): bigint => {
      s = (s * 6364136223846793005n + 1442695040888963407n) % (1n << 64n);
      return s >> 16n;
    };
    for (let n = 0; n < 500; n++) {
      const contract = 1n + (next() % 1_000_000_000n);
      const a = 1n + (next() % 999_998n);
      const b = 1n + (next() % 999_998n);
      if (a === b) continue;
      const lo = a < b ? a : b;
      const hi = a < b ? b : a;
      const parts = splitByCumulative(contract, [lo, hi, HUNDRED_PERCENT]);
      expect(parts[0] + parts[1] + parts[2]).toBe(contract);
      for (const p of parts) expect(p >= 0n).toBe(true);
    }
  });
});

describe("invoiceDue", () => {
  const I = amts(92_500n, 277_500n, 555_000n);
  it("cumulative minus collected", () => {
    expect(invoiceDue({ through: "progress", installments: I, collected: 92_500n })).toEqual(known(277_500n));
    expect(invoiceDue({ through: "deposit", installments: I, collected: 0n })).toEqual(known(92_500n));
    expect(invoiceDue({ through: "final", installments: I, collected: 370_000n })).toEqual(known(555_000n));
  });
  it("nothing due is unknown", () => {
    expect(invoiceDue({ through: "deposit", installments: I, collected: 92_500n })).toEqual(unknown("nothing due"));
  });
  it("negative collected throws", () => {
    expect(() => invoiceDue({ through: "deposit", installments: I, collected: -1n })).toThrow(RangeError);
  });
});

const ev = (
  id: string,
  kind: PaymentEventKind,
  amount: bigint,
  installment: InstallmentKind | null,
  relatesTo: string | null = null,
  mode: "manual" | "simulated" = "manual",
  payer: PayerType = "homeowner",
): LedgerEvent => ({ id, kind, amount, installment, relatesTo, mode, payer });
const sum = (events: readonly LedgerEvent[], over: Partial<Parameters<typeof ledgerSummary>[0]> = {}): LedgerSummary =>
  ledgerSummary({ contract: 1_000_000n, installments: known(A), invoicedThrough: null, invoicedDue: 0n, credits: 0n, events, ...over });

describe("ledgerSummary", () => {
  it("FX09-b refund", () => {
    const s = sum([ev("s1", "settled", 300_000n, "deposit"), ev("r1", "refund", 50_000n, null, "s1")]);
    expect(s.collected).toBe(250_000n);
    expect(s.refunded).toBe(50_000n);
    expect(s.outstanding).toBe(750_000n);
    expect(s.receivable).toBe(0n);
    expect(s.remainingNotInvoiced).toEqual(known(750_000n));
  });
  it("FX09-d pending, failed, simulated", () => {
    const p = ev("p1", "pending", 300_000n, "deposit");
    let s = sum([p]);
    expect(s.collected).toBe(0n);
    expect(s.pending).toBe(300_000n);
    s = sum([p, ev("f1", "failed", 300_000n, null, "p1")]);
    expect(s.pending).toBe(0n);
    expect(s.failed).toBe(300_000n);
    s = sum([ev("x", "settled", 300_000n, "deposit", null, "simulated")]);
    expect(s.collected).toBe(0n);
    expect(s.simulated).toBe(300_000n);
    expect(s.perInstallment.deposit.isPaid).toEqual(known(false));
  });
  it("FX09-g held then released", () => {
    const h = ev("h1", "held_by_mortgagee", 400_000n, "progress", null, "manual", "mortgagee");
    let s = sum([h]);
    expect(s.heldByMortgagee).toBe(400_000n);
    expect(s.collected).toBe(0n);
    s = sum([h, ev("rl1", "released_by_mortgagee", 400_000n, null, "h1"), ev("s2", "settled", 400_000n, null, "rl1")]);
    expect(s.collected).toBe(400_000n);
    expect(s.heldByMortgagee).toBe(0n);
    expect(s.perInstallment.progress.paid).toBe(400_000n);
  });
  it("FX10-m1", () => {
    const s = sum(
      [ev("s1", "settled", 300_000n, "deposit"), ev("s2", "settled", 400_000n, "progress"), ev("r1", "refund", 50_000n, null, "s2")],
      { contract: 1_120_000n, installments: known(amts(300_000n, 400_000n, 420_000n)) },
    );
    expect(s.collected).toBe(650_000n);
    expect(s.outstanding).toBe(470_000n);
    expect(s.remainingNotInvoiced).toEqual(known(470_000n));
    expect(s.receivable).toBe(0n);
  });
  it("receivable does not double count collected", () => {
    const I = amts(92_500n, 277_500n, 555_000n);
    const d = ev("s1", "settled", 92_500n, "deposit");
    const o = { contract: 925_000n, installments: known(I), invoicedThrough: "progress" as const, invoicedDue: 277_500n };
    let s = sum([d], o);
    expect(s.receivable).toBe(277_500n);
    expect(s.remainingNotInvoiced).toEqual(known(555_000n));
    s = sum([d, ev("s2", "settled", 277_500n, "progress")], o);
    expect(s.receivable).toBe(0n);
  });
  it("C.5 no payment, credits", () => {
    const o = { invoicedThrough: "deposit" as const, invoicedDue: 300_000n };
    let s = sum([], o);
    expect(s.receivable).toBe(300_000n);
    expect(s.collected).toBe(0n);
    s = sum([], { ...o, credits: 50_000n, installmentCredits: { deposit: 50_000n, progress: 0n, final: 0n } });
    expect(s.receivable).toBe(250_000n);
  });
  it("overpaid", () => {
    const s = sum([ev("s1", "settled", 1_050_000n, "final")]);
    expect(s.overpaid).toBe(50_000n);
    expect(s.outstanding).toBe(0n);
  });
  it("installments unknown", () => {
    const s = sum([], { installments: unknown(MNY7_UNSET) });
    const u = unknown("installment amounts not set (MNY-7)");
    for (const k of ["deposit", "progress", "final"] as const) {
      expect(s.perInstallment[k].amount).toEqual(u);
      expect(s.perInstallment[k].isPaid).toEqual(u);
      expect(s.perInstallment[k].isPaid).not.toHaveProperty("value");
    }
    expect(s.remainingNotInvoiced).toEqual(u);
    expect(() => sum([], { installments: unknown(MNY7_UNSET), invoicedThrough: "deposit" })).toThrow(TypeError);
  });
  it("payout unknown", () => {
    expect(sum([]).payout).toEqual(unknown("no payment provider: MNY-8 off"));
  });
  it("errors", () => {
    expect(() => sum([ev("a", "refund", 1n, null, "b"), ev("b", "settled", 5n, "deposit")])).toThrow(TypeError);
    expect(() => sum([ev("a", "refund", 1n, null, "zz")])).toThrow(TypeError);
    expect(() => sum([ev("a", "settled", 5n, "deposit"), ev("a", "settled", 5n, "deposit")])).toThrow(TypeError);
    expect(() => sum([ev("a", "settled", 0n, "deposit")])).toThrow(RangeError);
    expect(() => sum([ev("a", "settled", 5n, "deposit"), ev("b", "refund", 6n, null, "a")])).toThrow(RangeError);
    expect(() => sum([ev("a", "settled", 5n, null)])).toThrow(TypeError);
  });
  it("no installment's paid figure goes negative: a refund above its own settled row is refused", () => {
    const rows = [ev("s1", "settled", 100_000n, "deposit"), ev("s2", "settled", 500_000n, "progress"), ev("r1", "refund", 300_000n, null, "s1")];
    expect(() => sum(rows)).toThrow(RangeError);
  });
});

describe("installmentPaid", () => {
  it("FX09-e1", () => {
    const s1 = ev("s1", "settled", 300_000n, "deposit");
    const r1 = ev("r1", "refund", 50_000n, null, "s1");
    expect(installmentPaid(sum([s1]), "deposit")).toEqual(known(true));
    expect(installmentPaid(sum([s1, r1]), "deposit")).toEqual(known(false));
    const s = sum([s1, r1, ev("v1", "reversal", 250_000n, null, "s1")]);
    expect(installmentPaid(s, "deposit")).toEqual(known(false));
    expect(s.collected).toBe(0n);
    expect(s.reversed).toBe(250_000n);
  });
});

describe("refundObligation", () => {
  it("not cancelled", () => {
    expect(refundObligation({ state: "executed", collected: 5n, refunded: 0n, refundDueBy: known("2026-11-12") })).toEqual({
      owed: known(0n),
      dueBy: unknown("the agreement is not cancelled"),
    });
  });
  it("cancelled with money", () => {
    expect(refundObligation({ state: "cancelled", collected: 250_000n, refunded: 0n, refundDueBy: known("2026-11-12") })).toEqual({
      owed: unknown("restocking and emergency-repair amounts not set; pending counsel"),
      dueBy: known("2026-11-12"),
    });
  });
  it("cancelled with nothing", () => {
    expect(refundObligation({ state: "cancelled", collected: 0n, refunded: 0n, refundDueBy: known("2026-11-12") }).owed).toEqual(known(0n));
    expect(() => refundObligation({ state: "cancelled", collected: -1n, refunded: 0n, refundDueBy: known("2026-11-12") })).toThrow(RangeError);
  });
});

describe("package exports (T14)", () => {
  it("the index carries the payment, payment-event, payment-document and lien modules; the server entry adds the payment settings", () => {
    for (const name of ["ledgerSummary", "checkSchedule", "applicability", "inboundOutcome", "manualPaymentFromData", "buildInvoice", "formatDocumentBalance", "lienDeadline", "lastWorkDay", "invoiceFromJson"]) {
      expect(typeof (domain as Record<string, unknown>)[name], name).toBe("function");
    }
    expect(typeof domainServer.paymentSettingsFromConstants).toBe("function");
    expect("paymentSettingsFromConstants" in domain).toBe(false);
  });
});
