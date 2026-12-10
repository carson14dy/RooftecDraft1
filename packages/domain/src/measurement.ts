import { formatScaled, mulDivHalfUp, parseScaled } from "./fixed";
import type { CustomerValue, DataLabel, Draft, Inferred } from "./labels";
import type { Pitch } from "./pitch";
import { areaFromFootprint } from "./slope";
import { type Count, HUNDRED_PERCENT, type Inches, type Percent, type Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";

// Measurements (S29, S30, D1–D4). Areas belong to a RoofSection; linear edges and counts belong to a
// Structure, so a hip or valley shared by two sections is counted once. A measured 0 is a value; a
// missing row is unknown (invariant 6).

export type EdgeKind = "eave" | "rake" | "hip" | "ridge" | "valley";
export type CountKind = "roof_vent" | "pipe_boot";
export type MeasurementKind = "roof_area" | "plan_area" | EdgeKind | CountKind;
export type MeasurementMethod = "sloped_area_on_roof" | "footprint" | "tape" | "count" | "typed_report_total" | "studio_model_total";
/** Which line a footprint was traced along. Walls leave the eave overhang out (W4). */
export type FootprintEdge = "walls" | "drip_line";
/** Only asphalt shingle has an automatic takeoff in the pilot; others show an unsupported state (Dec. 2). */
export type RoofSystem = "asphalt_shingle" | "low_slope" | "metal" | "other";
export type StructureKind = "house" | "detached_garage" | "other";

export const EDGE_KINDS: readonly EdgeKind[] = ["eave", "rake", "hip", "ridge", "valley"];
export const COUNT_KINDS: readonly CountKind[] = ["roof_vent", "pipe_boot"];
export const ROOF_SYSTEMS: readonly RoofSystem[] = ["asphalt_shingle", "low_slope", "metal", "other"];

/**
 * The method a screen sends for a correction or retraction of a head whose method the ordinary route does not take.
 * Only the studio's confirm writes `studio_model_total`, so a person correcting or retracting such a line uses the
 * kind's ordinary measured method (roof area: sloped on the roof; edges: tape; counts: count). Any other method stays.
 */
export function ordinaryMethodFor(kind: MeasurementKind, method: MeasurementMethod | null): MeasurementMethod {
  if (method !== null && method !== "studio_model_total") return method;
  if (kind === "plan_area") return "footprint";
  if (kind === "roof_area") return "sloped_area_on_roof";
  if ((EDGE_KINDS as readonly string[]).includes(kind)) return "tape";
  return "count";
}

/** A footprint (plan) area in sq ft, to 2 decimals. An object, so it can never pass as roof surface (Squares). */
export interface PlanArea {
  readonly kind: "plan";
  readonly sqFt: string;
  readonly edge?: FootprintEdge;
}

/** One append-only measurement row (D1). A correction is a new row naming the row it supersedes. */
export interface MeasurementRow {
  readonly id: string;
  readonly structureId: string;
  /** Set for areas; null for edges and counts. */
  readonly sectionId: string | null;
  readonly kind: MeasurementKind;
  /** Sq ft for areas, whole inches for edges, whole counts; null only when retracted. */
  readonly value: string | null;
  readonly method: MeasurementMethod;
  readonly label: DataLabel;
  readonly source: string;
  readonly supersedesId: string | null;
  readonly retracted: boolean;
  readonly includesWaste: boolean;
  readonly measuredAt: string;
  readonly footprintEdge?: FootprintEdge | null;
  /** The recorded ± in the value's own unit (sq ft, inches or each), as numeric text; null when none (CG2). */
  readonly uncertainty?: string | null;
}

// ---- Parsers. None of them rounds: extra precision throws, and the route answers 400.

/** Sq ft text to hundredths of a sq ft. `whole` refuses a fraction (roof surface resolves to 1 sq ft). */
export function parseAreaSqFt(text: string, opts: { readonly whole: boolean }): bigint {
  const value = parseScaled(text, 2);
  if (opts.whole && value % 100n !== 0n) throw new RangeError(`"${text}" must be whole square feet`);
  return value;
}

/** A taped edge: feet and inches (inches 0–11), or linear feet that come to whole inches. */
export function parseEdge(input: { readonly feet: string; readonly inches?: string } | { readonly lf: string }): Inches {
  if ("lf" in input) {
    const hundredths = parseScaled(input.lf, 2);
    if ((hundredths * 12n) % 100n !== 0n) throw new RangeError(`${input.lf} LF is not a whole number of inches; enter feet and inches`);
    return (hundredths * 12n) / 100n;
  }
  const feet = parseScaled(input.feet, 0);
  const inchesText = input.inches?.trim() ?? "";
  const inches = inchesText === "" ? 0n : parseScaled(inchesText, 0);
  if (inches >= 12n) throw new RangeError("Inches must be 0 to 11; write the rest as feet");
  return feet * 12n + inches;
}

/** A whole, non-negative count. */
export function parseCount(text: string): Count {
  return parseScaled(text, 0);
}

// ---- Current values

export type CurrentMeasurement =
  | { readonly retracted: false; readonly head: CustomerValue<MeasurementRow>; readonly versions: number }
  | { readonly retracted: true; readonly versions: number };

/** One chain per (section, kind) for areas and per (structure, kind) for edges and counts (D2). */
export function measurementKey(row: Pick<MeasurementRow, "sectionId" | "structureId" | "kind">): string {
  return `${row.sectionId ?? row.structureId}:${row.kind}`;
}

/**
 * The current value of every chain: the row no other row supersedes, with the chain's length. A retracted
 * head makes the value unknown, never 0. Only measured or entered rows may price anything: any other label
 * throws (R8), as does a forked chain (invariant 7; the database refuses both first).
 */
export function currentMeasurements(rows: readonly MeasurementRow[]): ReadonlyMap<string, CurrentMeasurement> {
  for (const row of rows) {
    if (row.label !== "measured" && row.label !== "entered") {
      throw new TypeError(`A ${String(row.label)} measurement cannot set a quantity or price (R8)`);
    }
  }
  const superseded = new Set<string>();
  for (const row of rows) if (row.supersedesId !== null) superseded.add(row.supersedesId);
  const chains = new Map<string, MeasurementRow[]>();
  for (const row of rows) {
    const key = measurementKey(row);
    const chain = chains.get(key);
    if (chain) chain.push(row);
    else chains.set(key, [row]);
  }
  const current = new Map<string, CurrentMeasurement>();
  for (const [key, chain] of chains) {
    const heads = chain.filter((row) => !superseded.has(row.id));
    const head = heads[0];
    if (heads.length !== 1 || head === undefined) {
      throw new Error(`${key}: expected one current measurement, found ${heads.length} (invariant 7)`);
    }
    if (head.retracted) {
      current.set(key, { retracted: true, versions: chain.length });
      continue;
    }
    const label = head.label;
    if (head.value === null || (label !== "measured" && label !== "entered")) {
      throw new TypeError(`${key}: the current measurement has no value`);
    }
    current.set(key, { retracted: false, head: { label, value: head, source: head.source, at: head.measuredAt }, versions: chain.length });
  }
  return current;
}

// ---- Two-mode check (S29)

/** QTY-6, once the roofing reviewer sets it: a percentage of the sloped area, or square feet. */
export type TwoModeTolerance = { readonly percentOfSloped: Percent } | { readonly sqFt: string };

export interface TwoModeResult {
  /** Footprint × slope factor, sq ft to 2 decimals (display). */
  readonly fromFootprint: Maybe<string>;
  /** Sloped minus the from-footprint value shown, sq ft to 2 decimals; negative when the footprint is larger. */
  readonly difference: Maybe<string>;
  /** |difference| as a percentage of the sloped area, to 2 decimals (display). */
  readonly differencePercent: Maybe<string>;
  /** Decided exactly, never from the rounded display values. Unknown while QTY-6 is unset. */
  readonly agrees: Maybe<boolean>;
}

const FACTOR_BASE = 1_440_000n;

/**
 * Compares the sloped area on the roof with the footprint times the slope factor. Agreement is decided
 * exactly by squaring: (A−T)² × 1200² ≤ F² × (1_440_000 + R²) ≤ (A+T)² × 1200². Without a tolerance the
 * difference still shows and agreement is unknown. A range or unknown pitch gives unknown throughout.
 */
export function twoModeCheck(slopedSqFt: bigint, plan: PlanArea, pitch: Pitch, tol: TwoModeTolerance | null): TwoModeResult {
  if (slopedSqFt < 0n) throw new RangeError("A sloped area cannot be negative");
  const footprint = areaFromFootprint(plan, pitch);
  if (!footprint.known || pitch.kind !== "exact") {
    const reason = unknown(footprint.known ? "footprint area needs an exact pitch (QTY-5, CG2)" : footprint.reason);
    return { fromFootprint: reason, difference: reason, differencePercent: reason, agrees: reason };
  }
  const a = slopedSqFt * 100n; // hundredths of a sq ft
  const shown = parseScaled(footprint.value.exactSqFt, 2);
  const diff = a - shown;
  const differencePercent =
    a === 0n ? unknown("sloped area is 0") : known(formatScaled(mulDivHalfUp(diff < 0n ? -diff : diff, 10_000n, a), 2));

  let agrees: Maybe<boolean>;
  if (tol === null) {
    agrees = unknown("tolerance unset (QTY-6)");
  } else {
    // Bounds in hundredths of a sq ft, multiplied by `scale` so a percentage stays an integer.
    let low: bigint;
    let high: bigint;
    let scale: bigint;
    if ("percentOfSloped" in tol) {
      if (tol.percentOfSloped < 0n) throw new RangeError("A tolerance cannot be negative");
      scale = HUNDRED_PERCENT;
      low = a * (HUNDRED_PERCENT - tol.percentOfSloped);
      high = a * (HUNDRED_PERCENT + tol.percentOfSloped);
    } else {
      const t = parseScaled(tol.sqFt, 2);
      scale = 1n;
      low = a - t;
      high = a + t;
    }
    const fc = parseScaled(plan.sqFt, 2);
    const r = parseScaled(pitch.rise, 2);
    const middle = fc * fc * (FACTOR_BASE + r * r) * scale * scale;
    const lowOk = low <= 0n || (low * 1200n) ** 2n <= middle;
    const highOk = middle <= (high * 1200n) ** 2n;
    agrees = known(lowOk && highOk);
  }
  return { fromFootprint: known(footprint.value.exactSqFt), difference: known(formatScaled(diff, 2)), differencePercent, agrees };
}

// ---- Draft beside measured (N18-17)

export interface DraftBeside {
  readonly draft: Squares | null;
  /** Always the measured value as given: a draft never fills it. */
  readonly measured: Maybe<Squares>;
  /** Measured minus draft, in squares to 2 decimals. */
  readonly difference: Maybe<string>;
}

/** Shows a draft beside the measured value. The draft guides the visit and never fills a number. */
export function draftBesideMeasured(draft: Draft<Squares> | Inferred<Squares> | null, measured: Maybe<Squares>): DraftBeside {
  const value = draft === null ? null : draft.value;
  let difference: Maybe<string>;
  if (value === null) difference = unknown("no draft yet");
  else if (!measured.known) difference = unknown(`not measured: ${measured.reason}`);
  else difference = known(formatScaled(measured.value - value, 2));
  return { draft: value, measured, difference };
}
