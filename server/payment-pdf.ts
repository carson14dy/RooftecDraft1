import { type PaymentDocument, paymentDocumentLines } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The payment documents' PDFs (T14, P4, P18), rendered by the in-house textPdf like the agreement's. The lines are
 * paymentDocumentLines(): entered and measured values only, nothing internal (R8, C.2). The title and footer carry no id,
 * number or day, so the same document always gives the same bytes.
 */
const TITLES: Readonly<Record<string, string>> = {
  "rooftec.invoice/1": "Invoice",
  "rooftec.receipt/1": "Receipt",
  "rooftec.credit-memo/1": "Credit memo",
};

export function renderPaymentPdf(doc: PaymentDocument): Uint8Array {
  const title = TITLES[doc.schema];
  if (title === undefined) throw new TypeError(`Not a payment document: ${String((doc as { schema?: unknown }).schema)}`);
  return textPdf(
    title,
    paymentDocumentLines(doc).map((l) => ({ ...l })),
    { footer: (page, pages) => `${title} - page ${page} of ${pages}` },
  );
}
