import {
  type DraftQuote,
  type DraftQuoteInput,
  type DraftSectionInput,
  type DraftStructureInput,
  type LaborAdjustable,
  assertPriceableLabels,
  draftQuote,
  laborOverrideEligible,
  steepAddOnEligible,
} from "./draft";
import { mulDivHalfUp } from "./fixed";
import type { CustomerValue, Entered, Labeled } from "./labels";
import { COUNT_KINDS, EDGE_KINDS, type PlanArea, type RoofSystem } from "./measurement";
import type { Pitch } from "./pitch";
import type { PriceEvent } from "./pricebook";
import { type FloorCheck, checkMarginFloor, exciseLine } from "./pricing";
import { DURATION_RECIPE, type ProductConversion, type RecipeLineKey } from "./recipe";
import type { EngineSettings } from "./settings";
import { type Cents, HUNDRED_PERCENT, type Percent, type Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";
import { type Warning, collectWarnings, warn } from "./warnings";

// Quote versions (T12, P04). A version freezes the live inputs once, at prepare: every measurement, section,
// structure and price event it was priced from (by id and value), the full engine settings, the pricing clock
// and the choices made for it. quoteFromSnapshot() re-derives the same result from the snapshot alone, so
// nothing is re-priced from live data on read. Exactly one pricing mode per version (PRC-4): direct-rate,
// cost-derived or a typed final price (PRC-11). Owner/Admin approves every version (invariant 2), and an
// accepted version never changes; a change makes a new version.

export type PriceBasis = "cash" | "insurance";

export type VersionPricing =
  | { readonly mode: "direct-rate"; readonly basis: PriceBasis }
  | { readonly mode: "cost-derived" }
  /** PRC-11: the final selling price typed by an authorized person. */
  | { readonly mode: "final-entered"; readonly total: Entered<Cents> };

/** LAB-6: labor entered by hand where the band is unknown only because LAB-4 is unset. */
export interface LaborOverride {
  readonly sectionId: string;
  readonly amount: Entered<Cents>;
  readonly reason: string;
}

/** LAB-7: a per-square dollar add-on on a section's net area. */
export interface SteepAddOn {
  readonly sectionId: string;
  readonly perSquare: Entered<Cents>;
  readonly reason: string;
}

/** PRC-8: a per-job overhead in place of PRC-5, with a reason, at most the company maximum. */
export interface OverheadOverride {
  readonly percent: Entered<Percent>;
  readonly reason: string;
}

/** PRC-4: a selected extra added to a direct-rate price. */
export interface ExtraLine {
  readonly description: Entered<string>;
  readonly amount: Entered<Cents>;
}

export interface QuoteChoices {
  readonly pricing: VersionPricing;
  readonly laborOverrides: readonly LaborOverride[];
  readonly steepAddOns: readonly SteepAddOn[];
  readonly overheadOverride: OverheadOverride | null;
  readonly extras: readonly ExtraLine[];
  /** S15: typed "work not included" lines, printed after the excluded sections. */
  readonly workNotIncluded: readonly Entered<string>[];
}

/** A section as frozen: no draft slot at all (R8), and the section revision that pins its pitch. */
export type SnapshotSection = Omit<DraftSectionInput, "draft"> & { readonly revision: number };
export type SnapshotStructure = DraftStructureInput & { readonly revision: number };
export type SnapshotProduct = ProductConversion & {
  readonly revision: number;
  readonly events: readonly (PriceEvent & { readonly id: string })[];
};

export interface QuoteMeta {
  readonly projectId: string;
  readonly propertyId: string;
  readonly optionId: string;
  readonly number: number;
  readonly supersedesId: string | null;
}

export const SNAPSHOT_SCHEMA = "rooftec.quote-snapshot/1";

export interface QuoteSnapshot {
  readonly schema: typeof SNAPSHOT_SCHEMA;
  readonly meta: QuoteMeta;
  /** The full settings values, not just their version: a later constants change never alters a version. */
  readonly settings: EngineSettings;
  /** The pricing clock: price freshness is read at this time, never at the wall clock. */
  readonly pricedAtMs: bigint;
  readonly recipe: { readonly id: string; readonly version: string };
  readonly sections: readonly SnapshotSection[];
  readonly structures: readonly SnapshotStructure[];
  readonly products: Partial<Record<RecipeLineKey, SnapshotProduct>>;
  readonly choices: QuoteChoices;
}

export type QuoteSnapshotInput = Omit<QuoteSnapshot, "schema" | "recipe">;

/**
 * Written states. "Superseded" and "expired" are derived on read and never written. "Issued" is an approved
 * version Carson confirmed as sent through a manual delivery (T13); "declined" records the customer's no.
 */
export type VersionState = "draft" | "returned" | "approved" | "issued" | "accepted" | "declined" | "voided";

/** The only moves a version makes; the database trigger holds the same table (T12, T13). Sending is never acceptance. */
export const VERSION_TRANSITIONS = {
  draft: ["approved", "returned", "voided"],
  returned: [],
  approved: ["issued", "accepted", "declined", "voided"],
  issued: ["accepted", "declined", "voided"],
  accepted: [],
  declined: [],
  voided: [],
} as const;

/** A refused choice on a version. The route answers 400 and names the constant. */
export class QuoteInputError extends Error {
  readonly constant: string | null;
  constructor(message: string, constant: string | null = null) {
    super(message);
    this.name = "QuoteInputError";
    this.constant = constant;
  }
}

// ---------- freezing

const isPlainObject = (v: object): boolean => {
  const proto: unknown = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
};

/**
 * A deep copy of plain data (objects, arrays, bigints, strings, numbers, booleans, null), every level frozen.
 * A property whose value is undefined is left out, as the canonical form leaves it out.
 */
export function frozenCopy<T>(value: T): T {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return Object.freeze(value.map((v: unknown) => frozenCopy(v))) as T;
  if (!isPlainObject(value)) throw new TypeError("A quote version holds plain data only");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = frozenCopy(v);
  return Object.freeze(out) as T;
}

const blank = (text: unknown): boolean => typeof text !== "string" || text.trim() === "";

function assertEntered(what: string, value: { readonly label: unknown } | null | undefined): void {
  const label = value === null || value === undefined ? "missing" : String(value.label);
  if (label !== "entered") throw new TypeError(`${what} is typed by a person (entered), not ${label} (R8)`);
}

function assertId(what: string, id: unknown): void {
  if (blank(id)) throw new TypeError(`${what} has no id: a version pins every input it was priced from`);
}

/** Every measurement, price event and version reference must carry its id, so the pins re-derive exactly. */
function assertIds(input: QuoteSnapshotInput): void {
  const { meta } = input;
  assertId("The project", meta.projectId);
  assertId("The property", meta.propertyId);
  assertId("The option", meta.optionId);
  if (!Number.isSafeInteger(meta.number) || meta.number < 1) throw new TypeError("A version number is a whole number from 1");
  if (meta.supersedesId !== null) assertId("The superseded version", meta.supersedesId);
  for (const sec of input.sections) {
    const present = (sec.roof === null ? 0 : 1) + (sec.plan === null ? 0 : 1);
    if (sec.measurementIds.length < present) throw new TypeError(`Section ${sec.name}: an area has no measurement id`);
    for (const id of sec.measurementIds) assertId(`An area on section ${sec.name}`, id);
  }
  for (const st of input.structures) {
    for (const k of EDGE_KINDS) if (st.edges[k] !== null) assertId(`The ${k} on ${st.name}`, st.measurementIds?.[k]);
    for (const k of COUNT_KINDS) if (st.counts[k] !== null) assertId(`The ${k} count on ${st.name}`, st.measurementIds?.[k]);
  }
  for (const [line, product] of Object.entries(input.products)) {
    if (product === undefined) continue;
    for (const e of product.events) assertId(`Price event ${e.seq} on ${line}`, e.id);
  }
}

function assertChoiceLabels(c: QuoteChoices): void {
  if (c.pricing.mode === "final-entered") assertEntered("A typed final price (PRC-11)", c.pricing.total);
  for (const o of c.laborOverrides) assertEntered("A labor override (LAB-6)", o.amount);
  for (const a of c.steepAddOns) assertEntered("A steep add-on (LAB-7)", a.perSquare);
  if (c.overheadOverride !== null) assertEntered("An overhead override (PRC-8)", c.overheadOverride.percent);
  for (const e of c.extras) {
    assertEntered("An extra's description (PRC-4)", e.description);
    assertEntered("An extra's amount (PRC-4)", e.amount);
  }
  for (const w of c.workNotIncluded) assertEntered("A work-not-included line (S15)", w);
}

const positive = (v: unknown): boolean => typeof v === "bigint" && v > 0n;

function toDraftInput(s: Pick<QuoteSnapshot, "sections" | "structures" | "products" | "pricedAtMs" | "choices">, withAdjustments: boolean): DraftQuoteInput {
  return {
    sections: s.sections.map((x) => ({ ...x, draft: null })),
    structures: s.structures,
    products: s.products,
    nowMs: s.pricedAtMs,
    ...(withAdjustments
      ? {
          adjustments: {
            overrides: s.choices.laborOverrides.map((o) => ({ sectionId: o.sectionId, amount: o.amount })),
            steepAddOns: s.choices.steepAddOns.map((a) => ({ sectionId: a.sectionId, perSquare: a.perSquare })),
          },
        }
      : {}),
  };
}

/**
 * Freezes the live inputs and the choices into a version's snapshot, or refuses them. It checks R8 labels,
 * every pin's id, PRC-9, PRC-11, PRC-8, the extras (PRC-4), LAB-6 and LAB-7. The result is a deep, frozen
 * copy, so a later change to the live input changes nothing in it.
 */
export function freezeQuote(input: QuoteSnapshotInput): QuoteSnapshot {
  const { settings, choices } = input;
  for (const sec of input.sections) {
    if ("draft" in sec) throw new TypeError(`Section ${sec.name}: a draft or inferred area never enters a quote version (R8)`);
  }
  assertPriceableLabels(toDraftInput(input, false));
  assertChoiceLabels(choices);
  assertIds(input);

  if (settings.margin !== null && settings.margin >= HUNDRED_PERCENT) throw new RangeError("A margin of 100% or more is rejected (PRC-9)");
  // The constants page reads no negative margin, and the margin_pct column refuses one: so does a version.
  if (settings.margin !== null && settings.margin < 0n) throw new RangeError("A margin below 0% is rejected (PRC-6)");
  if (choices.pricing.mode === "final-entered" && !positive(choices.pricing.total.value)) {
    throw new RangeError("A typed final price must be more than zero (PRC-11)");
  }

  const o = choices.overheadOverride;
  if (o !== null) {
    if (settings.overheadOverrideMax === null) throw new QuoteInputError("PRC-8 company maximum is unset: overrides are refused", "PRC-8");
    if (settings.overhead === null) throw new QuoteInputError("PRC-5 overhead is unset: nothing to override", "PRC-5");
    if (typeof o.percent.value !== "bigint" || o.percent.value < 0n) throw new QuoteInputError("An overhead override is a percentage of 0 or more (PRC-8)", "PRC-8");
    if (o.percent.value > settings.overheadOverrideMax) throw new QuoteInputError("An overhead override above the company maximum is refused (PRC-8)", "PRC-8");
    if (blank(o.reason)) throw new QuoteInputError("An overhead override needs a reason (PRC-8)", "PRC-8");
  }

  if (choices.extras.length > 0 && choices.pricing.mode !== "direct-rate") {
    throw new QuoteInputError("Extras are added only to a direct-rate price; a cost-derived or typed price is the whole price (PRC-4)", "PRC-4");
  }
  for (const e of choices.extras) {
    if (blank(e.description.value)) throw new QuoteInputError("An extra needs a description (PRC-4)", "PRC-4");
    if (!positive(e.amount.value)) throw new QuoteInputError("An extra must be more than zero (PRC-4)", "PRC-4");
  }
  for (const w of choices.workNotIncluded) if (blank(w.value)) throw new QuoteInputError("A work-not-included line cannot be blank (S15)");

  if (choices.laborOverrides.length > 0 || choices.steepAddOns.length > 0) {
    // Which sections may take hand-entered labor is read from the unadjusted draft, by the predicates draftQuote() uses.
    const plain = draftQuote(toDraftInput(input, false), settings);
    const sections = new Map(plain.sections.map((s) => [s.id, s]));
    const as = (id: string): LaborAdjustable | undefined => {
      const s = sections.get(id);
      return s === undefined ? undefined : { scope: s.scope, layers: s.layers, area: s.area.squares, pitch: s.pitch };
    };
    const nameOf = (id: string) => sections.get(id)?.name ?? id;
    const overridden = new Set<string>();
    for (const lo of choices.laborOverrides) {
      if (blank(lo.reason)) throw new QuoteInputError(`Section ${nameOf(lo.sectionId)}: a labor override needs a reason (LAB-6)`, "LAB-6");
      if (overridden.has(lo.sectionId)) throw new QuoteInputError(`Section ${nameOf(lo.sectionId)}: one labor override per section (LAB-6)`, "LAB-6");
      const a = as(lo.sectionId);
      if (a === undefined || !laborOverrideEligible(a, settings.laborRates.schedule)) {
        throw new QuoteInputError(
          `Section ${nameOf(lo.sectionId)}: labor is entered by hand only for an asphalt section with one layer and a known area, above ${settings.laborRates.schedule.threshold}/12 up to 12/12, while LAB-4 is unset (LAB-6)`,
          "LAB-6",
        );
      }
      if (!positive(lo.amount.value)) throw new QuoteInputError(`Section ${nameOf(lo.sectionId)}: a labor override must be more than zero (LAB-6)`, "LAB-6");
      overridden.add(lo.sectionId);
    }
    const added = new Set<string>();
    for (const sa of choices.steepAddOns) {
      if (blank(sa.reason)) throw new QuoteInputError(`Section ${nameOf(sa.sectionId)}: a steep add-on needs a reason (LAB-7)`, "LAB-7");
      if (added.has(sa.sectionId)) throw new QuoteInputError(`Section ${nameOf(sa.sectionId)}: one steep add-on per section (LAB-7)`, "LAB-7");
      const a = as(sa.sectionId);
      if (a === undefined || !steepAddOnEligible(a)) {
        throw new QuoteInputError(`Section ${nameOf(sa.sectionId)}: a steep add-on needs an asphalt section in scope with one layer and a known area (LAB-7)`, "LAB-7");
      }
      if (!positive(sa.perSquare.value)) throw new QuoteInputError(`Section ${nameOf(sa.sectionId)}: a steep add-on must be more than zero (LAB-7)`, "LAB-7");
      added.add(sa.sectionId);
    }
  }

  return frozenCopy<QuoteSnapshot>({
    schema: SNAPSHOT_SCHEMA,
    meta: input.meta,
    settings,
    pricedAtMs: input.pricedAtMs,
    recipe: { id: DURATION_RECIPE.id, version: DURATION_RECIPE.version },
    sections: input.sections,
    structures: input.structures,
    products: input.products,
    choices,
  });
}

/** The ids a version pins, sorted and unique. Every event of each pinned product, so the fold re-derives exactly. */
export function pinnedIds(s: QuoteSnapshot): { readonly measurementIds: string[]; readonly priceEventIds: string[] } {
  const measurements = new Set<string>();
  for (const sec of s.sections) for (const id of sec.measurementIds) measurements.add(id);
  for (const st of s.structures) for (const id of Object.values(st.measurementIds ?? {})) if (id !== undefined) measurements.add(id);
  const events = new Set<string>();
  for (const product of Object.values(s.products)) for (const e of product?.events ?? []) events.add(e.id);
  return { measurementIds: [...measurements].sort(), priceEventIds: [...events].sort() };
}

// ---------- re-deriving a version

/** The internal figures: behind cost.read and never on a customer document (C.2). */
export interface InternalFigures {
  readonly labor: Maybe<Cents>;
  readonly materials: Maybe<Cents>;
  readonly directCost: Maybe<Cents>;
  /** The effective h: PRC-5, or the version's override with its reason (PRC-8). */
  readonly overhead: { readonly pct: Percent | null; readonly source: "PRC-5" | "override"; readonly reason: string | null };
  readonly margin: Percent | null;
  readonly costDerivedTotal: Maybe<Cents>;
  /** The margin the version's own price implies: (price − D(1 + h)) / price, signed. */
  readonly impliedMargin: Maybe<bigint>;
  /** The excise line on the total (MNY-4); unknown while no rate is configured. */
  readonly excise: Maybe<Cents>;
  /** The implied margin with the excise on the roof price taken out as well (MNY-4: profit is net of it). */
  readonly impliedMarginNetOfExcise: Maybe<bigint>;
  /** T3's floor check on the roof price, extras excluded, in every mode (A5); unknown while the price is. */
  readonly floor: Maybe<FloorCheck>;
  readonly laborOverrides: readonly LaborOverride[];
  readonly steepAddOns: readonly SteepAddOn[];
}

/** A section as the customer sees it: names, system, area and pitch, each value measured or entered. */
export interface CustomerSection {
  readonly structureName: string;
  readonly name: string;
  readonly system: RoofSystem | null;
  /** The net squares the price uses, from the measured roof, or the measured footprint and pitch. */
  readonly squares: Maybe<Squares>;
  readonly roof: CustomerValue<bigint> | null;
  readonly plan: CustomerValue<PlanArea> | null;
  readonly pitch: CustomerValue<Pitch> | null;
}

export const CUSTOMER_SCHEMA = "rooftec.quote-customer/1";

/**
 * The only unknown texts the customer view holds (C.2): an unknown price is "not set", with no reason behind it;
 * an area is "not measured" where none is recorded, and "net area not known" where one is recorded but its net is
 * unknown (a waste-inclusive report total, or a footprint without a usable pitch). The reasons stay internal.
 */
export const CUSTOMER_UNKNOWN = { price: "not set", area: "area not measured", net: "net area not known" } as const;

/**
 * Everything a customer document may draw on. No cost, rate, mode, basis, warning, internal reason, constant ID,
 * person or recording time is in it (C.2, invariant 3): each value keeps its label (R8) with a blank source and
 * time, and an unknown carries only a CUSTOMER_UNKNOWN text. The snapshot keeps the provenance.
 */
export interface CustomerFacing {
  readonly schema: typeof CUSTOMER_SCHEMA;
  /** In-scope sections, in snapshot order. */
  readonly sections: readonly CustomerSection[];
  readonly excluded: readonly { readonly name: string; readonly reason: string }[];
  readonly extras: readonly ExtraLine[];
  /** The roof price before extras: above zero, or unknown ("not set"). */
  readonly base: Maybe<Cents>;
  /** Above zero, or unknown ("not set"). */
  readonly total: Maybe<Cents>;
  readonly workNotIncluded: readonly Entered<string>[];
  /** The measured or entered values the price comes from (R8): the sections' areas and pitches, or the typed price. */
  readonly priceFrom: readonly CustomerValue<unknown>[];
}

export interface QuoteVersionResult {
  readonly pricing: VersionPricing;
  /** The draft computed from the snapshot alone, with the version's adjustments and overhead. */
  readonly draft: DraftQuote;
  /** The selected mode's roof price: exactly one, never stacked (PRC-4). */
  readonly base: Maybe<Cents>;
  readonly extrasTotal: Cents;
  /** base + extras; unknown while base is unknown or not above zero. */
  readonly total: Maybe<Cents>;
  readonly internal: InternalFigures;
  readonly customer: CustomerFacing;
  /** The draft's warnings plus the version's own; frozen with it, and none blocks finalizing (FX06). */
  readonly warnings: readonly Warning[];
  /** Owner/Admin can approve only a known total above zero; this never depends on the draft being complete. */
  readonly approvable: { readonly ok: boolean; readonly reasons: readonly string[] };
}

/** A margin in Percent units, signed: (price·H − D·(H + h) − less·H) / price, half away from zero. */
function signedMargin(price: Cents, d: Cents, h: Percent, less: Cents): bigint {
  const n = price * HUNDRED_PERCENT - d * (HUNDRED_PERCENT + h) - less * HUNDRED_PERCENT;
  const magnitude = mulDivHalfUp(n < 0n ? -n : n, 1n, price);
  return n < 0n ? -magnitude : magnitude;
}

/**
 * The margin a price implies (A5): m = (S − D(1 + h)) / S, as a signed Percent, rounded half away from zero.
 * Unknown while D or h is unknown, or when the price is not above zero. A price below D(1 + h) gives a negative m.
 */
export function backSolveMargin(price: Cents, d: Maybe<Cents>, h: Percent | null): Maybe<bigint> {
  if (price <= 0n) return unknown("the price is not more than zero");
  if (!d.known) return unknown(`direct cost unknown: ${d.reason}`);
  if (h === null) return unknown("overhead unset (PRC-5)");
  return known(signedMargin(price, d.value, h, 0n));
}

const PRC3_REASON = "customer pitch add-on amount unset (PRC-3)";
/** A roof price of zero or less is no price: the total stays unknown, as the base_cents check holds it (invariant 6). */
const ROOF_NOT_POSITIVE = "the roof price is not more than zero";

/** A value as the customer view keeps it: its label and value. Where, when and by whom it was recorded stay in the snapshot. */
function bare<L extends "measured" | "entered", T>(v: Labeled<L, T>): Labeled<L, T> {
  return { label: v.label, value: v.value, source: "", at: "" };
}

/** A price as the customer view keeps it: above zero, or "not set" with no internal reason behind it. */
const customerPrice = (m: Maybe<Cents>): Maybe<Cents> => (m.known && m.value > 0n ? m : unknown(CUSTOMER_UNKNOWN.price));

/** Re-derives a version from its snapshot alone. The same snapshot always gives a deep-equal result. */
export function quoteFromSnapshot(s: QuoteSnapshot): QuoteVersionResult {
  if (s.schema !== SNAPSHOT_SCHEMA) throw new TypeError(`Not a quote snapshot: ${String(s.schema)}`);
  if (s.recipe.id !== DURATION_RECIPE.id || s.recipe.version !== DURATION_RECIPE.version) {
    throw new Error(`The version was priced with recipe ${s.recipe.id} ${s.recipe.version}; this engine has ${DURATION_RECIPE.id} ${DURATION_RECIPE.version}`);
  }
  const { choices, settings } = s;
  const override = choices.overheadOverride;
  const effective: EngineSettings = override === null ? settings : { ...settings, overhead: override.percent.value };
  const draft = draftQuote(toDraftInput(s, true), effective);

  const p = choices.pricing;
  const base: Maybe<Cents> = p.mode === "direct-rate" ? draft.directRate[p.basis].total : p.mode === "cost-derived" ? draft.costDerived.total : known(p.total.value);
  let extrasTotal = 0n;
  for (const e of choices.extras) extrasTotal += e.amount.value;
  const total: Maybe<Cents> = !base.known ? base : base.value > 0n ? known(base.value + extrasTotal) : unknown(ROOF_NOT_POSITIVE);

  const d = draft.directCost.value;
  const h = effective.overhead;
  const rate = settings.excise === null ? null : settings.excise.rate;
  const floor: Maybe<FloorCheck> = base.known ? known(checkMarginFloor(base.value, d, settings.marginFloor)) : unknown(`the price is unknown: ${base.reason}`);
  const impliedMargin: Maybe<bigint> = base.known ? backSolveMargin(base.value, d, h) : unknown(`the price is unknown: ${base.reason}`);
  const excise: Maybe<Cents> = rate !== null && !total.known ? unknown(`the total is unknown: ${total.reason}`) : exciseLine(total.known ? total.value : 0n, rate);
  let netOfExcise: Maybe<bigint>;
  if (rate === null) netOfExcise = exciseLine(0n, null);
  else if (!impliedMargin.known) netOfExcise = impliedMargin;
  else if (!base.known || !d.known || h === null) netOfExcise = unknown("the implied margin is unknown");
  else {
    const onRoof = exciseLine(base.value, rate);
    netOfExcise = onRoof.known ? known(signedMargin(base.value, d.value, h, onRoof.value)) : onRoof;
  }

  // The overhead's source, written without a ternary on the constant's ID.
  let source: "PRC-5" | "override" = "PRC-5";
  if (override !== null) source = "override";
  const internal: InternalFigures = {
    labor: draft.labor.total,
    materials: draft.materials.total,
    directCost: d,
    overhead: { pct: h, source, reason: override === null ? null : override.reason },
    margin: settings.margin,
    costDerivedTotal: draft.costDerived.total,
    impliedMargin,
    excise,
    impliedMarginNetOfExcise: netOfExcise,
    floor,
    laborOverrides: choices.laborOverrides,
    steepAddOns: choices.steepAddOns,
  };

  const structureName = new Map(s.structures.map((st) => [st.id, st.name]));
  const customerSections: CustomerSection[] = [];
  const priceFrom: CustomerValue<unknown>[] = [];
  s.sections.forEach((sec, i) => {
    const ds = draft.sections[i];
    if (ds === undefined || ds.id !== sec.id) throw new Error("draft sections follow the snapshot order");
    if (ds.scope.kind === "excluded") return;
    const roof = sec.roof === null ? null : bare(sec.roof);
    const plan = sec.plan === null ? null : bare(sec.plan);
    const pitch = sec.pitch === null ? null : bare(sec.pitch);
    customerSections.push({
      structureName: structureName.get(sec.structureId) ?? "structure not recorded",
      name: sec.name,
      system: sec.system,
      squares: ds.area.squares.known ? ds.area.squares : unknown(roof !== null || plan !== null ? CUSTOMER_UNKNOWN.net : CUSTOMER_UNKNOWN.area),
      roof,
      plan,
      pitch,
    });
    if (p.mode !== "final-entered") for (const v of [roof, plan, pitch]) if (v !== null) priceFrom.push(v);
  });
  if (p.mode === "final-entered") priceFrom.push(bare(p.total));
  const customer: CustomerFacing = {
    schema: CUSTOMER_SCHEMA,
    sections: customerSections,
    excluded: draft.workNotIncluded.map((w) => ({ name: w.name, reason: w.reason })),
    extras: choices.extras.map((e) => ({ description: bare(e.description), amount: bare(e.amount) })),
    base: customerPrice(base),
    total: customerPrice(total),
    workNotIncluded: choices.workNotIncluded.map(bare),
    priceFrom,
  };

  const own: Warning[] = [];
  if (p.mode === "final-entered") own.push(warn("final-price-entered", "final selling price typed by hand; Owner/Admin approval still applies", { constant: "PRC-11" }));
  if (override !== null) own.push(warn("overhead-overridden", "overhead overridden on this version, with a reason", { constant: "PRC-8" }));
  if (settings.priceHoldDays === null) {
    own.push(warn("valid-until-unset", "price-hold days unset: valid-until stays unknown and the version cannot be accepted", { constant: "CLK-10" }));
  }
  if (settings.escalationRule === null) own.push(warn("escalation-pending", "material-escalation rule unset: the terms print it as pending counsel review", { constant: "CLK-11" }));
  if (settings.hiddenConditions === null) {
    own.push(warn("hidden-conditions-pending", "hidden-condition unit prices and cap unset: the terms print them as pending", { constant: "PRC-10" }));
  }
  if (settings.excise === null) own.push(warn("excise-unset", "excise rate unset: profit net of excise stays unknown", { constant: "MNY-4" }));
  own.push(warn("tax-not-added", "no customer tax line is added; tax treatment waits on the CPA (MNY-3, MNY-5)", { constant: "MNY-3" }));

  const ok = total.known && total.value > 0n;
  const reasons: string[] = [];
  if (!total.known) reasons.push(total.reason);
  else if (!ok) reasons.push("the total is not more than zero");
  if (!ok && p.mode === "direct-rate" && draft.warnings.some((w) => w.code === "addon-unset")) reasons.push(PRC3_REASON);

  return {
    pricing: p,
    draft,
    base,
    extrasTotal,
    total,
    internal,
    customer,
    warnings: collectWarnings(draft.warnings, own),
    approvable: { ok, reasons },
  };
}

// ---------- lifecycle

/** True when the move is in VERSION_TRANSITIONS; the type refuses any other move at compile time. */
export function canTransition<S extends VersionState>(from: S, to: (typeof VERSION_TRANSITIONS)[S][number]): true {
  const allowed: readonly string[] = VERSION_TRANSITIONS[from];
  if (!allowed.includes(to)) throw new RangeError(`A ${from} version cannot become ${String(to)}`);
  return true;
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export type AcceptCheck = { readonly ok: true } | { readonly ok: false; readonly code: "not_approved" | "superseded" | "validity_unknown" | "expired" };

/**
 * Whether an approved or issued version may be accepted today. `validUntil` and `today` are local days in CLK-1
 * as "YYYY-MM-DD", from SQL; they compare as text. A version past valid_until, or with none (CLK-10 unset),
 * cannot be accepted.
 */
export function acceptCheck(input: { readonly state: VersionState; readonly superseded: boolean; readonly validUntil: string | null; readonly today: string }): AcceptCheck {
  if (!ISO_DAY.test(input.today) || (input.validUntil !== null && !ISO_DAY.test(input.validUntil))) throw new RangeError("Days are YYYY-MM-DD");
  if (input.state !== "approved" && input.state !== "issued") return { ok: false, code: "not_approved" };
  if (input.superseded) return { ok: false, code: "superseded" };
  if (input.validUntil === null) return { ok: false, code: "validity_unknown" };
  if (input.today > input.validUntil) return { ok: false, code: "expired" };
  return { ok: true };
}

export type DeclineCheck = { readonly ok: true } | { readonly ok: false; readonly code: "not_approved" | "reason_required" };

/** Whether a customer's decline may be recorded: only on an approved or issued version, and only with a reason (T13). */
export function declineCheck(input: { readonly state: VersionState; readonly reason: string }): DeclineCheck {
  if (input.state !== "approved" && input.state !== "issued") return { ok: false, code: "not_approved" };
  if (input.reason.trim() === "") return { ok: false, code: "reason_required" };
  return { ok: true };
}
