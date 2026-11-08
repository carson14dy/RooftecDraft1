import { describe, expect, it } from "vitest";

import {
  type InstallmentAmounts,
  type InstallmentKind,
  type LedgerEvent,
  MNY7_UNSET,
  REFUND_AMOUNT_UNSET,
  REFUND_UNAPPLIED_PAYMENT,
  REFUND_UNRESOLVED_PAYMENT,
  invoiceDue,
  known,
  ledgerSummary,
  refundObligation,
  unknown,
} from "../src";

const INST: InstallmentAmounts = { deposit: 300000n, progress: 300000n, final: 400000n };
const CONTRACT = 1000000n;
const ZERO = { deposit: 0n, progress: 0n, final: 0n };
const settledEv = (id: string, amount: bigint, installment: InstallmentKind): LedgerEvent => ({ id, kind: "settled", amount, installment, relatesTo: null, mode: "manual", payer: "homeowner" });

const summary = (through: InstallmentKind | null, credits = 0n, ic: Record<InstallmentKind, bigint> | undefined = undefined, events: LedgerEvent[] = [], invoicedDue = 0n) =>
  ledgerSummary({ contract: CONTRACT, installments: known(INST), invoicedThrough: through, invoicedDue, credits, installmentCredits: ic, events });

describe("T14 review: core money", () => {
  it("F5: invoiced is the cumulative installments through the latest invoice, never a sum of running balances", () => {
    const s = summary("progress", 0n, undefined, [], 900000n);
    expect(s.invoiced).toBe(600000n);
    expect(s.receivable).toBe(600000n);
    const f = summary("final", 0n, undefined, [], 1900000n);
    expect(f.invoiced).toBe(1000000n);
    expect(f.invoiced <= CONTRACT).toBe(true);
  });

  it("F2: a forgiving credit lowers receivable, outstanding and the installment, and the next invoice", () => {
    const s = summary("deposit", 50000n, { ...ZERO, deposit: 50000n }, [settledEv("a", 250000n, "deposit")]);
    expect(s.credited).toBe(50000n);
    expect(s.receivable).toBe(0n);
    expect(s.outstanding).toBe(700000n);
    expect(s.perInstallment.deposit.isPaid).toEqual(known(true));
    expect(s.perInstallment.deposit.credited).toBe(50000n);
    expect(s.remainingNotInvoiced).toEqual(known(700000n));
    expect(invoiceDue({ through: "progress", installments: INST, collected: 250000n, credits: 50000n })).toEqual(known(300000n));
    expect(() => invoiceDue({ through: "progress", installments: INST, collected: 0n, credits: -1n })).toThrow(RangeError);
  });

  it("F2: credits on a fully paid deposit leave overpaid alone and lower outstanding; on an overpaid ledger they raise overpaid", () => {
    const s = summary("deposit", 50000n, { ...ZERO, deposit: 50000n }, [settledEv("a", 300000n, "deposit")]);
    expect(s.overpaid).toBe(0n);
    expect(s.outstanding).toBe(650000n);
    const over = ledgerSummary({
      contract: CONTRACT, installments: known(INST), invoicedThrough: "final", invoicedDue: 0n, credits: 50000n, installmentCredits: { ...ZERO, final: 50000n },
      events: [settledEv("a", 1000000n, "final"), settledEv("b", 20000n, "final")],
    });
    expect(over.overpaid).toBe(70000n);
    expect(over.outstanding).toBe(0n);
  });

  it("identity: outstanding = receivable + remainingNotInvoiced", () => {
    const throughs: (InstallmentKind | null)[] = [null, "deposit", "progress", "final"];
    const cum = { deposit: 300000n, progress: 600000n, final: 1000000n };
    for (const t of throughs) {
      for (const credits of [0n, 50000n, 300000n]) {
        if (credits > (t === null ? 0n : cum[t])) continue;
        for (const collected of [0n, 100000n, 300000n, 650000n, 1000000n]) {
          const ic = { ...ZERO, deposit: credits };
          const events = collected > 0n ? [settledEv("e", collected, "final")] : [];
          const s = summary(t, credits, credits > 0n ? ic : undefined, events);
          const rem = s.remainingNotInvoiced;
          expect(rem.known).toBe(true);
          if (rem.known) expect(s.outstanding, `${t} ${credits} ${collected}`).toBe(s.receivable + rem.value);
        }
      }
    }
  });

  it("validation: credits need installmentCredits that add up and fit the invoiced cumulative", () => {
    expect(() => summary("deposit", 50000n)).toThrow(TypeError);
    expect(() => summary("deposit", 50000n, { ...ZERO, deposit: 40000n })).toThrow(TypeError);
    expect(() => summary("deposit", 400000n, { ...ZERO, deposit: 400000n })).toThrow(RangeError);
    expect(() => summary(null, 1n, { ...ZERO, deposit: 1n })).toThrow(RangeError);
    expect(() => summary("deposit", 0n, { ...ZERO, deposit: -1n, progress: 1n })).toThrow(RangeError);
  });

  it("unset installments stay unknown", () => {
    const s = ledgerSummary({ contract: CONTRACT, installments: unknown(MNY7_UNSET), invoicedThrough: null, invoicedDue: 0n, credits: 0n, events: [] });
    expect(s.remainingNotInvoiced).toEqual(unknown(MNY7_UNSET));
    expect(s.perInstallment.deposit.credited).toBe(0n);
  });

  it("F1: a cancelled agreement with an unapplied, pending or held payment does not owe a known $0", () => {
    const base = { state: "cancelled" as const, collected: 0n, refunded: 0n, refundDueBy: known("2026-11-20" as never) };
    expect(refundObligation({ ...base, unappliedSettled: true }).owed).toEqual(unknown(REFUND_UNAPPLIED_PAYMENT));
    expect(refundObligation({ ...base, pending: 300000n }).owed).toEqual(unknown(REFUND_UNRESOLVED_PAYMENT));
    expect(refundObligation({ ...base, heldByMortgagee: 300000n }).owed).toEqual(unknown(REFUND_UNRESOLVED_PAYMENT));
    expect(refundObligation(base).owed).toEqual(known(0n));
    expect(refundObligation({ ...base, collected: 1n, unappliedSettled: true }).owed).toEqual(unknown(REFUND_AMOUNT_UNSET));
    expect(refundObligation({ ...base, unappliedSettled: true }).dueBy).toEqual(base.refundDueBy);
    expect(refundObligation({ ...base, state: "executed", unappliedSettled: true, pending: 5n }).owed).toEqual(known(0n));
    expect(() => refundObligation({ ...base, pending: -1n })).toThrow(RangeError);
  });
});
