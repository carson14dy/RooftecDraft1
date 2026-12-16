import { type ChangeOrderDocument, changeOrderLines } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The change order's PDF (T15, section 8, R8, C.2), rendered by the in-house textPdf like the payment documents. The lines
 * are changeOrderLines(): entered and measured values only, nothing internal. The title and footer carry no id, number or
 * day, so the same document always gives the same bytes.
 */
export function renderChangeOrderPdf(doc: ChangeOrderDocument, sampleNote?: string): Uint8Array {
  return textPdf(
    "Change order",
    changeOrderLines(doc).map((l) => ({ ...l })),
    { footer: (page, pages) => `Change order - page ${page} of ${pages}`, ...(sampleNote === undefined ? {} : { sampleNote }) },
  );
}
