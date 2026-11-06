import { formatScaled, isqrt, parseScaled } from "./fixed";
import type { PlanArea } from "./measurement";
import type { Pitch } from "./pitch";
import type { Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";

// The slope factor is computed, never stored (QTY-4). With R the rise in hundredths per 12,
// factor = √(1 + (R/1200)²) = √(1_440_000 + R²) / 1200. It is irrational for most pitches, so every
// result here comes from an exact integer square root: no floating point (S27).

/** 1200² : the slope factor squared is (FACTOR_BASE + R²) / FACTOR_BASE. */
const FACTOR_BASE = 1_440_000n;

function exactRise(pitch: Pitch, use: string): Maybe<bigint> {
  if (pitch.kind === "unknown") return unknown(`${use} needs a pitch: pitch unknown`);
  if (pitch.kind === "range") return unknown(`${use} needs an exact pitch (QTY-5, CG2)`);
  return known(parseScaled(pitch.rise, 2));
}

/**
 * The slope factor as text, rounded half-up to `places` decimals, for display only:
 * 5.00 → "1.0833", 6.00 → "1.1180", 7.00 → "1.1577", 9.00 → "1.2500", 12.00 → "1.4142".
 * A range or unknown pitch has no single factor and gives unknown.
 */
export function slopeFactorText(pitch: Pitch, places = 4): Maybe<string> {
  if (!Number.isInteger(places) || places < 0 || places > 12) throw new RangeError("places must be a whole number from 0 to 12");
  const r = exactRise(pitch, "a slope factor");
  if (!r.known) return r;
  // round(√N / 1200 × 10^p) = ⌊(√(N × 10^2p) + 600) / 1200⌋, and ⌊(√M + 600)/1200⌋ = ⌊(isqrt(M) + 600)/1200⌋.
  const m = (FACTOR_BASE + r.value * r.value) * 10n ** BigInt(2 * places);
  return known(formatScaled((isqrt(m) + 600n) / 1200n, places));
}

/**
 * Roof surface from a footprint (plan) area and an exact pitch (S29, D3).
 * - `squares` is truncated to the whole square foot: net squares to 2 decimals, never rounded up (QTY-1).
 *   squares = ⌊Fc × √N / 120_000⌋ = isqrt(Fc² × N) / 120_000, with Fc the plan area in hundredths of a sq ft.
 * - `exactSqFt` is the same area half-up to 2 decimals, for display only.
 * A range or unknown pitch gives unknown, never a guess (QTY-5, CG2).
 */
export function areaFromFootprint(plan: PlanArea, pitch: Pitch): Maybe<{ readonly squares: Squares; readonly exactSqFt: string }> {
  const r = exactRise(pitch, "footprint area");
  if (!r.known) return r;
  const fc = parseScaled(plan.sqFt, 2);
  const root = isqrt(fc * fc * (FACTOR_BASE + r.value * r.value));
  return known({ squares: root / 120_000n, exactSqFt: formatScaled((root + 600n) / 1200n, 2) });
}
