// Test helper (T12): the text a textPdf document prints, for checking what a customer PDF holds.

/**
 * Every Tj string in order, unescaped: textPdf escapes "(", ")" and "\" and writes Latin-1 above 159 as octal.
 * Its streams are uncompressed, so the text is searchable as it is.
 */
export function pdfText(bytes: Uint8Array): string[] {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/\(((?:\\[0-7]{3}|\\.|[^\\)])*)\) Tj/g)) {
    out.push(m[1]!.replace(/\\([0-7]{3}|.)/g, (_all, e: string) => (/^[0-7]{3}$/.test(e) ? String.fromCharCode(parseInt(e, 8)) : e)));
  }
  return out;
}

/** Collapses runs of spaces, so wrapped PDF lines and document lines compare as one text. */
export const flat = (lines: readonly string[]) => lines.join(" ").replace(/\s+/g, " ").trim();
