import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { effectiveConstants } from "../src/settings";
import { PRIVATE_COLUMN_NOTE, parseCsv, parsePriceImport, STORE_WEB_LISTING_SOURCE } from "../src/price-import";

const fx = (n: string): string => readFileSync(new URL(`../../../fixtures/price-import/${n}`, import.meta.url), "utf8");
const ALLOWED = { allowedLines: ["SHINGLE", "UNDERLAYMENT", "ROOF_VENT", "COIL_NAILS", "PIPE_BOOT", "NAILS", "LAB-2", "LAB-4", "SHINGLE_COVERAGE"] };

describe("price import parser", () => {
  const valid = parsePriceImport(fx("valid.csv"), ALLOWED);
  const edge = parsePriceImport(fx("edge.csv"), ALLOWED);

  it("reads exact cents and the fixed source", () => {
    expect(valid.fileError).toBeNull();
    expect(valid.rows.map((r) => r.price)).toEqual([
      { known: true, value: 3250n },
      { known: true, value: 8999n },
      { known: false, reason: "price cell empty" },
    ]);
    expect(valid.rows.every((r) => r.source === STORE_WEB_LISTING_SOURCE)).toBe(true);
    expect(valid.rows[0]!.rowNumber).toBe(2);
  });

  it("keeps an empty price cell unknown, never zero", () => {
    const vent = valid.rows[2]!;
    expect(vent.price.known).toBe(false);
    expect(vent.observedOn).toBeNull();
  });

  it("lists private columns by position only and never outputs their values or names", () => {
    expect(valid.privateColumns).toEqual([{ column: 11, note: PRIVATE_COLUMN_NOTE }]);
    expect(edge.privateColumns).toEqual([{ column: 11, note: PRIVATE_COLUMN_NOTE }]);
    for (const p of [valid, edge]) {
      const json = JSON.stringify(p, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
      expect(json).not.toMatch(/PRIVATE-NAME|SECRET-|Private Store Name|private_real_name/i);
    }
  });

  it("tolerates a BOM and handles quoted commas, quotes and newlines", () => {
    const first = edge.rows[0]!;
    expect(first.supplier).toBe("Store One, East");
    expect(first.product).toBe('Test "quoted" shingle\nsecond line');
    expect(parseCsv('﻿a,"b,""c"""\r\n1,2').records).toEqual([["a", 'b,"c"'], ["1", "2"]]);
  });

  it("keeps formula-like text cells as text and skips a formula-like price", () => {
    const nails = edge.rows.find((r) => r.line === "COIL_NAILS");
    expect(nails).toBeUndefined(); // its price cell is a formula: skipped, never evaluated
    expect(edge.skipped.find((s) => s.rowNumber === 3)?.reason).toBe("the price cell reads as text, not a number");
    const f = parsePriceImport("line,supplier,product,price,observed_on\nSHINGLE,=Store,+x,5,2026-11-15\n", ALLOWED);
    expect(f.rows[0]!.supplier).toBe("=Store");
    expect(f.rows[0]!.formulaTextCells).toEqual(["supplier", "product"]);
    expect(f.rows[0]!.price).toEqual({ known: true, value: 500n });
    for (const lead of ["=1", "+1", "-1", "@1", "\t1", "\r1"]) {
      const p = parsePriceImport(`line,price,observed_on\nSHINGLE,"${lead}",2026-11-15\n`, ALLOWED);
      expect(p.rows).toHaveLength(0);
      expect(p.skipped).toHaveLength(1);
    }
  });

  it("refuses LAB-2, LAB-4 and coverage rows even when the caller lists them", () => {
    const refused = edge.refused.map((r) => r.rowNumber);
    expect(refused).toEqual(expect.arrayContaining([5, 6, 7]));
    expect(edge.rows.some((r) => ["LAB-2", "LAB-4", "SHINGLE_COVERAGE"].includes(r.line))).toBe(false);
  });

  it("refuses a row for a line the caller may not change", () => {
    expect(edge.refused.find((r) => r.rowNumber === 8)?.reason).toMatch(/not one your role may change/);
    const none = parsePriceImport(fx("valid.csv"), { allowedLines: [] });
    expect(none.rows).toHaveLength(0);
    expect(none.refused).toHaveLength(3);
  });

  it("lists unreadable rows and goes on with the rest", () => {
    const reasons = Object.fromEntries(edge.skipped.map((s) => [s.rowNumber, s.reason]));
    expect(reasons[9]).toMatch(/different number of cells/);
    expect(reasons[10]).toMatch(/not a date/);
    expect(reasons[11]).toMatch(/source is not store web listing/);
    expect(reasons[12]).toMatch(/needs the day observed/);
    expect(reasons[13]).toMatch(/more than zero/);
    expect(reasons[4]).toMatch(/not a dollar amount/);
    expect(reasons[15]).toMatch(/same line, supplier and product as row 14/);
    expect(edge.rows.map((r) => r.rowNumber)).toEqual([2, 14]);
    expect(edge.rowCount).toBe(14);
  });

  it("is deterministic", () => {
    const again = parsePriceImport(fx("edge.csv"), { allowedLines: [...ALLOWED.allowedLines].reverse() });
    const s = (p: unknown): string => JSON.stringify(p, (_k, v) => (typeof v === "bigint" ? v.toString() : v));
    expect(s(again)).toBe(s(edge));
  });

  it("reports a file it cannot read as a price file", () => {
    expect(parsePriceImport("", ALLOWED).fileError).toMatch(/no header/);
    expect(parsePriceImport("product,price\nx,1\n", ALLOWED).fileError).toMatch(/no line column/);
    expect(parsePriceImport("line,line,price\n", ALLOWED).fileError).toMatch(/twice/);
    const open = parsePriceImport('line,price,observed_on\nSHINGLE,"5,2026-11-15\n', ALLOWED);
    expect(open.skipped).toHaveLength(1);
  });

  it("a custom LAB-5 is not read by the engine yet, so the import refuses LAB-5 (open item)", () => {
    expect(() => effectiveConstants({}, { "LAB-5": "50.00" })).toThrow(/takes no custom value/);
  });
});
