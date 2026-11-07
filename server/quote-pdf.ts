import { createHash } from "node:crypto";

import { type CustomerDocument, documentLines } from "@rooftec/domain";

import { textPdf } from "./pdf";

/**
 * The customer quote PDF (T12, plan section 4). Rendered once, at approval, by the in-house textPdf: Letter,
 * Helvetica with WinAnsi, uncompressed streams and an Info dictionary with Title and Producer only, no dates,
 * so the same document always gives the same bytes on any time zone, locale or Node version. The bytes are
 * stored and served as stored; the version's document_sha256 is the SHA-256 of exactly those bytes, so a later
 * change to pdf.ts never moves an old hash. The lines are documentLines(): the document holds only measured or
 * entered values (invariant 3) and no internal figure (C.2).
 */
export function renderQuotePdf(doc: CustomerDocument): Uint8Array {
  return textPdf(`Quote v${doc.heading.version}`, [...documentLines(doc)]);
}

/** Lower-case hex SHA-256 of bytes or of a string's UTF-8 bytes (the same as the database's checks). */
export function sha256Hex(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}
