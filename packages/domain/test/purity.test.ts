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
