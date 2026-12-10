import { describe, expect, it } from "vitest";

import {
  CONSTANTS_VERSION,
  type MeasurementRow,
  type Pitch,
  type TwoModeTolerance,
  currentMeasurements,
  draft,
  draftBesideMeasured,
  formatFeetInches,
  formatLinearFeet,
  inferred,
  known,
  measurementKey,
  ordinaryMethodFor,
  parseAreaSqFt,
  parseCount,
  parseEdge,
  percent,
  twoModeCheck,
  unknown,
} from "../src";
import { fixture } from "./fixture-input";

const exact = (rise: string): Pitch => ({ kind: "exact", rise });
const plan = (sqFt: string) => ({ kind: "plan" as const, sqFt });
const AT = "2026-11-06T15:00:00Z";

describe("two-mode check (S29) against two-mode.json", () => {
  interface Fixture {
    constantsVersion: string;
    status: string;
    cases: {
      name: string;
      slopedSqFt: string;
      planSqFt: string;
      pitch: string;
      expectFromFootprint: string;
      expectDifference: string;
      expectDifferencePercent: string;
      tolerances: {
        name: string;
        tolerance: { percentOfSloped: string } | { sqFt: string } | null;
        expectAgrees: boolean | null;
        expectReasonContains?: string;
      }[];
    }[];
  }
  const f = fixture<Fixture>("two-mode.json");
  const tolerance = (t: Fixture["cases"][number]["tolerances"][number]["tolerance"]): TwoModeTolerance | null =>
    t === null ? null : "percentOfSloped" in t ? { percentOfSloped: percent(t.percentOfSloped) } : { sqFt: t.sqFt };

  it("is a signed fixture on the current constants version", () => {
    expect(f.constantsVersion).toBe(CONSTANTS_VERSION);
    expect(f.status).toBe("signed 2026-11-17 by the advisor Carson named as Carson delegated (Carson's sign-off, N18-3); expected values unchanged");
  });

  for (const c of f.cases) {
    for (const t of c.tolerances) {
      it(`${c.name}: ${t.name}`, () => {
        const r = twoModeCheck(BigInt(c.slopedSqFt), plan(c.planSqFt), exact(c.pitch), tolerance(t.tolerance));
        // The difference always shows, whatever the tolerance.
        expect(r.fromFootprint).toEqual(known(c.expectFromFootprint));
        expect(r.difference).toEqual(known(c.expectDifference));
        expect(r.differencePercent).toEqual(known(c.expectDifferencePercent));
        if (t.expectAgrees === null) {
          expect(r.agrees.known).toBe(false);
          expect(!r.agrees.known && r.agrees.reason).toContain(t.expectReasonContains);
        } else {
          expect(r.agrees).toEqual(known(t.expectAgrees));
        }
      });
    }
  }

  it("shows a negative difference when the footprint gives more", () => {
    const r = twoModeCheck(1200n, plan("1136.00"), exact("5.00"), null);
    expect(r.difference).toEqual(known("-30.67"));
    expect(r.differencePercent).toEqual(known("2.56"));
  });

  it("is unknown throughout for a range or an unknown pitch", () => {
    for (const pitch of [{ kind: "range", low: "4.50", high: "5.50", highInclusive: true } as Pitch, { kind: "unknown" } as Pitch]) {
      const r = twoModeCheck(1240n, plan("1136.00"), pitch, { percentOfSloped: percent("1") });
      expect([r.fromFootprint.known, r.difference.known, r.differencePercent.known, r.agrees.known]).toEqual([false, false, false, false]);
    }
  });

  it("leaves the percentage unknown when the sloped area is 0", () => {
    expect(twoModeCheck(0n, plan("0"), exact("5.00"), null).differencePercent.known).toBe(false);
  });
});

describe("current measurements (D1, D2, invariant 7)", () => {
  const row = (over: Partial<MeasurementRow> & Pick<MeasurementRow, "id">): MeasurementRow => ({
    structureId: "house",
    sectionId: "A",
    kind: "roof_area",
    value: "1240",
    method: "sloped_area_on_roof",
    label: "measured",
    source: "synthetic tape",
    supersedesId: null,
    retracted: false,
    includesWaste: false,
    measuredAt: AT,
    ...over,
  });

  it("takes the row no other row supersedes, and counts the chain", () => {
    const rows = [row({ id: "m1" }), row({ id: "m2", value: "1250", supersedesId: "m1" })];
    const current = currentMeasurements(rows).get("A:roof_area");
    expect(current?.versions).toBe(2);
    expect(current && !current.retracted && current.head.value.value).toBe("1250");
    expect(current && !current.retracted && current.head.label).toBe("measured");
  });

  it("keys areas by section and edges by structure", () => {
    const edge = row({ id: "e1", sectionId: null, kind: "eave", value: "2550", method: "tape" });
    expect(measurementKey(edge)).toBe("house:eave");
    expect([...currentMeasurements([row({ id: "m1" }), edge]).keys()].sort()).toEqual(["A:roof_area", "house:eave"]);
  });

  it("makes a retracted value unknown, never 0", () => {
    const rows = [row({ id: "m1" }), row({ id: "m2", value: null, retracted: true, supersedesId: "m1" })];
    expect(currentMeasurements(rows).get("A:roof_area")).toEqual({ retracted: true, versions: 2 });
  });

  it("refuses a draft or inferred label (R8)", () => {
    expect(() => currentMeasurements([row({ id: "m1", label: "draft" })])).toThrow("(R8)");
    expect(() => currentMeasurements([row({ id: "m1", label: "inferred" })])).toThrow("(R8)");
  });

  it("refuses a fork or a second root", () => {
    const root = row({ id: "m1" });
    expect(() => currentMeasurements([root, row({ id: "m2", supersedesId: "m1" }), row({ id: "m3", supersedesId: "m1" })])).toThrow("invariant 7");
    expect(() => currentMeasurements([root, row({ id: "m2" })])).toThrow("invariant 7");
  });
});

describe("draft beside measured (N18-17)", () => {
  it("never fills the measured value", () => {
    const r = draftBesideMeasured(draft(1300n, "synthetic lidar draft", AT), unknown("area not measured"));
    expect(r.draft).toBe(1300n);
    expect(r.measured).toEqual(unknown("area not measured"));
    expect(r.difference.known).toBe(false);
  });

  it("shows the difference in squares once both exist", () => {
    expect(draftBesideMeasured(inferred(1300n, "synthetic", AT), known(1240n)).difference).toEqual(known("-0.60"));
  });

  it("shows no difference without a draft", () => {
    expect(draftBesideMeasured(null, known(1240n)).difference).toEqual(unknown("no draft yet"));
  });
});

describe("parsers refuse extra precision", () => {
  it("reads edges as whole inches", () => {
    expect(parseEdge({ feet: "212", inches: "6" })).toBe(2550n);
    expect(parseEdge({ feet: "212" })).toBe(2544n);
    expect(parseEdge({ lf: "212.5" })).toBe(2550n);
    expect(parseEdge({ lf: "10.25" })).toBe(123n);
    expect(parseEdge({ feet: "0", inches: "0" })).toBe(0n); // a measured 0 is a value
  });

  it("refuses edges that are not whole inches", () => {
    expect(() => parseEdge({ lf: "10.1" })).toThrow(RangeError);
    expect(() => parseEdge({ lf: "10.255" })).toThrow(RangeError);
    expect(() => parseEdge({ feet: "10.5" })).toThrow(RangeError);
    expect(() => parseEdge({ feet: "10", inches: "6.5" })).toThrow(RangeError);
    expect(() => parseEdge({ feet: "10", inches: "12" })).toThrow(RangeError);
    expect(() => parseEdge({ feet: "-1" })).toThrow(RangeError);
  });

  it("reads counts as whole numbers", () => {
    expect(parseCount("3")).toBe(3n);
    expect(parseCount("0")).toBe(0n);
    for (const bad of ["3.0", "1.5", "-1", "", "two"]) expect(() => parseCount(bad)).toThrow(RangeError);
  });

  it("reads areas in hundredths of a sq ft, whole where roof surface needs it", () => {
    expect(parseAreaSqFt("1240", { whole: true })).toBe(124_000n);
    expect(parseAreaSqFt("1240.00", { whole: true })).toBe(124_000n);
    expect(parseAreaSqFt("1136.25", { whole: false })).toBe(113_625n);
    expect(() => parseAreaSqFt("1240.5", { whole: true })).toThrow(RangeError);
    expect(() => parseAreaSqFt("1136.255", { whole: false })).toThrow(RangeError);
  });

  it("formats lengths for display only", () => {
    expect(formatFeetInches(2550n)).toBe("212 ft 6 in");
    expect(formatFeetInches(0n)).toBe("0 ft 0 in");
    expect(formatLinearFeet(2550n)).toBe("212.50");
    expect(formatLinearFeet(1n)).toBe("0.08");
  });
});

describe("ordinaryMethodFor: a studio line is corrected or retracted by the ordinary route", () => {
  it("swaps studio_model_total for the kind's ordinary measured method and leaves every other method alone", () => {
    expect(ordinaryMethodFor("roof_area", "studio_model_total")).toBe("sloped_area_on_roof");
    for (const k of ["eave", "rake", "hip", "ridge", "valley"] as const) expect(ordinaryMethodFor(k, "studio_model_total")).toBe("tape");
    for (const k of ["roof_vent", "pipe_boot"] as const) expect(ordinaryMethodFor(k, "studio_model_total")).toBe("count");
    expect(ordinaryMethodFor("roof_area", "typed_report_total")).toBe("typed_report_total");
    expect(ordinaryMethodFor("eave", "tape")).toBe("tape");
    expect(ordinaryMethodFor("plan_area", "footprint")).toBe("footprint");
    expect(ordinaryMethodFor("pipe_boot", null)).toBe("count");
    expect(ordinaryMethodFor("roof_area", null)).toBe("sloped_area_on_roof");
  });
});
