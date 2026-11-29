// The style-collision report (plan 4.1, A7a: "style-collision report"; tools/port/style-collisions.mjs). The committed
// report must be what the generated sheets give now, and the tool must find each kind of meeting it reports.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

// @ts-expect-error: a plain ES module of the port tools, without type declarations
import { A7A, collisions, cssRules, REPORT, report } from "../../tools/port/style-collisions.mjs";

const ROOT = join(import.meta.dirname, "../..");

type Fact = { page: string; rules: number; overrides: { sel: string }[]; repeats: { sel: string }[]; inContext: { cls: string; n: number }[]; others: { other: string; differ: string[] }[] };

describe("the style-collision report (A7a)", () => {
  it("is current: docs/tasks/A7a-style-collisions.md is what the sheets give now", () => {
    expect(readFileSync(REPORT, "utf8")).toBe(report());
  });

  it("covers A7a's three artboards", () => {
    expect(A7A).toEqual(["Artboard-brj7", "Reports", "Settings"]);
    const facts = collisions(A7A) as Fact[];
    expect(facts.map((f) => f.page)).toEqual(A7A);
    for (const f of facts) expect(f.rules, f.page).toBeGreaterThan(50);
  });

  it("reads rules inside @media with their context, and splits a selector list only on its top-level commas", () => {
    const rules = cssRules('/* x */ .a,.b{color:red} @media (max-width:600px){.a:is(.c,.d){margin:0}} [data-x="1,2"]{top:0}');
    expect(rules).toEqual([
      [".a", "color:red"],
      [".b", "color:red"],
      ["@media (max-width:600px) .a:is(.c,.d)", "margin:0"],
      ['[data-x="1,2"]', "top:0"],
    ]);
  });

  it("finds a page sheet's selector that another page sheet gives a different rule, and a shared class a page rule styles", () => {
    const facts = collisions(A7A) as Fact[];
    const reports = facts.find((f) => f.page === "Reports")!;
    // Reports and Settings both write `.pg-hd` (the page head), each with its own rule.
    const css = (p: string) => readFileSync(join(ROOT, "app/styles/pages", p + ".css"), "utf8");
    const rule = (p: string, sel: string) => (cssRules(css(p)) as [string, string][]).filter(([s]) => s === sel).map(([, b]) => b).join(";");
    const settings = reports.others.find((o) => o.other === "Settings")!;
    expect(settings.differ).toContain(".pg-hd");
    for (const sel of settings.differ) expect(rule("Reports", sel), sel).not.toBe(rule("Settings", sel));
    // `.pg-jt tbody th.sv-num`: Reports styles the shell's number cell class inside its own tables.
    expect(reports.inContext.map((c) => c.cls)).toContain("sv-num");
  });

  it("the sample build loads one page sheet per document, after the shared sheets", () => {
    const screen = readFileSync(join(ROOT, "app/sample/screen.tsx"), "utf8");
    expect(screen).toMatch(/One page sheet per document/);
    expect(screen.match(/createElement\("link"\)/g)).toHaveLength(1);
  });
});
