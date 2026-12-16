import type express from "express";
import type pg from "pg";

import {
  type Cents,
  HUNDRED_PERCENT,
  type DraftQuote,
  type DraftQuoteInput,
  type EngineSettings,
  type Maybe,
  type Percent,
  type PriceEvent,
  type RecipeLineKey,
  draftQuote,
  formatDollars,
  formatSquares,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { type Action, type Actor, can } from "./authorize";
import { type Handler, idParam } from "./http";
import { projectIsSample } from "./sample-prices";
import { type SettingsFor } from "./settings";
import { getProjectRef, loadRoof, maybeView, roofToDraftInput, sectionResultView } from "./measurements";
import { conversionOf, loadProducts, priceEvents, statusView } from "./pricebook";

/**
 * The draft quote (T11, D6): computed from the current measurements and prices on every read, never stored, so
 * its warnings persist without any acknowledgment (FX06, C.7). Customer selling prices, quantities and warnings
 * go to everyone who may read estimates; internal costs (labor amounts, unit prices, extended costs, materials,
 * D, overhead, margin and the floor) only with cost.read, and otherwise the keys are absent, not null (D8).
 * Bigints and decimals go out as strings, and an unknown as {known: false, reason}: never 0, "0.00" or null.
 */

type Route = (action: Action, handler: Handler) => express.RequestHandler;

/**
 * The engine's settings. Production always reads the constants page (D9); a test may pass synthetic settings,
 * whose version must start with "synthetic-", and never under NODE_ENV=production.
 */
export function resolveEngineSettings(given: EngineSettings | undefined, env: NodeJS.ProcessEnv = process.env): EngineSettings {
  if (given === undefined) return settingsFromConstants();
  if (env.NODE_ENV === "production") throw new Error("engineSettings is a test seam and is refused under NODE_ENV=production (D9)");
  if (!given.version.startsWith("synthetic-")) throw new Error(`engineSettings must carry a "synthetic-" version, not "${given.version}" (D9)`);
  // PRC-9 holds for synthetic settings too, as settingsFromConstants() holds it for the constants page (T12).
  if (given.margin !== null && given.margin >= HUNDRED_PERCENT) throw new RangeError("A margin of 100% or more is rejected (PRC-9)");
  // Nor does the constants page read a negative margin, and the margin_pct column refuses one.
  if (given.margin !== null && given.margin < 0n) throw new RangeError("A margin below 0% is rejected (PRC-6)");
  return given;
}

/** The live inputs a draft or a quote version is priced from, with the revisions a version freezes beside them. */
export interface PricingInputs {
  readonly input: DraftQuoteInput;
  /** Each section's and structure's revision at the time of reading (a version pins the pitch by its section's revision). */
  readonly sectionRevisions: ReadonlyMap<string, number>;
  readonly structureRevisions: ReadonlyMap<string, number>;
  /** The active product on each recipe line: its revision and every price event, each with its row id. */
  readonly products: Partial<Record<RecipeLineKey, { readonly revision: number; readonly events: readonly (PriceEvent & { readonly id: string })[] }>>;
}

/**
 * One query for the roof, one for the active products and their price events (with their ids, T12). The project is required (sample 2c): a
 * sample job reads only the SAMPLE price rows, any other job only the real ones, so a sample price never reaches a real quote and a real
 * price never reaches a sample one.
 */
export async function loadPricingInputs(c: pg.PoolClient, projectId: string, propertyId: string, nowMs: bigint): Promise<PricingInputs> {
  const stored = await loadRoof(c, propertyId);
  const roof = roofToDraftInput(stored);
  const products: DraftQuoteInput["products"] = {};
  const productPins: PricingInputs["products"] = {};
  for (const p of await loadProducts(c, { activeOnly: true, sample: await projectIsSample(c, projectId) })) {
    const events = priceEvents(p.events);
    products[p.recipeLine] = { ...conversionOf(p), events };
    productPins[p.recipeLine] = { revision: p.revision, events };
  }
  return {
    input: { sections: roof.sections, structures: roof.structures, products, nowMs },
    sectionRevisions: new Map(stored.sections.map((s) => [s.id, s.revision])),
    structureRevisions: new Map(stored.structures.map((s) => [s.id, s.revision])),
    products: productPins,
  };
}

/** One query for the roof, one for the active products and their price events. */
export async function loadDraftInput(c: pg.PoolClient, projectId: string, propertyId: string, nowMs: bigint): Promise<DraftQuoteInput> {
  return (await loadPricingInputs(c, projectId, propertyId, nowMs)).input;
}

/** The keys that carry internal costs; absent without cost.read (the unit tests scan for them). */
export const COST_KEYS = ["labor", "unitPrice", "extended", "materials", "directCost", "overhead", "margin", "floor"] as const;

/**
 * The keys that carry a quote version's internal figures (T12): the draft's, plus the back-solved margin, the
 * excise, the overhead override and percentages, the LAB-6/LAB-7 entries, the floor check and the pinned price
 * events. Absent at any depth without cost.read, and never on the customer document (C.2).
 */
export const VERSION_COST_KEYS = [
  ...COST_KEYS,
  "impliedMargin",
  "impliedMarginNetOfExcise",
  "excise",
  "overheadOverride",
  "overheadPct",
  "marginPct",
  "laborOverrides",
  "steepAddOns",
  "floorCheck",
  "priceEventIds",
] as const;

export const money = (m: Maybe<Cents>) => maybeView(m, formatDollars);
const sq = (m: Maybe<bigint>) => maybeView(m, formatSquares);

/** A setting as a value or an unknown naming its constant: an unset line is never 0. */
export const percentSetting = (p: Percent | null, id: string) => {
  if (p === null) return { known: false as const, reason: `unset (${id})` };
  const whole = p / 10_000n;
  const frac = (p % 10_000n).toString().padStart(4, "0");
  return { known: true as const, value: `${whole.toString()}.${frac}` };
};

/** The JSON view of a draft quote. Without `costs`, every internal cost key is left out. */
/** The warning codes that speak of cost or margin (A31a E1): left out only for the General contractor (c-asphalt.md:51, plan 1653). */
export const COST_WARNING_CODES: ReadonlySet<string> = new Set([
  "overhead-unset", "margin-unset", "floor-not-checked", "cost-scope", "overhead-overridden", "labor-overridden", "steep-add-on", "excise-unset", "price-missing", "price-unavailable",
]);

/** Whether a role reads the cost and margin warnings: every office role with estimate.read does; the General contractor never does. */
export const mayReadCostWarnings = (actor: Actor): boolean => actor.role !== "general_contractor" && can(actor, "estimate.read");

/** A warning list as a role may read it: the cost and margin codes are left out when `costWarnings` is false. */
export function visibleWarnings<W extends { readonly code: string }>(warnings: readonly W[], costWarnings: boolean): readonly W[] {
  return costWarnings ? warnings : warnings.filter((w) => !COST_WARNING_CODES.has(w.code));
}

export function shapeDraftQuote(q: DraftQuote, options: { costs: boolean }) {
  const { costs } = options;
  return {
    constantsVersion: q.constantsVersion,
    recipe: q.recipe,
    showsCosts: costs,
    sections: q.sections.map((s) => ({
      id: s.id,
      structureId: s.structureId,
      name: s.name,
      system: s.system,
      stories: s.stories,
      layers: s.layers,
      pitchLabel: s.pitchLabel,
      ...sectionResultView(s),
      customer:
        s.customer === null
          ? null
          : {
              cash: { base: money(s.customer.cash.base), total: money(s.customer.cash.total) },
              insurance: { base: money(s.customer.insurance.base), total: money(s.customer.insurance.total) },
            },
      measurementIds: s.measurementIds,
      ...(costs ? { labor: s.labor === null ? null : money(s.labor) } : {}),
    })),
    laborSquares: { knownPart: formatSquares(q.labor.squares.knownPart), total: sq(q.labor.squares.total) },
    ...(costs ? { labor: { knownTotal: formatDollars(q.labor.knownTotal), total: money(q.labor.total), complete: q.labor.complete } } : {}),
    directRate: {
      billableSquares: { knownPart: formatSquares(q.directRate.billableSquares.knownPart), total: sq(q.directRate.billableSquares.total) },
      cash: { baseKnownPart: formatDollars(q.directRate.cash.baseKnownPart), total: money(q.directRate.cash.total), complete: q.directRate.cash.complete },
      insurance: {
        baseKnownPart: formatDollars(q.directRate.insurance.baseKnownPart),
        total: money(q.directRate.insurance.total),
        complete: q.directRate.insurance.complete,
      },
      scope: "before customer pitch add-ons, extras and tax",
    },
    takeoff: {
      complete: q.takeoff.complete,
      lines: q.takeoff.lines.map((l) => ({
        key: l.key as RecipeLineKey,
        label: l.label,
        basis: l.basis,
        drivers: l.drivers,
        input: { total: l.input.total, missing: l.input.missing },
        // Only the conversion: the engine's product also carries its price events, which are internal costs.
        product:
          l.product === null
            ? null
            : {
                productId: l.product.productId,
                sku: l.product.sku,
                name: l.product.name,
                packageUnit: l.product.packageUnit,
                coverage: l.product.coverage,
                coverageSource: l.product.coverageSource,
              },
        quantity: maybeView(l.quantity, (v) => ({ net: v.net, withWaste: v.withWaste, exactUnits: v.exactUnits, units: v.units.toString(), warnings: v.warnings })),
        provenance: l.provenance,
        price: statusView(l.price, costs),
        ...(costs ? { extended: money(l.extended) } : {}),
      })),
    },
    ...(costs
      ? {
          materials: { knownTotal: formatDollars(q.materials.knownTotal), total: money(q.materials.total), complete: q.materials.complete },
          directCost: { value: money(q.directCost.value), scope: q.directCost.scope },
        }
      : {}),
    costDerived: {
      total: money(q.costDerived.total),
      note: "an alternative to direct-rate, never added to it (PRC-4)",
      ...(costs ? { overhead: percentSetting(q.costDerived.overhead, "PRC-5"), margin: percentSetting(q.costDerived.margin, "PRC-6") } : {}),
    },
    ...(costs ? { floor: { cash: q.floor.cash, insurance: q.floor.insurance, costDerived: q.floor.costDerived } } : {}),
    workNotIncluded: q.workNotIncluded,
    complete: q.complete,
    warnings: q.warnings,
  };
}

export function registerDraftQuoteRoutes(api: express.Router, route: Route, options: { settingsFor: SettingsFor }): void {
  const { settingsFor } = options;
  // Always 200: missing data is unknown with a warning, never an error (Dec. 6). There is no acknowledge route.
  api.get("/projects/:id/draft-quote", route("estimate.read", async (req, actor, c) => {
    const project = await getProjectRef(c, idParam(req));
    const input = await loadDraftInput(c, project.id, project.property_id, BigInt(Date.now()));
    const q = draftQuote(input, await settingsFor(c, project.id));
    return {
      body: {
        project: { id: project.id, propertyId: project.property_id, addressLine: project.address_line, unit: project.unit, city: project.city },
        ...shapeDraftQuote(q, { costs: can(actor, "cost.read") }),
        warnings: visibleWarnings(q.warnings, mayReadCostWarnings(actor)),
      },
    };
  }));
}
