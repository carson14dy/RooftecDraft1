import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

// Design draft 1, Cream, review fix R6 (F33): the install manifest must name the product only ("Rooftec"), never
// a company name typed by hand. The company name comes from GET /api/company (restyle-plan.md "What must not change").

const manifestPath = join(process.cwd(), "public", "manifest.webmanifest");
const raw = readFileSync(manifestPath, "utf8");

describe("manifest carries no typed company name (F33)", () => {
  it("parses as JSON", () => {
    expect(() => JSON.parse(raw)).not.toThrow();
  });

  it("describes the product as Rooftec and names no other company", () => {
    const manifest = JSON.parse(raw) as { name: string; description: string };
    expect(manifest.description).toContain("Rooftec");
    expect(manifest.description).not.toMatch(/deyoung/i);
    expect(raw).not.toMatch(/deyoung/i);
  });
});
