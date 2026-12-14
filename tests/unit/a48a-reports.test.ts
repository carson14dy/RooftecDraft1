import { describe, expect, it } from "vitest";

import { EXCISE_UNSET_MARGIN, type InstallmentAmounts, type LedgerEvent, ledgerSummary, known, unknown } from "../../packages/domain/src";
import { acceptShare, actualDirectCost, AGE_BUCKETS, countByAge, ESTIMATED_COST_MARGIN, jobMargin, jobReceivable, NO_APPROVED_QUOTE, OVERHEAD_UNSET_MARGIN, quoteCounts, reasonCounts, sourceCounts } from "../../packages/domain/src/reports";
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

// A48a R2: margin by job. Synthetic rates: excise 2.5% (25000n in Percent units), overhead 10% (100000n).
describe("A48a jobMargin", () => {
  const EXCISE = 25_000n;
  const OVERHEAD = 100_000n;
  it("known: 10,000.00 contract, 6,000.00 direct: excise 250.00, overhead 600.00, margin 3,150.00", () => {
    const m = jobMargin({ contract: known(1_000_000n), direct: known(600_000n), exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(m).toEqual({ contract: known(1_000_000n), direct: known(600_000n), excise: known(25_000n), overhead: known(60_000n), margin: known(315_000n) });
  });
  it("rounds each line half up to the cent", () => {
    // 1,000.20 x 2.5% = 25.005 -> 25.01; 400.10 x 10% = 40.010 -> 40.01
    const up = jobMargin({ contract: known(100_020n), direct: known(40_010n), exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(up.excise).toEqual(known(2_501n));
    expect(up.overhead).toEqual(known(4_001n));
    // 1,000.01 x 2.5% = 25.00025 -> 25.00; 400.04 x 10% = 40.004 -> 40.00
    const down = jobMargin({ contract: known(100_001n), direct: known(40_004n), exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(down.excise).toEqual(known(2_500n));
    expect(down.overhead).toEqual(known(4_000n));
    expect(down.margin).toEqual(known(100_001n - 2_500n - 40_004n - 4_000n)); // 53,497
    expect(down.margin).toEqual(known(53_497n));
  });
  it("may be negative: 5,000.00 contract, 6,000.00 direct: 5,000 - 125 - 6,000 - 600 = -1,725.00", () => {
    expect(jobMargin({ contract: known(500_000n), direct: known(600_000n), exciseRate: EXCISE, overheadPct: OVERHEAD }).margin).toEqual(known(-172_500n));
  });
  it("unknown contract: the margin carries the contract's reason, never 0", () => {
    const m = jobMargin({ contract: unknown("no contract price"), direct: known(600_000n), exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(m.margin).toEqual(unknown("no contract price"));
    expect(m.excise).toEqual(unknown("no contract price"));
    expect(m.overhead).toEqual(known(60_000n));
  });
  it("unknown direct cost: the margin carries its reason; excise still reads", () => {
    const m = jobMargin({ contract: known(1_000_000n), direct: unknown("material cost not entered"), exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(m.margin).toEqual(unknown("material cost not entered"));
    expect(m.overhead).toEqual(unknown("material cost not entered"));
    expect(m.excise).toEqual(known(25_000n));
  });
  it("MNY-4 unset: unknown with the excise reason", () => {
    const m = jobMargin({ contract: known(1_000_000n), direct: known(600_000n), exciseRate: null, overheadPct: OVERHEAD });
    expect(m.margin).toEqual(unknown(EXCISE_UNSET_MARGIN));
    expect(m.excise).toEqual(unknown(EXCISE_UNSET_MARGIN));
  });
  it("PRC-5 unset: unknown with the overhead reason", () => {
    const m = jobMargin({ contract: known(1_000_000n), direct: known(600_000n), exciseRate: EXCISE, overheadPct: null });
    expect(m.margin).toEqual(unknown(OVERHEAD_UNSET_MARGIN));
    expect(m.overhead).toEqual(unknown(OVERHEAD_UNSET_MARGIN));
  });
  it("several parts missing: the reason names each, in order", () => {
    const m = jobMargin({ contract: known(1_000_000n), direct: unknown("no cost recorded"), exciseRate: null, overheadPct: null });
    expect(m.margin).toEqual(unknown(`no cost recorded; ${EXCISE_UNSET_MARGIN}; ${OVERHEAD_UNSET_MARGIN}`));
  });
});

// A48a review round 1: the margin is an actual one, so a counted cost line still at "estimated" leaves the direct cost unknown.
describe("A48a actualDirectCost", () => {
  const EXCISE = 25_000n;
  const OVERHEAD = 100_000n;
  it("an estimated line makes the direct cost unknown with the reason, and the margin with it, never the estimate", () => {
    const d = actualDirectCost(known(600_000n), ["paid", "estimated"]);
    expect(d).toEqual(unknown(ESTIMATED_COST_MARGIN));
    expect(ESTIMATED_COST_MARGIN).toBe("margin unknown: a cost is still estimated");
    const m = jobMargin({ contract: known(1_000_000n), direct: d, exciseRate: EXCISE, overheadPct: OVERHEAD });
    expect(m.margin).toEqual(unknown(ESTIMATED_COST_MARGIN));
    expect(m.excise).toEqual(known(25_000n));
  });
  it("committed, invoiced and paid lines count: the direct cost stands", () => {
    expect(actualDirectCost(known(600_000n), ["committed", "invoiced", "paid"])).toEqual(known(600_000n));
    expect(actualDirectCost(known(600_000n), [])).toEqual(known(600_000n));
  });
  it("an already unknown direct cost keeps its own reason", () => {
    expect(actualDirectCost(unknown("material cost not entered"), ["estimated"])).toEqual(unknown("material cost not entered"));
  });
});

// A48a W8: the count reports' pure maths. Synthetic.
describe("A48a W8 acceptShare", () => {
  it("is a whole percent, half up", () => {
    expect(acceptShare(3, 2)).toBe("67%");
    expect(acceptShare(3, 1)).toBe("33%");
    expect(acceptShare(8, 1)).toBe("13%"); // 12.5 rounds up
    expect(acceptShare(8, 3)).toBe("38%"); // 37.5 rounds up
    expect(acceptShare(4, 0)).toBe("0%");
    expect(acceptShare(5, 5)).toBe("100%");
  });
  it("is unknown, never 0%, when nothing was approved", () => {
    expect(acceptShare(0, 0)).toBe(NO_APPROVED_QUOTE);
    expect(NO_APPROVED_QUOTE).toBe("unknown: no approved quote");
  });
  it("refuses an impossible pair", () => {
    expect(() => acceptShare(1, 2)).toThrow(RangeError);
    expect(() => acceptShare(1.5, 1)).toThrow(RangeError);
  });
});

describe("A48a W8 quoteCounts", () => {
  const groups = [{ id: "z", name: "Zed" }, { id: "a", name: "Ann" }, { id: "n", name: "Nobody" }];
  const jobs = [{ group: "a", accepted: true }, { group: "a", accepted: false }, { group: "a", accepted: true }, { group: "z", accepted: false }];
  it("keeps the order given (not a count order) and the rows sum to the All row", () => {
    const r = quoteCounts(groups, jobs);
    expect(r.rows.map((x) => x.name)).toEqual(["Zed", "Ann", "Nobody"]);
    expect(r.rows.map((x) => [x.approved, x.accepted, x.share])).toEqual([[1, 0, "0%"], [3, 2, "67%"], [0, 0, NO_APPROVED_QUOTE]]);
    expect(r.all).toEqual({ approved: 4, accepted: 2, share: "50%" });
    expect(r.rows.reduce((n, x) => n + x.approved, 0)).toBe(r.all.approved);
  });
  it("reads an empty list as unknown, and refuses a job with no row", () => {
    expect(quoteCounts(groups, []).all.share).toBe(NO_APPROVED_QUOTE);
    expect(() => quoteCounts(groups, [{ group: "q", accepted: false }])).toThrow(RangeError);
  });
});

describe("A48a W8 reasonCounts and sourceCounts", () => {
  it("lists every reason in order with 0, and counts only listed reasons", () => {
    expect(reasonCounts(["a", "b", "c"], ["c", "c", "a", "x" as never])).toEqual({ rows: [{ reason: "a", count: 1 }, { reason: "b", count: 0 }, { reason: "c", count: 2 }], all: { count: 3 } });
  });
  it("counts every received project as a lead and the sold ones among them as jobs, per source", () => {
    const r = sourceCounts(["p", "q"], [{ source: "q", isJob: true }, { source: "q", isJob: false }, { source: "q", isJob: false }]);
    expect(r.rows).toEqual([{ source: "p", leads: 0, jobs: 0 }, { source: "q", leads: 3, jobs: 1 }]);
    expect(r.all).toEqual({ leads: 3, jobs: 1 });
  });
});

// A48a part 2: the pilot records' pure checks.
import { BASELINE_FIELDS, checkBaseline, checkFixText, checkReview, checkWithdrawalReason, PILOT_LIMITS, REVIEW_FIGURE_LABELS, REVIEW_FIGURES, REVIEW_RESULTS } from "../../packages/domain/src/reports";

describe("pilot records: the lists", () => {
  it("name five figures, two results and five baseline measures, each figure labelled", () => {
    expect(REVIEW_FIGURES).toEqual(["wipe", "restore", "export", "unaided", "teachback"]);
    expect(REVIEW_RESULTS).toEqual(["passed", "not_passed"]);
    expect(BASELINE_FIELDS).toEqual(["fixes", "arriveMinutes", "roofMinutes", "officeMinutes", "photosDocuments"]);
    expect(Object.keys(REVIEW_FIGURE_LABELS)).toEqual([...REVIEW_FIGURES]);
  });
});

describe("pilot records: a fix line", () => {
  it("trims the words and takes whole minutes 1 to 999", () => {
    expect(checkFixText({ what: "  Wrong area  ", minutes: 20 })).toEqual({ ok: true, value: { what: "Wrong area", minutes: 20 } });
    expect(checkFixText({ what: "x", minutes: "999" })).toEqual({ ok: true, value: { what: "x", minutes: 999 } });
    expect(checkFixText({ what: "x".repeat(300), minutes: 1 }).ok).toBe(true);
  });
  it("refuses empty, long, zero, 1000, fractional and non-numeric values, naming the field", () => {
    expect(checkFixText({ what: "   ", minutes: 5 })).toMatchObject({ ok: false, field: "what" });
    expect(checkFixText({ what: "x".repeat(301), minutes: 5 })).toMatchObject({ ok: false, field: "what" });
    expect(checkFixText({ minutes: 5 })).toMatchObject({ ok: false, field: "what" });
    for (const minutes of [0, 1000, 1.5, "1.5", "abc", -3, null, undefined, true]) expect(checkFixText({ what: "x", minutes }), String(minutes)).toMatchObject({ ok: false, field: "minutes" });
    expect(checkFixText(null)).toMatchObject({ ok: false });
  });
  it("takes a withdrawal reason of 1 to 300 characters", () => {
    expect(checkWithdrawalReason({ reason: " Wrong job " })).toEqual({ ok: true, value: "Wrong job" });
    expect(checkWithdrawalReason({ reason: "" }).ok).toBe(false);
    expect(checkWithdrawalReason({ reason: "x".repeat(PILOT_LIMITS.text + 1) }).ok).toBe(false);
  });
});

describe("pilot records: the baseline", () => {
  const full = { fixes: 2, arriveMinutes: 240, roofMinutes: 300, officeMinutes: 90, photosDocuments: 40 };
  it("needs all five, each 0 to 9999; a missing measure is refused, never 0", () => {
    expect(checkBaseline(full)).toEqual({ ok: true, value: full });
    expect(checkBaseline({ fixes: 0, arriveMinutes: 0, roofMinutes: 0, officeMinutes: 0, photosDocuments: 9999 }).ok).toBe(true);
    for (const f of BASELINE_FIELDS) {
      const { [f]: _gone, ...rest } = full;
      expect(checkBaseline(rest), f).toMatchObject({ ok: false, field: f });
      expect(checkBaseline({ ...full, [f]: -1 }), f).toMatchObject({ ok: false, field: f });
      expect(checkBaseline({ ...full, [f]: 10000 }), f).toMatchObject({ ok: false, field: f });
      expect(checkBaseline({ ...full, [f]: 1.5 }), f).toMatchObject({ ok: false, field: f });
      expect(checkBaseline({ ...full, [f]: null }), f).toMatchObject({ ok: false, field: f });
    }
  });
});

describe("pilot records: a review result", () => {
  const ok = { figure: "wipe", result: "passed", checkedOn: "2026-12-12", checkedBy: " Carson ", note: " fine " };
  it("accepts a figure, a result, a day not after today, a name and an optional note", () => {
    expect(checkReview(ok, "2026-12-12")).toEqual({ ok: true, value: { figure: "wipe", result: "passed", checkedOn: "2026-12-12", checkedBy: "Carson", note: "fine" } });
    expect(checkReview({ ...ok, note: undefined }, "2026-12-12")).toMatchObject({ ok: true, value: { note: null } });
    expect(checkReview({ ...ok, note: "   " }, "2026-12-12")).toMatchObject({ ok: true, value: { note: null } });
    expect(checkReview({ ...ok, checkedBy: "x".repeat(120), note: "x".repeat(500) }, "2026-12-12").ok).toBe(true);
  });
  it("refuses an unknown figure or result, a bad or future day, a blank or long name and a long note", () => {
    expect(checkReview({ ...ok, figure: "other" }, "2026-12-12")).toMatchObject({ ok: false, field: "figure" });
    expect(checkReview({ ...ok, result: "maybe" }, "2026-12-12")).toMatchObject({ ok: false, field: "result" });
    for (const checkedOn of [undefined, "2026-02-30", "12/12/2026", "2026-12-13", "0000-01-01", "1899-12-31"]) expect(checkReview({ ...ok, checkedOn }, "2026-12-12"), String(checkedOn)).toMatchObject({ ok: false, field: "checkedOn" });
    expect(checkReview({ ...ok, checkedBy: " " }, "2026-12-12")).toMatchObject({ ok: false, field: "checkedBy" });
    // A NUL character cannot be stored in PostgreSQL text: refused as a 400, never a 500 (review round 3).
    expect(checkReview({ ...ok, checkedBy: "Car\u0000son" }, "2026-12-12")).toMatchObject({ ok: false, field: "checkedBy" });
    expect(checkReview({ ...ok, note: "a\u0000b" }, "2026-12-12")).toMatchObject({ ok: false, field: "note" });
    expect(checkFixText({ what: "x\u0000", minutes: 5 })).toMatchObject({ ok: false, field: "what" });
    expect(checkReview({ ...ok, checkedBy: "x".repeat(121) }, "2026-12-12")).toMatchObject({ ok: false, field: "checkedBy" });
    expect(checkReview({ ...ok, note: "x".repeat(501) }, "2026-12-12")).toMatchObject({ ok: false, field: "note" });
    expect(checkReview({ ...ok, note: 5 }, "2026-12-12")).toMatchObject({ ok: false, field: "note" });
  });
});

import { SIGNED_DOCUMENT_KINDS } from "../../packages/domain/src/reports";
import { documentTitle, type ListedKind } from "../../server/document-rows";

describe("pilot records: the signed document kinds", () => {
  // Carson, 2026-12-14: build with the recommended option (the certificate and the warranty count); he may change it later.
  it("are exactly the quote, agreement, change order, cancellation notice, execution record, certificate and warranty, each a kind of the document list", () => {
    expect([...SIGNED_DOCUMENT_KINDS].sort()).toEqual(["agreement", "cancellation_notice", "certificate", "change_order", "execution_record", "quote", "warranty"]);
    for (const kind of SIGNED_DOCUMENT_KINDS) expect(documentTitle(kind as ListedKind), kind).toBeTruthy();
  });
  it("leave out uploaded files, internal prints and payment papers", () => {
    for (const kind of ["job_file", "work_order", "pick_list", "inspection_report", "invoice", "receipt", "credit_memo"]) expect(SIGNED_DOCUMENT_KINDS, kind).not.toContain(kind);
  });
});
