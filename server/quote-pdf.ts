import { createHash } from "node:crypto";

import { type CustomerDocument, documentLines } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The customer quote PDF (T12, plan section 4). Rendered once, at approval, by the in-house textPdf: Letter,
 * Helvetica with WinAnsi, uncompressed streams and an Info dictionary with Title and Producer only, no dates,
 * so the same document always gives the same bytes on any time zone, locale or Node version. The bytes are
 * stored and served as stored; the version's document_sha256 is the SHA-256 of exactly those bytes, so a later
 * change to pdf.ts never moves an old hash. The lines are documentLines(): the document holds only measured or
 * entered values (invariant 3) and no internal figure (C.2). Lines wrap inside the margins, a word wider than a line
 * is split, and an entry moves whole to the next page rather than splitting (review F1). A quote of more than one
 * page carries, on every page, a footer naming the version, its reference and the page (review F25).
 */
export function renderQuotePdf(doc: CustomerDocument): Uint8Array {
  const h = doc.heading;
  return textPdf(`Quote v${h.version}`, [...documentLines(doc)], {
    footer: (page, pages) => (pages > 1 ? `Version ${h.version} - reference ${h.reference} - page ${page} of ${pages}` : null),
  });
}

/** Lower-case hex SHA-256 of bytes or of a string's UTF-8 bytes (the same as the database's checks). */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}
