import { describe, expect, it } from "vitest";

import {
  currentOfChain,
  FINDING_KINDS,
  HIDDEN_WHATS,
  INSPECTION_ANSWERS,
  INSPECTION_LINES,
  INSPECTION_STAGE,
  chainHistory,
  PHOTO_STAGES,
  photoProblems,
  UPLOAD_STAGES,
  validateWaste,
} from "@rooftec/domain";

describe("A30 inspection vocabulary", () => {
  it("names the six checklist lines, the three answers, the two finding kinds and the three hidden conditions", () => {
    expect(INSPECTION_LINES).toEqual({ layers: "Layers", decking: "Decking", ventilation: "Ventilation", flashing: "Flashing", gutters: "Gutters", access: "Access" });
    expect(INSPECTION_ANSWERS).toEqual({ ok: "OK", issue: "Issue", not_inspected: "Not inspected" });
    expect(FINDING_KINDS).toEqual({ pre_existing_damage: "Pre-existing damage", access_limitation: "Access limitation" });
    expect(HIDDEN_WHATS).toEqual({ soft_decking: "Soft decking", extra_layer: "Extra layer", other: "Other" });
  });
});

describe("the inspection photo stage", () => {
  it("is not one of the four required stages, and an upload accepts it", () => {
    expect(Object.keys(PHOTO_STAGES)).toHaveLength(4);
    expect("inspection" in PHOTO_STAGES).toBe(false);
    expect(INSPECTION_STAGE).toEqual({ inspection: "Inspection" });
    expect(Object.keys(UPLOAD_STAGES)).toEqual([...Object.keys(PHOTO_STAGES), "inspection"]);
    const ok = { mime: "image/jpeg", sizeBytes: 10, sha256: "a".repeat(64) };
    expect(photoProblems({ ...ok, stage: "inspection" })).toEqual([]);
    expect(photoProblems({ ...ok, stage: "before_work" })).toEqual([]);
    expect(photoProblems({ ...ok, stage: "roofing" }).map((p) => p.field)).toEqual(["stage"]);
  });
});

describe("validateWaste", () => {
  it("keeps an empty entry unknown, never zero", () => {
    expect(validateWaste("")).toEqual({ status: "unknown" });
    expect(validateWaste("   ")).toEqual({ status: "unknown" });
    expect(validateWaste(null)).toEqual({ status: "unknown" });
    expect(validateWaste(undefined)).toEqual({ status: "unknown" });
  });
  it("accepts 0 to 100 with up to two decimals, as a decimal string", () => {
    expect(validateWaste("0")).toEqual({ status: "ok", percent: "0.00" });
    expect(validateWaste(" 12 ")).toEqual({ status: "ok", percent: "12.00" });
    expect(validateWaste("12.5")).toEqual({ status: "ok", percent: "12.50" });
    expect(validateWaste("100")).toEqual({ status: "ok", percent: "100.00" });
    expect(validateWaste("100.00")).toEqual({ status: "ok", percent: "100.00" });
  });
  it("names a problem for anything else", () => {
    for (const bad of ["-1", "100.01", "101", "1000", "abc", "12%", "1e2", "12.345", "1,5", ".5", "NaN"]) {
      expect(validateWaste(bad).status, bad).toBe("problem");
    }
  });
});

describe("append-only chains", () => {
  const rows = [
    { id: "a", supersedesId: null },
    { id: "b", supersedesId: "a" },
    { id: "c", supersedesId: "b" },
  ];
  it("reads the current row and the history, newest last", () => {
    expect(currentOfChain(rows)?.id).toBe("c");
    expect(currentOfChain([...rows].reverse())?.id).toBe("c");
    expect(chainHistory([...rows].reverse()).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });
  it("has no current row when there are no rows", () => {
    expect(currentOfChain([])).toBeNull();
    expect(chainHistory([])).toEqual([]);
  });
  it("refuses a forked chain", () => {
    expect(() => currentOfChain([...rows, { id: "d", supersedesId: "b" }])).toThrow(/fork/);
  });
});
