import { formatScaled, mulDivHalfUp, parseScaled } from "./fixed";
import { labor } from "./labor";
import type { CustomerValue, Draft, Entered, Inferred } from "./labels";
import {
  COUNT_KINDS,
  type CountKind,
  type DraftBeside,
  EDGE_KINDS,
  type EdgeKind,
  type PlanArea,
  type RoofSystem,
  type StructureKind,
  type TwoModeResult,
  draftBesideMeasured,
  twoModeCheck,
} from "./measurement";
import { type Pitch, type PitchSchedule, pitchBand, thresholdSide } from "./pitch";
import { type PriceEvent, type PriceStatus, extendedCost, foldPriceEvents, priceStatus } from "./pricebook";
import { type FloorCheck, checkMarginFloor, price } from "./pricing";
import {
  DURATION_RECIPE,
  type ProductConversion,
  type Reading,
  type RecipeLineKey,
  type SectionScope,
  type TakeoffLine,
  type TakeoffSection,
  type TakeoffStructure,
  areaWarning,
  systemWarning,
  takeoff,
} from "./recipe";
import type { EngineSettings } from "./settings";
import { areaFromFootprint, slopeFactorText } from "./slope";
import { type Cents, type Count, type Inches, type Percent, type Squares, billableSquares } from "./units";
import { type Maybe, known, unknown } from "./unknown";
import { type Warning, collectWarnings, warn } from "./warnings";

// The draft quote (D6): computed on every read from the current measurements and prices, never stored.
// It never throws on missing data (Dec. 6): every gap is an unknown with its reason and a warning, and
// warnings carry no acknowledgment. Only measured or entered values reach a price (invariant 3, R8): the
// input types accept nothing else, and a draft value only sits beside the measured one.

export interface DraftSectionInput {
  readonly id: string;
  readonly structureId: string;
  readonly name: string;
  readonly excluded: { readonly reason: string } | null;
  readonly system: RoofSystem | null;
  /** Recorded only; no stories rate is set (LAB-5). */
  readonly stories: number | null;
  readonly layers: number | null;
  readonly pitch: CustomerValue<Pitch> | null;
  /** Roof surface in whole sq ft: sloped on the roof (measured) or a typed report total (entered). */
  readonly roof: CustomerValue<bigint> | null;
  readonly plan: CustomerValue<PlanArea> | null;
  readonly draft: Draft<Squares> | Inferred<Squares> | null;
  readonly measurementIds: readonly string[];
  /**
   * True when the typed roof total already includes waste (P10). Its net area is then unknown, so it
   * prices no labor and no billable square (A2); the materials take it as it is and warn on double waste.
   */
  readonly roofIncludesWaste?: boolean;
  /** True when the current roof area is linked from a confirmed Roof Layer Studio line (a whole-roof total). Warns beside other areas. */
  readonly roofWholeRoofStudio?: boolean;
  /** The ± recorded with the current area rows, in sq ft as numeric text. Warns above 0; prices nothing (Dec. 6). */
  readonly uncertainty?: Readonly<Partial<Record<"roof_area" | "plan_area", string>>>;
}

export interface DraftStructureInput {
  readonly id: string;
  readonly name: string;
  readonly kind: StructureKind;
  readonly edges: Readonly<Record<EdgeKind, CustomerValue<Inches> | null>>;
  readonly counts: Readonly<Record<CountKind, CustomerValue<Count> | null>>;
  /** The measurement row behind each edge and count, for provenance. */
  readonly measurementIds?: Readonly<Partial<Record<EdgeKind | CountKind, string>>>;
  /** Edges whose typed totals already include waste (P10). */
  readonly includesWaste?: readonly EdgeKind[];
  /** The ± recorded with the current edge (inches) and count rows, as numeric text. Warns above 0 (Dec. 6). */
  readonly uncertainty?: Readonly<Partial<Record<EdgeKind | CountKind, string>>>;
}

export interface DraftQuoteInput {
  readonly sections: readonly DraftSectionInput[];
  readonly structures: readonly DraftStructureInput[];
  readonly products: Partial<Record<RecipeLineKey, ProductConversion & { readonly events: readonly PriceEvent[] }>>;
  /** The server clock, injected so this stays pure. */
  readonly nowMs: bigint;
  /**
   * Hand-entered labor on a quote version (T12); absent on the live draft, which is then exactly T11's. Both
   * change labor, D, the cost-derived price and the floor, and never a direct-rate customer price.
   */
  readonly adjustments?: DraftAdjustments;
}

export interface DraftAdjustments {
  /** LAB-6: replaces the unknown labor line of a section that laborOverrideEligible() accepts. */
  readonly overrides: readonly { readonly sectionId: string; readonly amount: Entered<Cents> }[];
  /** LAB-7: per square × the section's net squares, added to its labor line (an unknown line stays unknown). */
  readonly steepAddOns: readonly { readonly sectionId: string; readonly perSquare: Entered<Cents> }[];
}

export type AreaMethod = "sloped_area_on_roof" | "typed_report_total" | "footprint";

export interface SectionPrice {
  /** Base × billable squares for this section, before customer pitch add-ons, extras and tax. */
  readonly base: Maybe<Cents>;
  readonly total: Maybe<Cents>;
}

export interface DraftSection {
  readonly id: string;
  readonly structureId: string;
  readonly name: string;
  readonly scope: SectionScope;
  readonly system: RoofSystem | null;
  readonly stories: number | null;
  readonly layers: number | null;
  readonly pitch: Pitch;
  readonly pitchLabel: "measured" | "entered" | null;
  readonly area: { readonly squares: Maybe<Squares>; readonly method: AreaMethod | null; readonly exactSqFt: string | null };
  readonly slopeFactor: Maybe<string>;
  /** Run only when both modes exist. */
  readonly twoMode: TwoModeResult | null;
  readonly draftBeside: DraftBeside;
  /** Null for an excluded section. */
  readonly labor: Maybe<Cents> | null;
  readonly customer: { readonly cash: SectionPrice; readonly insurance: SectionPrice } | null;
  readonly measurementIds: readonly string[];
}

/** A sum of squares: the part that is known, and the total, known only when nothing is left out. */
export interface SquaresTotal {
  readonly knownPart: Squares;
  readonly total: Maybe<Squares>;
}

export interface DirectRateResult {
  /** Sum over the sections that could be priced. */
  readonly baseKnownPart: Cents;
  readonly total: Maybe<Cents>;
  readonly complete: boolean;
}

export interface PricedTakeoffLine extends TakeoffLine {
  readonly price: PriceStatus | null;
  readonly extended: Maybe<Cents>;
}

export interface DraftQuote {
  readonly constantsVersion: string;
  readonly recipe: { readonly id: string; readonly version: string; readonly validated: false };
  readonly sections: readonly DraftSection[];
  /**
   * `knownTotal` sums the known lines; `total` is that sum only when `complete`, else unknown with the
   * sections it lacks. An empty job is never complete (nothing in scope is not $0).
   */
  readonly labor: { readonly knownTotal: Cents; readonly total: Maybe<Cents>; readonly complete: boolean; readonly squares: SquaresTotal };
  /** Direct-rate, the first alternative (PRC-4). */
  readonly directRate: { readonly billableSquares: SquaresTotal; readonly cash: DirectRateResult; readonly insurance: DirectRateResult };
  readonly takeoff: { readonly lines: readonly PricedTakeoffLine[]; readonly complete: boolean };
  /** As for labor: `total` is known only when every takeoff line has a known extended cost. */
  readonly materials: { readonly knownTotal: Cents; readonly total: Maybe<Cents>; readonly complete: boolean };
  /** D: known only when labor and materials are both complete. */
  readonly directCost: { readonly value: Maybe<Cents>; readonly scope: "labor and materials only" };
  /** Cost-derived, the second alternative: never added to direct-rate (PRC-4). */
  readonly costDerived: { readonly total: Maybe<Cents>; readonly overhead: Percent | null; readonly margin: Percent | null };
  /** The margin-floor check for each total; unknown, with the reason, where that total is unknown. */
  readonly floor: { readonly cash: Maybe<FloorCheck>; readonly insurance: Maybe<FloorCheck>; readonly costDerived: Maybe<FloorCheck> };
  readonly workNotIncluded: readonly { readonly sectionId: string; readonly name: string; readonly reason: string }[];
  readonly complete: boolean;
  readonly warnings: readonly Warning[];
}

const UNCERTAIN_WHAT: Record<"roof_area" | "plan_area" | EdgeKind | CountKind, readonly [string, string]> = {
  roof_area: ["roof area", " sq ft"],
  plan_area: ["footprint", " sq ft"],
  eave: ["eave", " in"],
  rake: ["rake", " in"],
  hip: ["hip", " in"],
  ridge: ["ridge", " in"],
  valley: ["valley", " in"],
  roof_vent: ["roof vents", ""],
  pipe_boot: ["pipe boots", ""],
};

/** The warnings for values recorded with a ± above 0 (Dec. 6). The value itself is still used as recorded. */
function uncertaintyWarnings(
  recorded: Readonly<Partial<Record<keyof typeof UNCERTAIN_WHAT, string>>> | undefined,
  place: { readonly subject: string; readonly sectionId?: string; readonly structureId?: string },
): Warning[] {
  if (recorded === undefined) return [];
  return (Object.keys(UNCERTAIN_WHAT) as (keyof typeof UNCERTAIN_WHAT)[]).flatMap((kind) => {
    const text = recorded[kind];
    if (text === undefined) return [];
    const plusMinus = parseScaled(text, 2);
    if (plusMinus <= 0n) return [];
    const [what, unit] = UNCERTAIN_WHAT[kind];
    return [warn("measurement-uncertain", `${what} recorded with an uncertainty of ±${formatScaled(plusMinus, 2)}${unit}; used as recorded`, place)];
  });
}

function pitchWarning(sec: DraftSectionInput, pitch: Pitch, threshold: string, about: string, reason: string): Warning {
  const text = `${about} unknown; ${reason}`;
  const place = { subject: sec.name, sectionId: sec.id };
  if (pitch.kind === "unknown") return warn("pitch-unknown", text, place);
  if (thresholdSide(pitch, threshold).side === "unknown") return warn("pitch-range-crosses-threshold", text, { ...place, constant: "QTY-5" });
  return warn("labor-band-unknown", text, { ...place, constant: reason.includes("LAB-5") ? "LAB-5" : "LAB-4" });
}

/** Why the totals are unknown when every section is excluded or none exists: an empty sum is not $0. */
export const NO_ROOF_SECTION_IN_SCOPE = "no roof section in scope";

/** Why a section's net area is unknown when its typed report total already includes waste. */
export const NET_AREA_UNKNOWN_WITH_WASTE =
  "the typed report total includes waste, so the net area is unknown; labor and billable squares stay net (A2, P10)";

/**
 * The runtime check behind the input types, as customerLine() has: a draft, inferred or illustrative
 * value cast past them is a programming error, never a price (R8, invariant 3). Missing data never throws.
 * A hand-entered labor adjustment (T12) must be labeled entered.
 */
export function assertPriceableLabels(input: DraftQuoteInput): void {
  const check = (what: string, value: { readonly label: unknown } | null | undefined): void => {
    if (value === null || value === undefined || value.label === "measured" || value.label === "entered") return;
    throw new TypeError(`A ${String(value.label)} ${what} cannot set a quantity or price (R8)`);
  };
  for (const sec of input.sections) {
    check(`pitch on ${sec.name}`, sec.pitch);
    check(`roof area on ${sec.name}`, sec.roof);
    check(`footprint on ${sec.name}`, sec.plan);
  }
  for (const st of input.structures) {
    for (const k of EDGE_KINDS) check(`${k} on ${st.name}`, st.edges[k]);
    for (const k of COUNT_KINDS) check(`${k} on ${st.name}`, st.counts[k]);
  }
  const typed = (what: string, value: { readonly label: unknown }): void => {
    if (value.label !== "entered") throw new TypeError(`A ${String(value.label)} ${what} cannot set a price; it is typed by a person (R8)`);
  };
  for (const o of input.adjustments?.overrides ?? []) typed(`labor override (LAB-6) on section ${o.sectionId}`, o.amount);
  for (const a of input.adjustments?.steepAddOns ?? []) typed(`steep add-on (LAB-7) on section ${a.sectionId}`, a.perSquare);
}

/** LAB-6 covers pitches from the threshold up to 12/12 (constants.md, LAB-6). */
const LAB6_TOP_RISE = 1200n;

/** What decides whether a section's labor may be entered by hand: DraftSection's scope, layers, net area and pitch. */
export interface LaborAdjustable {
  readonly scope: SectionScope;
  readonly layers: number | null;
  /** The net area (DraftSection.area.squares). */
  readonly area: Maybe<Squares>;
  readonly pitch: Pitch;
}

/** In labor's list: an asphalt section in scope, one layer, with a known net area (LAB-1; LAB-7 applies to these). */
export function steepAddOnEligible(sec: LaborAdjustable): boolean {
  return sec.scope.kind === "in-scope" && sec.layers === 1 && sec.area.known;
}

/**
 * LAB-6: a section in labor's list whose band is unknown only because LAB-4 is unset, wholly at or above the
 * threshold and no steeper than 12/12. Its labor shows unknown with a warning unless entered by hand.
 */
export function laborOverrideEligible(sec: LaborAdjustable, schedule: PitchSchedule): boolean {
  if (!steepAddOnEligible(sec) || schedule.firstBandUpper !== null) return false;
  if (thresholdSide(sec.pitch, schedule.threshold).side !== "at-or-above") return false;
  if (pitchBand(sec.pitch, schedule).band !== "unknown") return false;
  const top = sec.pitch.kind === "exact" ? sec.pitch.rise : sec.pitch.kind === "range" ? sec.pitch.high : null;
  return top !== null && parseScaled(top, 2) <= LAB6_TOP_RISE;
}

/** A hand-entered amount must be more than zero: a labor line of $0 is not entered, it is unknown. */
function assertPositive(what: string, value: Entered<Cents>): void {
  if (typeof value.value !== "bigint" || value.value <= 0n) throw new RangeError(`${what} must be more than zero`);
}

/** The two-mode result when the sloped side is a waste-inclusive total: not comparable with a net footprint. */
const NOT_COMPARED_WITH_WASTE = unknown("the typed report total includes waste, so it is not compared with the footprint (P10)");
const WASTE_NOT_COMPARED: TwoModeResult = {
  fromFootprint: NOT_COMPARED_WITH_WASTE,
  difference: NOT_COMPARED_WITH_WASTE,
  differencePercent: NOT_COMPARED_WITH_WASTE,
  agrees: NOT_COMPARED_WITH_WASTE,
};

function directRate(
  sections: readonly { readonly id: string; readonly squares: Squares; readonly pitch: Pitch }[],
  basePerSquare: Cents,
  s: EngineSettings,
): { readonly base: Cents; readonly total: Maybe<Cents> } {
  const result = price({
    mode: "direct-rate",
    basePerSquare,
    pitchAddOnPerSquare: s.pitchAddOnPerSquare,
    addOnThreshold: s.addOnThreshold,
    sections: sections.map((sec) => ({ id: sec.id, billableSquares: billableSquares(sec.squares, s.billableBasis), pitch: sec.pitch })),
  });
  if (result.baseSubtotal === null) throw new Error("direct-rate always returns a base subtotal");
  return { base: result.baseSubtotal, total: result.total };
}

/** A section's scope: excluded, asphalt shingle (in scope), or another system (unsupported). One rule for the draft and the changed-price list. */
export function sectionScope(sec: Pick<DraftSectionInput, "excluded" | "system">): SectionScope {
  return sec.excluded !== null
    ? { kind: "excluded", reason: sec.excluded.reason }
    : sec.system === "asphalt_shingle"
      ? { kind: "in-scope" }
      : { kind: "unsupported", system: sec.system };
}

/** Composes the draft quote. Every known number traces to measurement rows, constants and the recipe version. */
export function draftQuote(input: DraftQuoteInput, s: EngineSettings): DraftQuote {
  assertPriceableLabels(input);
  const warnings: Warning[] = [];
  const schedule = s.laborRates.schedule;

  // ---- Per section: scope, area (D3), two-mode, draft beside measured, slope factor
  interface Working {
    readonly input: DraftSectionInput;
    readonly pitch: Pitch;
    readonly scope: SectionScope;
    /** The net area: what labor, billable squares and the customer price use (A2). */
    readonly area: Maybe<Squares>;
    /** True when the roof value is a typed total that already includes waste (P10). */
    readonly roofWithWaste: boolean;
    readonly method: AreaMethod | null;
    readonly exactSqFt: string | null;
    readonly twoMode: TwoModeResult | null;
    /** Why labor cannot be computed for this in-scope section; null when it can. */
    readonly laborBlock: string | null;
  }
  const working: Working[] = [];
  for (const sec of input.sections) {
    const pitch: Pitch = sec.pitch?.value ?? { kind: "unknown" };
    const scope = sectionScope(sec);

    let area: Maybe<Squares>;
    let method: AreaMethod | null = null;
    let exactSqFt: string | null = null;
    const roofWithWaste = sec.roof !== null && sec.roofIncludesWaste === true;
    if (sec.roof !== null) {
      // The sloped area prices; a footprint beside it is the two-mode check (D3). A total that already
      // includes waste has no net area, so it prices nothing: labor and billable squares stay net (A2).
      area = roofWithWaste ? unknown(NET_AREA_UNKNOWN_WITH_WASTE) : known(sec.roof.value);
      method = sec.roof.label === "entered" ? "typed_report_total" : "sloped_area_on_roof";
    } else if (sec.plan !== null) {
      const fromPlan = areaFromFootprint(sec.plan.value, pitch);
      method = "footprint";
      area = fromPlan.known ? known(fromPlan.value.squares) : unknown(fromPlan.reason);
      exactSqFt = fromPlan.known ? fromPlan.value.exactSqFt : null;
    } else {
      area = unknown("area not measured");
    }
    const twoMode =
      sec.roof === null || sec.plan === null
        ? null
        : roofWithWaste
          ? WASTE_NOT_COMPARED
          : twoModeCheck(sec.roof.value, sec.plan.value, pitch, s.twoModeTolerance);

    let laborBlock: string | null = null;
    // A section's name is typed text: it goes in front of the message as the subject (warnings.ts).
    const place = { subject: sec.name, sectionId: sec.id };
    if (scope.kind !== "excluded") {
      if (scope.kind === "unsupported") {
        warnings.push(systemWarning(sec));
        laborBlock = sec.system === null ? "roof system not recorded" : "unsupported roof system (Dec. 2)";
      } else {
        if (!area.known) warnings.push(areaWarning(sec, area.reason));
        // Uncertain values warn and still count as recorded (Dec. 6): a ± on an area, or a pitch range.
        warnings.push(...uncertaintyWarnings(sec.uncertainty, place));
        if (pitch.kind === "range") warnings.push(warn("measurement-uncertain", `pitch recorded as a range, ${pitch.low} to ${pitch.high}/12`, place));
        if (method === "footprint" && sec.plan?.value.edge === "walls") {
          warnings.push(warn("footprint-walls", "footprint traced at the walls leaves the eave overhang out", place));
        }
        if (sec.layers === null) {
          warnings.push(warn("layers-missing", "layers not recorded; labor unknown", place));
          laborBlock = "layers not recorded";
        } else if (sec.layers !== 1) {
          warnings.push(
            warn("layers-not-one", `${sec.layers} layers; LAB-1 prices a one-layer tear-off and other layer rates are unset (LAB-5)`, {
              ...place,
              constant: "LAB-5",
            }),
          );
          laborBlock = "LAB-1 prices a one-layer tear-off; other layer rates are unset (LAB-5)";
        } else if (!area.known) {
          laborBlock = area.reason;
        }
      }
      if (twoMode !== null) {
        if (!twoMode.agrees.known) {
          const constant = !roofWithWaste && s.twoModeTolerance === null && pitch.kind === "exact" ? "QTY-6" : null;
          warnings.push(warn("two-mode-not-run", `two-mode check not run; ${twoMode.agrees.reason}`, { ...place, constant }));
        } else if (!twoMode.agrees.value) {
          const diff = twoMode.difference.known ? twoMode.difference.value : "unknown";
          warnings.push(
            warn("two-mode-disagrees", `sloped and footprint areas differ by ${diff} sq ft, outside the tolerance (QTY-6)`, { ...place, constant: "QTY-6" }),
          );
        }
      }
    }
    working.push({ input: sec, pitch, scope, area, roofWithWaste, method, exactSqFt, twoMode, laborBlock });
  }
  // A whole-roof studio total beside another section's area may count the same roof twice (Carson, 2026-12-10: warn it).
  // State-based, so the order the areas were saved in does not matter; it blocks nothing.
  for (const w of working) {
    const sec = w.input;
    if (sec.excluded !== null || sec.roof === null || sec.roofWholeRoofStudio !== true) continue;
    const other = working.some((o) => o.input.id !== sec.id && o.input.excluded === null && (o.input.roof !== null || o.input.plan !== null));
    if (other) {
      warnings.push(
        warn("whole-roof-may-double-count", "a whole-roof studio total sits beside another section's area; may double count the roof area", {
          subject: sec.name,
          sectionId: sec.id,
        }),
      );
    }
  }
  // Edges and counts belong to a Structure; their ± warns where the takeoff uses them (an in-scope section).
  const carrying = new Set(working.filter((w) => w.scope.kind === "in-scope").map((w) => w.input.structureId));
  for (const st of input.structures) {
    if (carrying.has(st.id)) warnings.push(...uncertaintyWarnings(st.uncertainty, { subject: st.name, structureId: st.id }));
  }

  const inScope = working.filter((w) => w.scope.kind !== "excluded");
  // Nothing to price is not a price of $0 (invariant 6): every total stays unknown with this reason.
  const nothingInScope = inScope.length === 0 ? NO_ROOF_SECTION_IN_SCOPE : null;
  /** Why the customer price cannot be computed for an in-scope section; null when it can. */
  const priceBlock = (w: Working): string | null =>
    w.scope.kind === "unsupported"
      ? (w.laborBlock ?? "unsupported roof system (Dec. 2)")
      : w.area.known
        ? null
        : w.area.reason;

  // ---- Labor: asphalt, one layer, known area (LAB-1; LAB-5 unset). Everything else in scope is an unknown line.
  const eligible = inScope.flatMap((w) =>
    w.scope.kind === "in-scope" && w.laborBlock === null && w.area.known ? [{ w, squares: w.area.value }] : [],
  );
  const laborResult = labor(
    eligible.map(({ w, squares }) => ({ id: w.input.id, netSquares: squares, pitch: w.pitch })),
    s.laborRates,
  );
  const laborById = new Map(laborResult.lines.map((l) => [l.id, l]));

  // ---- LAB-6 and LAB-7 on a quote version (T12). None on the live draft, so labor() stands as it is.
  const laborAmount = new Map<string, Maybe<Cents>>(laborResult.lines.map((l) => [l.id, l.amount]));
  const overridden = new Set<string>();
  const addedOn = new Set<string>();
  const adjustable = (id: string) => {
    const found = eligible.find((e) => e.w.input.id === id);
    return found === undefined ? undefined : { ...found, as: { scope: found.w.scope, layers: found.w.input.layers, area: found.w.area, pitch: found.w.pitch } };
  };
  for (const o of input.adjustments?.overrides ?? []) {
    const e = adjustable(o.sectionId);
    if (e === undefined || !laborOverrideEligible(e.as, schedule)) {
      throw new RangeError(`Section ${o.sectionId}: labor is entered by hand only above ${schedule.threshold}/12 up to 12/12 while LAB-4 is unset (LAB-6)`);
    }
    if (overridden.has(o.sectionId)) throw new RangeError(`Section ${o.sectionId}: one labor override per section (LAB-6)`);
    assertPositive("A labor override (LAB-6)", o.amount);
    overridden.add(o.sectionId);
    laborAmount.set(o.sectionId, known(o.amount.value));
  }
  for (const a of input.adjustments?.steepAddOns ?? []) {
    const e = adjustable(a.sectionId);
    if (e === undefined || !steepAddOnEligible(e.as)) {
      throw new RangeError(`Section ${a.sectionId}: a steep add-on needs an asphalt section in scope with one layer and a known area (LAB-7)`);
    }
    if (addedOn.has(a.sectionId)) throw new RangeError(`Section ${a.sectionId}: one steep add-on per section (LAB-7)`);
    assertPositive("A steep add-on (LAB-7)", a.perSquare);
    addedOn.add(a.sectionId);
    const line = laborAmount.get(a.sectionId);
    if (line?.known) laborAmount.set(a.sectionId, known(line.value + mulDivHalfUp(e.squares, a.perSquare.value, 100n)));
  }
  let laborKnownTotal = 0n;
  for (const amount of laborAmount.values()) if (amount.known) laborKnownTotal += amount.value;

  for (const { w } of eligible) {
    const band = pitchBand(w.pitch, schedule);
    const place = { subject: w.input.name, sectionId: w.input.id };
    if (band.band === "unknown") {
      warnings.push(
        overridden.has(w.input.id)
          ? warn("labor-overridden", "labor entered by hand on a version while the first band's upper bound is unset", { ...place, constant: "LAB-6" })
          : pitchWarning(w.input, w.pitch, schedule.threshold, "labor", band.reason),
      );
    }
    if (addedOn.has(w.input.id)) {
      const text = laborAmount.get(w.input.id)?.known ? "steep add-on entered by hand on this section's area" : "steep add-on entered by hand; labor stays unknown until its base is known";
      warnings.push(warn("steep-add-on", text, { ...place, constant: "LAB-7" }));
    }
  }
  /** Why an in-scope section has no line from labor(). */
  const noLaborLine = (w: Working): string => w.laborBlock ?? (w.area.known ? "labor unknown" : w.area.reason);
  /** An in-scope section's labor: its line from labor() as adjusted, or unknown with the reason it has none. */
  const laborOf = (w: Working): Maybe<Cents> => laborAmount.get(w.input.id) ?? unknown(noLaborLine(w));
  const laborUnknown = inScope.flatMap((w) => {
    const amount = laborOf(w);
    return amount.known ? [] : [`${w.input.name} (${amount.reason})`];
  });
  const laborReasons = [...(nothingInScope === null ? [] : [nothingInScope]), ...(laborUnknown.length === 0 ? [] : [`labor unknown for ${laborUnknown.join(", ")}`])];
  // Complete only when every in-scope section has a known labor line: equal to labor()'s own `complete`
  // plus "no section was left out of labor()", and never true for an empty job.
  const laborComplete = laborReasons.length === 0;
  const laborTotal: Maybe<Cents> = laborComplete ? known(laborKnownTotal) : unknown(laborReasons.join("; "));
  // Labor squares are net (A2): a section left out of labor() leaves their total unknown, never a short sum.
  let laborSquaresKnown = 0n;
  for (const line of laborResult.lines) laborSquaresKnown += line.laborSquares;
  const notInLabor = inScope.flatMap((w) => (laborById.has(w.input.id) ? [] : [`${w.input.name} (${noLaborLine(w)})`]));
  const laborSquaresReasons = [...(nothingInScope === null ? [] : [nothingInScope]), ...(notInLabor.length === 0 ? [] : [`not in labor: ${notInLabor.join(", ")}`])];
  const laborSquares: SquaresTotal = {
    knownPart: laborSquaresKnown,
    total: laborSquaresReasons.length === 0 ? known(laborSquaresKnown) : unknown(laborSquaresReasons.join("; ")),
  };

  // ---- Direct-rate for both bases through the unchanged price()
  const priced = inScope.flatMap((w) =>
    priceBlock(w) === null && w.area.known ? [{ id: w.input.id, squares: w.area.value, pitch: w.pitch, w }] : [],
  );
  const notPriced = inScope.flatMap((w) => {
    const why = priceBlock(w);
    return why === null ? [] : [`${w.input.name} (${why})`];
  });
  for (const { w } of priced) {
    const side = thresholdSide(w.pitch, s.addOnThreshold);
    if (side.side === "unknown") warnings.push(pitchWarning(w.input, w.pitch, s.addOnThreshold, "customer pitch add-on", side.reason));
    else if (side.side === "at-or-above" && s.pitchAddOnPerSquare === null) {
      warnings.push(warn("addon-unset", "customer pitch add-on amount unset (PRC-3)", { subject: w.input.name, constant: "PRC-3", sectionId: w.input.id }));
    }
  }
  const notPricedReason = notPriced.length === 0 ? null : `not priced: ${notPriced.join(", ")}`;
  const basis = (perSquare: Cents): DirectRateResult => {
    const r = directRate(priced, perSquare, s);
    const reasons = [
      ...(nothingInScope === null ? [] : [nothingInScope]),
      ...(notPricedReason === null ? [] : [notPricedReason]),
      ...(r.total.known ? [] : [r.total.reason]),
    ];
    return { baseKnownPart: r.base, total: reasons.length === 0 ? r.total : unknown(reasons.join("; ")), complete: reasons.length === 0 };
  };
  const cash = basis(s.basePerSquare.cash);
  const insurance = basis(s.basePerSquare.insurance);
  let billableKnown = 0n;
  for (const p of priced) billableKnown += billableSquares(p.squares, s.billableBasis);
  const billableReasons = [...(nothingInScope === null ? [] : [nothingInScope]), ...(notPricedReason === null ? [] : [notPricedReason])];
  const billable: SquaresTotal = {
    knownPart: billableKnown,
    total: billableReasons.length === 0 ? known(billableKnown) : unknown(billableReasons.join("; ")),
  };

  // ---- Takeoff and materials. A waste-inclusive typed total feeds the materials as it is, flagged, so
  // applying waste to it again warns (P10); it never reaches labor or billable squares above.
  const takeoffSections: TakeoffSection[] = working.map((w) => ({
    id: w.input.id,
    name: w.input.name,
    structureId: w.input.structureId,
    scope: w.scope,
    area: w.roofWithWaste && w.input.roof !== null ? known(w.input.roof.value) : w.area,
    areaIncludesWaste: w.roofWithWaste,
    measurementIds: w.input.measurementIds,
  }));
  const reading = <T>(st: DraftStructureInput, kind: EdgeKind | CountKind, value: CustomerValue<T> | null): Reading<T> | null =>
    value === null
      ? null
      : {
          value: value.value,
          measurementId: st.measurementIds?.[kind] ?? null,
          includesWaste: (st.includesWaste ?? []).some((k) => k === kind),
        };
  const takeoffStructures: TakeoffStructure[] = input.structures.map((st) => ({
    id: st.id,
    name: st.name,
    edges: Object.fromEntries(EDGE_KINDS.map((k) => [k, reading(st, k, st.edges[k])])) as Record<EdgeKind, Reading<Inches> | null>,
    counts: Object.fromEntries(COUNT_KINDS.map((k) => [k, reading(st, k, st.counts[k])])) as Record<CountKind, Reading<Count> | null>,
  }));
  const t = takeoff({ sections: takeoffSections, structures: takeoffStructures }, input.products, DURATION_RECIPE, s);

  let anyPrice = false;
  const pricedLines: PricedTakeoffLine[] = t.lines.map((line) => {
    const product = input.products[line.key];
    if (product === undefined) return { ...line, price: null, extended: unknown(`no ${line.label} product in the pricebook`) };
    const snapshot = foldPriceEvents(product.events);
    if (snapshot.lastGood !== null) anyPrice = true;
    const status = priceStatus(snapshot, input.nowMs, s.staleAfterHours);
    const units: Maybe<bigint> = line.quantity.known ? known(line.quantity.value.units) : unknown(line.quantity.reason);
    const place = { line: line.key };
    // A flag's reason is typed text that can hold a supplier price; it stays in the price history
    // (behind cost.read) and never enters a warning, which every reader of the draft sees.
    if (status.state === "missing") warnings.push(warn("price-missing", `${line.label}: no price entered`, place));
    else if (status.state === "unavailable") {
      warnings.push(warn("price-unavailable", `${line.label}: marked unavailable by hand; the reason is in the price history`, place));
    } else if (status.state === "stale") {
      const byThreshold = snapshot.flag === null;
      warnings.push(
        byThreshold
          ? warn("price-stale", `${line.label}: price is stale; ${status.reasons.join("; ")}`, { ...place, constant: "MAT-7" })
          : warn("price-stale", `${line.label}: price marked stale by hand; the reason is in the price history`, place),
      );
    } else if (status.state === "freshness-unknown") {
      warnings.push(
        warn("price-freshness-unknown", `${line.label}: price freshness unknown; ${status.reasons.join("; ")}`, {
          ...place,
          constant: s.staleAfterHours === null ? "MAT-7" : null,
        }),
      );
    }
    return { ...line, price: status, extended: extendedCost(units, status) };
  });
  if (anyPrice && s.storeRef === null) {
    warnings.push(warn("store-unverified", "Store ID unverified: verify it from a receipt before relying on these prices (MAT-4, N18-8)", { constant: "MAT-4" }));
  }
  // Sum of the known lines; `materialsComplete` says whether that is the whole of it (never zero-filled).
  // A section with an unsupported or unrecorded system has no takeoff, so its materials are unknown too.
  let materialsKnown = 0n;
  for (const l of pricedLines) if (l.extended.known) materialsKnown += l.extended.value;
  const noTakeoff = working.flatMap((w) => (w.scope.kind === "unsupported" ? [`${w.input.name} (${w.laborBlock ?? "unsupported roof system (Dec. 2)"})`] : []));
  const materialsUnknown = [...pricedLines.flatMap((l) => (l.extended.known ? [] : [l.label])), ...noTakeoff];
  const materialsComplete = materialsUnknown.length === 0;
  const materialsTotal: Maybe<Cents> = materialsComplete ? known(materialsKnown) : unknown(`materials unknown for ${materialsUnknown.join(", ")}`);

  // ---- D, cost-derived and the floor
  const dReasons = [...(laborComplete ? [] : ["labor incomplete"]), ...(materialsComplete ? [] : ["materials incomplete"])];
  const directCost: Maybe<Cents> = dReasons.length === 0 ? known(laborKnownTotal + materialsKnown) : unknown(dReasons.join("; "));
  if (directCost.known) warnings.push(warn("cost-scope", "Direct cost covers labor and materials only"));
  const costDerived = price({ mode: "cost-derived", directCost, overhead: s.overhead, margin: s.margin });
  if (s.overhead === null) warnings.push(warn("overhead-unset", "Overhead unset: the cost-derived price stays unknown (PRC-5)", { constant: "PRC-5" }));
  if (s.margin === null) warnings.push(warn("margin-unset", "Margin unset: the cost-derived price stays unknown (PRC-6)", { constant: "PRC-6" }));
  const floorOf = (total: Maybe<Cents>, name: string): Maybe<FloorCheck> =>
    total.known ? known(checkMarginFloor(total.value, directCost, s.marginFloor)) : unknown(`the ${name} total is unknown`);
  const floor = { cash: floorOf(cash.total, "cash"), insurance: floorOf(insurance.total, "insurance"), costDerived: floorOf(costDerived.total, "cost-derived") };
  if (s.marginFloor === null) warnings.push(warn("floor-not-checked", "Margin floor unset: floor not checked (PRC-7)", { constant: "PRC-7" }));
  else if (!directCost.known) warnings.push(warn("floor-not-checked", "Direct cost unknown: floor not checked"));

  // ---- Sections out
  const sections: DraftSection[] = working.map((w) => {
    const sec = w.input;
    const excluded = w.scope.kind === "excluded";
    const laborAmount: Maybe<Cents> | null = excluded ? null : laborOf(w);
    let customer: DraftSection["customer"] = null;
    const one = priced.filter((p) => p.id === sec.id);
    if (one.length === 1) {
      const c = directRate(one, s.basePerSquare.cash, s);
      const i = directRate(one, s.basePerSquare.insurance, s);
      customer = { cash: { base: known(c.base), total: c.total }, insurance: { base: known(i.base), total: i.total } };
    } else if (!excluded) {
      const why = unknown(priceBlock(w) ?? "not priced");
      customer = { cash: { base: why, total: why }, insurance: { base: why, total: why } };
    }
    return {
      id: sec.id,
      structureId: sec.structureId,
      name: sec.name,
      scope: w.scope,
      system: sec.system,
      stories: sec.stories,
      layers: sec.layers,
      pitch: w.pitch,
      pitchLabel: sec.pitch?.label ?? null,
      area: { squares: w.area, method: w.method, exactSqFt: w.exactSqFt },
      slopeFactor: slopeFactorText(w.pitch),
      twoMode: w.twoMode,
      draftBeside: draftBesideMeasured(sec.draft, w.area),
      labor: laborAmount,
      customer,
      measurementIds: sec.measurementIds,
    };
  });

  const workNotIncluded = working.flatMap((w) =>
    w.scope.kind === "excluded" ? [{ sectionId: w.input.id, name: w.input.name, reason: w.scope.reason }] : [],
  );
  const complete = laborComplete && cash.complete && insurance.complete && t.complete && materialsComplete && costDerived.total.known;

  return {
    constantsVersion: s.version,
    recipe: { id: DURATION_RECIPE.id, version: DURATION_RECIPE.version, validated: DURATION_RECIPE.validated },
    sections,
    labor: { knownTotal: laborKnownTotal, total: laborTotal, complete: laborComplete, squares: laborSquares },
    directRate: { billableSquares: billable, cash, insurance },
    takeoff: { lines: pricedLines, complete: t.complete },
    materials: { knownTotal: materialsKnown, total: materialsTotal, complete: materialsComplete },
    directCost: { value: directCost, scope: "labor and materials only" },
    costDerived: { total: costDerived.total, overhead: s.overhead, margin: s.margin },
    floor,
    workNotIncluded,
    complete,
    warnings: collectWarnings(warnings, t.warnings),
  };
}
