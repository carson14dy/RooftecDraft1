import { describe, expect, it } from "vitest";

import { formatDollars, formatDollarsGrouped } from "../src";

describe("formatDollarsGrouped (display words only)", () => {
  it("writes $, thousands separators and two decimals", () => {
    expect(formatDollarsGrouped(925000n)).toBe("$9,250.00");
    expect(formatDollarsGrouped(100000000n)).toBe("$1,000,000.00");
    expect(formatDollarsGrouped(99900n)).toBe("$999.00");
    expect(formatDollarsGrouped(5n)).toBe("$0.05");
    expect(formatDollarsGrouped(0n)).toBe("$0.00");
    expect(formatDollarsGrouped(-123456n)).toBe("-$1,234.56");
  });
  it("leaves formatDollars (exports, CSV, JSON values) plain", () => {
    expect(formatDollars(925000n)).toBe("9250.00");
  });
});
