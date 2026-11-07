import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  type CustomerDocument,
  WINANSI_EXTRA,
  customerDocument,
  documentFromCanonical,
  documentLines,
  documentToCanonical,
  entered,
  quoteFromSnapshot,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { MAIN, ZEROS, choices, freeze } from "../../packages/domain/test/quote-input";
import { WINANSI_EXTRA as PDF_WINANSI_EXTRA, textPdf } from "../../server/pdf";
import { renderQuotePdf, sha256Hex } from "../../server/quote-pdf";
import { flat, pdfText } from "../pdf-text";

// The customer PDF is deterministic (T12, plan section 4): the same document gives the same bytes in any time
// zone, locale or process, with no creation date, and its text is exactly documentLines(). The hash covers the
// stored bytes, so it is stable. Synthetic inputs only.

const at = "2026-11-07T15:00:00Z";
function document(): CustomerDocument {
  const result = quoteFromSnapshot(freeze({ sections: [MAIN], structures: [ZEROS], settings: settingsFromConstants() }, choices({ mode: "direct-rate", basis: "cash" })));
  return customerDocument(result.customer, {
    companyName: entered("Synthetic Roofing Co", "company record", at),
    propertyText: entered("100 Example Ave, Sioux Falls, SD 57104", "property record", at),
    preparedFor: entered("Synthetic Person", "primary project contact", at),
    versionNumber: 3,
    reference: "00000000-0000-4000-8000-000000000003",
    dated: "2026-11-07",
    validUntil: "2026-12-07",
  });
}

/** Renders the same lines in a separate Node process with another time zone and locale. */
function renderElsewhere(doc: CustomerDocument, env: Record<string, string>): Buffer {
  const script = `
    import { textPdf } from "./server/pdf.ts";
    let input = "";
    process.stdin.on("data", (c) => (input += c));
    process.stdin.on("end", () => {
      const { title, lines } = JSON.parse(input);
      process.stdout.write(Buffer.from(textPdf(title, lines)).toString("base64"));
    });`;
  const run = spawnSync(process.execPath, ["--input-type=module", "--no-warnings", "-e", script], {
    cwd: process.cwd(),
    input: JSON.stringify({ title: `Quote v${doc.heading.version}`, lines: documentLines(doc) }),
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
    const elsewhere = renderElsewhere(doc, { TZ: "Pacific/Kiritimati", LANG: "de_DE.UTF-8", LC_ALL: "de_DE.UTF-8" });
    expect(elsewhere.equals(a)).toBe(true);
    const another = renderElsewhere(doc, { TZ: "America/Chicago", LANG: "C" });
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
