import { describe, expect, it } from "vitest";

import { CONSTANTS_VERSION, type Pitch, areaFromFootprint, formatSquares, parsePitchText, slopeFactorText } from "../src";
import { isqrt } from "../src/fixed";
import { type FixtureSection, fixture, toPitch } from "./fixture-input";

const exact = (rise: string): Pitch => ({ kind: "exact", rise });
const plan = (sqFt: string) => ({ kind: "plan" as const, sqFt });

describe("isqrt: exact floor square root (no floating point, S27)", () => {
  it("matches a brute-force floor root for every n below 10^6", () => {
    let root = 0n;
    let wrong = 0;
    for (let n = 0n; n < 1_000_000n; n++) {
      if ((root + 1n) * (root + 1n) <= n) root++;
      if (isqrt(n) !== root) wrong++;
    }
    expect(wrong).toBe(0);
  });

  it("is exact on perfect squares and one below them, far past float precision", () => {
    for (const k of [1n, 2n, 3n, 1_000n, 10n ** 9n + 7n, 10n ** 20n + 3n, 2n ** 100n - 1n, 3n ** 150n]) {
      expect(isqrt(k * k)).toBe(k);
      expect(isqrt(k * k - 1n)).toBe(k - 1n);
      expect(isqrt(k * k + 2n * k)).toBe(k); // (k+1)² − 1
    }
  });

  it("refuses a negative number", () => {
    expect(() => isqrt(-1n)).toThrow(RangeError);
  });
});

describe("slope factor: computed, never stored (QTY-4)", () => {
  it.each([
    ["5.00", "1.0833"],
    ["6.00", "1.1180"],
    ["7.00", "1.1577"],
    ["9.00", "1.2500"],
    ["12.00", "1.4142"],
    ["3.00", "1.0308"],
    ["4.00", "1.0541"],
    ["0.00", "1.0000"],
  ])("%s/12 shows %s", (rise, text) => {
    expect(slopeFactorText(exact(rise))).toEqual({ known: true, value: text });
  });

  it("rounds half-up at any number of places for display", () => {
    expect(slopeFactorText(exact("5.00"), 6)).toEqual({ known: true, value: "1.083333" });
    expect(slopeFactorText(exact("5.00"), 0)).toEqual({ known: true, value: "1" });
  });

  it("is unknown for a range or an unknown pitch", () => {
    const range = slopeFactorText({ kind: "range", low: "6.50", high: "7.50", highInclusive: true });
    expect(range.known).toBe(false);
    expect(!range.known && range.reason).toContain("QTY-5");
    expect(slopeFactorText({ kind: "unknown" }).known).toBe(false);
  });
});

describe("roof surface from a footprint (S29, D3): truncated to the whole sq ft (QTY-1)", () => {
  it.each([
    ["1920.00", "6.00", "21.46", "2146.63"],
    ["528.00", "4.00", "5.56", "556.56"],
    ["1136.00", "5.00", "12.30", "1230.67"],
    ["1536.00", "6.00", "17.17", "1717.30"],
    ["1188.00", "5.00", "12.87", "1287.00"],
  ])("%s sq ft at %s/12 prices %s squares (exact %s)", (sqFt, rise, sq, exactSqFt) => {
    const area = areaFromFootprint(plan(sqFt), exact(rise));
    if (!area.known) throw new Error(area.reason);
    expect(formatSquares(area.value.squares)).toBe(sq);
    expect(area.value.exactSqFt).toBe(exactSqFt);
  });

  it("never rounds up: 2146.63 prices 2146, not 2147", () => {
    const area = areaFromFootprint(plan("1920.00"), exact("6.00"));
    expect(area.known && area.value.squares).toBe(2146n);
  });

  it("is unknown for a range or an unknown pitch, never a guess (QTY-5, CG2)", () => {
    const range = areaFromFootprint(plan("1920.00"), { kind: "range", low: "5.50", high: "6.50", highInclusive: true });
    expect(range).toEqual({ known: false, reason: "footprint area needs an exact pitch (QTY-5, CG2)" });
    expect(areaFromFootprint(plan("1920.00"), { kind: "unknown" }).known).toBe(false);
  });

  it("refuses a third decimal on the footprint", () => {
    expect(() => areaFromFootprint(plan("1920.001"), exact("6.00"))).toThrow(RangeError);
  });
});

describe("pitch text: never rounded (QTY-4)", () => {
  it("keeps 7.00 and 6.99 exactly as typed", () => {
    expect(parsePitchText("7.00")).toBe("7.00");
    expect(parsePitchText("6.99")).toBe("6.99");
    expect(parsePitchText(" 7 ")).toBe("7.00");
  });

  it("accepts the JSON numbers T6 sends", () => {
    expect(parsePitchText(6)).toBe("6.00");
    expect(parsePitchText(4)).toBe("4.00");
    expect(parsePitchText(6.5)).toBe("6.50");
    expect(parsePitchText(0)).toBe("0.00");
    expect(parsePitchText(24)).toBe("24.00");
  });

  it("refuses a third decimal instead of rounding it across 7/12", () => {
    for (const bad of ["6.995", 6.995, "6.999", "7.001", 7.001]) expect(() => parsePitchText(bad)).toThrow(RangeError);
    expect(() => slopeFactorText(exact("6.995"))).toThrow(RangeError);
  });

  it("refuses anything outside 0 to 24 or not a number", () => {
    for (const bad of ["24.01", 24.5, -1, "-1", "", "abc", 1e-7, Number.NaN, Number.POSITIVE_INFINITY, null, undefined, {}, true]) {
      expect(() => parsePitchText(bad)).toThrow(RangeError);
    }
  });
});

describe("proposed fixtures: slope factors", () => {
  interface TwoMode {
    constantsVersion: string;
    cases: { pitch: string; planSqFt: string; expectSlopeFactor: string; expectFromFootprint: string; expectPricedAloneSquares: string }[];
  }
  const twoMode = fixture<TwoMode>("two-mode.json");

  it("two-mode uses the current constants version", () => expect(twoMode.constantsVersion).toBe(CONSTANTS_VERSION));

  for (const c of twoMode.cases) {
    it(`two-mode: ${c.planSqFt} sq ft at ${c.pitch}/12 alone prices ${c.expectPricedAloneSquares} squares`, () => {
      expect(slopeFactorText(exact(c.pitch))).toEqual({ known: true, value: c.expectSlopeFactor });
      const area = areaFromFootprint(plan(c.planSqFt), exact(c.pitch));
      if (!area.known) throw new Error(area.reason);
      expect(area.value.exactSqFt).toBe(c.expectFromFootprint);
      expect(formatSquares(area.value.squares)).toBe(c.expectPricedAloneSquares);
    });
  }

  const hip = fixture<{ sections: FixtureSection[]; expect: { slopeFactors: Record<string, string> } }>("hip-dormer.json");
  for (const [id, text] of Object.entries(hip.expect.slopeFactors)) {
    it(`hip-dormer: section ${id} shows slope factor ${text}`, () => {
      const section = hip.sections.find((s) => s.id === id)!;
      expect(slopeFactorText(toPitch(section.pitch)!)).toEqual({ known: true, value: text });
    });
  }
});
