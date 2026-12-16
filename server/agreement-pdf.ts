import { type ContractDocument, type ContractPaper, type ExecutionRecord, type NoticePaper, type PaperLanguage, agreementLines, paperWords } from "@rooftec/domain";

import { type PdfLine, textPdf } from "./pdf";

/**
 * The agreement's three PDFs (T13, plan section 7), rendered once by the in-house textPdf like the customer quote:
 * Letter, Helvetica with WinAnsi, no dates in the Info dictionary, so the same document always gives the same bytes on
 * any time zone, locale or Node version. The lines are agreementLines(): entered and measured values only (R8,
 * invariant 3), no internal figure (C.2), and every clause counsel has not approved ends "pending counsel". Every page
 * carries the agreement's footer (agreement, quote version and quote hash) and its page number. The notice prints from the notice
 * templates (A33b1): each copy of each form starts a page of its own.
 */

const lines = (doc: ContractDocument | ExecutionRecord): PdfLine[] => agreementLines(doc).map((l) => ({ ...l }));
/** The page footer: the text, then the page number in the paper's language (A33b3: Spanish words from the Spanish template). English: "<text> - page 1 of 3". */
const footer = (text: string, language: PaperLanguage = "en") => (page: number, pages: number) => {
  const w = paperWords(language);
  return `${text}${w.join}${w.pageFooter(page, pages)}`;
};
const short = (id: string) => id.slice(0, 8);
/** A sample job's SAMPLE-prices line (sample 2c, Carson, 2026-12-16), printed first like the quote's; absent for a real job, so its bytes are unchanged. */
const sample = (sampleNote: string | undefined) => (sampleNote === undefined ? {} : { sampleNote });

export function renderContractPdf(doc: ContractDocument, sampleNote?: string): Uint8Array {
  return textPdf(`Agreement ${short(doc.heading.agreementId)} contract`, lines(doc), { footer: footer(doc.footer), ...sample(sampleNote) });
}

/**
 * A33b2: the contract printed from the agreement template (contractPaper). The PDF footer is the agreement's footer and the page number;
 * the template's own footer line (fingerprint, rules pack) closes the body.
 */
export function renderContractPaperPdf(paper: ContractPaper, agreementId: string, footerText: string, language: PaperLanguage = "en", sampleNote?: string): Uint8Array {
  return textPdf(paperWords(language).contractTitle(short(agreementId)), paper.lines.map((l) => ({ ...l })), { footer: footer(footerText, language), ...sample(sampleNote) });
}

/**
 * A33b1: the notice printed from the notice templates (noticePaper). Its lines already carry each page's break and practice mark;
 * the PDF's footer is the agreement's footer, the contractor's licence numbers (the template's copy pages carry none) and the page number.
 */
export function renderNoticePaperPdf(paper: NoticePaper, agreementId: string, footerText: string, language: PaperLanguage = "en", sampleNote?: string): Uint8Array {
  const w = paperWords(language);
  return textPdf(w.noticeTitle(short(agreementId)), paper.lines.map((l) => ({ ...l })), { footer: footer(paper.licenceFooter === "" ? footerText : `${footerText}${w.join}${paper.licenceFooter}`, language), ...sample(sampleNote) });
}

export function renderExecutionRecordPdf(doc: ExecutionRecord, sampleNote?: string): Uint8Array {
  return textPdf(`Agreement ${short(doc.reference.agreementId)} execution record`, lines(doc), { footer: footer(doc.footer), ...sample(sampleNote) });
}
