import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import {
  CONSTANTS,
  CONSTANTS_VERSION,
  dollars,
  type EngineSettings,
  percent,
  RULES_PACK,
  RULES_PACK_DATA,
  rulesPackCanonical,
  rulesPackFromData,
  settingsFromConstants,
} from "@rooftec/domain/server";

import { createApi } from "../../server/api";
import { resolveEngineSettings } from "../../server/draft-quote";
import { sha256Hex } from "../../server/quote-pdf";
import { resolveRulesPack } from "../../server/rules-pack";

// D9: synthetic settings reach the app only through createApi(..., { engineSettings }) in tests. Their version
// starts with "synthetic-", they are refused under NODE_ENV=production, and the server never passes them.

const real = settingsFromConstants();
const synthetic: EngineSettings = { ...real, version: "synthetic-seam", waste: percent("10") };

describe("the engine-settings seam (D9)", () => {
  it("refuses synthetic settings under NODE_ENV=production, in createApi before anything is built", () => {
    expect(() => resolveEngineSettings(synthetic, { NODE_ENV: "production" })).toThrow(/production/);
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      // The database and auth are never touched: the check comes first.
      expect(() => createApi({} as never, {} as never, { engineSettings: synthetic })).toThrow(/production/);
    } finally {
      process.env.NODE_ENV = before;
    }
  });

  it("refuses settings whose version does not start with synthetic-", () => {
    expect(() => resolveEngineSettings({ ...synthetic, version: "0.5" }, { NODE_ENV: "test" })).toThrow(/synthetic-/);
    expect(() => resolveEngineSettings({ ...synthetic, version: CONSTANTS_VERSION }, {})).toThrow(/synthetic-/);
    expect(() => createApi({} as never, {} as never, { engineSettings: { ...synthetic, version: "real" } })).toThrow(/synthetic-/);
  });

  it("refuses a synthetic margin below 0% or of 100% or more, as the constants page and freezeQuote() do (PRC-6, PRC-9)", () => {
    expect(() => resolveEngineSettings({ ...synthetic, margin: -1n }, { NODE_ENV: "test" })).toThrow(new RangeError("A margin below 0% is rejected (PRC-6)"));
    expect(() => resolveEngineSettings({ ...synthetic, margin: percent("100") }, { NODE_ENV: "test" })).toThrow(/PRC-9/);
    expect(resolveEngineSettings({ ...synthetic, margin: 0n }, { NODE_ENV: "test" }).margin).toBe(0n);
  });

  it("takes synthetic settings outside production, and the constants page otherwise", () => {
    expect(resolveEngineSettings(synthetic, { NODE_ENV: "test" })).toBe(synthetic);
    expect(resolveEngineSettings(undefined, { NODE_ENV: "production" })).toEqual(real);
  });

  it("is never used by the server itself", () => {
    for (const file of ["server/app.ts", "server/index.js", "server/cli.js"]) {
      const source = readFileSync(new URL(`../../${file}`, import.meta.url), "utf8");
      expect(source, file).not.toContain("engineSettings");
      expect(source, file).not.toContain("rulesPack");
    }
  });

  it("reads the constants page as it is: recorded lines as recorded, unset lines as null", () => {
    expect(real.version).toBe(CONSTANTS.version);
    expect(real.version).toBe(CONSTANTS_VERSION);
    expect(real.laborRates.perSquare).toBe(dollars(CONSTANTS["LAB-1"]));
    expect(real.laborRates.addOnPerSquare).toBe(dollars(CONSTANTS["LAB-3"]));
    expect(real.laborRates.schedule).toEqual({ threshold: CONSTANTS["LAB-2"], firstBandUpper: CONSTANTS["LAB-4"] });
    expect(real.basePerSquare).toEqual({ cash: dollars(CONSTANTS["PRC-1"]), insurance: dollars(CONSTANTS["PRC-2"]) });
    expect(real.durationSqFtPerBundle).toBe(CONSTANTS["MAT-2"]);
    expect(real.productLine).toBe(CONSTANTS["MAT-1"]);
    expect(real.storeLabel).toBe(CONSTANTS["MAT-3"]);
    // Unset on the page, so null here: nothing invented.
    expect(CONSTANTS["PRC-3"]).toBeNull();
    expect(real.pitchAddOnPerSquare).toBeNull();
    expect(CONSTANTS["QTY-3"]).toBeNull();
    expect(real.waste).toBeNull();
    expect(CONSTANTS["QTY-6"]).toBeNull();
    expect(real.twoModeTolerance).toBeNull();
    expect(CONSTANTS["MAT-4"]).toBeNull();
    expect(real.storeRef).toBeNull();
    expect(CONSTANTS["MAT-7"]).toBeNull();
    expect(real.staleAfterHours).toBeNull();
    expect([real.overhead, real.margin, real.marginFloor]).toEqual([null, null, null]);
  });
});

// T13: a synthetic rules pack (for example one with a set mail grace, CLK-6) reaches the app the same way, and only in tests.
describe("the rules-pack seam (D9, T13)", () => {
  const synthetic = rulesPackFromData({ ...(RULES_PACK_DATA as Record<string, unknown>), version: "synthetic-seam", "CLK-6": { graceHours: "48" } }, { allowSynthetic: true });

  it("refuses a synthetic pack under NODE_ENV=production, in createApi before anything is built", () => {
    expect(() => resolveRulesPack(synthetic, { NODE_ENV: "production" })).toThrow(/production/);
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      expect(() => createApi({} as never, {} as never, { rulesPack: synthetic })).toThrow(/production/);
    } finally {
      process.env.NODE_ENV = before;
    }
  });

  it("refuses a pack whose version does not start with synthetic-", () => {
    expect(() => resolveRulesPack({ ...synthetic, version: "0.1" }, { NODE_ENV: "test" })).toThrow(/synthetic-/);
  });

  it("takes the synthetic pack in tests and the constants page's pack otherwise, each with the SHA-256 of its canonical text", () => {
    expect(resolveRulesPack(synthetic, { NODE_ENV: "test" })).toEqual({ pack: synthetic, sha256: sha256Hex(rulesPackCanonical(synthetic)) });
    const real = resolveRulesPack(undefined, { NODE_ENV: "production" });
    expect(real.pack).toBe(RULES_PACK);
    expect(real.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(real.pack.mailGraceHours).toBeNull();
    expect(real.pack.counsel).toBe("pending counsel");
  });
});
