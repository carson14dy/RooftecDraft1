import { describe, expect, it } from "vitest";

import {
  APPROVE_UNKNOWN,
  approveRefusal,
  closeoutAdjustment,
  commissionAmount,
  COSTS_INCOMPLETE,
  netLines,
  payoutRefusal,
  RATES_NOT_SET,
  rateFor,
  rateStartAllowed,
  type RateRow,
  reversalAmount,
} from "../src/commission";
import { jobProfit, realizedMargin } from "../src/costs";
import { dollars, percent } from "../src/units";
import { known, unknown } from "../src/unknown";

// A15b worked figures (synthetic): a $10,000.00 job with $6,000.00 of direct costs has $4,000.00 of profit (40%).
const CONTRACT = known(dollars("10000.00"));
const PROFIT = known(dollars("4000.00"));
const R12 = known(percent("12"));
const R20 = known(percent("20"));
const RATES: RateRow[] = [{ startDay: "2026-01-01", companyLead: percent("12"), foundByRep: percent("20") }];

describe("A15b: the commission amount", () => {
  it("12% of profit on a company or assigned lead: $3,000.00 x 40% x 12% = $144.00", () => {
    expect(commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: R12 })).toEqual(known(dollars("144.00")));
  });
  it("20% of profit on a lead the rep found: $3,000.00 x 40% x 20% = $240.00", () => {
    expect(commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: R20 })).toEqual(known(dollars("240.00")));
  });
  it("is payment x profit / contract x rate, to the cent, in one rounding (half up)", () => {
    // $1,234.57 x ($3,333.33 / $9,876.54) x 12% = $50.0001...: $50.00 to the cent
    const got = commissionAmount({ payment: dollars("1234.57"), contract: known(dollars("9876.54")), profit: known(dollars("3333.33")), rate: R12 });
    const exact = (123457n * 333333n * 120000n * 2n + 987654n * 1000000n) / (987654n * 1000000n * 2n);
    expect(got).toEqual(known(exact));
    expect(got).toEqual(known(5000n));
    // exactly half a cent rounds up
    expect(commissionAmount({ payment: 5n, contract: known(100n), profit: known(100n), rate: known(percent("10")) })).toEqual(known(1n)); // 0.5 cent
    expect(commissionAmount({ payment: 4n, contract: known(100n), profit: known(100n), rate: known(percent("10")) })).toEqual(known(0n)); // 0.4 cent
  });
  it("is unknown while the profit is unknown, never zero", () => {
    const r = commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: unknown("material cost not entered"), rate: R12 });
    expect(r).toEqual({ known: false, reason: COSTS_INCOMPLETE });
  });
  it("is unknown while the rate is unset (and the profit is positive)", () => {
    expect(commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: rateFor("company", [], "2026-06-01") })).toEqual({ known: false, reason: RATES_NOT_SET });
  });
  it("is $0.00 for a job with no profit or a loss: the rep is never charged (COM-7)", () => {
    for (const p of [0n, -100_000n]) {
      expect(commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: known(p), rate: R20 })).toEqual(known(0n));
    }
    // even with the rate unset: no profit pays nothing
    expect(commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: known(0n), rate: unknown(RATES_NOT_SET) })).toEqual(known(0n));
  });
  it("takes no excise off before profit (COM-6): the profit is the contract less the direct costs, as jobProfit gives it", () => {
    const profit = jobProfit({ contract: CONTRACT, direct: known(dollars("6000.00")) });
    expect(profit).toEqual(PROFIT);
    expect(commissionAmount({ payment: dollars("10000.00"), contract: CONTRACT, profit, rate: R12 })).toEqual(known(dollars("480.00")));
  });
  it("leaves MNY-4's reported profit as it was: the margin net of the excise is worked on its own, and commission is taken from the profit before it", () => {
    const counted = known(dollars("6000.00"));
    const reported = realizedMargin({ contract: dollars("10000.00"), counted, exciseRate: percent("2.041") });
    expect(reported).toEqual(known(dollars("3795.90"))); // 10,000.00 - 204.10 excise - 6,000.00
    // commission is on $4,000.00 (no excise off), so 12% of a $10,000.00 payment is $480.00, not the $455.51 the net figure would give
    expect(commissionAmount({ payment: dollars("10000.00"), contract: CONTRACT, profit: jobProfit({ contract: CONTRACT, direct: counted }), rate: R12 })).toEqual(known(dollars("480.00")));
    expect(realizedMargin({ contract: dollars("10000.00"), counted, exciseRate: percent("2.041") })).toEqual(reported);
    expect(realizedMargin({ contract: dollars("10000.00"), counted, exciseRate: null }).known).toBe(false); // MNY-4 stays unset: still unknown
  });
  it("refuses a negative payment: a refund is a reversal", () => {
    expect(() => commissionAmount({ payment: -1n, contract: CONTRACT, profit: PROFIT, rate: R12 })).toThrow(RangeError);
  });
});

describe("A15b: the rate in force on the agreement's executed day", () => {
  const two: RateRow[] = [...RATES, { startDay: "2026-09-01", companyLead: percent("10"), foundByRep: percent("15") }];
  it("a job executed before a rate change keeps the rate it was executed under", () => {
    expect(rateFor("company", two, "2026-08-31")).toEqual(known(percent("12")));
    expect(rateFor("found", two, "2026-08-31")).toEqual(known(percent("20")));
    expect(rateFor("company", two, "2026-09-01")).toEqual(known(percent("10")));
    expect(rateFor("found", two, "2026-12-01")).toEqual(known(percent("15")));
  });
  it("the constants page's pair (COM-3 12%, COM-4 20%) is the base until a later pair is entered", () => {
    const base = { companyLead: percent("12"), foundByRep: percent("20") };
    expect(rateFor("company", [], "2026-06-01", base)).toEqual(known(percent("12")));
    expect(rateFor("found", [], "2026-06-01", base)).toEqual(known(percent("20")));
    expect(rateFor("company", [], null, base).known).toBe(false);
    const later: RateRow[] = [{ startDay: "2026-09-01", companyLead: percent("10"), foundByRep: percent("15") }];
    expect(rateFor("company", later, "2026-08-31", base)).toEqual(known(percent("12")));
    expect(rateFor("company", later, "2026-09-01", base)).toEqual(known(percent("10")));
  });
  it("is unknown before the first start day and with no rates", () => {
    expect(rateFor("company", RATES, "2025-12-31").known).toBe(false);
    expect(rateFor("company", [], "2026-06-01")).toEqual({ known: false, reason: RATES_NOT_SET });
    expect(rateFor("company", RATES, null).known).toBe(false);
  });
  it("a new pair starts after today and after the pair before it, so it never reaches an executed job", () => {
    expect(rateStartAllowed({ existing: [], startDay: "2020-01-01", today: "2026-12-08" })).toBe(false);
    expect(rateStartAllowed({ existing: [], startDay: "2026-12-09", today: "2026-12-08" })).toBe(true);
    expect(rateStartAllowed({ existing: RATES, startDay: "2026-12-08", today: "2026-12-08" })).toBe(false);
    expect(rateStartAllowed({ existing: RATES, startDay: "2026-12-09", today: "2026-12-08" })).toBe(true);
    expect(rateStartAllowed({ existing: two, startDay: "2026-08-01", today: "2026-01-01" })).toBe(false);
  });
});

describe("A15b: a reversing line", () => {
  it("a full refund reverses the whole line to the cent; the original is not touched", () => {
    const orig = commissionAmount({ payment: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: R12 });
    expect(reversalAmount({ original: orig, paymentCents: dollars("3000.00"), refundedToDateCents: dollars("3000.00"), earlierReversedCents: 0n })).toEqual(known(-dollars("144.00")));
    expect(orig).toEqual(known(dollars("144.00")));
  });
  it("a part refund reverses its share", () => {
    expect(reversalAmount({ original: known(dollars("144.00")), paymentCents: dollars("3000.00"), refundedToDateCents: dollars("1000.00"), earlierReversedCents: 0n })).toEqual(known(-dollars("48.00")));
  });
  it("is unknown when the line it reverses is", () => {
    expect(reversalAmount({ original: unknown(COSTS_INCOMPLETE), paymentCents: 100n, refundedToDateCents: 100n, earlierReversedCents: 0n }).known).toBe(false);
  });
  it("two half refunds reverse the whole line and never a cent more: $143.99 on $3,000.00, two refunds of $1,500.00", () => {
    const original = known(14399n);
    const first = reversalAmount({ original, paymentCents: 300000n, refundedToDateCents: 150000n, earlierReversedCents: 0n });
    expect(first).toEqual(known(-7200n)); // 71.995 rounds up
    const second = reversalAmount({ original, paymentCents: 300000n, refundedToDateCents: 300000n, earlierReversedCents: 7200n });
    expect(second).toEqual(known(-7199n));
    expect(7200n + 7199n).toBe(14399n);
    // rounding each half alone would have taken back 144.00: a cent too much
    expect(2n * 7200n).toBe(14400n);
    // never more than the original, whatever is refunded
    expect(reversalAmount({ original, paymentCents: 300000n, refundedToDateCents: 400000n, earlierReversedCents: 14399n })).toEqual(known(0n));
  });
});

describe("A15b: the closeout adjustment", () => {
  const line = (n: string) => known(dollars(n));
  it("makes the job's total equal the commission from actual costs (costs came in lower: profit $4,500)", () => {
    // three payments cleared, each a line at the estimate's profit ($4,000 of $10,000): 144 + 192 + 144 = 480; actual profit $4,500 -> 540
    const lines = [line("144.00"), line("192.00"), line("144.00")];
    const adj = closeoutAdjustment({ netClearedCents: dollars("10000.00"), contract: CONTRACT, profit: known(dollars("4500.00")), rate: R12, existing: lines });
    expect(adj).toEqual(known(dollars("60.00")));
    expect(480_00n + 60_00n).toBe(54000n);
  });
  it("is negative when actual costs were higher, and the total still equals the commission from actual costs", () => {
    const adj = closeoutAdjustment({ netClearedCents: dollars("10000.00"), contract: CONTRACT, profit: known(dollars("3000.00")), rate: R12, existing: [line("480.00")] });
    expect(adj).toEqual(known(-dollars("120.00")));
  });
  it("a loss makes the target $0.00: the earlier lines are reversed by a negative adjustment, never charged to the rep beyond them", () => {
    expect(closeoutAdjustment({ netClearedCents: dollars("10000.00"), contract: CONTRACT, profit: known(-1n), rate: R12, existing: [line("480.00")] })).toEqual(known(-dollars("480.00")));
  });
  it("is unknown while the actual costs are", () => {
    expect(closeoutAdjustment({ netClearedCents: 1n, contract: CONTRACT, profit: unknown("x"), rate: R12, existing: [] }).known).toBe(false);
  });
  it("is unknown while a rate is unset or the contract is unknown, so the server holds the adjustment back instead of making an unknown one", () => {
    expect(closeoutAdjustment({ netClearedCents: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: unknown(RATES_NOT_SET), existing: [] })).toEqual({ known: false, reason: RATES_NOT_SET });
    expect(closeoutAdjustment({ netClearedCents: dollars("3000.00"), contract: unknown("no contract"), profit: PROFIT, rate: R12, existing: [] }).known).toBe(false);
  });
  it("counts refunds: only the net cleared money earns", () => {
    expect(closeoutAdjustment({ netClearedCents: dollars("7000.00"), contract: CONTRACT, profit: PROFIT, rate: R12, existing: [] })).toEqual(known(dollars("336.00")));
  });
  it("a line with an unknown amount counts for nothing: the adjustment replaces it", () => {
    expect(closeoutAdjustment({ netClearedCents: dollars("3000.00"), contract: CONTRACT, profit: PROFIT, rate: R12, existing: [unknown(COSTS_INCOMPLETE)] })).toEqual(known(dollars("144.00")));
  });
});

describe("A15b: netting a negative balance against later lines", () => {
  it("takes a negative line off the next positive lines and changes no past line", () => {
    const input = [
      { id: "a", amount: known(dollars("144.00")) },
      { id: "b", amount: known(-dollars("200.00")) },
      { id: "c", amount: known(dollars("100.00")) },
      { id: "d", amount: known(dollars("240.00")) },
    ];
    const snapshot = JSON.stringify(input, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const { rows, carry } = netLines(input);
    expect(JSON.stringify(input, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(snapshot);
    expect(rows.map((r) => r.payable)).toEqual([known(14400n), known(0n), known(0n), known(14000n)]);
    expect(rows.map((r) => r.nettedCents)).toEqual([0n, 0n, 10000n, 10000n]);
    expect(carry).toBe(0n);
  });
  it("keeps an outstanding balance, and never charges the rep", () => {
    const { rows, carry } = netLines([{ id: "a", amount: known(dollars("50.00")) }, { id: "b", amount: known(-dollars("120.00")) }, { id: "c", amount: known(dollars("30.00")) }]);
    expect(rows.every((r) => r.payable.known && r.payable.value >= 0n)).toBe(true);
    expect(carry).toBe(9000n); // 120.00 owed back, 30.00 netted from the next line
  });
  it("an unknown line stays unknown and moves nothing", () => {
    const { rows, carry } = netLines([{ id: "a", amount: unknown(COSTS_INCOMPLETE) }, { id: "b", amount: known(-100n) }]);
    expect(rows[0]!.payable.known).toBe(false);
    expect(carry).toBe(100n);
  });
});

describe("A15b: approve and pay out", () => {
  it("approve is refused while the amount is unknown", () => {
    expect(approveRefusal({ amount: unknown(COSTS_INCOMPLETE), state: "earned" })).toBe(APPROVE_UNKNOWN);
    expect(approveRefusal({ amount: known(0n), state: "earned" })).toBeNull();
    expect(approveRefusal({ amount: known(1n), state: "approved" })).not.toBeNull();
  });
  it("a line is marked paid out only after it is approved, once", () => {
    expect(payoutRefusal({ state: "earned" })).not.toBeNull();
    expect(payoutRefusal({ state: "approved" })).toBeNull();
    expect(payoutRefusal({ state: "paid_out" })).not.toBeNull();
  });
});
