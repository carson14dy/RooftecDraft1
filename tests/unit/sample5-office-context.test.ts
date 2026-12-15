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

describe("the project tabs' save notices (sample 5, CI follow-up)", () => {
  // The five tabs that say a save in the shell's toast took it as `office.m.toast`, which worked only while `office` was the whole context. The route now
  // passes the popup manager's toast beside the bag, and no page casts its bag to reach the manager.
  const pages = ["agreement/Agreement", "closeout/Closeout", "materials/Materials", "payments/Payments", "production/Production"];
  it("no page reads the popup manager off its bag", () => {
    for (const p of pages) expect(readFileSync(new URL(`../../app/pages/project/${p}.tsx`, import.meta.url), "utf8"), p).not.toMatch(/office as unknown/);
  });
  it("each of those routes hands the toast to its page", () => {
    for (const p of pages) {
      const route = readFileSync(new URL(`project-${p.split("/")[0]}.tsx`, dir), "utf8");
      expect(route, p).toMatch(/\{\s*bag:\s*office,\s*m\s*\}\s*=\s*useOffice\(\)/);
      expect(route, p).toMatch(/toast=\{m\.toast\}/);
    }
  });
});
