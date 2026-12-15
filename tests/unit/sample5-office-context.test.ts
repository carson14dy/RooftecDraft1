import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// Sample 5 walk (2026-12-15): on the Agreement, Closeout, Materials, Measure, Payments, Production and Quote tabs the breadcrumb's "Pipeline", Materials'
// "Suppliers…" and Closeout's "Set it in Settings" were links with no address. The office layout hands its pages { bag, m, …openers }
// (app/shell/office-context.ts), but those seven routes read the whole context as the bag, so every shell key (the sh… keys, kitAnch and $link, which turns a
// design link into an app address) was dropped. They now take `bag` through useOffice(), as the Overview does.
const dir = new URL("../../app/routes/", import.meta.url);
const routes = readdirSync(dir).filter((f) => f.endsWith(".tsx"));

describe("office routes read the office context's bag", () => {
  it("no route reads the outlet context itself as a bag", () => {
    const bad = routes.filter((f) => /useOutletContext<\s*Bag\s*>/.test(readFileSync(new URL(f, dir), "utf8")));
    expect(bad).toEqual([]);
  });

  it("every project tab route takes the bag through useOffice()", () => {
    const tabs = routes.filter((f) => /^project-(agreement|closeout|materials|measure|payments|production|quote|overview)\.tsx$/.test(f));
    expect(tabs).toHaveLength(8);
    for (const f of tabs) expect(readFileSync(new URL(f, dir), "utf8"), f).toMatch(/\{\s*bag:\s*office[^}]*\}\s*=\s*useOffice\(\)/);
  });
});
