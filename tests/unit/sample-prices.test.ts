import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

import { DURATION_RECIPE, HUNDRED_PERCENT, RECIPE_LINE_KEYS, draftQuote } from "@rooftec/domain";
import { CONSTANTS } from "@rooftec/domain/server";
import { describe, expect, it } from "vitest";

import { SAMPLE_PRICES, SAMPLE_PRICES_NOTE, SAMPLE_SETTINGS_VERSION, projectIsSample, sampleEngineSettings, settingsOfProject, settingsOfVersion } from "../../server/sample-prices";

// Sample 2c (Carson, 2026-12-16: SAMPLE prices): the resolver and the sample set. Synthetic values only.

const client = (sample: boolean | null) => ({ query: async () => ({ rows: sample === null ? [] : [{ sample }] }) }) as never;
const real = { ...sampleEngineSettings(), version: "real-stand-in" };

describe("the sample settings", () => {
  const s = sampleEngineSettings();
  it("carry the sample version and are self-contained (no unset line the draft needs)", () => {
    expect(s.version).toBe(SAMPLE_SETTINGS_VERSION);
    expect(s.version.startsWith("sample-")).toBe(true);
    for (const k of ["waste", "overhead", "margin", "marginFloor", "overheadOverrideMax", "pitchAddOnPerSquare", "priceHoldDays", "staleAfterHours"] as const) expect(s[k], k).not.toBeNull();
  });
  it("hold PRC-9 and PRC-6: a margin from 0% up to, not including, 100%", () => {
    expect(s.margin! >= 0n && s.margin! < HUNDRED_PERCENT).toBe(true);
    expect(s.marginFloor! >= 0n && s.marginFloor! < HUNDRED_PERCENT).toBe(true);
  });
  it("are not Carson's recorded rates (no sample number equals a constants.md rate)", () => {
    const text = (n: bigint) => (Number(n) / 100).toFixed(2);
    expect(text(s.basePerSquare.cash)).not.toBe(CONSTANTS["PRC-1"]);
    expect(text(s.basePerSquare.insurance)).not.toBe(CONSTANTS["PRC-2"]);
    expect(text(s.laborRates.perSquare)).not.toBe(CONSTANTS["LAB-1"]);
    expect(text(s.laborRates.addOnPerSquare)).not.toBe(CONSTANTS["LAB-3"]);
  });
  it("name a price for every recipe line, each a round whole-dollar amount in the line's own package unit", () => {
    expect(Object.keys(SAMPLE_PRICES).sort()).toEqual([...RECIPE_LINE_KEYS].sort());
    for (const line of DURATION_RECIPE.lines) {
      expect(SAMPLE_PRICES[line.key].unit).toBe(line.packageUnit);
      expect(SAMPLE_PRICES[line.key].price).toMatch(/^[1-9][0-9]*\.00$/);
      expect(SAMPLE_PRICES[line.key].coverage === null).toBe(line.conversion === "MAT-2");
    }
  });
  it("price an empty roof without throwing (the engine accepts the shape)", () => {
    expect(() => draftQuote({ sections: [], structures: [], products: {}, nowMs: 0n }, s)).not.toThrow();
  });
});

describe("the resolver", () => {
  it("gives a sample project the sample set and any other project what the real reader gives", async () => {
    expect((await settingsOfProject(client(true), "p", async () => real)).version).toBe(SAMPLE_SETTINGS_VERSION);
    expect((await settingsOfProject(client(false), "p", async () => real)).version).toBe("real-stand-in");
  });
  it("treats a project it cannot find as not a sample (a real job never reads a sample row)", async () => {
    expect(await projectIsSample(client(null), "missing")).toBe(false);
    expect((await settingsOfProject(client(null), "missing", async () => real)).version).toBe("real-stand-in");
  });
  it("answers a version by its project's tag", async () => {
    expect((await settingsOfVersion(client(true), "v", async () => real)).version).toBe(SAMPLE_SETTINGS_VERSION);
    expect((await settingsOfVersion(client(false), "v", async () => real)).version).toBe("real-stand-in");
    expect((await settingsOfVersion(client(null), "v", async () => real)).version).toBe("real-stand-in");
  });
});

// The guard: one resolver reads settings and products for a job, so no job's price can bypass the sample branch.
function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) {
      if (name !== "node_modules") yield* sources(path);
    } else if (/\.(ts|tsx|mjs|js)$/.test(name) && !name.endsWith(".d.ts")) yield path;
  }
}
const root = new URL("../..", import.meta.url).pathname;
const callers = (pattern: RegExp, skip: (rel: string) => boolean) =>
  ["server", "app", "scripts", "workers"].filter((d) => existsSync(join(root, d))).flatMap((d) => [...sources(join(root, d))]).map((p) => p.slice(root.length)).filter((rel) => !skip(rel) && pattern.test(readFileSync(join(root, rel), "utf8")));

describe("no job price bypasses the resolver", () => {
  it("settingsFromConstants( is called only by the settings readers (server/settings.ts, the global resolveEngineSettings in server/draft-quote.ts) and its own definition", () => {
    expect(callers(/\bsettingsFromConstants\(/, () => false).sort()).toEqual(["server/draft-quote.ts", "server/settings.ts"]);
  });
  it("loadProducts( is called only by the price-book routes (server/pricebook.ts, server/pricebook-import.ts, always sample: false or \"any\") and the pricing reader (server/draft-quote.ts)", () => {
    expect(callers(/\bloadProducts\(/, () => false).sort()).toEqual(["server/draft-quote.ts", "server/pricebook-import.ts", "server/pricebook.ts"]);
  });
  it("loadPricingInputs( and settingsFor( always name a project (no one-argument call)", () => {
    for (const rel of callers(/\b(settingsFor|loadPricingInputs|effectiveEngineSettings)\(/, () => false)) {
      const text = readFileSync(join(root, rel), "utf8");
      for (const m of text.matchAll(/\b(settingsFor|effectiveEngineSettings)\(c\)/g)) throw new Error(`${rel}: ${m[0]} names no project`);
      for (const m of text.matchAll(/\bloadPricingInputs\(c, (?!projectId|project\.id|r\.project_id)/g)) throw new Error(`${rel}: ${m[0]} names no project`);
    }
  });
});

describe("the shared PDF writer's SAMPLE line", () => {
  const lines = [{ text: "Change order", size: 14, bold: true }, { text: "Total: $100.00" }];
  it("prints the notice first for a sample paper and changes nothing without it", async () => {
    const { textPdf, pdfLines } = await import("../../server/pdf");
    const plain = textPdf("Change order", lines);
    const sample = textPdf("Change order", lines, { sampleNote: SAMPLE_PRICES_NOTE });
    expect(pdfLines(sample).map((l) => l.text)).toEqual([SAMPLE_PRICES_NOTE, "Change order", "Total: $100.00"]);
    expect(pdfLines(plain).map((l) => l.text)).toEqual(["Change order", "Total: $100.00"]);
    expect(Buffer.from(textPdf("Change order", lines, {}))).toEqual(Buffer.from(plain));
  });
});
