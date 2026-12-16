import { type PaperLanguage, type PaymentDocument, type PaymentPaper, type PaymentPaperFacts, type PaymentPaperKind, paymentPaper } from "@rooftec/domain";

import { textPdf } from "./pdf";
import { sha256Hex } from "./quote-pdf";

/**
 * The payment documents' PDFs (T14, P4, P18; A34b), rendered by the in-house textPdf like the agreement's. The lines come from
 * paymentPaper(): the drafted template of the sale's language, entered and measured values only, nothing internal (R8, C.2).
 * The title and footer carry no id, number or day, so the same paper always gives the same bytes. The footer carries the page
 * number (the printed text, and so its fingerprint, does not).
 */
const TITLES: Readonly<Record<string, { kind: PaymentPaperKind; title: Readonly<Record<PaperLanguage, string>> }>> = {
  "rooftec.invoice/1": { kind: "invoice", title: { en: "Invoice", es: "Factura" } },
  "rooftec.receipt/1": { kind: "receipt", title: { en: "Receipt", es: "Recibo" } },
  "rooftec.credit-memo/1": { kind: "credit_memo", title: { en: "Credit memo", es: "Nota de crédito" } },
};

export interface PrintedPaymentPaper {
  readonly paper: PaymentPaper;
  readonly pdf: Uint8Array;
}

/** The paper and its PDF: the lines, the printed text, the fingerprint and the wording that printed. */
export function printPaymentPaper(doc: PaymentDocument, language: PaperLanguage = "en", facts: PaymentPaperFacts = {}, sampleNote?: string): PrintedPaymentPaper {
  const t = TITLES[doc.schema];
  if (t === undefined) throw new TypeError(`Not a payment document: ${String((doc as { schema?: unknown }).schema)}`);
  const paper = paymentPaper({ kind: t.kind, language, document: doc, facts, hash: sha256Hex });
  const title = t.title[language];
  const page = language === "es" ? "página" : "page";
  const of = language === "es" ? "de" : "of";
  const pdf = textPdf(
    title,
    paper.lines.map((l) => ({ ...l })),
    { footer: (n, pages) => `${title} - ${page} ${n} ${of} ${pages}`, ...(sampleNote === undefined ? {} : { sampleNote }) },
  );
  return { paper, pdf };
}

export function renderPaymentPdf(doc: PaymentDocument, language: PaperLanguage = "en", facts: PaymentPaperFacts = {}): Uint8Array {
  return printPaymentPaper(doc, language, facts).pdf;
}
