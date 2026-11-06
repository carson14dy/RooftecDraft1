import { mulDivHalfUp } from "./fixed";
import { type Pitch, thresholdSide } from "./pitch";
import { type Cents, HUNDRED_PERCENT, type Percent, type Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export interface PricedSection {
  readonly id: string;
  readonly billableSquares: Squares;
  readonly pitch: Pitch;
}

/**
 * One pricing mode per version. Direct-rate and cost-derived are alternatives that
 * never stack (Dec. 14). A typed final price is the third input (PRC-11).
 */
export type PricingInput =
  | {
      readonly mode: "direct-rate";
      /** Per billable square, materials and labor included (PRC-1 cash, PRC-2 insurance). */
      readonly basePerSquare: Cents;
      /** Customer pitch add-on per square from the threshold; null while unset (PRC-3). */
      readonly pitchAddOnPerSquare: Cents | null;
      /** Customer pitch add-ons start at this rise per 12 (PRC-3). */
      readonly addOnThreshold: string;
      readonly sections: readonly PricedSection[];
    }
  | {
      readonly mode: "cost-derived";
      readonly directCost: Maybe<Cents>;
      /** h (PRC-5); null while unset. */
      readonly overhead: Percent | null;
      /** m (PRC-6); null while unset. */
      readonly margin: Percent | null;
    }
  | {
      readonly mode: "final-entered";
      /** Typed by an authorized role; Owner/Admin approval still applies (PRC-11). */
      readonly total: Cents;
    };

export interface PriceResult {
  readonly mode: PricingInput["mode"];
  readonly total: Maybe<Cents>;
  /** Direct-rate only: base × billable squares, before customer pitch add-ons, extras and tax. */
  readonly baseSubtotal: Cents | null;
  readonly warnings: readonly string[];
}

export function price(input: PricingInput): PriceResult {
  switch (input.mode) {
    case "direct-rate":
      return directRate(input);
    case "cost-derived":
      return costDerived(input);
    case "final-entered":
      return { mode: "final-entered", total: known(input.total), baseSubtotal: null, warnings: [] };
  }
}

function directRate(input: Extract<PricingInput, { mode: "direct-rate" }>): PriceResult {
  let base = 0n;
  let addOns = 0n;
  let addOnsKnown = true;
  const warnings: string[] = [];
  for (const section of input.sections) {
    base += mulDivHalfUp(section.billableSquares, input.basePerSquare, 100n);
    const side = thresholdSide(section.pitch, input.addOnThreshold);
    if (side.side === "below") continue;
    if (side.side === "unknown") {
      addOnsKnown = false;
      warnings.push(`Section ${section.id}: customer pitch add-on unknown; ${side.reason}`);
    } else if (input.pitchAddOnPerSquare === null) {
      addOnsKnown = false;
      warnings.push(`Section ${section.id}: customer pitch add-on amount unset (PRC-3)`);
    } else {
      addOns += mulDivHalfUp(section.billableSquares, input.pitchAddOnPerSquare, 100n);
    }
  }
  return {
    mode: "direct-rate",
    baseSubtotal: base,
    total: addOnsKnown ? known(base + addOns) : unknown("customer pitch add-on unknown"),
    warnings,
  };
}

/** S = D(1 + h) / (1 − m), rounded half-up to the cent. A margin of 100% or more is rejected (PRC-9). */
function costDerived(input: Extract<PricingInput, { mode: "cost-derived" }>): PriceResult {
  const { directCost, overhead, margin } = input;
  if (margin !== null && margin >= HUNDRED_PERCENT) {
    throw new RangeError("A margin of 100% or more is rejected (PRC-9)");
  }
  const reasons: string[] = [];
  if (!directCost.known) reasons.push(`direct cost unknown: ${directCost.reason}`);
  if (overhead === null) reasons.push("overhead unset (PRC-5)");
  if (margin === null) reasons.push("margin unset (PRC-6)");
  if (!directCost.known || overhead === null || margin === null) {
    return { mode: "cost-derived", total: unknown(reasons.join("; ")), baseSubtotal: null, warnings: reasons };
  }
  const total = mulDivHalfUp(directCost.value, HUNDRED_PERCENT + overhead, HUNDRED_PERCENT - margin);
  return { mode: "cost-derived", total: known(total), baseSubtotal: null, warnings: [] };
}

export type FloorCheck = "floor not checked" | "at or above floor" | "below floor";

/** The nonblocking margin-floor warning at approval, in every pricing mode (A5). */
export function checkMarginFloor(priceCents: Cents, cost: Maybe<Cents>, floor: Percent | null): FloorCheck {
  if (!cost.known || floor === null) return "floor not checked";
  if (priceCents <= 0n) return "below floor";
  return (priceCents - cost.value) * HUNDRED_PERCENT >= floor * priceCents ? "at or above floor" : "below floor";
}

/**
 * The contractor's excise as its own configurable line (G10). No rate ships in code
 * (MNY-4): without a configured rate, the line is unknown.
 */
export function exciseLine(grossReceipts: Cents, rate: Percent | null): Maybe<Cents> {
  if (rate === null) return unknown("no excise rate configured; none ships in code (MNY-4, G10)");
  return known(mulDivHalfUp(grossReceipts, rate, HUNDRED_PERCENT));
}
