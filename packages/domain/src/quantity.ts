import { ceilDiv, formatScaled, mulDivHalfUp, parseScaled } from "./fixed";
import { HUNDRED_PERCENT, type Percent, type Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";

/** Coverage comes from the recipe, never from a shortcut (FX03). */
export type Coverage = { readonly sqFtPerUnit: string } | { readonly unitsPerSquare: string };

export interface MaterialLine {
  readonly product: string;
  readonly coverage: Coverage;
  /** Waste for this line; null while unset (QTY-3). */
  readonly wastePercent: Percent | null;
  readonly minimumUnits?: bigint;
  /** True when the input area already includes waste; applying waste again warns (P10). */
  readonly inputIncludesWaste?: boolean;
}

export interface MaterialQuantity {
  readonly product: string;
  /** Whole units to order. */
  readonly units: bigint;
  /** Units before rounding, to 2 decimals, for display. */
  readonly exactUnits: string;
  /** Area including waste, in squares to 2 decimals, for display. Labor and billable squares never include it. */
  readonly materialSquares: string;
  readonly warnings: readonly string[];
}

/** Square feet per unit as the fraction [numerator, denominator]. */
function sqFtPerUnit(coverage: Coverage): [bigint, bigint] {
  if ("sqFtPerUnit" in coverage) return [parseScaled(coverage.sqFtPerUnit, 4), 10_000n];
  const perSquare = parseScaled(coverage.unitsPerSquare, 4);
  if (perSquare === 0n) throw new RangeError("unitsPerSquare must be positive");
  return [100n * 10_000n, perSquare];
}

/**
 * Units for one recipe line, in the fixed order (P10): sum, ÷ coverage, × waste,
 * minimum, round up. Exact arithmetic throughout; unknown waste stays unknown.
 */
export function materialQuantity(sections: readonly Squares[], line: MaterialLine): Maybe<MaterialQuantity> {
  if (line.wastePercent === null) return unknown(`waste factor unset for ${line.product} (QTY-3)`);
  const area = sections.reduce((sum, s) => sum + s, 0n); // 1. sum (hundredths of a square are square feet)
  const [num, den] = sqFtPerUnit(line.coverage);
  const wasteFactor = HUNDRED_PERCENT + line.wastePercent;
  let numerator = area * den * wasteFactor; // 2. ÷ coverage and 3. × waste
  const denominator = num * HUNDRED_PERCENT;
  if (line.minimumUnits !== undefined && numerator < line.minimumUnits * denominator) {
    numerator = line.minimumUnits * denominator; // 4. minimum
  }
  const units = ceilDiv(numerator, denominator); // 5. round up
  const warnings =
    line.inputIncludesWaste && line.wastePercent > 0n ? [`Waste applied twice for ${line.product} (P10)`] : [];
  return known({
    product: line.product,
    units,
    exactUnits: formatScaled(mulDivHalfUp(numerator, 100n, denominator), 2),
    materialSquares: formatScaled(mulDivHalfUp(area, wasteFactor, HUNDRED_PERCENT), 2),
    warnings,
  });
}

/** What a recipe line is measured in (A3): roof area, linear edges, or per-structure counts. */
export type Basis = "area" | "linear" | "count";

export interface LineQuantityInput {
  readonly line: string;
  readonly basis: Basis;
  /**
   * The summed input, already known: hundredths of a square (1 sq ft each) for area, whole inches for
   * linear, each for count. The caller keeps an unknown input unknown and never passes 0 for it.
   */
  readonly total: bigint;
  /** Coverage per package, up to 4 decimals: sq ft for area, LF for linear, each for count. Null while not entered. */
  readonly perUnit: string | null;
  /** Waste for this line: a percentage, null while unset (QTY-3), or "none" for lines that take no waste. */
  readonly waste: Percent | null | "none";
  /** True when the input already includes waste (a typed report total); applying waste again warns (P10). */
  readonly inputIncludesWaste?: boolean;
  readonly minimumUnits?: bigint;
}

export interface LineQuantity {
  /** Net input to 2 decimals: squares for area, LF for linear, each for count. */
  readonly net: string;
  /** Net with waste, in the same unit. Labor and billable squares never include it (A2). */
  readonly withWaste: string;
  /** Packages before rounding, to 2 decimals, for display. */
  readonly exactUnits: string;
  /** Whole packages to order. */
  readonly units: bigint;
  readonly warnings: readonly string[];
}

/**
 * Packages for one area, linear or count line, in the fixed order (P10, QTY-2): sum (done by the caller),
 * ÷ coverage, × waste, minimum, round up. Exact arithmetic; unknown coverage or waste stays unknown.
 */
export function lineQuantity(i: LineQuantityInput): Maybe<LineQuantity> {
  if (i.total < 0n) throw new RangeError(`${i.line}: a quantity input cannot be negative`);
  const reasons: string[] = [];
  if (i.perUnit === null) reasons.push(`coverage not entered for ${i.line}`);
  if (i.waste === null) reasons.push(`waste factor unset for ${i.line} (QTY-3)`);
  if (i.perUnit === null || i.waste === null) return unknown(reasons.join("; "));
  const coverage = parseScaled(i.perUnit, 4);
  if (coverage === 0n) throw new RangeError(`${i.line}: coverage must be positive`);
  const waste = i.waste === "none" ? 0n : i.waste;
  const wasteFactor = HUNDRED_PERCENT + waste;
  // Exact units = total × 10⁴ × (1 + waste) ÷ (coverage × 10⁴ × 100%), with 12 inches to the linear foot.
  const perFoot = i.basis === "linear" ? 12n : 1n;
  let numerator = i.total * 10_000n * wasteFactor;
  const denominator = coverage * HUNDRED_PERCENT * perFoot;
  if (i.minimumUnits !== undefined && numerator < i.minimumUnits * denominator) numerator = i.minimumUnits * denominator;
  const units = ceilDiv(numerator, denominator);
  // Display values: area is held in squares already; linear and count are scaled to 2 decimals.
  const scaled = i.basis === "area" ? i.total : i.total * 100n;
  const warnings = i.inputIncludesWaste && waste > 0n ? [`Waste applied twice for ${i.line} (P10)`] : [];
  return known({
    net: formatScaled(mulDivHalfUp(scaled, 1n, perFoot), 2),
    withWaste: formatScaled(mulDivHalfUp(scaled, wasteFactor, HUNDRED_PERCENT * perFoot), 2),
    exactUnits: formatScaled(mulDivHalfUp(numerator, 100n, denominator), 2),
    units,
    warnings,
  });
}
