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
