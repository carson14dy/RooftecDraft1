import { type Maybe, NUMBER_NOT_ASSIGNED, type PickList, type PickListLine, orderWarnings, type Warning } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The yard's pick list (T15, C.7): quantities only, built from an order's stored lines and never stored itself.
 * It has no price, cost or margin key at all, so it cannot print one (Crew-safe by construction). An unknown quantity
 * prints "unknown" with the constant IDs its reason names, as the CSV does. The same list always gives the same bytes.
 */
export interface PickLineInput {
  readonly key: string;
  readonly label: string;
  readonly sku: string | null;
  readonly unit: string;
  readonly units: Maybe<bigint>;
}

export function pickListFromLines(lines: readonly PickLineInput[], warnings: readonly Warning[]): PickList {
  const out = lines.map((l): PickListLine => ({ key: l.key, label: l.label, sku: l.sku, unit: l.unit, units: l.units }));
  return { number: NUMBER_NOT_ASSIGNED, lines: out, warnings: orderWarnings(warnings) };
}

/** The quantity as the CSV words it: whole units, or "unknown (IDs)". */
function quantityText(l: PickListLine): string {
  if (l.units.known) return `${l.units.value.toString()} ${l.unit}`;
  const ids = [...new Set(l.units.reason.match(/[A-Z]{3}-[0-9]+/g) ?? [])];
  return ids.length > 0 ? `unknown (${ids.join(", ")})` : "unknown";
}

export function renderPickListPdf(p: PickList, sampleNote?: string): Uint8Array {
  const content = [
    { text: "Pick list", size: 16, bold: true },
    { text: p.number, gap: 6 },
    ...p.lines.map((l, i) => ({ text: `${l.label} - ${l.sku ?? "no SKU"} - ${quantityText(l)}`, ...(i === 0 ? { gap: 10 } : {}) })),
    ...(p.warnings.length > 0 ? [{ text: "Warnings", bold: true, gap: 12 }, ...p.warnings.map((w) => ({ text: w.message }))] : []),
  ];
  return textPdf("Pick list", content, { footer: (page, pages) => `Pick list - page ${page} of ${pages}`, ...(sampleNote === undefined ? {} : { sampleNote }) });
}
