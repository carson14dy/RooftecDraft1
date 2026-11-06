import { CONSTANTS } from "./constants.generated";
import type { LaborRates } from "./labor";
import type { TwoModeTolerance } from "./measurement";
import type { FirstBandUpper } from "./pitch";
import { assertStoreRef } from "./pricebook";
import { type BillableBasis, type Cents, HUNDRED_PERCENT, type Percent, dollars, percent } from "./units";

/** The engine's settings, read once from the constants page. Unset lines stay null and show as unknown. */
export interface EngineSettings {
  /** The constants version every draft quote echoes (B8). */
  readonly version: string;
  /** LAB-1, LAB-3, and the pitch schedule from LAB-2 and LAB-4. */
  readonly laborRates: LaborRates;
  /** PRC-1 cash, PRC-2 insurance. */
  readonly basePerSquare: { readonly cash: Cents; readonly insurance: Cents };
  /** PRC-3 amount; null while unset. */
  readonly pitchAddOnPerSquare: Cents | null;
  /** Customer pitch add-ons start at the first pitch threshold (PRC-3, LAB-2). */
  readonly addOnThreshold: string;
  /** QTY-1. */
  readonly billableBasis: BillableBasis;
  /** QTY-3; null while unset. */
  readonly waste: Percent | null;
  /** MAT-2. */
  readonly durationSqFtPerBundle: string;
  /** QTY-6; null while unset. */
  readonly twoModeTolerance: TwoModeTolerance | null;
  /** MAT-7; null while unset. */
  readonly staleAfterHours: bigint | null;
  /** MAT-1. */
  readonly productLine: string;
  /** MAT-3. */
  readonly storeLabel: string;
  /** MAT-4; null while unverified. */
  readonly storeRef: string | null;
  /** PRC-5, PRC-6 and PRC-7; null while unset. */
  readonly overhead: Percent | null;
  readonly margin: Percent | null;
  readonly marginFloor: Percent | null;
}

/** The constants-page lines T11 reads, typed wide enough that a test can pass a changed copy. */
export interface ConstantsInput {
  readonly version: string;
  readonly "LAB-1": string;
  readonly "LAB-2": string;
  readonly "LAB-3": string;
  readonly "LAB-4": unknown;
  readonly "PRC-1": string;
  readonly "PRC-2": string;
  readonly "PRC-3": string | null;
  readonly "PRC-5": string | null;
  readonly "PRC-6": string | null;
  readonly "PRC-7": string | null;
  readonly "QTY-1": string;
  readonly "QTY-3": string | null;
  readonly "QTY-6": unknown;
  readonly "MAT-1": string;
  readonly "MAT-2": string;
  readonly "MAT-3": string;
  readonly "MAT-4": string | null;
  readonly "MAT-7": unknown;
}

/** A line whose shape no reader handles yet fails closed instead of being guessed. */
function unsetOnly(id: string, value: unknown): null {
  if (value !== null) throw new Error(`${id} is set: wire its shape before the engine reads it`);
  return null;
}

function firstBandUpper(value: unknown): FirstBandUpper | null {
  if (value === null) return null;
  if (typeof value === "object" && value !== null) {
    const { rise, inclusive } = value as { rise?: unknown; inclusive?: unknown };
    if (typeof rise === "string" && typeof inclusive === "boolean") return { rise, inclusive };
  }
  throw new Error("LAB-4 is set: wire its shape before the engine reads it");
}

const orNull = <T>(value: string | null, read: (text: string) => T): T | null => (value === null ? null : read(value));

/** The only reader of the constants T11 uses. Unset lines come back null. */
export function settingsFromConstants(c: ConstantsInput = CONSTANTS): EngineSettings {
  if (c["QTY-1"] !== "net-2dp") throw new Error(`Unknown billable basis on the constants page: ${c["QTY-1"]} (QTY-1)`);
  const margin = orNull(c["PRC-6"], percent);
  if (margin !== null && margin >= HUNDRED_PERCENT) throw new RangeError("A margin of 100% or more is rejected (PRC-9)");
  const storeRef = c["MAT-4"] === null ? null : c["MAT-4"].trim();
  assertStoreRef(storeRef);
  return {
    version: c.version,
    laborRates: {
      perSquare: dollars(c["LAB-1"]),
      addOnPerSquare: dollars(c["LAB-3"]),
      schedule: { threshold: c["LAB-2"], firstBandUpper: firstBandUpper(c["LAB-4"]) },
    },
    basePerSquare: { cash: dollars(c["PRC-1"]), insurance: dollars(c["PRC-2"]) },
    pitchAddOnPerSquare: orNull(c["PRC-3"], dollars),
    addOnThreshold: c["LAB-2"],
    billableBasis: "net-2dp",
    waste: orNull(c["QTY-3"], percent),
    durationSqFtPerBundle: c["MAT-2"],
    twoModeTolerance: unsetOnly("QTY-6", c["QTY-6"]),
    staleAfterHours: unsetOnly("MAT-7", c["MAT-7"]),
    productLine: c["MAT-1"],
    storeLabel: c["MAT-3"],
    storeRef,
    overhead: orNull(c["PRC-5"], percent),
    margin,
    marginFloor: orNull(c["PRC-7"], percent),
  };
}
