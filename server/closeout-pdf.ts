import { type CompletionCertificate, type WarrantyDocument, completionCertificateLines, warrantyLines } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The completion certificate's and the warranty's PDFs (T15, section 8, R8), rendered by the in-house textPdf like the
 * payment documents. The lines are completionCertificateLines() and warrantyLines(): entered and measured values only,
 * no money and nothing internal. The title and footer carry no id, number or day, so the same document always gives
 * the same bytes.
 */
export function renderCompletionCertificatePdf(doc: CompletionCertificate): Uint8Array {
  return textPdf(
    "Certificate of completion",
    completionCertificateLines(doc).map((l) => ({ ...l })),
    { footer: (page, pages) => `Certificate of completion - page ${page} of ${pages}` },
  );
}

export function renderWarrantyPdf(doc: WarrantyDocument): Uint8Array {
  return textPdf(
    "Warranty",
    warrantyLines(doc).map((l) => ({ ...l })),
    { footer: (page, pages) => `Warranty - page ${page} of ${pages}` },
  );
}
