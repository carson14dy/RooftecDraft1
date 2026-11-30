import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// packages/domain is pure functions with no I/O (CLAUDE.md, N18-3): its source may
// import only its own modules.
describe("packages/domain stays pure", () => {
  const dir = new URL("../src/", import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith(".ts"));

  it("has source files", () => expect(files.length).toBeGreaterThan(0));

  for (const file of files) {
    it(`${file} imports only sibling modules`, () => {
      const source = readFileSync(new URL(file, dir), "utf8");
      const specifiers = [...source.matchAll(/(?:from\s+|import\s*\()\s*["']([^"']+)["']/g)].map((m) => m[1]);
      for (const specifier of specifiers) expect(specifier).toMatch(/^\.\//);
    });
  }
});

// Money, pitch, area, quantity and price code is exact bigint arithmetic with an injected clock (S27):
// no floating point, no float parsing or formatting, and no wall clock. photos.ts and leads.ts are
// outside this rule (they handle byte counts and metres, not money or quantities).
describe("exact modules use no floating point and no clock", () => {
  const EXACT = [
    "fixed",
    "units",
    "pitch",
    "quantity",
    "labor",
    "pricing",
    "slope",
    "measurement",
    "recipe",
    "pricebook",
    "settings",
    "warnings",
    "draft",
    "quote",
    "quote-document",
    "canonical",
    "clocks",
    "rules-pack",
    "rules-pack.generated",
    "delivery",
    "agreement",
    "agreement-document",
    "payments",
    "payment-events",
    "payment-document",
    "lien",
    "crew",
    "permit",
    "work-order",
    "change-impact",
    "change-order",
    "change-order-document",
    "internal-figure",
    "costs",
    "materials",
    "readiness",
    "closeout",
    "closeout-document",
    "project-summary",
  ];
  const BANNED: readonly [string, RegExp][] = [
    ["Math.", /\bMath\./],
    ["parseFloat", /\bparseFloat\b/],
    ["Number(", /\bNumber\(/],
    ["toFixed", /\btoFixed\b/],
    ["Date", /\bDate\b/],
  ];

  for (const name of EXACT) {
    it(`${name}.ts`, () => {
      const source = readFileSync(new URL(`../src/${name}.ts`, import.meta.url), "utf8");
      const found = BANNED.filter(([, pattern]) => pattern.test(source)).map(([label]) => label);
      expect(found).toEqual([]);
    });
  }
});
