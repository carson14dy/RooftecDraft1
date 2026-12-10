import { describe, expect, it } from "vitest";

import {
  type DraftQuoteInput,
  type EngineSettings,
  type PriceEvent,
  type ProductConversion,
  type RecipeLineKey,
  dollars,
  draftQuote,
  percent,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { type FixtureSection, type FixtureStructure, sectionInput, structureInput } from "../../packages/domain/test/fixture-input";
import { COST_KEYS, COST_WARNING_CODES, shapeDraftQuote } from "../../server/draft-quote";

// FX02 for the draft quote's JSON (T11, D8): without cost.read no internal cost key is present at all, and no
// synthetic supplier price appears anywhere; an unknown is never serialized as 0, "0.00" or null; bigints go
// out as strings. All prices here are synthetic and deliberately odd, so a leak is easy to find.

const real = settingsFromConstants();
const synthetic: EngineSettings = {
  ...real,
  version: "synthetic-shape",
  waste: percent("10"),
  overhead: percent("10"),
  margin: percent("20"),
  marginFloor: percent("15"),
};
const NOW = 1_767_225_600_000n;

/** Synthetic price and coverage per line (coverage null for shingles: MAT-2). */
const PRICES: Record<RecipeLineKey, { price: string; coverage: string | null; unit: ProductConversion["packageUnit"] }> = {
  shingles: { price: "71.37", coverage: null, unit: "bundle" },
  starter: { price: "43.91", coverage: "100", unit: "bundle" },
  hip_ridge: { price: "57.13", coverage: "30", unit: "bundle" },
  underlayment: { price: "103.77", coverage: "1000", unit: "roll" },
  ice_water: { price: "91.53", coverage: "66", unit: "roll" },
  drip_edge: { price: "8.69", coverage: "10", unit: "piece" },
  vents: { price: "21.47", coverage: "1", unit: "each" },
  pipe_boots: { price: "15.83", coverage: "1", unit: "each" },
  fasteners: { price: "907.31", coverage: "2750", unit: "box" },
};
// A hand flag whose reason quotes a price: it must stay behind cost.read too.
const FLAG_REASON = "synthetic: supplier says $99.47 from Monday";

function products(): DraftQuoteInput["products"] {
  const out: DraftQuoteInput["products"] = {};
  for (const [key, p] of Object.entries(PRICES) as [RecipeLineKey, (typeof PRICES)[RecipeLineKey]][]) {
    const events: PriceEvent[] = [{ seq: 1n, kind: "observed", cents: dollars(p.price), source: "synthetic shelf tag", observedAtMs: NOW - 3_600_000n, storeRef: null }];
    if (key === "starter") events.push({ seq: 2n, kind: "marked_stale", reason: FLAG_REASON, enteredAtMs: NOW - 60_000n });
    out[key] = {
      productId: `p-${key}`,
      sku: `SYN-${key.toUpperCase().replace("_", "-")}`,
      name: `Synthetic ${key}`,
      packageUnit: p.unit,
      coverage: p.coverage,
      coverageSource: p.coverage === null ? null : "synthetic test value",
      events,
    };
  }
  return out;
}

const house: FixtureStructure = {
  id: "house",
  name: "House",
  kind: "house",
  edges: { eave: "1200", rake: "960", hip: "0", ridge: "480", valley: "0" },
  counts: { roof_vent: "4", pipe_boot: "2" },
};
const main: FixtureSection = { id: "A", structureId: "house", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" };
const garage: FixtureSection = { id: "G", structureId: "garage", name: "G garage", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "4.00" };
const garageStructure: FixtureStructure = { id: "garage", name: "Detached garage", kind: "detached_garage" };

const input = (sections: FixtureSection[], structures: FixtureStructure[]): DraftQuoteInput => ({
  sections: sections.map(sectionInput),
  structures: structures.map(structureInput),
  products: products(),
  nowMs: NOW,
});

function keysOf(value: unknown, out = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const v of value) keysOf(v, out);
  else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      out.add(k);
      keysOf(v, out);
    }
  }
  return out;
}

/** Every {known: …} object: an unknown has a reason and no value; a known has a value that is not undefined. */
function maybes(value: unknown, path = "$", out: Array<{ path: string; m: Record<string, unknown> }> = []) {
  if (Array.isArray(value)) value.forEach((v, i) => maybes(v, `${path}[${i}]`, out));
  else if (value && typeof value === "object") {
    const o = value as Record<string, unknown>;
    if ("known" in o) out.push({ path, m: o });
    for (const [k, v] of Object.entries(o)) maybes(v, `${path}.${k}`, out);
  }
  return out;
}

describe("shapeDraftQuote (FX02)", () => {
  const complete = draftQuote(input([main], [house]), synthetic);
  const withCosts = shapeDraftQuote(complete, { costs: true });
  const without = shapeDraftQuote(complete, { costs: false });

  it("leaves every internal cost key out without cost.read, and keeps them with it", () => {
    const hidden = keysOf(without);
    expect(COST_KEYS.filter((k) => hidden.has(k))).toEqual([]);
    const shown = keysOf(withCosts);
    expect(COST_KEYS.filter((k) => !shown.has(k))).toEqual([]);
    expect(without.showsCosts).toBe(false);
  });

  it("carries no synthetic supplier price, flag reason, D or materials total without cost.read", () => {
    const text = JSON.stringify(without);
    for (const p of Object.values(PRICES)) {
      expect(text, p.price).not.toContain(p.price);
      expect(text, p.price).not.toContain(dollars(p.price).toString());
    }
    expect(text).not.toContain("99.47");
    expect(withCosts.directCost!.value.known).toBe(true);
    const d = (withCosts.directCost!.value as { value: string }).value;
    const materials = (withCosts.materials!.total as { value: string }).value;
    expect(text).not.toContain(`"${d}"`);
    expect(text).not.toContain(`"${materials}"`);
    // and with costs, they are there
    expect(JSON.stringify(withCosts)).toContain("71.37");
    expect(JSON.stringify(withCosts)).toContain("99.47");
  });

  it("keeps the customer prices, quantities, price states and the non-cost warnings for everyone", () => {
    expect(without.directRate.cash.total).toEqual({ known: true, value: "9250.00" });
    expect(without.directRate.insurance.total).toEqual({ known: true, value: "10500.00" });
    expect(without.costDerived.total.known).toBe(true);
    const shingles = without.takeoff.lines.find((l) => l.key === "shingles")!;
    expect(shingles.quantity).toMatchObject({ known: true, value: { units: "84", exactUnits: "83.84" } });
    const starter = without.takeoff.lines.find((l) => l.key === "starter")!;
    expect(starter.price).toEqual({ state: "stale", ageHours: "1", observedAt: new Date(Number(NOW - 3_600_000n)).toISOString() });
    expect(without.warnings.length).toBeGreaterThan(0);
    // A31a E1: the cost and margin warning codes go only to a role that reads costs; every other warning reaches everyone.
    expect(without.warnings).toEqual(withCosts.warnings.filter((w) => !COST_WARNING_CODES.has(w.code)));
    expect(withCosts.warnings.some((w) => COST_WARNING_CODES.has(w.code))).toBe(true);
  });

  it("sends bigints as strings, so the JSON never fails or loses digits", () => {
    expect(() => JSON.stringify(withCosts)).not.toThrow();
    expect(without.laborSquares).toEqual({ knownPart: "25.00", total: { known: true, value: "25.00" } });
    expect(without.directRate.billableSquares.knownPart).toBe("25.00");
    for (const l of without.takeoff.lines) if (l.quantity.known) expect(typeof l.quantity.value.units).toBe("string");
    // A measured 0 is a known 0: the hips here are measured as none.
    const hipRidge = without.takeoff.lines.find((l) => l.key === "hip_ridge")!;
    expect(hipRidge.input.total).toEqual({ known: true, value: "480" });
  });

  it("never serializes an unknown as 0, \"0.00\" or null", () => {
    // FX06's shape: the garage is not measured, so totals are unknown; real constants leave QTY-3 and PRC-5–7 unset.
    const gaps = draftQuote(input([main, garage], [house, garageStructure]), real);
    for (const view of [shapeDraftQuote(gaps, { costs: true }), shapeDraftQuote(gaps, { costs: false })]) {
      const found = maybes(view);
      expect(found.length).toBeGreaterThan(10);
      for (const { path, m } of found) {
        if (m.known === false) {
          expect(Object.keys(m).sort(), path).toEqual(["known", "reason"]);
          expect(typeof m.reason === "string" && m.reason.length > 0, path).toBe(true);
        } else {
          expect(m.known, path).toBe(true);
          expect(m.value, path).not.toBeUndefined();
          expect(m.value, path).not.toBeNull();
        }
      }
      expect(view.directRate.cash.total.known).toBe(false);
      expect(view.costDerived.total.known).toBe(false);
      expect(view.complete).toBe(false);
    }
    const costs = shapeDraftQuote(gaps, { costs: true });
    expect(costs.labor!.total.known).toBe(false);
    expect(costs.costDerived.overhead).toEqual({ known: false, reason: "unset (PRC-5)" });
    expect(costs.floor!.costDerived.known).toBe(false);
  });
});
