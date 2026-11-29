// The TypeScript twin of migration 018's internal_figure backstop (T15, C.2, R8): what the database refuses in a
// customer document's stored JSON text, the domain can check before it writes. Pure; sibling imports only.
export const INTERNAL_KEYS: readonly string[] = [
  "labor",
  "unitPrice",
  "extended",
  "materials",
  "directCost",
  "overhead",
  "margin",
  "floor",
  "impliedMargin",
  "impliedMarginNetOfExcise",
  "excise",
  "overheadOverride",
  "overheadPct",
  "marginPct",
  "laborOverrides",
  "steepAddOns",
  "floorCheck",
  "priceEventIds",
  "reference",
  "capabilityMode",
  "capability_mode",
  "mode",
];
export type InternalFigureHit = "internal_key" | "simulated" | "constant_id";
const KEY_PATTERN = new RegExp(`"(${INTERNAL_KEYS.join("|")})"\\s*:`);
const SIMULATED_PATTERN = /simulated/i;
const CONSTANT_PATTERN = /(MNY|CLK|NUM|PRC|LAB|QTY|MAT)-[0-9]/;
/** The TypeScript twin of migration 018's internal_figure backstop, applied to a customer document's stored JSON text. */
export function internalFigureHits(json: string): readonly InternalFigureHit[] {
  const hits: InternalFigureHit[] = [];
  if (KEY_PATTERN.test(json)) hits.push("internal_key");
  if (SIMULATED_PATTERN.test(json)) hits.push("simulated");
  if (CONSTANT_PATTERN.test(json)) hits.push("constant_id");
  return hits;
}
