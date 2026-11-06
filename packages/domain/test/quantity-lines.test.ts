import { describe, expect, it } from "vitest";

import { DURATION_SQFT_PER_BUNDLE, lineQuantity, materialQuantity, percent, squares } from "../src/server";
import { fixture } from "./fixture-input";

// Area, linear and count lines in the fixed order (P10, QTY-2): sum, ÷ coverage, × waste, minimum, round up.
// Waste here is the synthetic 10% the fixtures use; QTY-3 is unset.

const WASTE = percent("10");

describe("lineQuantity", () => {
  it("matches materialQuantity on the FX03 area line (84, never 83)", () => {
    const f = fixture<{ netSquares: string; syntheticWastePercent: string; expectMaterialSquares: string; durationNeverReturns: string }>(
      "fx03-quantities.json",
    );
    const line = lineQuantity({ line: "Shingles", basis: "area", total: squares(f.netSquares), perUnit: DURATION_SQFT_PER_BUNDLE, waste: percent(f.syntheticWastePercent) });
    const reference = materialQuantity([squares(f.netSquares)], { product: "Shingles", coverage: { sqFtPerUnit: DURATION_SQFT_PER_BUNDLE }, wastePercent: percent(f.syntheticWastePercent) });
    if (!line.known || !reference.known) throw new Error("expected known quantities");
    expect(line.value.units).toBe(reference.value.units);
    expect(line.value.units).toBe(84n);
    expect(line.value.units.toString()).not.toBe(f.durationNeverReturns);
    expect(line.value.exactUnits).toBe(reference.value.exactUnits);
    expect(line.value.withWaste).toBe(f.expectMaterialSquares);
    expect(line.value.net).toBe(f.netSquares);
  });

  it("rounds a linear line up to whole packages: 212 ft 6 in at 100 LF per bundle", () => {
    const q = lineQuantity({ line: "Starter", basis: "linear", total: 2550n, perUnit: "100", waste: WASTE });
    expect(q).toEqual({ known: true, value: { net: "212.50", withWaste: "233.75", exactUnits: "2.34", units: 3n, warnings: [] } });
  });

  it("counts take no waste and round to whole packages", () => {
    const q = lineQuantity({ line: "Pipe boots", basis: "count", total: 3n, perUnit: "1", waste: "none" });
    expect(q).toEqual({ known: true, value: { net: "3.00", withWaste: "3.00", exactUnits: "3.00", units: 3n, warnings: [] } });
    const boxed = lineQuantity({ line: "Vents", basis: "count", total: 5n, perUnit: "2", waste: "none" });
    expect(boxed.known && boxed.value.units).toBe(3n);
  });

  it("gives a known 0 for a measured 0 (no valleys)", () => {
    const q = lineQuantity({ line: "Ice and water", basis: "linear", total: 0n, perUnit: "66", waste: WASTE });
    expect(q.known && q.value.units).toBe(0n);
  });

  it("applies the minimum before rounding up", () => {
    const q = lineQuantity({ line: "Hip and ridge", basis: "linear", total: 120n, perUnit: "100", waste: "none", minimumUnits: 2n });
    expect(q.known && [q.value.exactUnits, q.value.units]).toEqual(["2.00", 2n]);
  });

  it("stays unknown while coverage is not entered or waste is unset (QTY-3), never 0", () => {
    expect(lineQuantity({ line: "Underlayment", basis: "area", total: 2500n, perUnit: null, waste: WASTE })).toEqual({
      known: false,
      reason: "coverage not entered for Underlayment",
    });
    expect(lineQuantity({ line: "Underlayment", basis: "area", total: 2500n, perUnit: "1000", waste: null })).toEqual({
      known: false,
      reason: "waste factor unset for Underlayment (QTY-3)",
    });
    const both = lineQuantity({ line: "Starter", basis: "linear", total: 0n, perUnit: null, waste: null });
    expect(!both.known && both.reason).toBe("coverage not entered for Starter; waste factor unset for Starter (QTY-3)");
  });

  it("warns when waste is applied twice (Double waste, plan value, P10)", () => {
    const twice = lineQuantity({ line: "Drip edge", basis: "linear", total: 1200n, perUnit: "10", waste: WASTE, inputIncludesWaste: true });
    expect(twice.known && twice.value.warnings).toEqual(["Waste applied twice for Drip edge (P10)"]);
    const none = lineQuantity({ line: "Vents", basis: "count", total: 4n, perUnit: "1", waste: "none", inputIncludesWaste: true });
    expect(none.known && none.value.warnings).toEqual([]);
  });

  it("refuses a zero coverage and a negative input", () => {
    expect(() => lineQuantity({ line: "Starter", basis: "linear", total: 10n, perUnit: "0", waste: WASTE })).toThrow(RangeError);
    expect(() => lineQuantity({ line: "Starter", basis: "linear", total: -1n, perUnit: "100", waste: WASTE })).toThrow(RangeError);
  });
});
