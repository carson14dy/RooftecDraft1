import { mulDivHalfUp } from "./fixed";
import { type Pitch, type PitchSchedule, pitchBand } from "./pitch";
import type { Cents, Squares } from "./units";
import { type Maybe, known, unknown } from "./unknown";

export interface LaborRates {
  /** Per square, one-layer tear-off, install and cleanup (LAB-1). */
  readonly perSquare: Cents;
  /** Added per square inside the first pitch band (LAB-3). */
  readonly addOnPerSquare: Cents;
  readonly schedule: PitchSchedule;
}

export interface LaborSection {
  readonly id: string;
  readonly netSquares: Squares;
  readonly pitch: Pitch;
}

export interface LaborLine {
  readonly id: string;
  /** Labor squares are net squares; waste never adds labor (A2). */
  readonly laborSquares: Squares;
  readonly amount: Maybe<Cents>;
}

export interface LaborResult {
  readonly lines: readonly LaborLine[];
  /** Sum of the known lines. */
  readonly knownTotal: Cents;
  /** False when any line is unknown: the total is then incomplete, never zero-filled. */
  readonly complete: boolean;
  /** Nonblocking warnings (Dec. 6). */
  readonly warnings: readonly string[];
}

/** Labor priced per section: net squares × rate, plus the add-on in the first pitch band (Dec. 12). */
export function labor(sections: readonly LaborSection[], rates: LaborRates): LaborResult {
  const lines: LaborLine[] = [];
  const warnings: string[] = [];
  let knownTotal = 0n;
  let complete = true;
  for (const section of sections) {
    const band = pitchBand(section.pitch, rates.schedule);
    let amount: Maybe<Cents>;
    if (band.band === "unknown") {
      amount = unknown(band.reason);
      complete = false;
      warnings.push(`Section ${section.id}: labor unknown; ${band.reason}`);
    } else {
      const rate = band.band === "first" ? rates.perSquare + rates.addOnPerSquare : rates.perSquare;
      const cents = mulDivHalfUp(section.netSquares, rate, 100n);
      amount = known(cents);
      knownTotal += cents;
    }
    lines.push({ id: section.id, laborSquares: section.netSquares, amount });
  }
  return { lines, knownTotal, complete, warnings };
}
