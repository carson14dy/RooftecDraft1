/**
 * A minimal text PDF: Letter pages, Helvetica (a standard font, so nothing is embedded), lines that wrap and
 * pages that break. Enough for a readable export summary that opens in any PDF reader without Rooftec
 * (backup-restore.md, Export). Text is WinAnsi: Latin-1, plus the curly quotes, dashes, bullet, ellipsis and the
 * other characters at 0x80 to 0x9F; anything else prints as "?". Lines are measured with Adobe's Helvetica and
 * Helvetica-Bold widths and wrap inside the margins; a word wider than a line is split, so nothing runs off the
 * page (review F1).
 */

export interface PdfLine {
  text: string;
  size?: number;
  bold?: boolean;
  /** Extra space above the line, in points. */
  gap?: number;
  /** Starts a new page before this line, unless the page is still empty (T13: the notice's second copy). */
  pageBreak?: boolean;
  /** Keeps this entry on the page of the entry after it: when the two do not fit the page together, both start the next page (A33b2: the cancel statement and the signature line). */
  keepWithNext?: boolean;
}

const PAGE_W = 612;
const PAGE_H = 792;
const MARGIN = 54;

/**
 * WinAnsi's characters beyond Latin-1, by code point, with their byte. The same table as the domain's
 * WINANSI_EXTRA, behind printableText() (tests/unit/quote-pdf.test.ts holds the two equal); this module imports
 * nothing, so it renders in a bare Node process.
 */
export const WINANSI_EXTRA: ReadonlyMap<number, number> = new Map([
  [0x20ac, 0x80],
  [0x201a, 0x82],
  [0x0192, 0x83],
  [0x201e, 0x84],
  [0x2026, 0x85],
  [0x2020, 0x86],
  [0x2021, 0x87],
  [0x02c6, 0x88],
  [0x2030, 0x89],
  [0x0160, 0x8a],
  [0x2039, 0x8b],
  [0x0152, 0x8c],
  [0x017d, 0x8e],
  [0x2018, 0x91],
  [0x2019, 0x92],
  [0x201c, 0x93],
  [0x201d, 0x94],
  [0x2022, 0x95],
  [0x2013, 0x96],
  [0x2014, 0x97],
  [0x02dc, 0x98],
  [0x2122, 0x99],
  [0x0161, 0x9a],
  [0x203a, 0x9b],
  [0x0153, 0x9c],
  [0x017e, 0x9e],
  [0x0178, 0x9f],
]);

/**
 * Adobe's Helvetica and Helvetica-Bold AFM advance widths, in 1/1000 em, for WinAnsi bytes 32 to 255 (the
 * standard 14 font metrics; unused bytes carry the bullet's width and are never written).
 */
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278,
  584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
  667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500,
  278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584, 350, 556, 350, 222, 556, 333, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
  350, 222, 222, 333, 333, 350, 556, 1000, 333, 1000, 500, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556, 556, 260, 556, 333, 737, 370, 556,
  584, 333, 737, 333, 400, 584, 333, 333, 333, 556, 537, 278, 333, 333, 365, 556, 834, 834, 834, 611, 667, 667, 667, 667, 667, 667, 1000, 722,
  667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556,
  556, 556, 889, 500, 556, 556, 556, 556, 278, 278, 278, 278, 556, 556, 556, 556, 556, 556, 556, 584, 611, 556, 556, 556, 556, 500, 556, 500,
];
const HELVETICA_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333,
  584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
  667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556,
  333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584, 350, 556, 350, 278, 556, 500, 1000, 556, 556, 333, 1000, 667, 333, 1000, 350, 611, 350,
  350, 278, 278, 500, 500, 350, 556, 1000, 333, 1000, 556, 333, 944, 350, 500, 667, 278, 333, 556, 556, 556, 556, 280, 556, 333, 737, 370, 556,
  584, 333, 737, 333, 400, 584, 333, 333, 333, 611, 556, 278, 333, 333, 365, 556, 834, 834, 834, 611, 722, 722, 722, 722, 722, 722, 1000, 722,
  667, 667, 667, 667, 278, 278, 278, 278, 722, 722, 778, 778, 778, 778, 778, 584, 778, 722, 722, 722, 722, 667, 667, 611, 556, 556, 556, 556,
  556, 556, 889, 556, 556, 556, 556, 556, 278, 278, 278, 278, 611, 611, 611, 611, 611, 611, 611, 584, 611, 611, 611, 611, 611, 556, 611, 556,
];

/** The WinAnsi byte a character prints as: ASCII and Latin-1 as themselves, WinAnsi's extras by the table, else "?". */
export function byteOf(ch: string): number {
  const code = ch.codePointAt(0)!;
  if ((code >= 32 && code < 127) || (code >= 160 && code <= 255)) return code;
  return WINANSI_EXTRA.get(code) ?? 0x3f;
}

const octal = (byte: number): string => `\\${byte.toString(8).padStart(3, "0")}`;

function encode(text: string): string {
  let out = "";
  for (const ch of text) {
    const byte = byteOf(ch);
    if (ch === "(" || ch === ")" || ch === "\\") out += `\\${ch}`;
    else if (byte < 127) out += String.fromCharCode(byte);
    else out += octal(byte);
  }
  return out;
}

/** The room for text between the margins, in points. */
const LINE_WIDTH = PAGE_W - 2 * MARGIN;

/** Whether text fits on one line at the size and weight, measured with the AFM widths (in 1/1000 em, exactly). */
function fits(text: string, size: number, bold: boolean): boolean {
  const widths = bold ? HELVETICA_BOLD : HELVETICA;
  let units = 0;
  for (const ch of text) units += widths[byteOf(ch) - 32]!;
  return units * size <= LINE_WIDTH * 1000;
}

/** Whether a page footer (8 pt, regular) fits one line. */
export const footerFits = (text: string): boolean => fits(text, 8, false);

/** A word wider than a line, split into pieces that each fit, longest first. */
function splitWord(word: string, size: number, bold: boolean): string[] {
  const pieces: string[] = [];
  let piece = "";
  for (const ch of word) {
    if (piece !== "" && !fits(piece + ch, size, bold)) {
      pieces.push(piece);
      piece = ch;
    } else piece += ch;
  }
  pieces.push(piece);
  return pieces;
}

/** Wraps at spaces so each line fits between the margins; a word wider than a line is split across lines. */
function wrap(text: string, size: number, bold: boolean): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let line = "";
    for (const word of paragraph.split(" ")) {
      if (word === "") continue;
      const joined = line === "" ? word : `${line} ${word}`;
      if (fits(joined, size, bold)) {
        line = joined;
        continue;
      }
      if (line !== "") lines.push(line);
      if (fits(word, size, bold)) line = word;
      else {
        const pieces = splitWord(word, size, bold);
        lines.push(...pieces.slice(0, -1));
        line = pieces.at(-1)!;
      }
    }
    lines.push(line);
  }
  return lines;
}

export interface PdfOptions {
  /**
   * A footer line for each page, given the page number and the page count once the pages are laid out; null
   * prints none. It sits below the bottom margin, in 8 pt.
   */
  footer?: (page: number, pages: number) => string | null;
  /**
   * A line printed first, in bold, above the content: the SAMPLE-prices notice of a sample job's paper (sample 2c, Carson, 2026-12-16). Absent for every
   * real job, so a real paper's bytes are unchanged.
   */
  sampleNote?: string;
}

export function textPdf(title: string, rawContent: PdfLine[], options: PdfOptions = {}): Uint8Array {
  const content: PdfLine[] = options.sampleNote === undefined ? rawContent : [{ text: options.sampleNote, size: 12, bold: true, gap: 6 }, ...rawContent];
  // Lay the lines out into pages.
  const pages: string[][] = [];
  let ops: string[] = [];
  let y = PAGE_H - MARGIN;
  const flush = () => {
    pages.push(ops);
    ops = [];
    y = PAGE_H - MARGIN;
  };
  /** An entry's wrapped lines, its leading and the space above it. */
  const measure = (item: PdfLine) => {
    const size = item.size ?? 10;
    return { size, lead: size * 1.35, gap: item.gap ?? 0, lines: wrap(item.text, size, item.bold === true) };
  };
  for (const [at, item] of content.entries()) {
    if (item.pageBreak === true && ops.length > 0) flush();
    const { size, lead, gap, lines } = measure(item);
    if (item.keepWithNext === true && ops.length > 0 && content[at + 1] !== undefined) {
      const next = measure(content[at + 1]!);
      const both = gap + lines.length * lead + next.gap + next.lines.length * next.lead;
      // The pair moves to a fresh page when it does not fit below and does fit on a page of its own.
      if (y - both < MARGIN && both <= PAGE_H - 2 * MARGIN) flush();
    }
    // An entry that does not fit below starts the next page whole, rather than splitting across two, when it
    // fits on one page.
    if (ops.length > 0 && y - gap - lines.length * lead < MARGIN && lines.length * lead <= PAGE_H - 2 * MARGIN) flush();
    else y -= gap;
    for (const line of lines) {
      if (y - lead < MARGIN) flush();
      y -= lead;
      ops.push(`BT /${item.bold ? "F2" : "F1"} ${size} Tf ${MARGIN} ${y.toFixed(2)} Td (${encode(line)}) Tj ET`);
    }
  }
  flush();
  const streams = pages.map((page, i) => {
    const footer = options.footer?.(i + 1, pages.length) ?? null;
    return [...page, ...(footer === null ? [] : [`BT /F1 8 Tf ${MARGIN} ${(MARGIN / 2).toFixed(2)} Td (${encode(footer)}) Tj ET`])].join("\n");
  });

  // Objects: 1 catalog, 2 page tree, 3 and 4 fonts, 5 info, then a page and its content per page.
  const objects: string[] = [];
  const pageIds = streams.map((_, i) => 6 + i * 2);
  objects[1] = "<< /Type /Catalog /Pages 2 0 R >>";
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${streams.length} >>`;
  objects[3] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>";
  objects[4] = "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>";
  objects[5] = `<< /Title (${encode(title)}) /Producer (Rooftec) >>`;
  streams.forEach((stream, i) => {
    const pageId = pageIds[i]!;
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_W} ${PAGE_H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${pageId + 1} 0 R >>`;
    objects[pageId + 1] = `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`;
  });

  let body = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(body, "latin1");
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) body += `${String(offsets[id]).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(body, "latin1"));
}

/** WinAnsi bytes 0x80 to 0x9F back to their characters; every other byte is Latin-1. */
const FROM_WINANSI: ReadonlyMap<number, string> = new Map([...WINANSI_EXTRA].map(([codePoint, byte]) => [byte, String.fromCodePoint(codePoint)]));

/**
 * The lines a textPdf document prints, read back from its bytes: each line as it was laid out (wrapped), page after
 * page, with its size and weight and the space above it on its page, in whole points (textPdf's gaps are whole
 * points). The Quote screen shows an approved version's stored PDF this way, so the preview is the stored bytes and
 * cannot drift from them when the layout code changes later (review F23).
 */
export function pdfLines(bytes: Uint8Array): PdfLine[] {
  const raw = Buffer.from(bytes).toString("latin1");
  const out: PdfLine[] = [];
  for (const page of raw.matchAll(/stream\n([\s\S]*?)\nendstream/g)) {
    let above: number | null = null;
    for (const m of page[1]!.matchAll(/BT \/(F1|F2) ([\d.]+) Tf [\d.]+ ([\d.]+) Td \(((?:\\[0-7]{3}|\\[^0-7]|[^\\)])*)\) Tj ET/g)) {
      const size = Number(m[2]);
      const y = Number(m[3]);
      const text = m[4]!.replace(/\\([0-7]{3}|[^0-7])/g, (_all, e: string) => {
        if (e.length !== 3) return e;
        const byte = parseInt(e, 8);
        return FROM_WINANSI.get(byte) ?? String.fromCharCode(byte);
      });
      const gap = above === null ? 0 : Math.round(above - y - size * 1.35);
      out.push({ text, ...(size === 10 ? {} : { size }), ...(m[1] === "F2" ? { bold: true } : {}), ...(gap > 0 ? { gap } : {}) });
      above = y;
    }
  }
  return out;
}
