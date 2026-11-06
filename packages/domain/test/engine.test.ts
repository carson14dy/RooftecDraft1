import { describe, expect, it } from "vitest";

import {
  CONSTANTS,
  checkMarginFloor,
  customerLine,
  dollars,
  exciseLine,
  formatDollars,
  inferred,
  known,
  labor,
  materialQuantity,
  measured,
  percent,
  pitchBand,
  price,
  recordedLaborRates,
  recordedPitchSchedule,
  squares,
  thresholdSide,
  unknown,
} from "../src/server";

describe("unknown is not zero (invariant 6)", () => {
  it("leaves a cost-derived price unknown when the cost, overhead or margin is missing", () => {
    const result = price({ mode: "cost-derived", directCost: unknown("no receipt yet"), overhead: null, margin: null });
    expect(result.total.known).toBe(false);
    expect(result.warnings).toEqual(["direct cost unknown: no receipt yet", "overhead unset (PRC-5)", "margin unset (PRC-6)"]);
  });

  it("leaves a material quantity unknown while waste is unset (QTY-3)", () => {
    const result = materialQuantity([squares("25.00")], { product: "Duration", coverage: { sqFtPerUnit: "32.8" }, wastePercent: null });
    expect(result).toEqual({ known: false, reason: "waste factor unset for Duration (QTY-3)" });
  });

  it("shows floor not checked when the floor itself is unset (PRC-7)", () => {
    expect(checkMarginFloor(dollars("9250.00"), known(dollars("6000.00")), null)).toBe("floor not checked");
  });
});

describe("pitch bands (A1, S28, CG2)", () => {
  const schedule = recordedPitchSchedule();

  it("treats 7/12 as inclusive and fractional pitch as exact", () => {
    expect(pitchBand({ kind: "exact", rise: "7.00" }, schedule)).toEqual({ band: "first" });
    expect(pitchBand({ kind: "exact", rise: "6.99" }, schedule)).toEqual({ band: "below" });
  });

  it("keeps a range that lies entirely below the threshold below it", () => {
    expect(pitchBand({ kind: "range", low: "5.50", high: "6.50", highInclusive: true }, schedule)).toEqual({ band: "below" });
    expect(thresholdSide({ kind: "range", low: "6.50", high: "7.00", highInclusive: false }, "7.00")).toEqual({ side: "below" });
  });

  it("prices the first band once its upper bound is set, and nothing above it", () => {
    const set = { threshold: "7.00", firstBandUpper: { rise: "8.00", inclusive: false } };
    expect(pitchBand({ kind: "exact", rise: "7.50", }, set)).toEqual({ band: "first" });
    expect(pitchBand({ kind: "exact", rise: "8.00" }, set).band).toBe("unknown");
  });

  it("rejects an empty range", () => {
    expect(() => pitchBand({ kind: "range", low: "7.00", high: "7.00", highInclusive: false }, schedule)).toThrow(RangeError);
  });

  it("rejects more precision than rise to 2 decimals", () => {
    expect(() => labor([{ id: "a", netSquares: squares("1.00"), pitch: { kind: "exact", rise: "7.001" } }], recordedLaborRates())).toThrow(RangeError);
  });
});

describe("quantities (P10)", () => {
  it("warns when waste is applied twice", () => {
    const result = materialQuantity([squares("27.50")], {
      product: "Duration",
      coverage: { sqFtPerUnit: "32.8" },
      wastePercent: percent("10"),
      inputIncludesWaste: true,
    });
    expect(result.known && result.value.warnings).toEqual(["Waste applied twice for Duration (P10)"]);
  });

  it("applies a minimum before rounding up", () => {
    const result = materialQuantity([squares("1.00")], {
      product: "Ridge cap",
      coverage: { sqFtPerUnit: "100" },
      wastePercent: percent("0"),
      minimumUnits: 2n,
    });
    expect(result.known && result.value.units).toBe(2n);
  });

  it("sums sections before dividing by coverage", () => {
    const result = materialQuantity([squares("15.00"), squares("10.00")], {
      product: "Duration",
      coverage: { sqFtPerUnit: "32.8" },
      wastePercent: percent("10"),
    });
    expect(result.known && result.value.units).toBe(84n);
  });
});

describe("pricing modes (Dec. 14, A5, PRC-11)", () => {
  it("rejects a margin of 100% or more (PRC-9)", () => {
    expect(() => price({ mode: "cost-derived", directCost: known(dollars("10000.00")), overhead: percent("10"), margin: percent("100") })).toThrow(
      "A margin of 100% or more is rejected (PRC-9)",
    );
  });

  it("takes a typed final price as entered", () => {
    const result = price({ mode: "final-entered", total: dollars("11500.00") });
    expect(result.total).toEqual(known(dollars("11500.00")));
    expect(result.mode).toBe("final-entered");
  });

  it("checks the margin floor in either direction", () => {
    expect(checkMarginFloor(dollars("13750.00"), known(dollars("10000.00")), percent("20"))).toBe("at or above floor");
    expect(checkMarginFloor(dollars("12000.00"), known(dollars("10000.00")), percent("20"))).toBe("below floor");
  });
});

describe("excise (G10, MNY-4)", () => {
  it("ships no default rate", () => {
    expect(CONSTANTS["MNY-4"]).toBeNull();
    expect(exciseLine(dollars("10500.00"), null).known).toBe(false);
  });

  it("computes a separate line once a rate is configured (synthetic 2.041%)", () => {
    const line = exciseLine(dollars("10500.00"), percent("2.041"));
    expect(line.known && formatDollars(line.value)).toBe("214.31");
  });
});

describe("money (S27)", () => {
  it("is exact to the cent and refuses fractions of a cent", () => {
    expect(dollars("9250")).toBe(925_000n);
    expect(() => dollars("1.005")).toThrow(RangeError);
  });

  it("refuses negative amounts until credits arrive in T14", () => {
    expect(() => exciseLine(-1n, percent("2.041"))).toThrow(RangeError);
  });
});

describe("labels by type (invariant 3, R8)", () => {
  it("lets a measured value onto a customer line", () => {
    expect(customerLine("Pitch", measured("7.00", "pitch gauge", "2026-11-06T15:00:00Z"))).toEqual({ name: "Pitch", value: "7.00" });
  });

  it("refuses an inferred value at runtime too", () => {
    const sneaky = inferred("7.00", "USGS 2020 lidar", "2026-11-06T15:00:00Z") as unknown as Parameters<typeof customerLine>[1];
    expect(() => customerLine("Pitch", sneaky)).toThrow("cannot appear on a customer document");
  });
});
