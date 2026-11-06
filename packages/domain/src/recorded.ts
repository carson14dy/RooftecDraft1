import { CONSTANTS } from "./constants.generated";
import type { LaborRates } from "./labor";
import type { PitchSchedule } from "./pitch";
import { type BillableBasis, type Cents, dollars } from "./units";

// Carson's recorded values, read from the constants page through constants.generated.ts.

export function recordedPitchSchedule(): PitchSchedule {
  return { threshold: CONSTANTS["LAB-2"], firstBandUpper: CONSTANTS["LAB-4"] };
}

export function recordedLaborRates(): LaborRates {
  return {
    perSquare: dollars(CONSTANTS["LAB-1"]),
    addOnPerSquare: dollars(CONSTANTS["LAB-3"]),
    schedule: recordedPitchSchedule(),
  };
}

export function recordedBasePerSquare(basis: "cash" | "insurance"): Cents {
  return dollars(basis === "cash" ? CONSTANTS["PRC-1"] : CONSTANTS["PRC-2"]);
}

/** Customer pitch add-on per square (PRC-3); null while unset. */
export function recordedPitchAddOn(): Cents | null {
  const value: string | null = CONSTANTS["PRC-3"];
  return value === null ? null : dollars(value);
}

/** Billable basis (QTY-1): net squares, 2 decimals, no round-up. Any other value on the page throws. */
export function recordedBillableBasis(): BillableBasis {
  const value: string = CONSTANTS["QTY-1"];
  if (value !== "net-2dp") throw new RangeError(`Unknown billable basis on the constants page: ${value} (QTY-1)`);
  return value;
}

/** Owens Corning TruDefinition Duration coverage, square feet per bundle (MAT-2). */
export const DURATION_SQFT_PER_BUNDLE: string = CONSTANTS["MAT-2"];
