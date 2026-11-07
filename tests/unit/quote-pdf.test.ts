import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type CustomerDocument,
  type DocumentContext,
  WINANSI_EXTRA,
  customerDocument,
  customerToCanonical,
  documentFromCanonical,
  documentLines,
  documentToCanonical,
  entered,
  quoteFromSnapshot,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { MAIN, ZEROS, choices, freeze, typed } from "../../packages/domain/test/quote-input";
import { WINANSI_EXTRA as PDF_WINANSI_EXTRA, pdfLines, textPdf } from "../../server/pdf";
import { renderQuotePdf, sha256Hex } from "../../server/quote-pdf";
import { flat, pdfText } from "../pdf-text";

// The customer PDF is deterministic (T12, plan section 4): the same document gives the same bytes in any time
// zone, locale or process, with no creation date, and its text is exactly documentLines(). The hash covers the
// stored bytes, so it is stable. Synthetic inputs only.

const at = "2026-11-07T15:00:00Z";
const context: DocumentContext = {
  companyName: entered("Synthetic Roofing Co", "company record", at),
  propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", at),
  preparedFor: entered("Synthetic Person", "primary project contact", at),
  versionNumber: 3,
  reference: "00000000-0000-4000-8000-000000000003",
  dated: "2026-11-07",
  validUntil: "2026-12-07",
};
const customerView = () =>
  quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }))).customer;
function document(): CustomerDocument {
  return customerDocument(customerView(), context);
}

/**
 * The whole pipeline in a separate Node process with another time zone and locale: the stored customer view (its
 * canonical text) through customerDocument(), documentLines() and the PDF renderer, so a clock- or locale-dependent
 * change anywhere on the way to the bytes shows up here (review F39).
 */
function renderElsewhere(env: Record<string, string>): Buffer {
  // Node strips the types itself; this hook adds the ".ts" the domain's relative imports leave out (as Vite does).
  const script = `
    import { registerHooks } from "node:module";
    registerHooks({
      resolve(specifier, context, next) {
        try {
          return next(specifier, context);
        } catch (error) {
          if (specifier.startsWith(".") && !specifier.endsWith(".ts")) return next(specifier + ".ts", context);
          throw error;
        }
      },
    });
    const { customerDocument, customerFromCanonical } = await import("@rooftec/domain/server");
    const { renderQuotePdf } = await import("./server/quote-pdf.ts");
    let input = "";
    process.stdin.on("data", (c) => (input += c));
    process.stdin.on("end", () => {
      const { customer, context } = JSON.parse(input);
      const doc = customerDocument(customerFromCanonical(customer), context);
      process.stdout.write(Buffer.from(renderQuotePdf(doc)).toString("base64"));
    });`;
  const run = spawnSync(process.execPath, ["--input-type=module", "--no-warnings", "-e", script], {
    cwd: process.cwd(),
    input: JSON.stringify({ customer: customerToCanonical(customerView()), context }),
    env: { ...process.env, ...env },
    encoding: "utf8",
  });
  expect(run.status, run.stderr).toBe(0);
  return Buffer.from(run.stdout, "base64");
}

describe("the customer quote PDF", () => {
  it("gives identical bytes for an identical document, here and in a process at TZ=Pacific/Kiritimati, LANG=de_DE.UTF-8", () => {
    const doc = document();
    const a = Buffer.from(renderQuotePdf(doc));
    const b = Buffer.from(renderQuotePdf(documentFromCanonical(documentToCanonical(doc))));
    expect(a.equals(b)).toBe(true);
    const elsewhere = renderElsewhere({ TZ: "Pacific/Kiritimati", LANG: "de_DE.UTF-8", LC_ALL: "de_DE.UTF-8" });
    expect(elsewhere.equals(a)).toBe(true);
    const another = renderElsewhere({ TZ: "America/Chicago", LANG: "C" });
    expect(another.equals(a)).toBe(true);
  });

  it("prints exactly documentLines(), in order", () => {
    const doc = document();
    const text = pdfText(renderQuotePdf(doc));
    expect(flat(text)).toBe(flat(documentLines(doc).map((l) => l.text)));
    expect(text[0]).toBe("Synthetic Roofing Co");
    expect(text).toContain("Total: $9,250.00");
    expect(text).toContain("Price valid until: December 7, 2026");
  });

  it("prints a phone's curly quotes, dashes, bullet and ellipsis as their WinAnsi bytes, never as ?", () => {
    const typed = "Owner\u2019s garage \u2013 \u201cnew\u201d \u2022 \u2018a\u2019 \u2014 later\u2026 \u20ac5 \u2122";
    const bytes = textPdf("t", [{ text: typed }]);
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).toContain("(Owner\\222s garage \\226 \\223new\\224 \\225 \\221a\\222 \\227 later\\205 \\2005 \\231) Tj");
    expect(pdfText(bytes)).toEqual([typed]);
    // A character WinAnsi lacks still prints as "?", and the domain refuses it before any PDF is made.
    expect(Buffer.from(textPdf("t", [{ text: "a \u2192 b" }])).toString("latin1")).toContain("(a ? b) Tj");
  });

  it("encodes exactly the characters the domain calls printable (one WinAnsi table)", () => {
    expect(WINANSI_EXTRA.size).toBe(27);
    expect(new Map(PDF_WINANSI_EXTRA)).toEqual(new Map(WINANSI_EXTRA));
  });

  it("has no creation or modification date, only a title and producer", () => {
    const raw = Buffer.from(renderQuotePdf(document())).toString("latin1");
    expect(raw.startsWith("%PDF-1.4")).toBe(true);
    expect(raw).not.toMatch(/CreationDate|ModDate|\/ID\s*\[/);
    expect(raw).toContain("/Title (Quote v3) /Producer (Rooftec)");
  });

  it("hashes the bytes with a stable SHA-256, the same as node:crypto over the stored bytes", () => {
    const bytes = renderQuotePdf(document());
    const hash = sha256Hex(bytes);
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).toBe(createHash("sha256").update(Buffer.from(bytes)).digest("hex"));
    expect(sha256Hex(renderQuotePdf(document()))).toBe(hash);
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

// Adobe's Helvetica and Helvetica-Bold AFM advance widths (1/1000 em) for ASCII 32 to 126, kept here apart from
// pdf.ts's own tables so the check below does not lean on the code it checks (review F1).
const AFM_REGULAR = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278,
  278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556,
  556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];
const AFM_BOLD = [
  278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333,
  333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722,
  667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611,
  611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584,
];

/** Every text run a textPdf page draws: its font, size, start x and text, with the right edge measured from the AFM. */
function runs(bytes: Uint8Array) {
  const raw = Buffer.from(bytes).toString("latin1");
  return [...raw.matchAll(/BT \/(F1|F2) ([\d.]+) Tf ([\d.]+) ([\d.]+) Td \(((?:\\[0-7]{3}|\\.|[^\\)])*)\) Tj ET/g)].map((m) => {
    const text = m[5]!.replace(/\\(.)/g, "$1");
    const table = m[1] === "F2" ? AFM_BOLD : AFM_REGULAR;
    const units = [...text].reduce((sum, ch) => {
      const w = table[ch.charCodeAt(0) - 32];
      if (w === undefined) throw new Error(`no AFM width in this test for ${JSON.stringify(ch)}`);
      return sum + w;
    }, 0);
    const size = Number(m[2]);
    const x = Number(m[3]);
    return { text, size, x, right: x + (units * size) / 1000 };
  });
}

const RIGHT_EDGE = 612 - 54;
const squash = (s: string) => s.replace(/\s+/g, "");

describe("the customer quote PDF keeps every line inside the page (review F1)", () => {
  const CAPS = "GUTTERS, DOWNSPOUTS, FASCIA AND SOFFIT REPAIR, SKYLIGHT REPLACEMENT, CHIMNEY MASONRY WORK, WOOD ROT";
  const LONG_EXTRA = "COMPLETE TEAR-OFF OF ALL EXISTING LAYERS WITH DEBRIS REMOVAL AND DUMPSTER";

  it("wraps capitals typed on a customer document so no word runs off the right edge or is lost", () => {
    const result = quoteFromSnapshot(
      freeze(
        { sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() },
        choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: [typed(CAPS)], extras: [{ description: typed(LONG_EXTRA), amount: typed(123_400n) }] }),
      ),
    );
    const doc = customerDocument(result.customer, {
      companyName: entered("WWW MMM WWW ROOFING AND RESTORATION OF THE GREATER SIOUX FALLS METRO AREA", "company record", at),
      propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", at),
      preparedFor: null,
      versionNumber: 1,
      reference: "00000000-0000-4000-8000-000000000001",
      dated: "2026-11-07",
      validUntil: null,
    });
    const bytes = renderQuotePdf(doc);
    const laid = runs(bytes);
    const over = laid.filter((r) => r.right > RIGHT_EDGE);
    expect(over.map((r) => `${r.right.toFixed(1)}: ${r.text}`)).toEqual([]);
    // Nothing is dropped: the PDF holds the same words as documentLines(), in order.
    expect(flat(pdfText(bytes))).toBe(flat(documentLines(doc).map((l) => l.text)));
    expect(flat(pdfText(bytes))).toContain("WOOD ROT");
    expect(flat(pdfText(bytes))).toContain("DUMPSTER: $1,234.00");
  });

  it("breaks W and M runs and a 300-character token at the margin, in every size and weight", () => {
    const token = `https://example.com/${"a".repeat(140)}${"W".repeat(40)}${"m".repeat(100)}`;
    expect(token.length).toBe(300);
    const lines = [
      { text: "W".repeat(150) },
      { text: Array.from({ length: 30 }, () => "MWMW").join(" ") },
      { text: `See ${token} for details` },
      { text: `${"WMW ".repeat(25)}END`, size: 16, bold: true },
      { text: "0123456789 ".repeat(12), size: 14, bold: true },
      { text: `${"M".repeat(130)} small`, size: 8 },
    ];
    const bytes = textPdf("t", lines);
    const laid = runs(bytes);
    expect(laid.filter((r) => r.right > RIGHT_EDGE).map((r) => `${r.right.toFixed(1)}: ${r.text}`)).toEqual([]);
    // Every character is still printed, in order; a word wider than a line is split, never dropped.
    expect(squash(pdfText(bytes).join(""))).toBe(squash(lines.map((l) => l.text).join("")));
    // Lines that fit are not broken early: a short line stays one run.
    expect(pdfText(textPdf("t", [{ text: "Total: $9,250.00" }]))).toEqual(["Total: $9,250.00"]);
  });
});

describe("a customer quote of more than one page (review F25)", () => {
  /** Each page's content stream, in order. */
  const pageStreams = (bytes: Uint8Array) => [...Buffer.from(bytes).toString("latin1").matchAll(/stream\n([\s\S]*?)\nendstream/g)].map((m) => m[1]!);
  const pageText = (stream: string) => pdfText(Buffer.from(stream, "latin1"));
  const REF = "00000000-0000-4000-8000-000000000060";

  function longDocument(sectionCount: number): CustomerDocument {
    const sections = Array.from({ length: sectionCount }, (_, i) => ({ ...MAIN, id: `S${i}`, name: `S${String(i).padStart(2, "0")} slope` }));
    // Each work-not-included line wraps onto two lines, so a page break can fall inside one.
    const work = Array.from({ length: 20 }, (_, i) =>
      typed(`ITEM ${String(i).padStart(2, "0")} gutters, downspouts, fascia and soffit repair, skylight replacement, chimney masonry work and wood rot on the north side`),
    );
    const result = quoteFromSnapshot(freeze({ sections, structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" }, { workNotIncluded: work })));
    return customerDocument(result.customer, {
      companyName: entered("Synthetic Roofing Co", "company record", at),
      propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", at),
      preparedFor: null,
      versionNumber: 4,
      reference: REF,
      dated: "2026-11-07",
      validUntil: "2026-12-07",
    });
  }

  // Section counts that put the first page break at each point of the two-line entries.
  it.each(Array.from({ length: 12 }, (_, i) => 30 + i))("names the version, reference and page on every page, and never splits one entry across pages (%i sections)", (count) => {
    const doc = longDocument(count);
    const streams = pageStreams(renderQuotePdf(doc));
    expect(streams.length).toBeGreaterThan(1);
    streams.forEach((stream, i) => {
      expect(pageText(stream)).toContain(`Version 4 - reference ${REF} - page ${i + 1} of ${streams.length}`);
    });
    // A work-not-included entry's two lines sit on one page: no page starts with the second half of one.
    for (const stream of streams.slice(1)) {
      const body = pageText(stream).filter((t) => !t.startsWith("Version 4 - reference"));
      expect(body[0], "the first line on a later page starts an entry").not.toMatch(/^(masonry|work|wood|chimney|on the|side)/);
    }
    for (const stream of streams) {
      const texts = pageText(stream);
      for (const [i, t] of texts.entries()) if (t.startsWith("ITEM ")) expect(texts[i + 1], `${t} continues on its page`).toBeDefined();
    }
    // The body text is still exactly documentLines(), in order, once the footers are set aside.
    const body = streams.flatMap((s) => pageText(s).filter((t) => !t.startsWith("Version 4 - reference ") || !t.includes(" - page ")));
    expect(flat(body)).toBe(flat(documentLines(doc).map((l) => l.text)));
  });

  it("prints no footer on a one-page quote, so its bytes are as before", () => {
    const text = pdfText(renderQuotePdf(document()));
    expect(text.some((t) => t.includes(" - page "))).toBe(false);
  });
});

describe("an approved version's preview is read back from its stored PDF bytes (review F23)", () => {
  it("gives every laid-out line in order, with its size, weight and the heading gaps, and decodes WinAnsi and escapes", () => {
    const doc = document();
    const bytes = renderQuotePdf(doc);
    const lines = pdfLines(bytes);
    // The same runs pdfText() finds, so nothing is added or dropped, and the same words as documentLines().
    expect(lines.map((l) => l.text)).toEqual(pdfText(bytes));
    expect(flat(lines.map((l) => l.text))).toBe(flat(documentLines(doc).map((l) => l.text)));
    // Each logical line's style carries onto the lines it was laid out as.
    const styled = documentLines(doc).map((l) => ({ text: l.text, size: l.size, bold: l.bold, gap: l.gap }));
    for (const l of styled) {
      const found = lines.find((p) => p.text === l.text);
      expect(found, l.text).toBeDefined();
      expect([found!.size, found!.bold, found!.gap], l.text).toEqual([l.size, l.bold, l.gap]);
    }
    // Escapes and WinAnsi's own characters come back as typed.
    const odd = "Café (north) \\ back – “quoted” … ½";
    expect(pdfLines(textPdf("t", [{ text: odd }])).map((l) => l.text)).toEqual([odd]);
  });

  it("is the stored bytes, not today's layout: a document laid out another way reads back as it was printed", () => {
    // Bytes printed from different lines than documentLines() would give today (a later layout change) read back
    // as printed.
    const printed = [{ text: "Synthetic Roofing Co", size: 16, bold: true }, { text: "Date: November 7, 2026" }, { text: "Terms", size: 12, bold: true, gap: 12 }];
    expect(pdfLines(textPdf("Quote v3", printed))).toEqual(printed.map((l) => (l.size === undefined ? { text: l.text } : l)));
  });
});
