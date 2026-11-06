import { describe, expect, it } from "vitest";

import {
  type DraftQuoteInput,
  type PackageUnit,
  type RecipeLineKey,
  type TakeoffReference,
  compareTakeoff,
  draftQuote,
  percent,
  settingsFromConstants,
} from "../src/server";
import { type FixtureSection, type FixtureStructure, fixture, fixtureExists, sectionInput, structureInput } from "./fixture-input";

// A3: the recipe is validated line for line against a qualified human takeoff. The takeoff goes in as
// fixtures/golden/a3-takeoff.json (synthetic or consented, de-identified). Until it exists, this stays Not run.
const NAME = "a3-takeoff.json";

interface A3Fixture {
  /** The waste the takeoff assumed, as a synthetic or signed value; QTY-3 is unset on the constants page. */
  wastePercent: string;
  structures: FixtureStructure[];
  sections: FixtureSection[];
  products: Partial<Record<RecipeLineKey, { packageUnit: PackageUnit; coverage: string | null; coverageSource: string | null }>>;
  reference: TakeoffReference;
}

describe("A3: the Duration recipe against a qualified human takeoff", () => {
  if (!fixtureExists(NAME)) {
    it.todo("A3: not run, no qualified takeoff supplied");
    return;
  }

  it("matches line for line", () => {
    const f = fixture<A3Fixture>(NAME);
    const products: DraftQuoteInput["products"] = Object.fromEntries(
      Object.entries(f.products).map(([key, p]) => [key, { productId: key, sku: null, name: key, ...p, events: [] }]),
    );
    const settings = { ...settingsFromConstants(), version: "synthetic-a3", waste: percent(f.wastePercent) };
    const q = draftQuote(
      { sections: f.sections.map(sectionInput), structures: f.structures.map(structureInput), products, nowMs: 0n },
      settings,
    );
    const result = compareTakeoff(q.takeoff.lines, f.reference);
    expect(result.rows.filter((r) => r.match !== "match")).toEqual([]);
    expect(result.matchesLineForLine).toBe(true);
  });
});
