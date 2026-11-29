import { describe, expect, it } from "vitest";

import { type ImpactInput, type ImpactNextUnits, type ImpactOrderLine, changeImpact } from "../src/change-impact";
import { known, unknown } from "../src/unknown";
import { fixture } from "./fixture-input";

type Raw = {
  status: string;
  constantsVersion: string;
  input: any;
  expect: { items: { area: string; code: string; subject: string; delta: string | null; owner: string }[] };
};
const raw = fixture<Raw>("fx07-work-order-impact.json");

const amounts = (a: any) => ({ deposit: BigInt(a.deposit), progress: BigInt(a.progress), final: BigInt(a.final) });
function convert(r: any): ImpactInput {
  const s = r.invoices.schedule;
  return {
    base: { ...r.base, total: BigInt(r.base.total) },
    next: { ...r.next, total: BigInt(r.next.total) },
    orderLines: r.orderLines.map((l: any) => ({
      lineKey: l.lineKey,
      label: l.label,
      ordered: BigInt(l.ordered),
      fulfilled: BigInt(l.fulfilled),
      outstanding: BigInt(l.outstanding),
    })),
    nextUnits: r.nextUnits.map((u: any) => ({
      lineKey: u.lineKey,
      label: u.label,
      units: u.units === null ? unknown(u.unknownReason) : known(BigInt(u.units)),
    })),
    workOrder: r.workOrder,
    schedule: r.schedule,
    facts: r.facts,
    invoices: {
      schedule:
        s.kind === "next" ? { kind: "next", old: amounts(s.old), next: amounts(s.next) } : s,
    },
  };
}
function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object") {
    for (const v of Object.values(o)) deepFreeze(v);
    Object.freeze(o);
  }
  return o;
}
const json = (v: unknown) => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? `${x}n` : x));

const line = (lineKey: string, ordered: bigint, fulfilled: bigint): ImpactOrderLine => ({
  lineKey,
  label: lineKey,
  ordered,
  fulfilled,
  outstanding: ordered - fulfilled,
});
const nu = (lineKey: string, units: bigint): ImpactNextUnits => ({ lineKey, label: lineKey, units: known(units) });
const base = (over: Partial<ImpactInput> = {}): ImpactInput => ({
  base: { versionId: "v1", number: 1, total: 100n },
  next: { versionId: "v2", number: 2, total: 110n },
  orderLines: [],
  nextUnits: [],
  workOrder: { versionId: "wo1", number: 1, accepted: true },
  schedule: { entryId: "e1", startsOn: "2027-06-01", status: "confirmed" },
  facts: [],
  invoices: { schedule: { kind: "none" } },
  ...over,
});
const mat = (i: ImpactInput) => changeImpact(i).filter((x) => x.area === "materials");

describe("change impact (CG10)", () => {
  it("fixture is signed 2026-11-16 at constants 0.5", () => {
    expect(raw.status.startsWith("signed 2026-11-16")).toBe(true);
    expect(raw.constantsVersion).toBe("0.5");
  });

  it("FX07-W produces the expected list in order and leaves the input intact", () => {
    const input = deepFreeze(convert(raw.input));
    const before = json(input);
    const items = changeImpact(input);
    expect(items.map((x) => ({ area: x.area, code: x.code, subject: x.subject, owner: x.owner }))).toEqual(
      raw.expect.items.map(({ area, code, subject, owner }) => ({ area, code, subject, owner })),
    );
    expect(items[0]!.delta).toEqual(known(4n));
    expect(items[1]!.delta).toEqual(known(0n));
    const u = items[2]!.delta as any;
    expect(u.known).toBe(false);
    expect(u.reason).toBe("coverage not entered for ice_water");
    for (const x of items.slice(3)) expect(x.delta).toBeNull();
    for (const x of items) {
      expect(typeof x.nextAction).toBe("string");
      expect(x.nextAction.length).toBeGreaterThan(0);
      expect(x.nextAction).not.toContain("$");
    }
    expect(items[7]!.nextAction).toContain("325000");
    expect(items[7]!.nextAction).toContain("362000");
    expect(json(input)).toBe(before);
  });

  it("a cut within the open units reduces only open units", () => {
    const items = mat(base({ orderLines: [line("shingles", 84n, 70n)], nextUnits: [nu("shingles", 80n)] }));
    expect(items.map((x) => [x.code, x.delta])).toEqual([["reduce_open", known(-4n)]]);
  });

  it("a cut past the open units keeps the fulfilled units", () => {
    const items = mat(base({ orderLines: [line("shingles", 84n, 70n)], nextUnits: [nu("shingles", 60n)] }));
    expect(items.map((x) => [x.code, x.delta])).toEqual([
      ["reduce_open", known(-14n)],
      ["fulfilled_units_kept", known(0n)],
    ]);
  });

  it("a line missing from next units is treated as zero", () => {
    const items = mat(base({ orderLines: [line("a", 5n, 5n), line("b", 6n, 2n)], nextUnits: [] }));
    expect(items.map((x) => [x.subject, x.code, x.delta])).toEqual([
      ["a", "fulfilled_units_kept", known(0n)],
      ["b", "reduce_open", known(-4n)],
      ["b", "fulfilled_units_kept", known(0n)],
    ]);
  });

  it("a new key orders a new line; zero gives nothing", () => {
    expect(mat(base({ nextUnits: [nu("ridge", 5n)] })).map((x) => [x.code, x.delta])).toEqual([
      ["order_new_line", known(5n)],
    ]);
    expect(mat(base({ nextUnits: [nu("ridge", 0n)] }))).toEqual([]);
  });

  it("an order line whose ordered quantity is unknown stays unknown: quantity_unknown, never an order or a number", () => {
    const u = { lineKey: "ridge", label: "Ridge cap", ordered: 0n, fulfilled: 0n, outstanding: 0n, orderedUnknown: "coverage not entered" };
    const items = mat(base({ orderLines: [u], nextUnits: [nu("ridge", 5n)] }));
    expect(items.map((x) => [x.code, x.subject, x.delta?.known])).toEqual([["quantity_unknown", "ridge", false]]);
    expect(items[0]!.delta).toEqual(unknown("the quantity already ordered for Ridge cap is not known: coverage not entered"));
    expect(mat(base({ orderLines: [u], nextUnits: [] })).map((x) => x.code)).toEqual(["quantity_unknown"]);
  });

  it("crew, dates and invoices fallbacks", () => {
    const items = changeImpact(
      base({ workOrder: null, schedule: null, invoices: { schedule: { kind: "none" } } }),
    );
    expect(items.map((x) => x.code)).toEqual(["work_order_needed", "no_schedule", "first_schedule_binds_new_contract"]);
    const refused = changeImpact(base({ invoices: { schedule: { kind: "refused", code: "final_invoiced" } } }));
    const last = refused[refused.length - 1]!;
    expect(last.code).toBe("final_invoiced");
    expect(last.nextAction).toContain("Carson");
    expect(last.nextAction).toContain("CPA");
  });

  it("readiness: materials cleared only with a materials addition; not_ready is not listed", () => {
    const facts = [
      { line: "materials", status: "ready" as const },
      { line: "crew", status: "ready" as const },
    ];
    const plain = changeImpact(base({ facts })).filter((x) => x.area === "readiness");
    expect(plain.map((x) => x.subject)).toEqual(["crew"]);
    const more = changeImpact(base({ facts, nextUnits: [nu("ridge", 5n)] })).filter((x) => x.area === "readiness");
    expect(more.map((x) => x.subject)).toEqual(["materials", "crew"]);
    const notReady = changeImpact(base({ facts: [{ line: "crew", status: "not_ready" }] }));
    expect(notReady.filter((x) => x.area === "readiness")).toEqual([]);
  });

  it("refuses inconsistent lines and totals", () => {
    const bad = { lineKey: "x", label: "x", ordered: 5n, fulfilled: 4n, outstanding: 2n };
    expect(() => changeImpact(base({ orderLines: [bad] }))).toThrow(RangeError);
    expect(() => changeImpact(base({ orderLines: [line("x", -1n, 0n)] }))).toThrow(RangeError);
    expect(() => changeImpact(base({ base: { versionId: "v1", number: 1, total: 0n } }))).toThrow(RangeError);
  });
});
