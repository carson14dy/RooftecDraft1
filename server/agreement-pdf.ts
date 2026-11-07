import { type ContractDocument, type ExecutionRecord, type NoticeDocument, agreementLines } from "@rooftec/domain";

import { type PdfLine, textPdf } from "./pdf";

/**
 * The agreement's three PDFs (T13, plan section 7), rendered once by the in-house textPdf like the customer quote:
 * Letter, Helvetica with WinAnsi, no dates in the Info dictionary, so the same document always gives the same bytes on
 * any time zone, locale or Node version. The lines are agreementLines(): entered and measured values only (R8,
 * invariant 3), no internal figure (C.2), and every clause counsel has not approved ends "pending counsel". Every page
 * carries the agreement's footer (agreement, quote version and quote hash) and its page number; the notice's second
 * copy starts a page of its own.
 */

const lines = (doc: ContractDocument | NoticeDocument | ExecutionRecord): PdfLine[] => agreementLines(doc).map((l) => ({ ...l }));
const footer = (text: string) => (page: number, pages: number) => `${text} - page ${page} of ${pages}`;
const short = (id: string) => id.slice(0, 8);

export function renderContractPdf(doc: ContractDocument): Uint8Array {
  return textPdf(`Agreement ${short(doc.heading.agreementId)} contract`, lines(doc), { footer: footer(doc.footer) });
}

export function renderNoticePdf(doc: NoticeDocument): Uint8Array {
  return textPdf(`Agreement ${short(doc.agreementId)} notice of cancellation`, lines(doc), { footer: footer(doc.footer) });
}

export function renderExecutionRecordPdf(doc: ExecutionRecord): Uint8Array {
  return textPdf(`Agreement ${short(doc.reference.agreementId)} execution record`, lines(doc), { footer: footer(doc.footer) });
}
