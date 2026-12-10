import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { dashBag, dateLine, nowTime, prodPeriod, statsAria, weekAria, whenText, type DashInput } from "../../app/pages/dashboard/bag";
import type { LeadsBody, PipelineBody, ProjectsBody } from "../../server/dashboard-cards";

// A25a: the Dashboard's page bag. The keys come from the generated screen itself, so a key the screen adds is caught here.
const src = readFileSync(new URL("../../app/ui/generated/_pages/Artboard-brj7.tsx", import.meta.url), "utf8").split("\n");
const start = src.findIndex((l) => l.startsWith("export function Page("));
const after = src.findIndex((l) => l.startsWith("export function PageAfter("));
const stop = src.findIndex((l, i) => i > after && l === "}");
const body = src.slice(start, stop + 1).join("\n");
const KEYS = [...new Set([...body.matchAll(/\bv\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!))].sort();

const pipeline: PipelineBody = { groups: [
  { key: "leads", label: "Leads", now: 6, steps: [{ step: "opportunity-leads", jobs: 3 }, { step: "leads", jobs: 2 }, { step: "inspection", jobs: 1 }] },
  { key: "bids", label: "Bids", now: 1, steps: [{ step: "quote", jobs: 1 }, { step: "proposal", jobs: 0 }] },
  { key: "agreement", label: "Agreement", now: 0, steps: [{ step: "agreement", jobs: 0 }] },
  { key: "install", label: "Install", now: 0, steps: [{ step: "materials", jobs: 0 }, { step: "install", jobs: 0 }] },
  { key: "closeout", label: "Closeout", now: 8, steps: [{ step: "closeout", jobs: 1 }, { step: "paid", jobs: 2 }, { step: "follow-up", jobs: 5 }] },
  { key: "lost-dead", label: "Lost & Dead", now: 2, steps: [{ step: "lost-dead", jobs: 2 }] },
] };
const projects: ProjectsBody = { projects: [
  { id: "11111111-1111-1111-1111-111111111111", jobNumber: "P-1001", address: "1 Test St", unit: null, customer: "Test Customer", step: "quote", lastWorkedAt: "2026-12-09T15:30:00Z", contractCents: 1000000, contractWord: "$10000.00 contract" },
  { id: "22222222-2222-2222-2222-222222222222", jobNumber: "P-1002", address: null, unit: null, customer: null, step: "leads", lastWorkedAt: "2026-12-05T15:30:00Z", contractCents: null, contractWord: "unknown" },
  { id: "33333333-3333-3333-3333-333333333333", jobNumber: "P-1003", address: "3 Test St", unit: "Unit 2", customer: "Other", step: "install", lastWorkedAt: "2026-11-12T15:30:00Z", amountsWithheld: true },
] };
const leads: LeadsBody = { opportunities: 4, inLeads: 2 };
const now = new Date("2026-12-09T16:00:00Z");

const states: Array<[string, DashInput]> = [
  ["data", { pipeline, projects, leads, now }],
  ["empty data", { pipeline, projects: { projects: [] }, leads: { opportunities: 0, inLeads: 0 }, now }],
  ["loading", { pipeline: "loading", projects: "loading", leads: "loading", now }],
  ["unavailable", { pipeline: "unavailable", projects: "unavailable", leads: "unavailable", now }],
  ["denied", { pipeline: "denied", projects: "denied", leads: "denied", now }],
];
const input = (i: number): DashInput => states[i]![1];

describe("dashBag", () => {
  it("reads the keys from the generated screen", () => {
    expect(KEYS.length).toBeGreaterThan(60);
    expect(KEYS).toContain("pgTops");
  });

  it.each(states)("defines every key Page and PageAfter read: %s", (_n, i) => {
    const bag = dashBag(i);
    expect(KEYS.filter((k) => bag[k] === undefined)).toEqual([]);
  });

  it("maps the real data through: strip counts, projects with an unknown figure, leads counts", () => {
    const bag = dashBag(input(0));
    expect(bag.pgTops.map((g: any) => [g.slug, g.now])).toEqual([["leads", 6], ["bids", 1], ["agreement", 0], ["install", 0], ["closeout", 8], ["lost-dead", 2]]);
    expect(bag.pgTops[4].kids.map((k: any) => k.name)).toEqual(["Closeout", "1 closing, 2 paid, 5 following up"]);
    expect(bag.pgTops[0].kids).toEqual([{ name: "Opportunity Leads", now: 3, showN: true }, { name: "Leads", now: 2, showN: true }, { name: "Inspection", now: 1, showN: true }]);
    expect(bag.pgTops[5].cls).toBe("sv-p5x");
    expect(bag.pgProjPn).toMatchObject({ ready: true, first: false });
    expect(bag.pgProjSub).toBe("Your last 3");
    expect(bag.pgProjects.map((p: any) => p.money)).toEqual(["$10000.00 contract", "unknown", "Install"]);
    expect(bag.pgProjects[1]).toMatchObject({ id: "P-1002", noAddr: true, cust: "", go: "/projects/22222222-2222-2222-2222-222222222222" });
    expect(bag.pgProjects.map((p: any) => p.when)).toEqual(["Today", "Sat", "Nov 12"]);
    expect(bag.pgProjects[0].aria).toContain("Last worked Today.");
    expect(bag.pgProjects[2].addr).toBe("3 Test St, Unit 2");
    expect(bag.pgOppOpen).toBe(4);
    expect(bag.pgLeadsNow).toBe(2);
    expect(bag.pgMapOn).toBe(true);
    expect(bag.pgRevOn).toBe(false);
  });

  it("no projects is the first-use panel", () => {
    const bag = dashBag(input(1));
    expect(bag.pgProjPn).toMatchObject({ ready: false, first: true, firstText: "No projects yet." });
    expect(bag.pgProjSub).toBe("Your projects");
    expect(bag.pgOppOpen).toBe(0);
  });

  it("loading, unavailable and denied states", () => {
    const loading = dashBag(input(2)), un = dashBag(input(3)), denied = dashBag(input(4));
    expect(loading.pgProjPn).toMatchObject({ loading: true, ready: false, loadText: "Loading your projects…" });
    expect(un.pgProjPn).toMatchObject({ unavailable: true, ready: false });
    expect(denied.pgProjPn.unavailable).toBe(true);
    expect(loading.pgProjects).toEqual([]);
    expect(loading.pgTops.every((g: any) => g.now === "–")).toBe(true);
    expect(loading.pgOppOpen).toBe("–");
    expect(un.pgOppOpen).toBe("unknown");
    expect(loading.pgMapOn).toBe(true);
    expect(denied.pgMapOn).toBe(false);
    expect(un.pgRevOn).toBe(false);
  });

  it("takes the shell's sh* values from the office bag and ignores any other key", () => {
    const bag = dashBag({ ...input(0), office: { shPageOk: false, shPageDenied: true, shPermTitle: "No access", pgRevOn: true } });
    expect(bag).toMatchObject({ shPageOk: false, shPageDenied: true, shPermTitle: "No access", pgRevOn: false });
  });

  it.each(states)("holds no NaN and no undefined text: %s", (_n, i) => {
    const bad: string[] = [];
    const walk = (x: unknown, path: string) => {
      if (typeof x === "number" && !Number.isFinite(x)) bad.push(path);
      else if (typeof x === "string" && /NaN|undefined|\[object|null/.test(x)) bad.push(`${path}=${x}`);
      else if (Array.isArray(x)) x.forEach((y, k) => walk(y, `${path}[${k}]`));
      else if (x && typeof x === "object") for (const [k, y] of Object.entries(x)) walk(y, `${path}.${k}`);
    };
    walk(dashBag(i), "bag");
    expect(bad).toEqual([]);
  });
});

describe("A25a: Last worked wording", () => {
  const n = new Date("2026-12-09T16:00:00Z");
  it.each([
    ["2026-12-09T06:30:00Z", "Today"],
    ["2026-12-04T18:00:00Z", "Fri"],
    ["2026-12-03T05:00:00Z", "Dec 2"],
    ["2025-12-03T18:00:00Z", "Dec 3, 2025"],
    ["not a time", ""],
  ])("%s reads %j", (iso, want) => expect(whenText(iso, n)).toBe(want));
  it("reads the day in the company's zone when one is given", () => {
    // 2026-12-09 04:30 UTC is Tuesday Dec 8 in Chicago and Wednesday Dec 9 in Auckland.
    expect(whenText("2026-12-09T04:30:00Z", new Date("2026-12-09T06:00:00Z"))).toBe("Tue");
    expect(whenText("2026-12-09T04:30:00Z", new Date("2026-12-09T06:00:00Z"), "Pacific/Auckland")).toBe("Today");
  });
  it("is empty when the server sent no time", () => expect(whenText(undefined, n)).toBe(""));
});

describe("A25a: the date line, the period and the clocks banner", () => {
  const design = new Date("2026-11-14T16:12:00Z"); // the design's own moment
  const dec9 = new Date("2026-12-09T18:05:00Z");
  it("words the date line as the design does", () => {
    expect(dateLine(design)).toBe("Saturday, November 14 · 10:12 am Central");
    expect(dateLine(dec9)).toBe("Wednesday, December 9 · 12:05 pm Central");
    expect(dateLine(new Date("2026-07-01T03:30:00Z"))).toBe("Tuesday, June 30 · 10:30 pm Central");
  });
  it("uses the company's zone, and America/Chicago when none is given or the name is not a zone", () => {
    expect(dateLine(dec9, "America/Denver")).toBe("Wednesday, December 9 · 11:05 am Mountain");
    for (const bad of ["Not/AZone", ""]) {
      expect(dateLine(dec9, bad), bad).toBe(dateLine(dec9));
      expect(prodPeriod(dec9, bad), bad).toBe(prodPeriod(dec9));
      expect(whenText("2026-12-09T04:30:00Z", new Date("2026-12-09T06:00:00Z"), bad), bad).toBe("Tue");
      const b = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: dec9, timeZone: bad });
      expect(b.pgDateLine, bad).toBe("Wednesday, December 9 · 12:05 pm Central");
    }
  });
  it("words the period as this month so far against all of last month", () => {
    expect(prodPeriod(design)).toBe("Nov 1–14 vs all of October");
    expect(prodPeriod(dec9)).toBe("Dec 1–9 vs all of November");
    expect(prodPeriod(new Date("2027-01-02T18:00:00Z"))).toBe("Jan 1–2 vs all of December");
  });
  it("names the same real period in the stats list's label as in the visible period", () => {
    expect(statsAria(design)).toBe("Work done, November 1 to 14, against all of October");
    expect(statsAria(dec9)).toBe("Work done, December 1 to 9, against all of November");
    expect(statsAria(new Date("2027-01-02T18:00:00Z"))).toBe("Work done, January 1 to 2, against all of December");
    // Auckland is already on Dec 10 when Chicago is on Dec 9; the label and the period follow the company's zone together.
    const z = "Pacific/Auckland";
    expect(prodPeriod(dec9, z)).toBe("Dec 1–10 vs all of November");
    expect(statsAria(dec9, z)).toBe("Work done, December 1 to 10, against all of November");
    // The first of the month in the zone, not in UTC: 2026-12-01 03:00 UTC is still Nov 30 in Chicago.
    const edge = new Date("2026-12-01T03:00:00Z");
    expect(prodPeriod(edge)).toBe("Nov 1–30 vs all of October");
    expect(statsAria(edge)).toBe("Work done, November 1 to 30, against all of October");
    const b = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: dec9 });
    expect(b.pgStatsAria).toBe(statsAria(dec9));
    expect(String(b.pgStatsAria)).toContain(String(b.pgProdPeriod).replace(/^Dec 1–9 vs all of /, "December 1 to 9, against all of "));
  });
  it("words the week, the Now marker and the month headings from the real clock in the company's zone", () => {
    expect(weekAria(design)).toBe("Week of Nov 8 to Nov 14. The bold date is the day shown.");
    expect(weekAria(dec9)).toBe("Week of Dec 6 to Dec 12. The bold date is the day shown.");
    expect(weekAria(new Date("2026-12-30T18:00:00Z"))).toBe("Week of Dec 27 to Jan 2. The bold date is the day shown.");
    expect(nowTime(design)).toBe("10:12");
    expect(nowTime(dec9)).toBe("12:05");
    const b = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: dec9 });
    expect([b.pgWeekAria, b.pgNowTime, b.pgNowLabel, b.pgNowMark, b.pgRevHead, b.pgBoardHead, b.pgMatchWhat, b.pgMatchBooking]).toEqual([
      "Week of Dec 6 to Dec 12. The bold date is the day shown.", "12:05", "Now 12:05", "Now 12:05", "Company totals, December: ", "Leaderboard, December", "", "",
    ]);
    const denver = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: dec9, timeZone: "America/Denver" });
    expect(denver.pgNowLabel).toBe("Now 11:05");
    expect(denver.pgNowMark).toBe("Now 11:05");
  });
  it("is empty of every clock text before the page has a clock (the server and the first client render)", () => {
    const b = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: null });
    for (const k of ["pgDateLine", "pgProdPeriod", "pgStatsAria", "pgWeekAria", "pgNowTime", "pgNowLabel", "pgNowMark", "pgRevHead", "pgBoardHead", "pgCalAria"]) expect(b[k], k).toBe("");
    const d = dashBag({ ...input(0), now: null });
    expect(d.pgProjects.length).toBeGreaterThan(0);
    expect(d.pgProjects.every((p: any) => p.when === "" && !/Last worked/.test(p.aria))).toBe(true);
  });
  it("puts all three in the bag; the banner is null because the Dashboard has no clocks", () => {
    const b = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: dec9 });
    expect(b.pgDateLine).toBe("Wednesday, December 9 · 12:05 pm Central");
    expect(b.pgProdPeriod).toBe("Dec 1–9 vs all of November");
    expect(b.pgClockBanner).toBeNull();
  });
});
