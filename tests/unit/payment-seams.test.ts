import { dollars, percent } from "@rooftec/domain";
import { afterEach, describe, expect, it } from "vitest";

import { createApi } from "../../server/api";
import { realPayments, SYNTHETIC_CAP_ON, syntheticPayments } from "../integration/quote-helpers";

// T14 (D9): the payment test seams on createApi are refused under NODE_ENV=production, before anything is built.

describe("createApi payment seams", () => {
  const before = process.env.NODE_ENV;
  afterEach(() => {
    if (before === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = before;
  });

  const given = {
    "simulatedProvider": { paymentSeams: { simulatedProvider: true } },
    "stopAfter": { paymentSeams: { stopAfter: "received" as const } },
    "a synthetic deposit rule": { paymentSettings: syntheticPayments("seam", { depositRule: SYNTHETIC_CAP_ON }) },
    "a synthetic CLK-9": { paymentSettings: syntheticPayments("seam", { lienDays: 120n }) },
  };
  for (const [name, options] of Object.entries(given)) {
    it(`refuses ${name} in production`, () => {
      process.env.NODE_ENV = "production";
      expect(() => createApi({} as never, {} as never, options)).toThrow(/test seam/);
    });
  }

  it("a payment-settings seam without a synthetic version is refused outside production", () => {
    process.env.NODE_ENV = "test";
    expect(() => createApi({} as never, {} as never, { paymentSettings: { ...realPayments, depositRule: { cap: "on", percent: percent("10"), maxCents: dollars("1") } } })).toThrow(/synthetic-/);
  });
});
