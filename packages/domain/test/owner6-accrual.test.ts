import { describe, expect, it } from "vitest";

import {
  ACCRUAL_EXPORT_COLUMNS, ACCRUAL_RULES, type AccrualEvent, agreementBalance, buildAccrualRows, type CustomerEvent, type InstallmentKind, orderBalance,
  type PaymentEventKind, type SupplierEvent,
} from "../src";

// Owner6: the accrual-basis CPA export's pure rules. Synthetic cents.

let n = 0;
const base = (date: string, group = "ag1", job = 1) => ({ id: `e${String(++n).padStart(4, "0")}`, jobNumber: job, deleted: false, state: "executed", date, group });
const inv = (installment: InstallmentKind, amount: bigint | null, date = "2026-01-01", group = "ag1"): CustomerEvent => ({ ...base(date, group), type: "invoice", installment, amount });
const pay = (installment: InstallmentKind, amount: bigint, date = "2026-01-02", kind: PaymentEventKind = "settled", mode: "manual" | "simulated" = "manual", group = "ag1"): CustomerEvent =>
  ({ ...base(date, group), type: "payment", installment, kind, mode, amount, payerType: "homeowner", tender: null, reference: null });
const memo = (installment: InstallmentKind, amount: bigint, date = "2026-01-03", group = "ag1"): CustomerEvent => ({ ...base(date, group), type: "credit_memo", installment, amount });
const sup = (kind: SupplierEvent["kind"], amount: bigint, date = "2026-01-04", group = "o1"): SupplierEvent => ({ ...base(date, group), type: "supplier", kind, amount });

const bal = (events: CustomerEvent[]) => {
  const b = agreementBalance(events);
  if (!b.known) throw new Error("unknown");
  return b;
};
const permutations = <T,>(xs: T[]): T[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));
const identity = (events: CustomerEvent[]) => {
  const b = bal(events);
  for (const k of ["deposit", "progress", "final"] as const) expect(b[k].receivable + b[k].cash).toBe(b[k].revenue + b[k].liability);
};

describe("owner6 accrual rules", () => {
  it("lists AC-1 to AC-12, each with one sentence", () => {
    expect(ACCRUAL_RULES.map((r) => r.id)).toEqual(Array.from({ length: 12 }, (_, i) => `AC-${i + 1}`));
    for (const r of ACCRUAL_RULES) expect(r.text.length).toBeGreaterThan(20);
  });
  it("AC-1: progress and final are revenue, less credits, once invoiced; not before", () => {
    expect(bal([]).progress.revenue).toBe(0n);
    expect(bal([inv("progress", 4000n)]).progress.revenue).toBe(4000n);
    expect(bal([inv("progress", 4000n), memo("progress", 100n)]).progress.revenue).toBe(3900n);
    expect(bal([inv("final", 3000n)]).final.revenue).toBe(3000n);
  });
  it("AC-2: an unearned deposit is a liability of max(billed less credits, paid) and no revenue", () => {
    expect(bal([inv("deposit", 3000n)]).deposit).toMatchObject({ revenue: 0n, liability: 3000n, receivable: 3000n });
    expect(bal([inv("deposit", 3000n), pay("deposit", 3000n)]).deposit).toMatchObject({ revenue: 0n, liability: 3000n, receivable: 0n, cash: 3000n });
    expect(bal([inv("deposit", 3000n), pay("deposit", 3500n)]).deposit).toMatchObject({ revenue: 0n, liability: 3500n, receivable: 0n });
    expect(bal([pay("deposit", 500n)]).deposit).toMatchObject({ revenue: 0n, liability: 500n });
    expect(bal([inv("deposit", 3000n), memo("deposit", 200n)]).deposit.liability).toBe(2800n);
  });
  it("AC-3: the final invoice earns the deposit (billed, or paid when never invoiced); only an overpayment stays a liability", () => {
    const earned = bal([inv("deposit", 3000n), pay("deposit", 3000n), inv("final", 3000n)]);
    expect(earned.deposit).toMatchObject({ revenue: 3000n, liability: 0n, receivable: 0n });
    expect(bal([pay("deposit", 500n), inv("final", 3000n)]).deposit).toMatchObject({ revenue: 500n, liability: 0n, receivable: 0n });
    expect(bal([inv("deposit", 3000n), pay("deposit", 3200n), inv("final", 3000n)]).deposit).toMatchObject({ revenue: 3000n, liability: 200n });
    expect(bal([inv("deposit", 3000n), inv("final", 3000n)]).deposit).toMatchObject({ revenue: 3000n, liability: 0n, receivable: 3000n });
  });
  it("AC-4: cash before the invoice, or above it, is a customer-deposit liability", () => {
    expect(bal([pay("progress", 1000n)]).progress).toMatchObject({ revenue: 0n, liability: 1000n, receivable: 0n });
    expect(bal([inv("progress", 4000n), pay("progress", 4500n)]).progress).toMatchObject({ revenue: 4000n, liability: 500n });
    expect(bal([pay("final", 1000n), inv("final", 3000n)]).final).toMatchObject({ revenue: 3000n, liability: 0n, receivable: 2000n });
  });
  it("AC-5: receivable is billed less credits less paid, never below zero; the identity holds in every state", () => {
    expect(bal([inv("progress", 4000n), pay("progress", 1500n)]).progress.receivable).toBe(2500n);
    expect(bal([inv("progress", 4000n), pay("progress", 4500n)]).progress.receivable).toBe(0n);
    const all: CustomerEvent[] = [
      inv("deposit", 3000n), pay("deposit", 3000n), inv("progress", 4000n), memo("progress", 100n), pay("progress", 3900n), pay("progress", 500n, "2026-01-05", "refund"),
      pay("final", 200n), pay("final", 200n, "2026-01-06", "reversal"), pay("final", 4000n), inv("final", 3000n), pay("final", 900n, "2026-01-07", "refund"),
    ];
    for (let k = 0; k <= all.length; k++) identity(all.slice(0, k));
  });
  it("AC-6: a refund, a reversal and a credit memo change the balances through cash paid and credits", () => {
    const paid = [inv("progress", 4000n), pay("progress", 4000n)];
    expect(bal([...paid, pay("progress", 500n, "2026-01-05", "refund")]).progress).toMatchObject({ cash: 3500n, receivable: 500n, liability: 0n, revenue: 4000n });
    expect(bal([...paid, pay("progress", 500n, "2026-01-05", "reversal")]).progress.cash).toBe(3500n);
    expect(bal([...paid, memo("progress", 100n)]).progress).toMatchObject({ revenue: 3900n, liability: 100n, receivable: 0n });
  });
  it("AC-7: per order, expense is invoices less credits, payable that less payments (negative is prepaid), cash minus the payments", () => {
    expect(orderBalance([sup("supplier_invoice", 4000n)])).toEqual({ expense: 4000n, payable: 4000n, cash: 0n });
    expect(orderBalance([sup("supplier_invoice", 4000n), sup("supplier_credit", 300n), sup("supplier_payment", 1000n)])).toEqual({ expense: 3700n, payable: 2700n, cash: -1000n });
    expect(orderBalance([sup("supplier_payment", 500n)])).toEqual({ expense: 0n, payable: -500n, cash: -500n });
  });
  it("AC-8: pending, failed, held, released and simulated rows move nothing and have empty effect cells", () => {
    const before = bal([inv("progress", 4000n)]);
    for (const [kind, mode] of [["pending", "manual"], ["failed", "manual"], ["held_by_mortgagee", "manual"], ["released_by_mortgagee", "manual"], ["settled", "simulated"]] as const) {
      expect(bal([inv("progress", 4000n), pay("progress", 1000n, "2026-01-02", kind, mode)])).toEqual(before);
    }
    const events = [inv("progress", 4000n), pay("progress", 1000n, "2026-01-02", "pending"), pay("progress", 1000n, "2026-01-02", "settled", "simulated")];
    const rows = buildAccrualRows(events, "2026-01-01", "2026-01-31").filter((r) => r[4] !== "invoice" && r[4] !== "closing_balance");
    expect(rows).toHaveLength(2);
    for (const r of rows) expect(r.slice(11, 17)).toEqual([null, null, null, null, null, null]);
  });
  it("AC-9: one closing row per job at the period's last day, from the whole history", () => {
    const events: AccrualEvent[] = [
      inv("deposit", 3000n, "2025-12-20"), pay("deposit", 3000n, "2025-12-21"), inv("progress", 4000n, "2026-01-05"), pay("progress", 1000n, "2026-01-06"),
      sup("supplier_invoice", 2000n, "2026-01-05"), sup("supplier_payment", 500n, "2026-01-06"),
      { ...inv("deposit", 100n, "2026-01-02", "ag2"), jobNumber: 2 },
    ];
    const rows = buildAccrualRows(events, "2026-01-01", "2026-01-31");
    const closing = rows.filter((r) => r[4] === "closing_balance");
    expect(closing.map((r) => [r[0], r[5], r[17], r[18], r[19]])).toEqual([["P-1", "2026-01-31", 3000n, 3000n, 1500n], ["P-2", "2026-01-31", 100n, 100n, 0n]]);
    expect(rows.some((r) => r[5] === "2025-12-20")).toBe(false); // history is not a row
    expect(rows.at(-1)![4]).toBe("closing_balance");
  });
  it("AC-10: an unreadable amount leaves effect cells and the agreement's balances empty from then on, never 0", () => {
    expect(agreementBalance([inv("progress", null)])).toEqual({ known: false });
    const rows = buildAccrualRows([inv("progress", null, "2026-01-01"), pay("progress", 100n, "2026-01-02")], "2026-01-01", "2026-01-31");
    expect(rows[0]!.slice(10, 17)).toEqual([null, null, null, null, null, null, null]);
    expect(rows[1]!.slice(11, 17)).toEqual([null, null, null, null, null, null]);
    expect(rows[2]!.slice(17, 20)).toEqual([null, null, 0n]);
  });
  it("order independence: every permutation of the same events gives the same balances and the same rows", () => {
    const events: CustomerEvent[] = [inv("deposit", 3000n), pay("deposit", 3000n), inv("final", 3000n, "2026-01-05"), pay("final", 3000n, "2026-01-06"), memo("final", 50n, "2026-01-07")];
    const first = JSON.stringify(agreementBalance(events), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    const rows = JSON.stringify(buildAccrualRows(events, "2026-01-01", "2026-01-31"), (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    for (const p of permutations(events)) {
      expect(JSON.stringify(agreementBalance(p), (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(first);
      expect(JSON.stringify(buildAccrualRows(p, "2026-01-01", "2026-01-31"), (_k, v) => (typeof v === "bigint" ? v.toString() : v))).toBe(rows);
    }
  });
  it("one invoice counts per installment: a second invoice for it (acknowledged on the route) adds no revenue, receivable or liability, in any order", () => {
    const first = inv("progress", 4000n, "2026-01-05"), second = inv("progress", 4000n, "2026-01-06");
    const depA = inv("deposit", 3000n, "2026-01-01"), depB = inv("deposit", 3000n, "2026-01-01");
    for (const events of [[first, memo("progress", 100n), pay("progress", 1000n)], [depA, pay("deposit", 3000n), inv("final", 3000n, "2026-01-10")]]) {
      const dup = events.some((e) => e === depA) ? [...events, depB] : [...events, second];
      for (const p of permutations(dup)) expect(bal(p)).toEqual(bal(events));
    }
    expect(bal([first, second]).progress).toMatchObject({ revenue: 4000n, receivable: 4000n });
    // The same through the rows: the duplicate's row carries its amount and moves nothing, and the closing balance is the single invoice's.
    const rows = buildAccrualRows([first, second], "2026-01-01", "2026-01-31");
    const single = buildAccrualRows([first], "2026-01-01", "2026-01-31");
    expect(rows.at(-1)).toEqual(single.at(-1));
    expect(rows.filter((r) => r[4] === "invoice").map((r) => r.slice(11, 17))).toEqual([[4000n, 4000n, 0n, null, null, 0n], [0n, 0n, 0n, null, null, 0n]]);
    // Unknown stays unknown: a duplicate with an unreadable amount makes the balance unknown, never 0.
    expect(agreementBalance([first, inv("progress", null, "2026-01-06")]).known).toBe(false);
  });
  it("rows: the header, a deposit invoice then payment then final invoice, and the deposit_earned row on the final's day", () => {
    expect(ACCRUAL_EXPORT_COLUMNS).toHaveLength(22);
    expect(ACCRUAL_EXPORT_COLUMNS.slice(0, 11).at(-1)).toBe("amount_cents");
    expect(ACCRUAL_EXPORT_COLUMNS.slice(11)).toEqual(["revenue_cents", "receivable_cents", "deposit_liability_cents", "payable_cents", "expense_cents", "cash_cents", "closing_receivable_cents", "closing_deposit_liability_cents", "closing_payable_cents", "owner_furnished", "basis"]);
    const rows = buildAccrualRows([inv("deposit", 3000n, "2026-01-01"), pay("deposit", 3000n, "2026-01-02"), inv("final", 7000n, "2026-01-10")], "2026-01-01", "2026-01-31");
    const eff = (r: (typeof rows)[number]) => [r[4], r[3], r[10], ...r.slice(11, 17)];
    expect(rows.map(eff)).toEqual([
      ["invoice", "deposit", 3000n, 0n, 3000n, 3000n, null, null, 0n],
      ["settled", "deposit", 3000n, 0n, -3000n, 0n, null, null, 3000n],
      ["invoice", "final", 7000n, 7000n, 7000n, 0n, null, null, 0n],
      ["deposit_earned", "deposit", null, 3000n, 0n, -3000n, null, null, null],
      ["closing_balance", null, null, null, null, null, null, null, null],
    ]);
    expect(rows.at(-1)!.slice(17)).toEqual([7000n, 0n, 0n, "unknown", "accrual"]);
    expect(rows.every((r) => r.length === ACCRUAL_EXPORT_COLUMNS.length)).toBe(true);
  });
  it("supplier rows carry payable, expense and cash only", () => {
    const rows = buildAccrualRows([sup("supplier_invoice", 4000n, "2026-01-04"), sup("supplier_payment", 1500n, "2026-01-05")], "2026-01-01", "2026-01-31");
    expect(rows.map((r) => [r[4], r[10], ...r.slice(11, 17)])).toEqual([
      ["supplier_invoice", 4000n, null, null, null, 4000n, 4000n, 0n],
      ["supplier_payment", 1500n, null, null, null, -1500n, 0n, -1500n],
      ["closing_balance", null, null, null, null, null, null, null],
    ]);
    expect(rows.at(-1)!.slice(17, 20)).toEqual([0n, 0n, 2500n]);
  });
  it("a fully invoiced and fully paid job: revenue equals net cash, and the closing receivable and liability are 0", () => {
    const events: AccrualEvent[] = [
      inv("deposit", 3000n, "2026-01-01"), pay("deposit", 3000n, "2026-01-02"), inv("progress", 4000n, "2026-01-05"), memo("progress", 100n, "2026-01-06"), pay("progress", 3900n, "2026-01-07"),
      inv("final", 3000n, "2026-01-10"), pay("final", 3000n, "2026-01-11"), pay("final", 200n, "2026-01-12"), pay("final", 200n, "2026-01-12", "refund"),
    ];
    const rows = buildAccrualRows(events, "2026-01-01", "2026-01-31");
    const sum = (i: number) => rows.filter((r) => r[4] !== "closing_balance").reduce((s, r) => s + ((r[i] as bigint | null) ?? 0n), 0n);
    expect(sum(11)).toBe(9900n); // 3000 + 3900 + 3000
    expect(sum(16)).toBe(9900n);
    expect(sum(11)).toBe(sum(16));
    expect(rows.at(-1)!.slice(17, 20)).toEqual([0n, 0n, 0n]);
  });
});
