import { describe, expect, it } from "vitest";

import { type CostEntryInput, type CostState, EXCISE_UNSET_MARGIN, costLineView, costViews, realizedMargin } from "../src/costs";
import { known, unknown } from "../src/unknown";
import { fixture } from "./fixture-input";

interface Raw { id: string; projectId: string; postsToProjectId: string; lineKey: string; state: CostState; amount: string; seq: string }
interface Named { cases: { id: string; entries?: Raw[]; expect: { p1CountedBefore: string; p1Counted: string; p2Counted: null; p1ByState: Record<CostState, string> } }[] }
const cb1 = fixture<Named>("t15-named-cases.json").cases.find((x) => x.id === "T15-CB1")!;
const all: CostEntryInput[] = cb1.entries!.map((e) => ({ ...e, amount: known(BigInt(e.amount)), seq: BigInt(e.seq) }));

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
  it("highest seq wins within a state", () => {
    const v = costLineView([{ ...at(0), seq: 1n }, { ...at(0), id: "x", amount: known(250_000n), seq: 9n }]);
    expect(v.counted).toEqual(known(250_000n));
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
