import { describe, expect, it } from "vitest";

import { type InstallmentAmounts, type LedgerEvent, ledgerSummary, known, unknown } from "../../packages/domain/src";
import { AGE_BUCKETS, countByAge, jobReceivable } from "../../packages/domain/src/reports";
import fx09 from "../../fixtures/golden/fx09-installments.json";

// A48a R1: receivables by job and the unpaid-invoices-by-age counts. Synthetic. FX09 holds no figure for an invoiced receivable (its
// receivable lines are all "0 until invoiced"), so the expectations below are worked by hand from the amounts FX10-m1 states.

const fx10m1 = fx09.cases.find((c) => c.id === "FX10-m1")!.ledger!;
const events: LedgerEvent[] = fx10m1.events.map((e) => ({ id: e.id, kind: e.kind as LedgerEvent["kind"], amount: BigInt(e.amount), installment: e.installment as LedgerEvent["installment"], relatesTo: e.relatesTo, mode: "manual", payer: "homeowner" }));
const amounts: InstallmentAmounts = { deposit: 300000n, progress: 400000n, final: 420000n };
const summary = (credits = 0n, installmentCredits = { deposit: 0n, progress: 0n, final: 0n }) =>
  ledgerSummary({ contract: 1120000n, installments: known(amounts), invoicedThrough: "final", invoicedDue: 0n, credits, installmentCredits, events });

describe("A48a jobReceivable", () => {
  it("FX10-m1: nothing invoiced is no receivable (known zero), and the uninvoiced remainder 4,700 is not one", () => {
    const r = jobReceivable(summary(), []);
    expect(r.installments).toEqual([]);
    expect(r.total).toEqual(known(0n));
  });
  it("FX10-m1: deposit and progress invoiced: deposit paid 3,000 (0 left), progress 4,000 - 500 refund = 3,500 paid (500 left)", () => {
    const r = jobReceivable(summary(), ["deposit", "progress"]);
    expect(r.installments).toEqual([{ kind: "deposit", balance: known(0n) }, { kind: "progress", balance: known(50000n) }]);
    expect(r.total).toEqual(known(50000n));
  });
  it("all three invoiced: 500 + 4,200 = 4,700", () => {
    expect(jobReceivable(summary(), ["deposit", "progress", "final"]).total).toEqual(known(470000n));
  });
  it("a credit memo lowers the invoiced installment it corrects", () => {
    const r = jobReceivable(summary(20000n, { deposit: 0n, progress: 0n, final: 20000n }), ["final"]);
    expect(r.total).toEqual(known(400000n));
  });
  it("an overpaid installment owes nothing (never negative)", () => {
    const s = ledgerSummary({
      contract: 1120000n, installments: known(amounts), invoicedThrough: "deposit", invoicedDue: 0n, credits: 0n,
      events: [{ id: "s", kind: "settled", amount: 350000n, installment: "deposit", relatesTo: null, mode: "manual", payer: "homeowner" }],
    });
    expect(jobReceivable(s, ["deposit"]).total).toEqual(known(0n));
  });
  it("unknown installment amounts stay unknown, never 0", () => {
    const s = ledgerSummary({ contract: 1120000n, installments: unknown("installment amounts not set (MNY-7)"), invoicedThrough: null, invoicedDue: 0n, credits: 0n, events: [] });
    const r = jobReceivable(s, ["deposit"]);
    expect(r.installments[0]!.balance.known).toBe(false);
    expect(r.total.known).toBe(false);
  });
  it("ignores simulated rows as the ledger does", () => {
    const s = ledgerSummary({
      contract: 1120000n, installments: known(amounts), invoicedThrough: "deposit", invoicedDue: 0n, credits: 0n,
      events: [{ id: "s", kind: "settled", amount: 300000n, installment: "deposit", relatesTo: null, mode: "simulated", payer: "homeowner" }],
    });
    expect(jobReceivable(s, ["deposit"]).total).toEqual(known(300000n));
  });
});

describe("A48a countByAge", () => {
  it("buckets by whole days and returns counts only", () => {
    expect(AGE_BUCKETS.map((b) => b.key)).toEqual(["0-30", "31-60", "61-90", "91+"]);
    expect(countByAge([0, 30, 31, 60, 61, 90, 91, 400])).toEqual([
      { key: "0-30", label: "0 to 30 days", count: 2 }, { key: "31-60", label: "31 to 60 days", count: 2 },
      { key: "61-90", label: "61 to 90 days", count: 2 }, { key: "91+", label: "91 days or more", count: 2 },
    ]);
    expect(countByAge([]).every((b) => b.count === 0)).toBe(true);
  });
  it("a negative age (clock skew) counts in the first bucket", () => {
    expect(countByAge([-1])[0]!.count).toBe(1);
  });
});

// A48a R3: the two timers. Synthetic dates.
import { businessTimer, wallClockTimer } from "../../packages/domain/src/reports";
import { businessMinutesBetween, DEFAULT_BUSINESS_HOURS } from "../../packages/domain/src";

describe("A48a R3: timers", () => {
  const d = (s: string) => new Date(s);
  it("wall-clock minutes are whole minutes, and 0 is a real 0 only when both events exist", () => {
    expect(wallClockTimer(d("2026-03-02T10:00:00Z"), d("2026-03-02T11:30:59Z"))).toEqual({ recorded: true, minutes: 90 });
    expect(wallClockTimer(d("2026-03-02T10:00:00Z"), d("2026-03-02T10:00:10Z"))).toEqual({ recorded: true, minutes: 0 });
  });
  it("a missing start or end, or an end before the start, is not recorded, never 0", () => {
    const nr = { recorded: false, label: "not recorded" };
    expect(wallClockTimer(null, d("2026-03-02T10:00:00Z"))).toEqual(nr);
    expect(wallClockTimer(d("2026-03-02T10:00:00Z"), null)).toEqual(nr);
    expect(wallClockTimer(d("2026-03-02T11:00:00Z"), d("2026-03-02T10:00:00Z"))).toEqual(nr);
    expect(businessTimer(null, null, () => 5)).toEqual(nr);
  });
  it("business minutes use the given function, and an unusable zone reads not recorded", () => {
    const between = (a: Date, b: Date) => businessMinutesBetween(a, b, DEFAULT_BUSINESS_HOURS, "America/Chicago");
    // Friday 2026-03-06 16:30 to Monday 03-09 09:15 Chicago (CDT from 03-08): the default week is 08:00-17:00 Monday to Friday: 30 + 75 = 105.
    expect(businessTimer(d("2026-03-06T22:30:00Z"), d("2026-03-09T14:15:00Z"), between)).toEqual({ recorded: true, minutes: 105 });
    const bad = (a: Date, b: Date) => businessMinutesBetween(a, b, DEFAULT_BUSINESS_HOURS, "Not/AZone");
    expect(businessTimer(d("2026-03-06T22:30:00Z"), d("2026-03-09T14:15:00Z"), bad)).toEqual({ recorded: false, label: "not recorded" });
  });
});

// A48a R4: which rows of the CPA export move the ledger. Synthetic.
import { cashEffect, collectedDirection, CPA_EXPORT_COLUMNS } from "../../packages/domain/src/reports";

describe("A48a R4: cash effect of an export row", () => {
  it("manual settled is in; manual refund and reversal are out", () => {
    expect(collectedDirection("settled", "manual")).toBe("in");
    expect(collectedDirection("refund", "manual")).toBe("out");
    expect(collectedDirection("reversal", "manual")).toBe("out");
  });
  it("pending, failed, held, released and every simulated row move no money", () => {
    for (const k of ["pending", "failed", "held_by_mortgagee", "released_by_mortgagee"] as const) expect(collectedDirection(k, "manual"), k).toBeNull();
    for (const k of ["settled", "refund", "reversal", "pending"] as const) expect(collectedDirection(k, "simulated"), k).toBeNull();
  });
  it("collected carries the unsigned amount only with a direction; a credit memo carries credited only", () => {
    expect(cashEffect({ rowKind: "refund", mode: "manual", amount: 50000n })).toEqual({ direction: "out", collected: 50000n, credited: null });
    expect(cashEffect({ rowKind: "settled", mode: "simulated", amount: 50000n })).toEqual({ direction: null, collected: null, credited: null });
    expect(cashEffect({ rowKind: "credit_memo", mode: null, amount: 10000n })).toEqual({ direction: null, collected: null, credited: 10000n });
  });
  it("the header is fixed", () => {
    expect(CPA_EXPORT_COLUMNS[0]).toBe("job_number");
    expect(CPA_EXPORT_COLUMNS).toHaveLength(15);
  });
});
