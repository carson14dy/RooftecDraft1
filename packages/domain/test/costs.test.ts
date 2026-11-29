import { describe, expect, it } from "vitest";

import {
  type CostEntryInput,
  type CostState,
  EXCISE_UNSET_MARGIN,
  MATERIAL_COST_NOT_ENTERED,
  PERMIT_FEE_NOT_ENTERED,
  PERMIT_RECORD_NOT_ENTERED,
  PERMIT_REQUIREMENT_UNKNOWN,
  costLineView,
  costViews,
  jobDirectCosts,
  jobProfit,
  NO_PAYMENT_RECORDED,
  paidToCrewMember,
  permitFeeCost,
  realizedMargin,
} from "../src/costs";
import { type Maybe, known, unknown } from "../src/unknown";

// T15-CB1 (T15-NAMED), inline: its golden file, fixtures/golden/t15-named-cases.json, is signed 2026-11-16 and lands with A12a
// (as A10 did for T15-1099), which then reads it again. The values are the draft's, unchanged.
interface Raw { id: string; projectId: string; postsToProjectId: string; lineKey: string; state: CostState; amount: string; seq: string }
const cb1 = {
  entries: [
    { id: "e1", projectId: "p1", postsToProjectId: "p1", lineKey: "labor", state: "estimated", amount: "200000", seq: "1" },
    { id: "e2", projectId: "p1", postsToProjectId: "p1", lineKey: "labor", state: "paid", amount: "210000", seq: "2" },
    { id: "e3", projectId: "p1", postsToProjectId: "p1", lineKey: "supplies", state: "invoiced", amount: "380000", seq: "3" },
    { id: "e4", projectId: "p2", postsToProjectId: "p1", lineKey: "callback_labor", state: "paid", amount: "15000", seq: "4" },
  ] as Raw[],
  expect: {
    p1CountedBefore: "590000",
    p1Counted: "605000",
    p1ByState: { estimated: "200000", committed: "0", invoiced: "380000", paid: "225000" } as Record<CostState, string>,
  },
};
const all: CostEntryInput[] = cb1.entries.map((e) => ({ ...e, amount: known(BigInt(e.amount)), seq: BigInt(e.seq) }));

const at = (n: number): CostEntryInput => all[n] as CostEntryInput;

describe("costViews", () => {
  it("T15-CB1: a callback's cost posts to the original job and lowers its margin base", () => {
    expect(costViews(all, "p1").counted).toEqual(known(BigInt(cb1.expect.p1Counted)));
    expect(costViews(all.slice(0, 3), "p1").counted).toEqual(known(BigInt(cb1.expect.p1CountedBefore)));
    expect(costViews(all, "p2").counted).toEqual(unknown("no cost recorded"));
  });
  it("byState is side by side and never summed", () => {
    const v = costViews(all, "p1");
    const total = (Object.keys(cb1.expect.p1ByState) as CostState[]).map((s) => {
      expect(v.byState[s].total).toBe(BigInt(cb1.expect.p1ByState[s]));
      return v.byState[s].total;
    }).reduce((a, b) => a + b, 0n);
    expect(total).toBe(805_000n);
    expect(v.counted).toEqual(known(605_000n));
    expect(v.byState.paid.lines).toBe(2);
  });
  it("an unknown amount keeps the count unknown and names its line", () => {
    const withUnknown = [...all, { id: "e5", projectId: "p1", postsToProjectId: "p1", lineKey: "dump", state: "committed" as const, amount: unknown("quote not in"), seq: 5n }];
    const v = costViews(withUnknown, "p1");
    expect(v.counted).toEqual(unknown("cost unknown for: dump"));
    expect(v.byState.committed.unknownLines).toEqual(["dump"]);
    expect(v.byState.committed.total).toBe(0n);
  });
  it("refuses a non-positive amount and a duplicate id", () => {
    expect(() => costViews([{ ...at(0), amount: known(0n) }], "p1")).toThrow(RangeError);
    expect(() => costViews([at(0), at(0)], "p1")).toThrow(TypeError);
  });
});

describe("costLineView", () => {
  it("labor: latest paid counts once", () => {
    const v = costLineView(all.slice(0, 2));
    expect(v.latest).toBe("paid");
    expect(v.counted).toEqual(known(210_000n));
    expect(v.states.estimated).toEqual(known(200_000n));
  });
  it("entries in one state add up (round 2): labor paid 5,000 and then 4,000 is 9,000, and the direct costs agree", () => {
    const pay = (id: string, cents: bigint, seq: bigint): CostEntryInput => ({ id, projectId: "p1", postsToProjectId: "p1", lineKey: "labor", state: "paid", amount: known(cents), seq });
    const two = [pay("a", 500_000n, 1n), pay("b", 400_000n, 2n)];
    expect(costLineView(two).counted).toEqual(known(900_000n));
    expect(costViews(two, "p1").counted).toEqual(known(900_000n));
    expect(jobDirectCosts({ entries: two, projectId: "p1", permit: { required: "no", feeCents: null } }).direct).toEqual(known(900_000n));
  });
  it("an entry that names the entry it corrects replaces it, in a chain, and a $0 needs its no-charge reason", () => {
    const base: CostEntryInput = { id: "a", projectId: "p1", postsToProjectId: "p1", lineKey: "labor", state: "paid", amount: known(500_000n), seq: 1n };
    const fix: CostEntryInput = { ...base, id: "b", amount: known(400_000n), seq: 2n, correctsId: "a" };
    const fix2: CostEntryInput = { ...base, id: "c", amount: known(450_000n), seq: 3n, correctsId: "b" };
    expect(costLineView([base, fix]).counted).toEqual(known(400_000n));
    expect(costLineView([base, fix, fix2]).counted).toEqual(known(450_000n));
    expect(costLineView([base, fix2, { ...base, id: "z", amount: known(1_000n) }, fix]).counted).toEqual(known(451_000n));
    expect(() => costViews([{ ...base, amount: known(0n) }], "p1")).toThrow(RangeError);
    expect(costViews([{ ...base, amount: known(0n), noChargeReason: "supplier credit memo: no charge" }], "p1").counted).toEqual(known(0n));
  });
  it("two orders on one line key are two lines: a covering entry never replaces another order's amount", () => {
    const m = (id: string, order: string, cents: bigint): CostEntryInput => ({ id, projectId: "p1", postsToProjectId: "p1", lineKey: "shingles", state: "invoiced", amount: known(cents), seq: 1n, materialOrderId: order });
    const v = costViews([m("x", "o1", 300_000n), m("y", "o2", 40_000n)], "p1");
    expect(v.lines).toHaveLength(2);
    expect(v.counted).toEqual(known(340_000n));
  });
  it("refuses mixed lines", () => {
    expect(() => costLineView([at(0), at(2)])).toThrow(TypeError);
  });
});

describe("realizedMargin", () => {
  it("unknown while the excise rate is unset (MNY-4)", () => {
    expect(realizedMargin({ contract: 1_120_000n, counted: known(605_000n), exciseRate: null })).toEqual(unknown(EXCISE_UNSET_MARGIN));
    expect(EXCISE_UNSET_MARGIN).toContain("MNY-4");
  });
  it("rate vector: 2% excise", () => {
    expect(realizedMargin({ contract: 1_120_000n, counted: known(605_000n), exciseRate: 20_000n })).toEqual(known(492_600n));
  });
  it("unknown cost stays unknown; may be negative; contract must be positive", () => {
    const u = unknown("cost unknown for: dump");
    expect(realizedMargin({ contract: 1_000n, counted: u, exciseRate: 20_000n })).toEqual(u);
    expect(realizedMargin({ contract: 1_000n, counted: known(2_000n), exciseRate: 20_000n })).toEqual(known(-1_020n));
    expect(() => realizedMargin({ contract: 0n, counted: known(1n), exciseRate: 20_000n })).toThrow(RangeError);
  });
});

// W51 (plan 1.4h): one pure function gives the job's direct costs and its profit, before commission.
describe("jobDirectCosts and jobProfit (W51)", () => {
  const permitYes = (feeCents: bigint | null) => ({ required: "yes" as const, feeCents });
  it("direct costs are each line once at its furthest state plus the permit fee, and the profit is the contract less them", () => {
    const d = jobDirectCosts({ entries: all, projectId: "p1", permit: permitYes(7_500n) });
    expect(d.recorded).toEqual(known(605_000n));
    expect(d.direct).toEqual(known(612_500n));
    expect(jobProfit({ contract: known(1_120_000n), direct: d.direct })).toEqual(known(507_500n));
  });
  it("is unknown while any cost is unknown, never zero", () => {
    const withUnknown = [...all, { id: "e5", projectId: "p1", postsToProjectId: "p1", lineKey: "dump", state: "committed" as const, amount: unknown("quote not in"), seq: 5n }];
    const d = jobDirectCosts({ entries: withUnknown, projectId: "p1", permit: permitYes(7_500n) });
    expect(d.direct).toEqual(unknown("cost unknown for: dump"));
    expect(jobProfit({ contract: known(1_120_000n), direct: d.direct })).toEqual(unknown("cost unknown for: dump"));
  });
  it("is unknown while no cost is entered at all", () => {
    expect(jobDirectCosts({ entries: [], projectId: "p1", permit: { required: "no", feeCents: null } }).direct).toEqual(unknown("no cost recorded"));
  });
  it("is unknown while the permit fee is not entered, the requirement is unknown or there is no permit record; never zero", () => {
    expect(jobDirectCosts({ entries: all, projectId: "p1", permit: permitYes(null) }).direct).toEqual(unknown(PERMIT_FEE_NOT_ENTERED));
    expect(jobDirectCosts({ entries: all, projectId: "p1", permit: { required: "unknown", feeCents: null } }).direct).toEqual(unknown(PERMIT_REQUIREMENT_UNKNOWN));
    expect(jobDirectCosts({ entries: all, projectId: "p1", permit: null }).direct).toEqual(unknown(PERMIT_RECORD_NOT_ENTERED));
    expect(permitFeeCost({ record: permitYes(null) })).toEqual(unknown(PERMIT_FEE_NOT_ENTERED));
  });
  it("adds no fee line for \"No permit needed\", and a fee a person typed as 0 is known", () => {
    expect(permitFeeCost({ record: { required: "no", feeCents: null } })).toBeNull();
    const d = jobDirectCosts({ entries: all, projectId: "p1", permit: { required: "no", feeCents: null } });
    expect(d.permitFee).toBeNull();
    expect(d.direct).toEqual(known(605_000n));
    expect(permitFeeCost({ record: permitYes(0n) })).toEqual(known(0n));
  });
  it("a typed card fee joins the direct costs with the fee (125.00 and 4.00 give 129.00); null is no card-fee line", () => {
    const only = (cardFeeCents?: bigint | null) =>
      jobDirectCosts({ entries: [{ id: "k1", projectId: "p1", postsToProjectId: "p1", lineKey: "x", state: "paid", amount: known(1_000n), seq: 1n }], projectId: "p1", permit: { required: "yes", feeCents: 12_500n, ...(cardFeeCents === undefined ? {} : { cardFeeCents }) } });
    expect(only(400n).direct).toEqual(known(13_900n));
    expect(only(400n).cardFee).toBe(400n);
    expect(only(null).direct).toEqual(known(13_500n));
    expect(only().direct).toEqual(known(13_500n));
    expect(only(0n).direct).toEqual(known(13_500n));
    // "No permit needed": neither the permit fee nor the card fee counts, even with a card fee typed
    const none = jobDirectCosts({ entries: all, projectId: "p1", permit: { required: "no", feeCents: 12_500n, cardFeeCents: 400n } });
    expect(none.direct).toEqual(known(605_000n));
    expect(none.permitFee).toBeNull();
    expect(none.cardFee).toBeNull();
    // an unknown fee keeps the total unknown even with a card fee typed
    expect(jobDirectCosts({ entries: all, projectId: "p1", permit: { required: "yes", feeCents: null, cardFeeCents: 400n } }).direct).toEqual(unknown(PERMIT_FEE_NOT_ENTERED));
  });
  it("a material order with no cost entry naming it leaves the direct costs and profit unknown, with the reason; a covering entry clears it", () => {
    const permit = { required: "no" as const, feeCents: null };
    const un = jobDirectCosts({ entries: all, projectId: "p1", permit, materialOrderIds: ["ord1"] });
    expect(un.direct).toEqual(unknown(MATERIAL_COST_NOT_ENTERED));
    expect(jobProfit({ contract: known(1_120_000n), direct: un.direct })).toEqual(unknown(MATERIAL_COST_NOT_ENTERED));
    const cover = { id: "m1", projectId: "p1", postsToProjectId: "p1", lineKey: "shingles", state: "estimated" as const, amount: known(100n), seq: 9n, materialOrderId: "ord1" };
    expect(jobDirectCosts({ entries: [...all, cover], projectId: "p1", permit, materialOrderIds: ["ord1"] }).direct).toEqual(known(605_100n));
    expect(jobDirectCosts({ entries: [...all, cover], projectId: "p1", permit, materialOrderIds: ["ord1", "ord2"] }).direct).toEqual(unknown(MATERIAL_COST_NOT_ENTERED));
    // coverage is per order: o1's entry does not cover o2, and o2's entry beside it leaves o1's amount alone
    const cover2 = { ...cover, id: "m2", amount: known(40n), materialOrderId: "ord2" };
    expect(jobDirectCosts({ entries: [...all, cover, cover2], projectId: "p1", permit, materialOrderIds: ["ord1", "ord2"] }).direct).toEqual(known(605_140n));
    // an order with no purchase and no invoice is not listed, so it adds no cost line
    expect(jobDirectCosts({ entries: all, projectId: "p1", permit, materialOrderIds: [] }).direct).toEqual(known(605_000n));
    // a known $0 "no charge" entry with its reason covers a free order and adds nothing
    expect(jobDirectCosts({ entries: [...all, { ...cover, amount: known(0n), noChargeReason: "replacement: supplier error" }], projectId: "p1", permit, materialOrderIds: ["ord1"] }).direct).toEqual(known(605_000n));
    // a covering entry whose amount is unknown keeps it unknown, never zero
    expect(jobDirectCosts({ entries: [...all, { ...cover, amount: unknown("quote not in") }], projectId: "p1", permit, materialOrderIds: ["ord1"] }).direct.known).toBe(false);
  });
  it("profit is unknown while the contract price is unknown, may be negative, and takes no commission", () => {
    expect(jobProfit({ contract: unknown("no contract price"), direct: known(1n) })).toEqual(unknown("no contract price"));
    expect(jobProfit({ contract: known(500_000n), direct: known(612_500n) })).toEqual(known(-112_500n));
  });
  it("commission is no cost line, and the permit fee is the permit record's alone", () => {
    const e = (lineKey: string): CostEntryInput => ({ id: "c1", projectId: "p1", postsToProjectId: "p1", lineKey, state: "paid", amount: known(1n), seq: 9n });
    expect(() => costViews([e("commission")], "p1")).toThrow(TypeError);
    expect(() => costViews([e(" Commission - Rep")], "p1")).toThrow(TypeError);
    expect(() => costViews([e("permit_fee")], "p1")).toThrow(TypeError);
    expect(() => costViews([e("rep_commission_2")], "p1")).toThrow(TypeError);
    expect(() => jobDirectCosts({ entries: [e("commission_rep")], projectId: "p1", permit: null })).toThrow(TypeError);
  });
});

describe("paidToCrewMember (the 1099 paid amount)", () => {
  let n = 0;
  const e = (lineKey: string, state: CostState, amount: Maybe<bigint>, extra: { id?: string; correctsId?: string; year?: number } = {}) => ({ id: extra.id ?? `e${(n += 1)}`, lineKey, state, amount, ...extra });
  it("is unknown while nothing is paid, never zero; a line that is only estimated or committed is not paid", () => {
    expect(paidToCrewMember([])).toEqual(unknown(NO_PAYMENT_RECORDED));
    expect(paidToCrewMember([e("labor", "estimated", known(200_000n)), e("labor", "committed", known(210_000n))])).toEqual(unknown(NO_PAYMENT_RECORDED));
  });
  it("adds every paid entry: 5,000 then 4,000 on one line is 9,000, the same as the direct costs read", () => {
    expect(paidToCrewMember([e("labor", "paid", known(500_000n)), e("labor", "paid", known(400_000n))])).toEqual(known(900_000n));
    expect(paidToCrewMember([e("labor", "paid", known(500_000n)), e("bonus", "paid", known(100_000n))])).toEqual(known(600_000n));
  });
  it("a reused payment reference merges nothing: two payments by \"cash\" are two payments", () => {
    const cash = (id: string, cents: bigint) => ({ id, lineKey: "labor", state: "paid" as const, amount: known(cents), paidReference: "cash" });
    expect(paidToCrewMember([cash("a", 100_000n), cash("b", 250_000n)] as never)).toEqual(known(350_000n));
  });
  it("an entry that names the one it corrects replaces it, and only then", () => {
    const rows = [e("labor", "paid", known(210_000n), { id: "a" }), e("labor", "paid", known(215_000n), { id: "b", correctsId: "a" }), e("bonus", "paid", known(10_000n))];
    expect(paidToCrewMember(rows)).toEqual(known(225_000n));
  });
  it("the year filter reads the original entry's year after the correction is resolved: a December payment corrected in January counts once, in December's year", () => {
    const rows = [
      e("labor", "paid", known(500_000n), { id: "dec", year: 2026 }),
      e("labor", "paid", known(450_000n), { id: "jan", year: 2027, correctsId: "dec" }),
      e("labor", "paid", known(70_000n), { id: "feb", year: 2027 }),
    ];
    expect(paidToCrewMember(rows, 2026)).toEqual(known(450_000n));
    expect(paidToCrewMember(rows, 2027)).toEqual(known(70_000n));
    expect(paidToCrewMember(rows)).toEqual(known(520_000n));
    expect(paidToCrewMember(rows, 2025)).toEqual(unknown(NO_PAYMENT_RECORDED));
  });
  it("stays unknown while any paid amount is unknown", () => {
    expect(paidToCrewMember([e("labor", "paid", known(210_000n)), e("bonus", "paid", unknown("check not seen"))])).toEqual(unknown("paid amount unknown for: bonus"));
  });
});
