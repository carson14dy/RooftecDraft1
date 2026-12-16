// SAMPLE prices, not Carson's rates (Carson, 2026-12-16).
// Carson, 2026-12-16: "SAMPLE prices (Recommended)": made-up prices used ONLY on sample jobs (project.sample = true), labelled SAMPLE wherever they
// show, never on a real job or a real customer document, never written into docs/spec/constants.md. Real jobs keep constants.md and a line that
// is unset stays unknown. Every number below is invented and round on purpose; none is a supplier price or one of Carson's recorded rates.
import type pg from "pg";

import { type EngineSettings, type PackageUnit, type RecipeLineKey, DURATION_RECIPE, SAMPLE_PRICES_NOTE as NOTE, dollars, percent } from "@rooftec/domain";

import type { Requester } from "./sample-job";

/** The settings version a sample job's quote versions freeze. Migration 312 refuses it on a project that is not a sample. */
export const SAMPLE_SETTINGS_VERSION = "sample-2026-12-16";
/** The line the customer document and the quote screen carry for a sample job. */
export const SAMPLE_PRICES_NOTE: string = NOTE;
export const SAMPLE_STORE_LABEL = "SAMPLE store (made up, not a real store)";
export const SAMPLE_STORE_REF = "SAMPLE";
export const SAMPLE_PRICE_SOURCE = "SAMPLE price (made up, not a supplier price)";

/**
 * The complete engine settings of a sample job. Self-contained: it ignores Carson's set lines (LAB-1, PRC-1, PRC-2, ...), a company's typed
 * values and its custom prices. Written as a literal (not through settingsFromConstants), so a set line cannot throw and no reader of the
 * constants page is involved. MNY-4 (excise) and MTR-4 (Montana tax) stay unset, as on a real Missoula job: no tax value is invented, even as a sample. PRC-10 (hidden-condition unit prices) and CLK-11 (escalation) have no engine shape yet (EngineSettings types
 * them as null), so they stay null here as they do for a real job; the draft names them as a warning, never as an unknown total.
 */
export function sampleEngineSettings(): EngineSettings {
  return {
    version: SAMPLE_SETTINGS_VERSION,
    laborRates: {
      perSquare: dollars("90.00"), // labor per square
      addOnPerSquare: dollars("15.00"), // labor add-on per square, first pitch band
      schedule: { threshold: "7.00", firstBandUpper: { rise: "9.00", inclusive: false } },
    },
    basePerSquare: { cash: dollars("400.00"), insurance: dollars("450.00") },
    pitchAddOnPerSquare: dollars("25.00"),
    addOnThreshold: "7.00",
    billableBasis: "net-2dp",
    waste: percent("10"),
    durationSqFtPerBundle: "32.8",
    twoModeTolerance: { percentOfSloped: percent("1") },
    staleAfterHours: 720n,
    productLine: DURATION_RECIPE.productLine,
    storeLabel: SAMPLE_STORE_LABEL,
    storeRef: SAMPLE_STORE_REF,
    overhead: percent("10"),
    margin: percent("20"),
    marginFloor: percent("10"),
    overheadOverrideMax: percent("15"),
    excise: null, // MNY-4 / MTR-4: unset, exactly as for a real Missoula job (the quote reads "Taxes and the contractor's excise: pending CPA review")
    priceHoldDays: 30n,
    escalationRule: null,
    hiddenConditions: null,
  };
}

export interface SamplePrice {
  readonly unit: PackageUnit;
  /** Dollars per package, as text. */
  readonly price: string;
  /** Basis units per package (sq ft, LF or each); null for shingles (MAT-2 holds it). */
  readonly coverage: string | null;
}

/** One made-up price per recipe line (packages/domain/src/recipe.ts keys). */
export const SAMPLE_PRICES: Readonly<Record<RecipeLineKey, SamplePrice>> = {
  shingles: { unit: "bundle", price: "35.00", coverage: null },
  starter: { unit: "bundle", price: "40.00", coverage: "100" },
  hip_ridge: { unit: "bundle", price: "50.00", coverage: "30" },
  underlayment: { unit: "roll", price: "100.00", coverage: "1000" },
  ice_water: { unit: "roll", price: "90.00", coverage: "66" },
  drip_edge: { unit: "piece", price: "10.00", coverage: "10" },
  vents: { unit: "each", price: "30.00", coverage: "1" },
  pipe_boots: { unit: "each", price: "12.00", coverage: "1" },
  fasteners: { unit: "box", price: "60.00", coverage: "2750" },
};

/** Whether the project is a sample job (migration 310's tag, fixed at insert). A project that is not found is not a sample. */
export async function projectIsSample(c: pg.PoolClient, projectId: string): Promise<boolean> {
  const { rows } = await c.query<{ sample: boolean }>("select sample from project where id = $1", [projectId]);
  return rows[0]?.sample === true;
}

/** Whether the material order's project is a sample job. */
export async function orderIsSample(c: pg.PoolClient, orderId: string): Promise<boolean> {
  const { rows } = await c.query<{ sample: boolean }>("select p.sample from material_order o join project p on p.company_id = o.company_id and p.id = o.project_id where o.id = $1", [orderId]);
  return rows[0]?.sample === true;
}

/** Whether the quote version's project is a sample job. */
export async function versionIsSample(c: pg.PoolClient, versionId: string): Promise<boolean> {
  const { rows } = await c.query<{ sample: boolean }>("select p.sample from estimate_version v join project p on p.company_id = v.company_id and p.id = v.project_id where v.id = $1", [versionId]);
  return rows[0]?.sample === true;
}

/** The settings of a project: the sample set for a sample job, else whatever `real` reads (the constants page or the test seam). */
export async function settingsOfProject(c: pg.PoolClient, projectId: string, real: () => Promise<EngineSettings>): Promise<EngineSettings> {
  return (await projectIsSample(c, projectId)) ? sampleEngineSettings() : real();
}

/** The settings of a quote version's project as they stood: the sample set when the version's project is a sample, else `real`. */
export async function settingsOfVersion(c: pg.PoolClient, versionId: string, real: () => Promise<EngineSettings>): Promise<EngineSettings> {
  return (await versionIsSample(c, versionId)) ? sampleEngineSettings() : real();
}

export const samplePriceKey = (line: RecipeLineKey) => `sample-price-book-v1-${line}`;
export const samplePriceEventKey = (line: RecipeLineKey) => `sample-price-v1-${line}`;

/**
 * Makes the sample price book through the app's own price-book API, as the Owner (the requester sends `x-rooftec-sample: add`, which tags
 * each product, and each price follows its product's tag): one product and one observed price per recipe line. Idempotent: every request
 * carries a fixed idempotency key, so a second call replays the first and writes nothing. Returns the product ids by line.
 */
export async function ensureSamplePriceBook(request: Requester): Promise<Record<RecipeLineKey, string>> {
  return (await ensureSamplePriceBookResult(request)).ids;
}

/** The same, and how many products and prices were newly made (a replay answers 200 and counts nothing), so Add can say "present" on a second run. */
export async function ensureSamplePriceBookResult(request: Requester): Promise<{ ids: Record<RecipeLineKey, string>; created: number }> {
  let created = 0;
  const headers = { "x-rooftec-sample": "add" };
  const ids: Partial<Record<RecipeLineKey, string>> = {};
  for (const line of DURATION_RECIPE.lines) {
    const p = SAMPLE_PRICES[line.key];
    const made = await request(
      "POST",
      "/api/pricebook/products",
      {
        key: samplePriceKey(line.key),
        recipeLine: line.key,
        packageUnit: p.unit,
        name: `SAMPLE ${line.label}`,
        sku: `SAMPLE-${line.key.toUpperCase().replace(/_/g, "-")}`,
        ...(p.coverage === null ? {} : { coverage: p.coverage, coverageSource: "SAMPLE value (made up)" }),
      },
      headers,
    );
    if (made.status !== 201 && made.status !== 200) throw new Error(`sample price book: ${line.key}: ${made.status} ${JSON.stringify(made.body)}`);
    if (made.status === 201) created++;
    const id = (made.body as { id: string }).id;
    const priced = await request("POST", `/api/pricebook/products/${id}/prices`, { key: samplePriceEventKey(line.key), price: p.price, source: SAMPLE_PRICE_SOURCE }, headers);
    if (priced.status !== 201 && priced.status !== 200) throw new Error(`sample price book: ${line.key} price: ${priced.status} ${JSON.stringify(priced.body)}`);
    if (priced.status === 201) created++;
    ids[line.key] = id;
  }
  return { ids: ids as Record<RecipeLineKey, string>, created };
}
