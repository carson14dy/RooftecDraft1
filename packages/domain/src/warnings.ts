import type { RecipeLineKey } from "./recipe";

// Nonblocking warnings (Dec. 6, FX06, C.7). A warning never changes a total, never needs an
// acknowledgment, and never carries a money amount, so an Estimator's view cannot leak a cost through one.
// Typed text from the pricebook (flag reasons, product names, sources) never goes into a warning: those
// sit behind cost.read. The only typed text a warning carries is a section or structure name, as its
// subject, which everyone who can read the measurements already sees.

/** Every code, in the stable order the summary lists them. */
export const WARNING_CODES = [
  // measurements and sections
  "area-missing",
  "pitch-unknown",
  "pitch-range-crosses-threshold",
  "labor-band-unknown",
  "layers-not-one",
  "layers-missing",
  "system-missing",
  "system-unsupported",
  "footprint-walls",
  "edges-scope-check",
  "whole-roof-may-double-count",
  // quantities and recipe
  "addon-unset",
  "waste-unset",
  "waste-twice",
  "coverage-missing",
  "product-missing",
  "sku-unset",
  "primitive-missing",
  "recipe-unvalidated",
  // prices
  "price-missing",
  "price-stale",
  "price-unavailable",
  "price-freshness-unknown",
  "store-unverified",
  // two-mode
  "two-mode-not-run",
  "two-mode-disagrees",
  // uncertainty: a value recorded with a ± or a pitch recorded as a range (Dec. 6); it changes no number
  "measurement-uncertain",
  // cost
  "overhead-unset",
  "margin-unset",
  "floor-not-checked",
  "cost-scope",
  // quote version (T12): frozen with the version and printed on no customer document
  "labor-overridden",
  "steep-add-on",
  "overhead-overridden",
  "final-price-entered",
  "valid-until-unset",
  "escalation-pending",
  "hidden-conditions-pending",
  "excise-unset",
  "tax-not-added",
] as const;

export type WarningCode = (typeof WARNING_CODES)[number];

export interface Warning {
  readonly code: WarningCode;
  /** The constants-page ID the warning waits on (for example "QTY-3"), or null. */
  readonly constant: string | null;
  readonly sectionId?: string;
  readonly structureId?: string;
  readonly line?: RecipeLineKey;
  readonly message: string;
}

export interface WarningPlace {
  readonly constant?: string | null;
  readonly sectionId?: string;
  readonly structureId?: string;
  readonly line?: RecipeLineKey;
  /**
   * A section or structure name as typed, put in front of the message ("Garage: …"). It is not checked
   * for "$": it is a name, not an amount the engine computed, and a name must never make a quote fail.
   */
  readonly subject?: string;
}

/**
 * Builds a warning. The engine's own text with a dollar sign is a programming error: warnings carry no
 * money. A typed name goes in `place.subject`, never into `text`.
 */
export function warn(code: WarningCode, text: string, place: WarningPlace = {}): Warning {
  if (text.includes("$")) throw new Error(`A warning never carries a money amount: ${code}`);
  const message = place.subject === undefined ? text : `${place.subject}: ${text}`;
  return {
    code,
    constant: place.constant ?? null,
    ...(place.sectionId === undefined ? {} : { sectionId: place.sectionId }),
    ...(place.structureId === undefined ? {} : { structureId: place.structureId }),
    ...(place.line === undefined ? {} : { line: place.line }),
    message,
  };
}

const ORDER = new Map<WarningCode, number>(WARNING_CODES.map((code, i) => [code, i]));

/** All parts' warnings with exact duplicates removed, ordered by code and then by first appearance. */
export function collectWarnings(...parts: readonly (readonly Warning[])[]): readonly Warning[] {
  const seen = new Set<string>();
  const unique: Warning[] = [];
  for (const part of parts) {
    for (const w of part) {
      const key = JSON.stringify([w.code, w.constant, w.sectionId ?? null, w.structureId ?? null, w.line ?? null, w.message]);
      if (seen.has(key)) continue;
      seen.add(key);
      unique.push(w);
    }
  }
  // Array.prototype.sort is stable, so first appearance holds within a code.
  return unique.sort((a, b) => (ORDER.get(a.code) ?? 0) - (ORDER.get(b.code) ?? 0));
}
