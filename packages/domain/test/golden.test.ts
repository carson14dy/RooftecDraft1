import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  DURATION_SQFT_PER_BUNDLE,
  type Pitch,
  billableSquares,
  checkMarginFloor,
  dollars,
  formatDollars,
  formatSquares,
  known,
  labor,
  materialQuantity,
  percent,
  price,
  recordedBasePerSquare,
  recordedLaborRates,
  recordedPitchAddOn,
  recordedPitchSchedule,
  squares,
  unknown,
} from "../src/server";

// Golden fixtures (fixtures/golden). Changing an expected value needs Carson's
// sign-off on a dated CHANGELOG.md line (N18-3).
function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../../fixtures/golden/${name}`, import.meta.url), "utf8")) as T;
}

const exact = (rise: string): Pitch => ({ kind: "exact", rise });

function quantity(net: string, coverage: { sqFtPerUnit: string } | { unitsPerSquare: string }, waste: string) {
  const result = materialQuantity([squares(net)], { product: "shingles", coverage, wastePercent: percent(waste) });
  if (!result.known) throw new Error(result.reason);
  return result.value;
}

describe("the 25-square case (plan §8)", () => {
  interface TwentyFive {
    constantsVersion: string;
    netSquares: string;
    syntheticWastePercent: string;
    labor: { pitch: string; expectKnownTotal: string; expectComplete: boolean }[];
    price: { basis: "cash" | "insurance"; pitch: string; expectBaseSubtotal: string; expectTotalKnown: boolean }[];
    materials: { expectExactUnits: string; expectUnits: string; shortcutUnitsPerSquare: string; shortcutUnits: string };
    expectLaborSquares: string;
    expectBillableSquares: string;
  }
  const f = fixture<TwentyFive>("25-square.json");

  it("uses the current constants version", () => expect(f.constantsVersion).toBe(CONSTANTS_VERSION));

  for (const c of f.labor) {
    it(`labor at ${c.pitch}/12 is ${c.expectComplete ? `$${c.expectKnownTotal}` : "unknown"}`, () => {
      const result = labor([{ id: "main", netSquares: squares(f.netSquares), pitch: exact(c.pitch) }], recordedLaborRates());
      expect(formatDollars(result.knownTotal)).toBe(c.expectKnownTotal);
      expect(result.complete).toBe(c.expectComplete);
      expect(result.warnings.length > 0).toBe(!c.expectComplete);
      expect(formatSquares(result.lines[0]!.laborSquares)).toBe(f.expectLaborSquares);
    });
  }

  for (const c of f.price) {
    it(`${c.basis} base price is $${c.expectBaseSubtotal} before the unset customer pitch add-on`, () => {
      const result = price({
        mode: "direct-rate",
        basePerSquare: recordedBasePerSquare(c.basis),
        pitchAddOnPerSquare: recordedPitchAddOn(),
        addOnThreshold: recordedPitchSchedule().threshold,
        sections: [{ id: "main", billableSquares: squares(f.netSquares), pitch: exact(c.pitch) }],
      });
      expect(result.baseSubtotal === null ? null : formatDollars(result.baseSubtotal)).toBe(c.expectBaseSubtotal);
      expect(result.total.known).toBe(c.expectTotalKnown);
      expect(result.warnings.join(" ")).toContain("PRC-3");
    });
  }

  it("orders 84 Duration bundles, and the 3-per-square shortcut's 83 is caught", () => {
    const duration = quantity(f.netSquares, { sqFtPerUnit: DURATION_SQFT_PER_BUNDLE }, f.syntheticWastePercent);
    expect(duration.exactUnits).toBe(f.materials.expectExactUnits);
    expect(duration.units.toString()).toBe(f.materials.expectUnits);
    const shortcut = quantity(f.netSquares, { unitsPerSquare: f.materials.shortcutUnitsPerSquare }, f.syntheticWastePercent);
    expect(shortcut.units.toString()).toBe(f.materials.shortcutUnits);
    expect(duration.units).not.toBe(shortcut.units);
  });

  it("keeps billable squares at net squares", () => {
    expect(formatSquares(billableSquares(squares(f.netSquares), "net-2dp"))).toBe(f.expectBillableSquares);
  });
});

describe("FX03 Quantities", () => {
  interface Fx03 {
    constantsVersion: string;
    netSquares: string;
    syntheticWastePercent: string;
    expectMaterialSquares: string;
    expectLaborSquares: string;
    expectBillableSquares: string;
    lines: { name: string; coverage: { sqFtPerUnit: string } | { unitsPerSquare: string }; expectExactUnits: string; expectUnits: string }[];
    durationNeverReturns: string;
  }
  const f = fixture<Fx03>("fx03-quantities.json");

  it("uses the current constants version", () => expect(f.constantsVersion).toBe(CONSTANTS_VERSION));

  it("reads Duration's coverage from the constants page (MAT-2)", () => {
    expect(f.lines[0]!.coverage).toEqual({ sqFtPerUnit: DURATION_SQFT_PER_BUNDLE });
  });

  for (const line of f.lines) {
    it(line.name, () => {
      const q = quantity(f.netSquares, line.coverage, f.syntheticWastePercent);
      expect(q.exactUnits).toBe(line.expectExactUnits);
      expect(q.units.toString()).toBe(line.expectUnits);
      expect(q.materialSquares).toBe(f.expectMaterialSquares);
    });
  }

  it("never returns 83 for the Duration recipe", () => {
    const q = quantity(f.netSquares, { sqFtPerUnit: DURATION_SQFT_PER_BUNDLE }, f.syntheticWastePercent);
    expect(q.units.toString()).not.toBe(f.durationNeverReturns);
  });

  it("keeps labor and billable squares at 25.00", () => {
    const net = squares(f.netSquares);
    const result = labor([{ id: "main", netSquares: net, pitch: exact("6.00") }], recordedLaborRates());
    expect(formatSquares(result.lines[0]!.laborSquares)).toBe(f.expectLaborSquares);
    expect(formatSquares(billableSquares(net, "net-2dp"))).toBe(f.expectBillableSquares);
  });
});

describe("FX04 Pitch", () => {
  interface Fx04 {
    constantsVersion: string;
    cases: { name: string; sections: { id: string; squares: string; pitch: Pitch }[]; expectKnownTotal: string; expectComplete: boolean }[];
  }
  const f = fixture<Fx04>("fx04-pitch.json");

  it("uses the current constants version", () => expect(f.constantsVersion).toBe(CONSTANTS_VERSION));

  for (const c of f.cases) {
    it(c.name, () => {
      const sections = c.sections.map((s) => ({ id: s.id, netSquares: squares(s.squares), pitch: s.pitch }));
      const result = labor(sections, recordedLaborRates());
      expect(formatDollars(result.knownTotal)).toBe(c.expectKnownTotal);
      expect(result.complete).toBe(c.expectComplete);
      // Unknown is never zero: every unknown line carries a reason and a warning.
      const unknownLines = result.lines.filter((l) => !l.amount.known);
      expect(unknownLines.length > 0).toBe(!c.expectComplete);
      expect(result.warnings).toHaveLength(unknownLines.length);
    });
  }
});

describe("FX05 Pricing", () => {
  interface Fx05 {
    constantsVersion: string;
    directRate: { name: string; basis: "cash" | "insurance"; billableSquares: string; pitch: Pitch; expectBaseSubtotal: string; expectTotal: string }[];
    costDerived: { name: string; directCost: string; overhead: string; margin: string; expectTotal: string }[];
    floor: { name: string; price: string; cost: string | null; floor: string; expect: string }[];
  }
  const f = fixture<Fx05>("fx05-pricing.json");

  it("uses the current constants version", () => expect(f.constantsVersion).toBe(CONSTANTS_VERSION));

  for (const c of f.directRate) {
    it(c.name, () => {
      const result = price({
        mode: "direct-rate",
        basePerSquare: recordedBasePerSquare(c.basis),
        pitchAddOnPerSquare: recordedPitchAddOn(),
        addOnThreshold: recordedPitchSchedule().threshold,
        sections: [{ id: "main", billableSquares: squares(c.billableSquares), pitch: c.pitch }],
      });
      expect(result.baseSubtotal === null ? null : formatDollars(result.baseSubtotal)).toBe(c.expectBaseSubtotal);
      expect(result.total.known && formatDollars(result.total.value)).toBe(c.expectTotal);
    });
  }

  for (const c of f.costDerived) {
    it(c.name, () => {
      const result = price({
        mode: "cost-derived",
        directCost: known(dollars(c.directCost)),
        overhead: percent(c.overhead),
        margin: percent(c.margin),
      });
      expect(result.total.known && formatDollars(result.total.value)).toBe(c.expectTotal);
      expect(result.baseSubtotal).toBeNull();
    });
  }

  for (const c of f.floor) {
    it(c.name, () => {
      const cost = c.cost === null ? unknown("cost not entered") : known(dollars(c.cost));
      expect(checkMarginFloor(dollars(c.price), cost, percent(c.floor))).toBe(c.expect);
    });
  }
});

describe("T12 version fixtures (signed)", () => {
  // fx07-version-chain.json and fx06-finalized.json are exercised by quote.test.ts here and by the T12 database
  // tests; this checks their stamp, so a constants change cannot leave them behind.
  for (const name of ["fx07-version-chain.json", "fx06-finalized.json"]) {
    it(`${name} is a signed fixture on the current constants version`, () => {
      const f = fixture<{ constantsVersion: string; status: string }>(name);
      expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
      expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
    });
  }
});
