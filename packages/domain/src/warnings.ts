import type { RecipeLineKey } from "./recipe";

// Nonblocking warnings (Dec. 6, FX06, C.7). A warning never changes a total, never needs an
// acknowledgment, and never carries a money amount, so an Estimator's view cannot leak a cost through one.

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
  // cost
  "overhead-unset",
  "margin-unset",
  "floor-not-checked",
  "cost-scope",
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
}

/** Builds a warning. A message with a dollar sign is a programming error: warnings carry no money. */
export function warn(code: WarningCode, message: string, place: WarningPlace = {}): Warning {
  if (message.includes("$")) throw new Error(`A warning never carries a money amount: ${code}`);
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
