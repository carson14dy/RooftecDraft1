// Test helper (T12): the text a textPdf document prints, for checking what a customer PDF holds.
import { WINANSI_EXTRA } from "../server/pdf";

/** WinAnsi bytes 0x80 to 0x9F back to their characters (the curly quotes, dashes and the rest). */
const FROM_WINANSI = new Map([...WINANSI_EXTRA].map(([codePoint, byte]) => [byte, String.fromCodePoint(codePoint)]));

/**
 * Every Tj string in order, unescaped: textPdf escapes "(", ")" and "\" and writes every byte above 127 as octal,
 * Latin-1 above 159 and WinAnsi's own characters at 0x80 to 0x9F. Its streams are uncompressed, so the text is
 * searchable as it is.
 */
export function pdfText(bytes: Uint8Array): string[] {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: string[] = [];
  for (const m of raw.matchAll(/\(((?:\\[0-7]{3}|\\.|[^\\)])*)\) Tj/g)) {
    out.push(
      m[1]!.replace(/\\([0-7]{3}|.)/g, (_all, e: string) => {
        if (!/^[0-7]{3}$/.test(e)) return e;
        const byte = parseInt(e, 8);
        return FROM_WINANSI.get(byte) ?? String.fromCharCode(byte);
      }),
    );
  }
  return out;
}

/** Collapses runs of spaces, so wrapped PDF lines and document lines compare as one text. */
export const flat = (lines: readonly string[]) => lines.join(" ").replace(/\s+/g, " ").trim();
