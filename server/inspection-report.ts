import { type PdfLine, textPdf } from "./pdf";

/**
 * The inspection report print (A32): the permit's inspection entries as entered, under fixed English labels. No sentence, no amount, no
 * owner name and no fee: only the job number, the permit's number and authority as typed, and each inspection's name, day, result and note.
 * An empty value reads "Not set"; an empty list reads "None recorded". Pure.
 */
export interface InspectionReportInput {
  jobNumber: string;
  permitNumber: string | null;
  authority: string | null;
  inspections: ReadonlyArray<{ name: string; on: string | null; result: string; note: string | null }>;
}

export const NOT_SET = "Not set";
export const NONE_RECORDED = "None recorded";

export function inspectionReportLines(i: InspectionReportInput): PdfLine[] {
  const lines: PdfLine[] = [
    { text: "Inspection Report", size: 16, bold: true },
    { text: `Job: ${i.jobNumber}`, gap: 8 },
    { text: `Permit number: ${i.permitNumber ?? NOT_SET}` },
    { text: `Authority: ${i.authority ?? NOT_SET}` },
    { text: "Inspections", bold: true, size: 12, gap: 12 },
  ];
  if (i.inspections.length === 0) lines.push({ text: NONE_RECORDED, gap: 4 });
  i.inspections.forEach((e, n) => {
    lines.push({ text: `${n + 1}. ${e.name}`, bold: true, gap: 8 });
    lines.push({ text: `Date: ${e.on ?? NOT_SET}` });
    lines.push({ text: `Result: ${e.result}` });
    lines.push({ text: `Note: ${e.note ?? NONE_RECORDED}` });
  });
  return lines;
}

export const renderInspectionReportPdf = (i: InspectionReportInput, sampleNote?: string): Uint8Array => textPdf("Inspection Report", inspectionReportLines(i), sampleNote === undefined ? {} : { sampleNote });
