// A8a's style-collision report (plan 4.1, A8a: the generated screens and page styles), written by
// tools/port/style-collisions.mjs (A7a's tool) for the SignIn, Document and Customer-Link sheets. The committed report
// must be what the generated sheets give now, and each page sheet must be loaded alone in a document.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module of the port tools, without type declarations
import { collisions, report } from "../../tools/port/style-collisions.mjs";

const ROOT = join(import.meta.dirname, "../..");
const A8A = ["SignIn", "Document", "Customer-Link"];

type Fact = { page: string; rules: number; overrides: { sel: string }[]; others: { other: string; differ: string[] }[] };

describe("the style-collision report (A8a)", () => {
  it("is current: docs/tasks/A8a-style-collisions.md is what the sheets give now", () => {
    expect(readFileSync(join(ROOT, "docs/tasks/A8a-style-collisions.md"), "utf8")).toBe(report(A8A, "A8a", "tests/unit/style-collisions-a8a.test.ts"));
  });

  it("covers the three artboards, each with a sheet of its own", () => {
    const facts = collisions(A8A) as Fact[];
    expect(facts.map((f) => f.page)).toEqual(A8A);
    for (const f of facts) expect(f.rules, f.page).toBeGreaterThan(10);
  });

  it("is loaded one sheet per document: the sample screen adds a single page link", () => {
    const screen = readFileSync(join(ROOT, "app/sample/screen.tsx"), "utf8");
    expect(screen.match(/createElement\("link"\)/g)).toHaveLength(1);
  });
});
