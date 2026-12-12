import type { WorkOrderContent } from "@rooftec/domain";

import type { PdfLine } from "./pdf";

/**
 * The work order's printed lines (A32): the stored content as stored, in reading order. Quantities, sections, dates and notes only; the
 * content holds no money (decodeWorkOrder refuses it), so neither do these lines. An empty value reads "Not set", an empty list "None recorded".
 * Pure: the same content always gives the same lines.
 */
export const WORK_ORDER_NOT_SET = "Not set";
export const WORK_ORDER_NONE_RECORDED = "None recorded";

export function workOrderLines(c: WorkOrderContent): PdfLine[] {
  const lines: PdfLine[] = [
    { text: "Work Order", size: 16, bold: true },
    { text: `Work order ${c.number} (contract version ${c.contractVersionNumber})`, gap: 6 },
    { text: `Property: ${c.property}` },
    { text: `Start date: ${c.dates.startsOn ?? WORK_ORDER_NOT_SET}` },
    { text: `End date: ${c.dates.endsOn ?? WORK_ORDER_NOT_SET}` },
    { text: "Sections", bold: true, size: 12, gap: 12 },
  ];
  if (c.sections.length === 0) lines.push({ text: WORK_ORDER_NONE_RECORDED, gap: 4 });
  c.sections.forEach((s, n) => lines.push({ text: `${n + 1}. ${s.name} - ${s.system ?? WORK_ORDER_NOT_SET} - ${s.squares} squares`, gap: n === 0 ? 4 : 0 }));
  lines.push({ text: "Materials", bold: true, size: 12, gap: 12 });
  if (c.materials.length === 0) lines.push({ text: WORK_ORDER_NONE_RECORDED, gap: 4 });
  c.materials.forEach((m, n) => lines.push({ text: `${m.line} - ${m.sku ?? "no SKU"} - ${m.quantity} ${m.unit}`, gap: n === 0 ? 4 : 0 }));
  lines.push({ text: "Notes", bold: true, size: 12, gap: 12 });
  if (c.notes.length === 0) lines.push({ text: WORK_ORDER_NONE_RECORDED, gap: 4 });
  c.notes.forEach((note, n) => lines.push({ text: note, gap: n === 0 ? 4 : 0 }));
  lines.push({ text: c.counselSlot, gap: 12 });
  return lines;
}
