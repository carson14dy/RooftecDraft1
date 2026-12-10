import { describe, expect, it } from "vitest";

import { type DraftQuoteInput, draftQuote, settingsFromConstants } from "../src/server";
import { type FixtureSection, type FixtureStructure, sectionInput, structureInput } from "./fixture-input";

// Studio intake follow-up (Carson, 2026-12-10: "warn it"): a whole-roof studio total beside another section's area.
const real = settingsFromConstants();
const house: FixtureStructure = { id: "house", name: "House", kind: "house" };
const sec = (id: string, over: Partial<FixtureSection> = {}): FixtureSection => ({
  id,
  structureId: "house",
  name: `Section ${id}`,
  system: "asphalt_shingle",
  stories: 1,
  layers: 1,
  pitch: "6.00",
  ...over,
});

function run(sections: readonly { s: FixtureSection; studio?: boolean }[]) {
  const input: DraftQuoteInput = {
    sections: sections.map(({ s, studio }) => ({ ...sectionInput(s), ...(studio ? { roofWholeRoofStudio: true } : {}) })),
    structures: [structureInput(house)],
    products: {},
    nowMs: 1_767_312_000_000n,
  };
  return draftQuote(input, real).warnings.filter((w) => w.code === "whole-roof-may-double-count");
}

describe("whole-roof-may-double-count", () => {
  it("warns for a studio roof total beside another section's roof area", () => {
    const w = run([{ s: sec("A", { roofSqFt: "2500" }), studio: true }, { s: sec("B", { roofSqFt: "400" }) }]);
    expect(w).toHaveLength(1);
    expect(w[0]).toMatchObject({ sectionId: "A", constant: null });
    expect(w[0]!.message).toContain("may double count the roof area");
  });

  it("warns beside another section's plan area, whatever order the sections come in", () => {
    const w = run([{ s: sec("B", { plan: { sqFt: "900.00" } }) }, { s: sec("A", { roofSqFt: "2500" }), studio: true }]);
    expect(w.map((x) => x.sectionId)).toEqual(["A"]);
  });

  it("does not warn when the other section is excluded", () => {
    expect(run([{ s: sec("A", { roofSqFt: "2500" }), studio: true }, { s: sec("B", { roofSqFt: "400", excluded: "not in scope" }) }])).toEqual([]);
  });

  it("does not warn when the other section has no area", () => {
    expect(run([{ s: sec("A", { roofSqFt: "2500" }), studio: true }, { s: sec("B") }])).toEqual([]);
  });

  it("does not warn for two ordinary areas", () => {
    expect(run([{ s: sec("A", { roofSqFt: "2500" }) }, { s: sec("B", { roofSqFt: "400" }) }])).toEqual([]);
  });

  it("does not warn for a studio total alone", () => {
    expect(run([{ s: sec("A", { roofSqFt: "2500" }), studio: true }])).toEqual([]);
  });
});
