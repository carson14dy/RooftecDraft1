import { describe, expect, it } from "vitest";

import { type ComparableVersion, type CustomerFacing, CUSTOMER_SCHEMA, compareVersions, entered, known, unknown, withoutCompareAmounts } from "../src";
import { AT } from "./fixture-input";

// A31b compare: pure, over two stored customer views. Every value is synthetic.

const typed = <T>(v: T) => entered(v, "synthetic", AT);
const section = (name: string, squares: bigint | null) =>
  ({
    structureName: "House",
    name,
    system: "asphalt_shingle",
    squares: squares === null ? unknown("not measured") : known(squares),
    roof: null,
    plan: null,
    pitch: { label: "entered", value: { kind: "exact", rise: "6.00" }, source: "", at: "" },
  }) as never;

const customer = (over: Partial<CustomerFacing> = {}): CustomerFacing => ({
  schema: CUSTOMER_SCHEMA,
  sections: [section("A main", 2500n)],
  excluded: [],
  extras: [],
  base: known(925000n),
  total: known(925000n),
  workNotIncluded: [],
  priceFrom: [],
  ...over,
});

const version = (over: Partial<ComparableVersion> = {}, c: Partial<CustomerFacing> = {}): ComparableVersion => ({
  number: 1,
  state: "draft",
  withdrawn: false,
  pricing: { mode: "direct-rate", basis: "cash" },
  validUntil: null,
  customer: customer(c),
  ...over,
});

const row = (r: ReturnType<typeof compareVersions>, key: string) => r.rows.find((x) => x.key === key)!;

describe("compareVersions", () => {
  it("marks nothing changed for the same view", () => {
    const r = compareVersions(version(), version({ number: 2 }));
    expect(r.changedRows).toBe(0);
    expect(r.rows.every((x) => x.diff === "same")).toBe(true);
  });

  it("marks a changed total, an added and a removed extra, a changed section, mode, state and valid-until", () => {
    const a = version({}, { extras: [{ description: typed("Gutter guard"), amount: typed(10000n) }] });
    const b = version(
      { number: 2, state: "approved", validUntil: "2026-12-31", pricing: { mode: "final-entered", basis: null } },
      { total: known(1000000n), sections: [section("A main", 2600n)], extras: [{ description: typed("Skylight flashing"), amount: typed(25000n) }] },
    );
    const r = compareVersions(a, b);
    expect(row(r, "total")).toMatchObject({ diff: "changed", amountA: { known: true, cents: "925000" }, amountB: { known: true, cents: "1000000" } });
    expect(row(r, "extra:Gutter guard#1")).toMatchObject({ diff: "removed", amountB: null });
    expect(row(r, "extra:Skylight flashing#1")).toMatchObject({ diff: "added", amountA: null });
    expect(row(r, "section:House, A main#1").diff).toBe("changed");
    expect(row(r, "pricing").diff).toBe("changed");
    expect(row(r, "state").b).toEqual({ known: true, text: "approved" });
    expect(row(r, "validUntil")).toMatchObject({ diff: "changed", a: { known: false } });
  });

  it("keeps an unknown unknown: never 0, and unknown on both sides is not a change", () => {
    const r = compareVersions(version({}, { total: unknown("a price is not set") }), version({}, { total: unknown("other") }));
    expect(row(r, "total")).toMatchObject({ diff: "same", amountA: { known: false }, amountB: { known: false } });
    const k = compareVersions(version({}, { total: unknown("x") }), version());
    expect(row(k, "total")).toMatchObject({ diff: "changed", amountA: { known: false, reason: "not set" } });
    expect(JSON.stringify(k.rows.filter((x) => x.group === "total"))).not.toContain('"cents":"0"');
    const s = compareVersions(version({}, { sections: [section("A main", null)] }), version());
    expect(row(s, "section:House, A main#1").a).toEqual({ known: true, text: "asphalt shingles, area not measured, pitch 6.00/12" });
  });

  it("holds amounts only in structured fields, never in text", () => {
    const r = compareVersions(version({}, { extras: [{ description: typed("Gutter guard"), amount: typed(10000n) }] }), version({ number: 2 }));
    expect(JSON.stringify(r.rows.map(({ amountA: _a, amountB: _b, ...rest }) => rest))).not.toMatch(/\$|100\.00|9250|925000/);
  });

  it("withoutCompareAmounts drops every amount and keeps the changed marks", () => {
    const r = compareVersions(version(), version({ number: 2 }, { total: known(1000000n) }));
    const w = withoutCompareAmounts(r);
    expect(JSON.stringify(w)).not.toMatch(/amountA|amountB|cents|925000|1000000/);
    expect(row(w, "total").diff).toBe("changed");
  });
});
