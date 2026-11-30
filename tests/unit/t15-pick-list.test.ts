import { NUMBER_NOT_ASSIGNED, known, pickListCsv, unknown, type Warning } from "@rooftec/domain";
import { describe, expect, it } from "vitest";

import { pickListFromLines, renderPickListPdf } from "../../server/pick-list";
import { pdfLines } from "../../server/pdf";

// T15 (FX06, FX08, C.7): the pick list is quantities only. Synthetic values.

const warning = (code: string, message: string): Warning => ({ code: code as Warning["code"], constant: null, message });
const W = [warning("waste-unset", "Waste is not set (QTY-3)."), warning("area-missing", "Area is missing for section A.")];

const LINES = [
  { key: "shingles", label: "Shingles", sku: "SYN-100", unit: "bundle", units: known(84n) },
  { key: "starter", label: "Starter", sku: null, unit: "bundle", units: unknown("waste factor unset for starter (QTY-3)") },
  { key: "vents", label: "=Vent", sku: "SYN-9", unit: "each", units: unknown("no coverage entered") },
];

describe("T15: the pick list", () => {
  it("keeps the warnings in order, carries no price key, and has the unassigned number", () => {
    const p = pickListFromLines(LINES, W);
    expect(p.number).toBe(NUMBER_NOT_ASSIGNED);
    expect(p.warnings.map((x) => x.code)).toEqual(["waste-unset", "area-missing"]);
    expect(p.lines.map((l) => l.key)).toEqual(["shingles", "starter", "vents"]);
    expect(JSON.stringify(p, (_k, v) => (typeof v === "bigint" ? v.toString() : v))).not.toMatch(/unitPrice|cents|\$/);
  });

  it("the PDF prints quantities, names an unknown quantity's constant, and never a dollar sign", () => {
    const text = pdfLines(renderPickListPdf(pickListFromLines(LINES, W))).map((l) => l.text);
    const all = text.join("\n");
    expect(text[0]).toBe("Pick list");
    expect(all).toContain(NUMBER_NOT_ASSIGNED);
    expect(all).toContain("Shingles - SYN-100 - 84 bundle");
    expect(all).toContain("Starter - no SKU - unknown (QTY-3)");
    expect(all).toContain("=Vent - SYN-9 - unknown");
    expect(all).toContain("Warnings");
    expect(all.indexOf("Waste is not set (QTY-3).")).toBeLessThan(all.indexOf("Area is missing for section A."));
    expect(all).not.toContain("$");
  });

  it("the same pick list gives the same bytes, and the CSV is the domain's", () => {
    const a = renderPickListPdf(pickListFromLines(LINES, W));
    const b = renderPickListPdf(pickListFromLines(LINES, W));
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    const csv = pickListCsv(pickListFromLines(LINES, W));
    expect(csv.startsWith("line,sku,unit,quantity\r\n")).toBe(true);
    expect(csv).toContain("'=Vent");
    expect(csv).not.toContain("$");
  });
});
