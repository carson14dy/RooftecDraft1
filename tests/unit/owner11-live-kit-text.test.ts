import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { kitLive } from "../../app/shell/kit-text";
import { parseDay as materialsParseDay } from "../../app/pages/project/materials/actions";
import { parseDay as paymentsParseDay } from "../../app/pages/project/payments/save";
import { parseDue } from "../../app/shell/lead-sheets/new-lead";

// Owner 11: the kit sheets' holes get real values on every live page. The per-opener bag assertions sit with each page's own bag test
// (a34d-payments-lien, a36a-1-production-sheets, a35a-materials-bag, a37-closeout-bag, building-drawer, a47-index-values, a29-new-lead-sheet);
// this file holds the shared helper, its words and the guard that every opener spreads it.
const SAMPLE = ["Carson", "Nov 1", "Nov 12", "Nov 19", "10:09", "10:14", "9:00 am", "10:00 am", "4:30"];
const strings = (v: unknown): string[] => (v && typeof v === "object" ? Object.values(v).flatMap(strings) : typeof v === "string" ? [v] : []);

describe("kitLive", () => {
  it("fills every hole of the kit with today's day, the role and the plain stale line", () => {
    const b = kitLive("2026-12-15");
expect(b.kitPh).toEqual({ back: "Dec 15, 2026", due: "Dec 15, 2026", date: "Dec 15, 2026", ddate: "Dec 15, 2026", day: "Dec 15, 2026", until: "Dec 15, 2026", untilEg: "For example, Dec 15, 2026", start: "", end: "", earlier: "" });
    expect(b.kitStaleLine).toBe("This changed since you opened it.");
    expect(b.kitTx).toEqual({ setsThis: "The Owner sets this.", accountable: "The Owner changes who is accountable.", tarpPrice: "unknown", rulesNote: "", mergeWho: "The Owner merges records.", handed: "", confirmNext: "Next: confirm with the customer." });
    for (const s of strings(b)) for (const x of SAMPLE) expect(s).not.toContain(x);
  });

  it("keeps a page's own stale line (the editor's name and time) and leaves the day empty before the clock is read", () => {
    const b = kitLive(null, "This changed since you opened it. Wren edited it at 3:04 pm.");
    expect(b.kitStaleLine).toBe("This changed since you opened it. Wren edited it at 3:04 pm.");
    expect((b.kitPh as { date: string }).date).toBe("");
  });

  it("writes a day every page's own parser reads back as that day", () => {
    const day = (kitLive("2026-12-15").kitPh as { day: string }).day;
    expect(paymentsParseDay(day, "2026-12-15")).toBe("2026-12-15");
    expect(materialsParseDay(day, "2026-12-15")).toBe("2026-12-15");
    expect(parseDue(day, "2026-12-15")).toBe("2026-12-15");
  });

  it("has each new sentence as a word in both languages, the Spanish different from the English", () => {
    const en = JSON.parse(readFileSync("public/words/en.json", "utf8")) as Record<string, string>;
    const es = JSON.parse(readFileSync("public/words/es.json", "utf8")) as Record<string, string>;
    for (const k of ["app.the-owner-sets-this", "app.the-owner-changes-who-is-accountable", "app.the-owner-merges-records", "app.next-confirm-with-the-customer", "app.for-example-x", "app.this-changed-since-you-opened-it", "app.unknown"]) {
      expect(en[k], k).toBeTruthy();
      expect(es[k], k).toBeTruthy();
    }
    for (const k of ["app.the-owner-sets-this", "app.the-owner-changes-who-is-accountable", "app.the-owner-merges-records", "app.next-confirm-with-the-customer"]) expect(es[k]).not.toBe(en[k]);
  });
});

describe("every live opener of a hole sheet spreads kitLive", () => {
  const files: Array<[string, number]> = [["app/pages/project/quote/bag.ts", 2], 
    ["app/pages/shared/building-drawer.ts", 1], ["app/pages/project/payments/bag.ts", 1], ["app/pages/project/production/bag.ts", 2], ["app/pages/project/materials/sheets.ts", 1],
    ["app/pages/project/closeout/bag.ts", 1], ["app/shell/lead-sheets/new-lead.ts", 1], ["app/pages/index/values.ts", 1], ["app/pages/project/lead/sheets.ts", 1], ["app/pages/project/measure/sheets.ts", 1],
  ];
  it.each(files)("%s", (f, n) => {
    expect(readFileSync(f, "utf8").match(/\.\.\.kitLive\(/g)?.length).toBe(n);
  });

  it("the Closeout send panel's placeholder is no sample day", () => {
    expect(readFileSync("app/pages/project/closeout/SendPanels.tsx", "utf8")).not.toContain("Thu Nov 12");
  });
});
