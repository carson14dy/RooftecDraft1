import { describe, expect, it } from "vitest";

import { csvCell, toCsvRow } from "../src/csv";

describe("A47 CSV cells", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("a cell starting with %j gets a leading apostrophe", (s) => {
    expect(csvCell(s).replace(/^"|"$/g, "")).toBe(`'${s}`);
  });

  it("leaves ordinary cells alone and writes unknown as empty, not 0", () => {
    expect(csvCell("12 Elm St")).toBe("12 Elm St");
    expect(csvCell("a=b")).toBe("a=b");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(0)).toBe("0");
  });

  it("quotes per RFC 4180: comma, quote, line feed and carriage return", () => {
    expect(csvCell("a,b")).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell("a\nb")).toBe('"a\nb"');
    expect(csvCell("a\r\nb")).toBe('"a\r\nb"');
    // The escape comes first, then the quoting.
    expect(csvCell('=HYPERLINK("x","y")')).toBe(`"'=HYPERLINK(""x"",""y"")"`);
  });

  it("joins a row with commas", () => {
    expect(toCsvRow(["P-1001", null, "=x", 5, true])).toBe("P-1001,,'=x,5,true");
  });

  it("a negative number or bigint stays a number (owner6: signed cents); a typed text that starts with a minus is still escaped", () => {
    expect(csvCell(-300000n)).toBe("-300000");
    expect(csvCell(-5)).toBe("-5");
    expect(csvCell("-300000")).toBe("'-300000");
    expect(toCsvRow([-1n, "-1", 0n])).toBe("-1,'-1,0");
  });
});
