import type { CountKind, EdgeKind, FootprintEdge, MeasurementKind, MeasurementMethod, RecipeLineKey, RoofSystem, StructureKind, WarningCode } from "@rooftec/domain";

/**
 * The JSON the T11 routes send, as the screens read it, and the text helpers that show it. Every quantity and
 * amount arrives as text and stays text: it is grouped and labelled here, never turned into a number, so nothing
 * is rounded on the way to the screen. An unknown arrives as {known: false, reason} and shows as "unknown" with
 * that reason, never as 0 or $0.00 (invariant 6).
 */

export type MaybeView<T> = { known: true; value: T } | { known: false; reason: string };

export interface WarningView {
  code: WarningCode;
  constant: string | null;
  sectionId?: string;
  structureId?: string;
  line?: RecipeLineKey;
  message: string;
}

export interface MeasurementView {
  id: string;
  kind: MeasurementKind;
  /** Whole sq ft, whole inches or a whole count as text; the footprint keeps its 2 decimals. */
  value: string | null;
  display: string;
  method: MeasurementMethod;
  label: "measured" | "entered";
  source: string;
  includesWaste: boolean;
  footprintEdge: FootprintEdge | null;
  supersedesId: string | null;
  reason: string | null;
  measuredAt: string;
  recordedByName: string | null;
}

export interface ChainView {
  current: MaybeView<MeasurementView>;
  headId: string | null;
  versions: number;
}

export type PitchView =
  | { kind: "exact"; rise: string }
  | { kind: "range"; low: string; high: string; highInclusive: boolean }
  | { kind: "unknown" };

export type ScopeView = { kind: "in-scope" } | { kind: "excluded"; reason: string } | { kind: "unsupported"; system: RoofSystem | null };

export interface TwoModeView {
  fromFootprint: MaybeView<string>;
  difference: MaybeView<string>;
  differencePercent: MaybeView<string>;
  agrees: MaybeView<boolean>;
}

/** What both routes say about a section's area, pitch and checks. No money. */
export interface SectionResult {
  scope: ScopeView;
  pitch: PitchView;
  area: { squares: MaybeView<string>; method: "sloped_area_on_roof" | "typed_report_total" | "footprint" | null; exactSqFt: string | null };
  slopeFactor: MaybeView<string>;
  twoMode: TwoModeView | null;
  draftBeside: { draft: string | null; measured: MaybeView<string>; difference: MaybeView<string> };
}

export interface MeasuredSection extends SectionResult {
  id: string;
  structureId: string;
  name: string;
  revision: number;
  pitchLabel: "measured" | "entered" | null;
  pitchSource: string | null;
  stories: number | null;
  layers: number | null;
  system: RoofSystem | null;
  excluded: boolean;
  exclusionReason: string | null;
  roofArea: ChainView;
  planArea: ChainView;
}

export interface MeasuredStructure {
  id: string;
  name: string;
  kind: StructureKind;
  revision: number;
  edges: Record<EdgeKind, ChainView>;
  counts: Record<CountKind, ChainView>;
  sections: MeasuredSection[];
}

export interface MeasurementsData {
  project: { id: string; propertyId: string; workType: string; status: string };
  property: { id: string; addressLine: string | null; unit: string | null; city: string | null };
  constantsVersion: string;
  structures: MeasuredStructure[];
  warnings: WarningView[];
}

/** A price state; the price itself only with cost.read. */
export type PriceView =
  | { state: "missing" }
  | { state: "unavailable"; reason?: string }
  | { state: "current" | "stale" | "freshness-unknown"; ageHours: string; observedAt: string; unitPrice?: string; reasons?: string[] };

export interface QuoteSection extends SectionResult {
  id: string;
  structureId: string;
  name: string;
  system: RoofSystem | null;
  stories: number | null;
  layers: number | null;
  pitchLabel: "measured" | "entered" | null;
  customer: { cash: { base: MaybeView<string>; total: MaybeView<string> }; insurance: { base: MaybeView<string>; total: MaybeView<string> } } | null;
  /** Present only with cost.read; null for an excluded section. */
  labor?: MaybeView<string> | null;
}

export interface TakeoffLineView {
  key: RecipeLineKey;
  label: string;
  basis: "area" | "linear" | "count";
  drivers: string[];
  input: { total: MaybeView<string>; missing: string[] };
  product: { productId: string; sku: string | null; name: string; packageUnit: string; coverage: string | null; coverageSource: string | null } | null;
  quantity: MaybeView<{ net: string; withWaste: string; exactUnits: string; units: string; warnings: string[] }>;
  price: PriceView | null;
  extended?: MaybeView<string>;
}

export type FloorView = MaybeView<"floor not checked" | "at or above floor" | "below floor">;

export interface DraftQuoteData {
  constantsVersion: string;
  recipe: { id: string; version: string; validated: boolean };
  showsCosts: boolean;
  sections: QuoteSection[];
  laborSquares: { knownPart: string; total: MaybeView<string> };
  labor?: { knownTotal: string; total: MaybeView<string>; complete: boolean };
  directRate: {
    billableSquares: { knownPart: string; total: MaybeView<string> };
    cash: { baseKnownPart: string; total: MaybeView<string>; complete: boolean };
    insurance: { baseKnownPart: string; total: MaybeView<string>; complete: boolean };
    scope: string;
  };
  takeoff: { complete: boolean; lines: TakeoffLineView[] };
  materials?: { knownTotal: string; total: MaybeView<string>; complete: boolean };
  directCost?: { value: MaybeView<string>; scope: string };
  costDerived: { total: MaybeView<string>; note: string; overhead?: MaybeView<string>; margin?: MaybeView<string> };
  floor?: { cash: FloorView; insurance: FloorView; costDerived: FloorView };
  workNotIncluded: { sectionId: string; name: string; reason: string }[];
  complete: boolean;
  warnings: WarningView[];
}

/**
 * Why the draft quote is incomplete, from the first total that is actually unknown: labor (its squares without
 * cost.read), the cash and insurance totals, the takeoff, materials, then the cost-derived total. Never an advisory
 * warning, which changes no total (review F11). Each reason is one the server already sent this reader.
 */
export function firstCause(q: DraftQuoteData): string | null {
  if (q.complete) return null;
  if (q.labor) {
    if (!q.labor.total.known) return `labor: ${q.labor.total.reason}`;
  } else if (!q.laborSquares.total.known) {
    return `labor: ${q.laborSquares.total.reason}`;
  }
  if (!q.directRate.cash.total.known) return `cash price: ${q.directRate.cash.total.reason}`;
  if (!q.directRate.insurance.total.known) return `insurance price: ${q.directRate.insurance.total.reason}`;
  if (!q.takeoff.complete) {
    for (const l of q.takeoff.lines) if (!l.quantity.known) return `takeoff, ${l.label}: ${l.quantity.reason}`;
  }
  if (q.materials && !q.materials.total.known) return `materials: ${q.materials.total.reason}`;
  if (!q.costDerived.total.known) return `cost-derived price: ${q.costDerived.total.reason}`;
  return null;
}

// ---------- text helpers: strings in, strings out ----------

/** "10582.00" → "10,582.00". A leading minus becomes a true minus sign. */
export function grouped(text: string): string {
  const negative = text.startsWith("-");
  const body = negative ? text.slice(1) : text;
  const [whole = "", fraction] = body.split(".");
  const withCommas = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${negative ? "−" : ""}${withCommas}${fraction === undefined ? "" : `.${fraction}`}`;
}

/** Dollars as text ("9250.00") → "$9,250.00". */
export const money = (dollars: string): string => (dollars.startsWith("-") ? `−$${grouped(dollars.slice(1))}` : `$${grouped(dollars)}`);

/** A known part of a total: "$2,500.00 known", or "none known yet" when nothing is known (never $0.00). */
export const knownMoney = (dollars: string): string => (/^-?0+(\.0+)?$/.test(dollars) ? "none known yet" : `${money(dollars)} known`);
export const knownSquares = (squares: string): string => (/^0+(\.0+)?$/.test(squares) ? "none known yet" : `${grouped(squares)} known`);

/** A difference with its sign: "+0.08", "−9.33", "0.00". */
export function signed(text: string): string {
  if (text.startsWith("-")) return grouped(text);
  return /^0+(\.0+)?$/.test(text) ? text : `+${grouped(text)}`;
}

export const sqFt = (text: string): string => `${grouped(text)} sq ft`;

/** A pitch as stored: "6.00/12", or a range "6.50–7.50/12, top excluded". */
export function pitchText(p: PitchView): string {
  if (p.kind === "exact") return `${p.rise}/12`;
  if (p.kind === "range") return `${p.low}–${p.high}/12, top ${p.highInclusive ? "included" : "excluded"}`;
  return "pitch unknown";
}

export function pitchLabelText(label: "measured" | "entered" | null, source: string | null): string {
  if (label === "measured") return `${source && source !== "entered" ? source : "gauge"} (measured)`;
  if (label === "entered") return source && source !== "entered" ? `${source} (entered)` : "entered";
  return "";
}

export const SYSTEM_LABELS: Record<RoofSystem, string> = {
  asphalt_shingle: "Asphalt shingle",
  low_slope: "Low slope",
  metal: "Metal",
  other: "Other",
};

export const STRUCTURE_LABELS: Record<StructureKind, string> = { house: "House", detached_garage: "Detached garage", other: "Other" };

export const EDGE_LABELS: Record<EdgeKind, string> = { eave: "Eave", rake: "Rake", hip: "Hip", ridge: "Ridge", valley: "Valley" };
export const COUNT_LABELS: Record<CountKind, string> = { roof_vent: "Roof vents", pipe_boot: "Pipe boots" };

const DRIVER_LABELS: Record<string, string> = { roof_area: "roof area", eave: "eave", rake: "rake", hip: "hip", ridge: "ridge", valley: "valley", roof_vent: "roof vents", pipe_boot: "pipe boots" };
export const driverText = (drivers: readonly string[]): string => drivers.map((d) => DRIVER_LABELS[d] ?? d).join(" + ");

/** Whole inches as text → "212 ft 6 in", with integer arithmetic only. */
export function feetInches(inches: string): string {
  const i = BigInt(inches);
  return `${(i / 12n).toString()} ft ${(i % 12n).toString()} in`;
}

/** An age in whole hours as text → "5 h" or "3 d 4 h". */
export function ageText(hours: string): string {
  const h = BigInt(hours);
  return h < 24n ? `${h.toString()} h` : `${(h / 24n).toString()} d ${(h % 24n).toString()} h`;
}

const dateTime = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" });
/** A stored time, in the company's zone (Sioux Falls). */
export const when = (iso: string): string => dateTime.format(new Date(iso));

/** Appends each constant ID the reason does not already name: "customer pitch add-on unknown (PRC-3)". */
export function cite(reason: string, ids: readonly (string | null | undefined)[]): string {
  const missing = [...new Set(ids.filter((id): id is string => !!id && !reason.includes(id)))];
  return missing.length ? `${reason} (${missing.join(", ")})` : reason;
}

/** The constant IDs of the warnings on one section with one of the given codes. */
export function sectionIds(warnings: readonly WarningView[], sectionId: string, codes: readonly WarningCode[]): string[] {
  return warnings.filter((w) => w.sectionId === sectionId && codes.includes(w.code)).map((w) => w.constant ?? "").filter(Boolean);
}
