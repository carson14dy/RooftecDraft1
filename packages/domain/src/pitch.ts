import { CLIENT_CONSTANTS } from "./constants.client.generated";
import { formatScaled, parseScaled } from "./fixed";

/**
 * Pitch as rise per 12, to 2 decimals (S28). A measured or imported pitch may be a
 * range; an imported whole-number "7/12" is the range [6.5, 7.5) (C4).
 */
export type Pitch =
  | { readonly kind: "exact"; readonly rise: string }
  | { readonly kind: "range"; readonly low: string; readonly high: string; readonly highInclusive: boolean }
  | { readonly kind: "unknown" };

/** The first pitch threshold as rise per 12 text, "7.00" (LAB-2, from the constants page; a rise, not a price, so client code may hold it). */
export const STEEP_FROM_RISE: string = CLIENT_CONSTANTS.pitch.steepFromRise;

export interface FirstBandUpper {
  readonly rise: string;
  readonly inclusive: boolean;
}

export interface PitchSchedule {
  /** First pitch threshold, inclusive (LAB-2). */
  readonly threshold: string;
  /** Upper bound of the first band (LAB-4); null while unset. */
  readonly firstBandUpper: FirstBandUpper | null;
}

export type ThresholdSide =
  | { readonly side: "below" }
  | { readonly side: "at-or-above" }
  | { readonly side: "unknown"; readonly reason: string };

export type PitchBand =
  | { readonly band: "below" }
  | { readonly band: "first" }
  | { readonly band: "unknown"; readonly reason: string };

const rise = (text: string): bigint => parseScaled(text, 2);

/** The steepest pitch a section stores: numeric(5,2) between 0 and 24 (QTY-4). */
const MAX_RISE = 2400n;

/**
 * Reads a pitch typed into a form or sent in JSON: text, or a JSON number whose decimal form has at
 * most 2 decimals, from 0 to 24. Returns rise per 12 as 2-decimal text. More precision throws and is
 * never rounded: "6.995" is refused, not stored as 7.00, because a fractional pitch is never rounded
 * up across LAB-2 (QTY-4).
 */
export function parsePitchText(input: unknown): string {
  let text: string;
  if (typeof input === "string") text = input;
  else if (typeof input === "number") text = String(input); // 6 → "6", 6.5 → "6.5", 6.995 → "6.995", 1e-7 → "1e-7" (refused)
  else throw new RangeError("Pitch must be text or a number");
  const value = rise(text);
  if (value > MAX_RISE) throw new RangeError(`Pitch "${text}" is above 24/12`);
  return formatScaled(value, 2);
}

function range(pitch: Extract<Pitch, { kind: "range" }>): { lo: bigint; hi: bigint } {
  const lo = rise(pitch.low);
  const hi = rise(pitch.high);
  if (lo > hi || (lo === hi && !pitch.highInclusive)) throw new RangeError(`Empty pitch range ${pitch.low}–${pitch.high}`);
  return { lo, hi };
}

/** Which side of the threshold the whole pitch lies on. A range that crosses it is unknown (CG2). */
export function thresholdSide(pitch: Pitch, threshold: string): ThresholdSide {
  const t = rise(threshold);
  if (pitch.kind === "unknown") return { side: "unknown", reason: "pitch unknown" };
  if (pitch.kind === "exact") return rise(pitch.rise) < t ? { side: "below" } : { side: "at-or-above" };
  const { lo, hi } = range(pitch);
  if (hi < t || (hi === t && !pitch.highInclusive)) return { side: "below" };
  if (lo >= t) return { side: "at-or-above" };
  return { side: "unknown", reason: `pitch range ${pitch.low}–${pitch.high} crosses ${threshold}/12 (CG2)` };
}

/**
 * The labor band for a pitch (Dec. 12, A1). Below the threshold: no add-on. Inside the
 * first band: the add-on. Anything above the first band, or anything that might be,
 * is unknown and never an unflagged add-on (§2 row 3).
 */
export function pitchBand(pitch: Pitch, schedule: PitchSchedule): PitchBand {
  const side = thresholdSide(pitch, schedule.threshold);
  if (side.side === "below") return { band: "below" };
  if (side.side === "unknown") return { band: "unknown", reason: side.reason };

  const t = rise(schedule.threshold);
  const upper = schedule.firstBandUpper;
  const aboveReason =
    upper === null
      ? `pitch above ${schedule.threshold}/12 while the first band's upper bound is unset (LAB-4)`
      : "pitch above the first band, and no later labor tier is set (LAB-5)";

  // The highest rise the pitch can take, and whether that top value is included.
  if (pitch.kind === "unknown") return { band: "unknown", reason: "pitch unknown" };
  const top =
    pitch.kind === "exact"
      ? { value: rise(pitch.rise), inclusive: true }
      : { value: range(pitch).hi, inclusive: pitch.highInclusive };

  if (upper === null) {
    return top.value === t && top.inclusive ? { band: "first" } : { band: "unknown", reason: aboveReason };
  }
  const u = rise(upper.rise);
  const inside = top.inclusive ? (upper.inclusive ? top.value <= u : top.value < u) : top.value <= u;
  return inside ? { band: "first" } : { band: "unknown", reason: aboveReason };
}
