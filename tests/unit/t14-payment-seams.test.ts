import { describe, expect, it } from "vitest";

import { resolvePaymentSeams } from "../../server/payment-inbound";

// T14 (D9): payment test seams are refused under NODE_ENV=production.

describe("resolvePaymentSeams", () => {
  it("returns an empty object for no seams", () => {
    expect(resolvePaymentSeams(undefined)).toEqual({});
    expect(resolvePaymentSeams({})).toEqual({});
  });

  const given = [{ stopAfter: "received" as const }, { failAfterPaymentInsert: true }, { simulatedProvider: true }];
  for (const seams of given) {
    it(`accepts ${JSON.stringify(seams)} outside production and refuses it in production`, () => {
      const out = resolvePaymentSeams(seams, { NODE_ENV: "test" });
      expect(out).toEqual(seams);
      expect(out).not.toBe(seams);
      expect(() => resolvePaymentSeams(seams, { NODE_ENV: "production" })).toThrow(/test seam/);
    });
  }

  it("lets an empty object through in production", () => {
    expect(resolvePaymentSeams({}, { NODE_ENV: "production" })).toEqual({});
  });
});
