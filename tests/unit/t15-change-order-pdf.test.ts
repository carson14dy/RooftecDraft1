import { buildChangeOrder, entered } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { renderChangeOrderPdf } from "../../server/change-order-pdf";
import { pdfLines } from "../../server/pdf";

// T15 (section 8, R8, C.2): the change-order PDF. Synthetic values only.

const AT = "2026-11-08T15:00:00Z";
const e = <T,>(v: T) => entered(v, "synthetic", AT);
const S49 = { legalName: e("Synthetic Roofing Co"), address: e("1 Synthetic Way, Sioux Falls, SD 57104"), cityLicense: null, exciseLicense: null };

const doc = () =>
  buildChangeOrder({
    s49: S49,
    customer: e("Pat Example"),
    property: e("100 Example Ave, Sioux Falls, SD 57104"),
    agreementOn: "2026-11-01",
    versionNumber: 1,
    reason: e("The customer added a skylight flashing."),
    lines: [{ text: e("Skylight flashing"), cents: e(120_000n) }],
    scope: ["Main roof"],
    totals: { old: 1_000_000n, next: 1_120_000n },
    workNotIncluded: [e("Interior drywall repair")],
    validUntil: null,
  });

describe("T15: change-order PDF", () => {
  it("prints the three totals, the unset lines and the pending-counsel label, and nothing internal", () => {
    const bytes = renderChangeOrderPdf(doc());
    expect(Buffer.from(bytes).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    const text = pdfLines(bytes).map((l) => l.text).join("\n");
    for (const s of ["Old contract: $10,000.00", "This change: $1,200.00", "New contract total: $11,200.00", "Valid until: not set", "Number: not yet assigned", "pending counsel", "Change order - page 1 of 1"]) {
      expect(text).toContain(s);
    }
    for (const s of ["simulated", "MNY-", "CLK-", "NUM-", "cost", "margin"]) expect(text.toLowerCase()).not.toContain(s.toLowerCase());
  });

  it("the same document gives the same bytes", () => {
    expect(Buffer.from(renderChangeOrderPdf(doc())).equals(Buffer.from(renderChangeOrderPdf(doc())))).toBe(true);
  });
});
