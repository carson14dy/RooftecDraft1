import { describe, expect, it } from "vitest";

import { hasLongDigitRun } from "@rooftec/domain";

import { key } from "../integration/quote-helpers";

// The integration tests' idempotency keys must never trip the card-number guard (12 or more digits in a row), which made t14-ledger-api
// test 13 fail about once in a hundred runs (run 46304080483). A key never holds a run of four digits.
describe("the test idempotency key", () => {
  it("never holds four digits in a row, and never trips the card-number guard, in 10,000 keys", () => {
    const seen = new Set<string>();
    for (let i = 0; i < 10_000; i += 1) {
      const k = key("pay");
      expect(k).not.toMatch(/[0-9]{4}/);
      expect(hasLongDigitRun(k)).toBe(false);
      expect(k).toMatch(/^pay-[0-9a-fx]{21}$/);
      seen.add(k);
    }
    expect(seen.size).toBe(10_000);
  });
  it("keeps the idempotency key length the routes accept (8 to 200)", () => {
    expect(key().length).toBeGreaterThanOrEqual(8);
    expect(key("a-long-prefix").length).toBeLessThanOrEqual(200);
  });
});
