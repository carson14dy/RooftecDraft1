import { describe, expect, it } from "vitest";

import { toCsv } from "../../server/export";

// A43 review: a typed text that begins like a spreadsheet formula is kept as it is in the database and neutralised in the export with a leading single quote.
describe("the export's CSV cells", () => {
  it("puts a single quote before a text that starts with =, +, -, @, tab or carriage return", () => {
    const rows = [{ a: "=1+1", b: "+cmd|' /C calc'!A0", c: "-2+3", d: "@SUM(A1)", e: "\tx", f: "\rx" }];
    const out = toCsv(["a", "b", "c", "d", "e", "f"], rows).split("\r\n")[1]!;
    expect(out.startsWith("'=1+1,'+cmd|' /C calc'!A0,'-2+3,'@SUM(A1),'\tx,\"'\rx\"")).toBe(true);
  });

  it("leaves numbers, negative amounts, a phone's plus, dates and ordinary text as they are", () => {
    const rows = [{ a: -5, b: "-500", c: "+16055550123", d: "12.50", e: new Date("2026-12-01T00:00:00Z"), f: "West store", g: null, h: { x: "=1" } }];
    expect(toCsv(["a", "b", "c", "d", "e", "f", "g", "h"], rows).split("\r\n")[1]).toBe('-5,-500,+16055550123,12.50,2026-12-01T00:00:00.000Z,West store,,"{""x"":""=1""}"');
  });
});
