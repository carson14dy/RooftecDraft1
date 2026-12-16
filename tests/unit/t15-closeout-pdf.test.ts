import { buildCompletionCertificate, buildWarranty, entered } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { renderCompletionCertificatePdf, renderWarrantyPdf } from "../../server/closeout-pdf";
import { pdfLines } from "../../server/pdf";

// T15 (section 8, R8): the certificate and warranty PDFs. Synthetic values only.

const AT = "2026-11-08T15:00:00Z";
const e = <T,>(v: T) => entered(v, "synthetic", AT);
const S49 = { legalName: e("Synthetic Roofing Co"), address: e("1 Synthetic Way, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };
const text = (bytes: Uint8Array) => pdfLines(bytes).map((l) => l.text).join("\n");

const certificate = () =>
  buildCompletionCertificate({
    s49: S49,
    customer: e("Pat Example"),
    property: e("100 Example Ave, Sioux Falls, SD 57104"),
    contractVersion: 1,
    changeOrders: [2],
    physicalCompletionOn: "2026-11-05",
    scope: ["Main roof"],
  });

const warranty = (over: { laborYears?: number | null; registrationNumber?: string | null } = {}) =>
  buildWarranty({
    s49: S49,
    customer: e("Pat Example"),
    property: e("100 Example Ave, Sioux Falls, SD 57104"),
    laborYears: over.laborYears === undefined ? 7 : over.laborYears,
    startsOn: "2026-11-05",
    product: e("Synthetic Shingle"),
    color: e("Charcoal"),
    squares: "24.50",
    registrationNumber: over.registrationNumber === undefined || over.registrationNumber === null ? null : e(over.registrationNumber),
  });

describe("T15: closeout PDFs", () => {
  it("the certificate says completion is not payment, ends pending counsel, and prints no money or internal word", () => {
    const bytes = renderCompletionCertificatePdf(certificate());
    expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const t = text(bytes);
    for (const s of ["Completion is not payment.", "pending counsel", "Certificate of completion - page 1 of 1"]) expect(t).toContain(s);
    expect(t).not.toContain("$");
    for (const s of ["simulated", "MNY-", "CLK-", "NUM-"]) expect(t.toLowerCase()).not.toContain(s.toLowerCase());
  });

  it("a warranty with no labor years is not generated, never given a default; a number prints only when given", () => {
    expect(() => warranty({ laborYears: null })).toThrow("Warranty: labor years not set");
    const t = text(renderWarrantyPdf(warranty()));
    expect(t).toContain("Labor warranty: 7 years");
    expect(t).not.toContain("Manufacturer registration number");
    expect(t).toContain("pending counsel");
    expect(t).toContain("Warranty - page 1 of 1");
    expect(text(renderWarrantyPdf(warranty({ laborYears: 10 })))).toContain("Labor warranty: 10 years");
    expect(text(renderWarrantyPdf(warranty({ registrationNumber: "REG-SYN-77" })))).toContain("Manufacturer registration number: REG-SYN-77");
    for (const s of ["simulated", "MNY-", "CLK-", "NUM-"]) expect(t.toLowerCase()).not.toContain(s.toLowerCase());
  });

  it("a sample job's certificate and warranty print the SAMPLE line first; a real job's print none", () => {
    const NOTE = "SAMPLE prices (synthetic test note)";
    expect(text(renderCompletionCertificatePdf(certificate(), NOTE)).split("\n")[0]).toBe(NOTE);
    expect(text(renderWarrantyPdf(warranty(), NOTE)).split("\n")[0]).toBe(NOTE);
    expect(text(renderCompletionCertificatePdf(certificate()))).not.toContain("SAMPLE");
    expect(text(renderWarrantyPdf(warranty()))).not.toContain("SAMPLE");
  });

  it("the same document gives the same bytes", () => {
    expect(Buffer.from(renderCompletionCertificatePdf(certificate())).equals(Buffer.from(renderCompletionCertificatePdf(certificate())))).toBe(true);
    expect(Buffer.from(renderWarrantyPdf(warranty())).equals(Buffer.from(renderWarrantyPdf(warranty())))).toBe(true);
  });
});
