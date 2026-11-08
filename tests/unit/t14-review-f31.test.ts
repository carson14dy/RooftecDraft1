import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { amountText, scheduleSum } from "../../app/components/payments/payments-view";

// T14 review F31: scheduleSum adds cents as integers. A float sum of these vectors would cross a half cent and round to a
// different text, so a Number-arithmetic version fails here; the source check keeps float helpers out of the file.
describe("scheduleSum is exact on cents", () => {
  it("0.10 + 0.20 + 0.30 is 0.60 and matches", () => {
    expect(scheduleSum("0.10", "0.20", "0.30", "0.60")).toEqual({ sum: "0.60", matches: true });
  });
  it("seven-digit amounts with cents match", () => {
    expect(scheduleSum("1234567.01", "0.02", "0.04", "1234567.07")).toEqual({ sum: "1234567.07", matches: true });
  });
  it("100.10 + 200.20 + 300.30 reads exactly 600.60 (a float sum is 600.5999999999999)", () => {
    expect(scheduleSum("100.10", "200.20", "300.30", "600.60")).toEqual({ sum: "600.60", matches: true });
    expect(scheduleSum("100.10", "200.20", "300.30", "600.59")).toEqual({ sum: "600.60", matches: false });
  });
  it("ten-digit amounts: the sum may pass ten digits and still prints exactly; an 11-digit contract is not an amount", () => {
    expect(amountText("9999999999.99")).toBe("9999999999.99");
    expect(amountText("10000000000.00")).toBeNull();
    expect(scheduleSum("9999999999.99", "0.01", "0.01", "9999999999.99")).toEqual({ sum: "10000000000.01", matches: false });
    expect(scheduleSum("9999999999.99", "0.01", "0.01", "10000000000.01")).toBeNull();
    expect(scheduleSum("4999999999.99", "5000000000.00", "0.01", "9999999999.99")).toEqual({ sum: "10000000000.00", matches: false });
  });
  it("a part that is not an amount gives null", () => {
    expect(scheduleSum("", "1.00", "1.00", "2.00")).toBeNull();
    expect(scheduleSum("0.10", "0.20", "0.30", "0")).toBeNull();
  });
  it("payments-view.ts has no float arithmetic", () => {
    const source = readFileSync("app/components/payments/payments-view.ts", "utf8");
    for (const banned of ["Number(", "parseFloat", "toFixed"]) expect(source, banned).not.toContain(banned);
  });
});
