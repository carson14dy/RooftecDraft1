// Test helper (T12): builds quote-version snapshots from the synthetic fixture shapes. Every price, rate and id
// here is synthetic test data, never a setting.
import {
  type DraftQuoteInput,
  type EngineSettings,
  type PriceEvent,
  type ProductConversion,
  type QuoteChoices,
  type QuoteSnapshot,
  type QuoteSnapshotInput,
  type RecipeLineKey,
  type SnapshotProduct,
  type SnapshotSection,
  type SnapshotStructure,
  type VersionPricing,
  dollars,
  entered,
  freezeQuote,
} from "../src";
import { AT, type FixtureSection, type FixtureStructure, sectionInput, structureInput } from "./fixture-input";

export const HOUR = 3_600_000n;
/** The synthetic pricing clock: 2026-01-01T00:00:00Z plus a day. */
export const PRICED_AT = 1_767_225_600_000n + 24n * HOUR;

/** A live section as the server's roofToDraftInput() gives it, frozen as a version would: no draft slot. */
export function snapshotSection(f: FixtureSection, revision = 1): SnapshotSection {
  const { draft: _draft, ...rest } = sectionInput(f);
  return { ...rest, revision };
}

export function snapshotStructure(f: FixtureStructure, revision = 1): SnapshotStructure {
  return { ...structureInput(f), revision };
}

export interface SyntheticPrice {
  price: string;
  coverage: string | null;
  unit: ProductConversion["packageUnit"];
}

/** One observed event per line, an hour before the pricing clock, each with its own id. */
export function snapshotProducts(prices: Partial<Record<RecipeLineKey, SyntheticPrice>>, observedAtMs: bigint = PRICED_AT - HOUR): Partial<Record<RecipeLineKey, SnapshotProduct>> {
  const out: Partial<Record<RecipeLineKey, SnapshotProduct>> = {};
  for (const [key, p] of Object.entries(prices) as [RecipeLineKey, SyntheticPrice][]) {
    const events: (PriceEvent & { id: string })[] = [
      { id: `ev-${key}-1`, seq: 1n, kind: "observed", cents: dollars(p.price), source: "synthetic shelf tag", observedAtMs, storeRef: null },
    ];
    out[key] = {
      productId: `p-${key}`,
      sku: `SYN-${key.toUpperCase().replace("_", "-")}`,
      name: `Synthetic ${key}`,
      packageUnit: p.unit,
      coverage: p.coverage,
      coverageSource: p.coverage === null ? null : "synthetic test value",
      revision: 1,
      events,
    };
  }
  return out;
}

/** A full synthetic pricebook (the T11 draft tests' values): with zero edges and 25 squares, materials are $7,500.00. */
export const FULL_PRICES: Record<RecipeLineKey, SyntheticPrice> = {
  shingles: { price: "75.00", coverage: null, unit: "bundle" },
  underlayment: { price: "100.00", coverage: "1000", unit: "roll" },
  fasteners: { price: "900.00", coverage: "2750", unit: "box" },
  starter: { price: "40.00", coverage: "100", unit: "bundle" },
  hip_ridge: { price: "50.00", coverage: "30", unit: "bundle" },
  ice_water: { price: "90.00", coverage: "66", unit: "roll" },
  drip_edge: { price: "8.00", coverage: "10", unit: "piece" },
  vents: { price: "20.00", coverage: "1", unit: "each" },
  pipe_boots: { price: "15.00", coverage: "1", unit: "each" },
};

export const ZEROS: FixtureStructure = {
  id: "house",
  name: "House",
  kind: "house",
  edges: { eave: "0", rake: "0", hip: "0", ridge: "0", valley: "0" },
  counts: { roof_vent: "0", pipe_boot: "0" },
};

export const MAIN: FixtureSection = { id: "A", structureId: "house", name: "A main", system: "asphalt_shingle", stories: 1, layers: 1, pitch: "6.00", roofSqFt: "2500" };

export const typed = <T>(value: T, source = "synthetic: typed by the Owner") => entered(value, source, AT);

export function choices(pricing: VersionPricing, more: Partial<QuoteChoices> = {}): QuoteChoices {
  return { pricing, laborOverrides: [], steepAddOns: [], overheadOverride: null, extras: [], workNotIncluded: [], ...more };
}

export const META = { projectId: "project-1", propertyId: "property-1", optionId: "option-1", number: 1, supersedesId: null } as const;

export interface Live {
  sections: readonly FixtureSection[];
  structures: readonly FixtureStructure[];
  products?: Partial<Record<RecipeLineKey, SnapshotProduct>>;
  settings: EngineSettings;
  pricedAtMs?: bigint;
}

export function snapshotInput(live: Live, c: QuoteChoices): QuoteSnapshotInput {
  return {
    meta: META,
    settings: live.settings,
    pricedAtMs: live.pricedAtMs ?? PRICED_AT,
    sections: live.sections.map((s) => snapshotSection(s)),
    structures: live.structures.map((s) => snapshotStructure(s)),
    products: live.products ?? {},
    choices: c,
  };
}

export const freeze = (live: Live, c: QuoteChoices): QuoteSnapshot => freezeQuote(snapshotInput(live, c));

/** The same live inputs as the T11 draft takes them, for comparing a version with the live draft. */
export function liveDraftInput(live: Live): DraftQuoteInput {
  return {
    sections: live.sections.map(sectionInput),
    structures: live.structures.map(structureInput),
    products: live.products ?? {},
    nowMs: live.pricedAtMs ?? PRICED_AT,
  };
}
