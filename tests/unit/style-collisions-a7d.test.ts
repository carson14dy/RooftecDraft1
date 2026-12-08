// A7d's style-collision report (plan 4.1, A7d: "style-collision report"), written by tools/port/style-collisions.mjs
// (A7a's tool) for the Tools, TeamHub, TeamHub-Customers, TeamHub-People, CustomerDrawer and Index sheets. The committed
// report must be what the generated sheets give now, and each page sheet must be loaded alone in a document.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module of the port tools, without type declarations
import { collisions, report } from "../../tools/port/style-collisions.mjs";

const ROOT = join(import.meta.dirname, "../..");
const A7D = ["Tools", "TeamHub", "TeamHub-Customers", "TeamHub-People", "CustomerDrawer", "Index"];

type Fact = { page: string; rules: number; overrides: { sel: string }[]; others: { other: string; differ: string[] }[] };

describe("the style-collision report (A7d)", () => {
  it("is current: docs/tasks/A7d-style-collisions.md is what the sheets give now", () => {
    expect(readFileSync(join(ROOT, "docs/tasks/A7d-style-collisions.md"), "utf8")).toBe(report(A7D, "A7d", "tests/unit/style-collisions-a7d.test.ts"));
  });

  it("covers the six artboards, each with a sheet of its own", () => {
    const facts = collisions(A7D) as Fact[];
    expect(facts.map((f) => f.page)).toEqual(A7D);
    for (const f of facts) expect(f.rules, f.page).toBeGreaterThan(50);
  });

  it("finds the selectors Tools and Index write with different rules: they are never in one document", () => {
    const [tools] = collisions(A7D) as Fact[];
    const index = tools!.others.find((o) => o.other === "Index")!;
    expect(index.differ.length).toBeGreaterThan(0);
    const screen = readFileSync(join(ROOT, "app/sample/screen.tsx"), "utf8");
    expect(screen.match(/createElement\("link"\)/g)).toHaveLength(1);
  });
});
