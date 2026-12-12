import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

import type { Bag } from "../../app/ui/runtime";
import { dashBag, dateLine, nowTime, prodPeriod, statsAria, weekAria, whenText, type DashInput } from "../../app/pages/dashboard/bag";
import type { LeadsBody, PipelineBody, ProductivityBody, ProjectsBody } from "../../server/dashboard-cards";
import type { ApprovalsBody } from "../../server/approvals";
import type { PaperworkBody, PaperworkRow } from "../../server/paperwork-dates";
import type { CalendarFeedBody, CalendarFeedEvent } from "../../server/tools/calendar";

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
  { id: "11111111-1111-1111-1111-111111111111", jobNumber: "P-1001", address: "1 Test St", unit: null, customer: "Test Customer", step: "quote", lastWorkedAt: "2026-12-09T15:30:00Z", contractCents: 1000000, contractWord: "$10,000.00 contract" },
  { id: "22222222-2222-2222-2222-222222222222", jobNumber: "P-1002", address: null, unit: null, customer: null, step: "leads", lastWorkedAt: "2026-12-05T15:30:00Z", contractCents: null, contractWord: "unknown" },
  { id: "33333333-3333-3333-3333-333333333333", jobNumber: "P-1003", address: "3 Test St", unit: "Unit 2", customer: "Other", step: "install", lastWorkedAt: "2026-11-12T15:30:00Z", amountsWithheld: true },
] };
const leads: LeadsBody = { opportunities: 4, inLeads: 2 };
const now = new Date("2026-12-09T16:00:00Z");

// A25b: a week of the Calendar feed (Sunday Dec 6 to Saturday Dec 12, 2026) and this month's counts, on Wed Dec 9, 12:05 pm Central.
const ev = (o: Partial<CalendarFeedEvent> & Pick<CalendarFeedEvent, "id" | "title" | "startsOn">): CalendarFeedEvent => ({
  source: "calendar", kind: "office", endsOn: o.startsOn, startTime: null, endTime: null, state: "confirmed", projectId: null, jobNumber: null, ...o,
});
const P1 = "11111111-1111-1111-1111-111111111111";
const feed: CalendarFeedBody = {
  from: "2026-12-06", to: "2026-12-12",
  events: [
    ev({ id: "e-install", source: "schedule", kind: "install", title: "Install P-1001", startsOn: "2026-12-08", endsOn: "2026-12-10", projectId: P1, jobNumber: "P-1001", readOnly: true }),
    ev({ id: "e-visit", source: "visit", kind: "visit", title: "Visit P-1001", startsOn: "2026-12-09", startTime: "09:00", endTime: "10:30", projectId: P1, jobNumber: "P-1001", readOnly: true }),
    ev({ id: "e-noend", source: "booking", kind: "inspection", title: "Roof inspection", startsOn: "2026-12-09", startTime: "14:00", endTime: null }),
    ev({ id: "e-allday", kind: "office", title: "Supplier day", startsOn: "2026-12-09" }),
    ev({ id: "e-cancelled", kind: "delivery", title: "Delivery cancelled", startsOn: "2026-12-09", startTime: "11:00", endTime: "12:00", state: "cancelled" }),
    ev({ id: "e-declined", source: "visit", kind: "visit", title: "Visit declined", startsOn: "2026-12-09", startTime: "13:00", state: "declined" }),
    ev({ id: "e-early", kind: "delivery", title: "Early delivery", startsOn: "2026-12-11", startTime: "06:30", endTime: "07:30", state: "tentative" }),
  ],
  chips: [{ kind: "sd_signing", category: "legal", label: "SD signing window ends", jobNumber: "P-1001", projectId: P1, sourceId: "k1", day: "2026-12-09" }],
  undated: [{ kind: "ftc", category: "legal", label: "FTC cancellation window ends", jobNumber: "P-1002", projectId: P1, sourceId: "k2", unknownReason: "holiday table" }],
};
const prod: ProductivityBody = {
  period: { thisStart: "2026-12-01", thisEnd: "2026-12-10", lastStart: "2026-11-01", lastEnd: "2026-11-30", dayOfMonth: 10, daysInMonth: 31 },
  rows: [
    { key: "leads", thisMonth: 3, lastMonth: 10 }, { key: "inspections", thisMonth: 5, lastMonth: 10 }, { key: "proposals", thisMonth: 0, lastMonth: 0 },
    { key: "agreements", thisMonth: 1, lastMonth: 4 }, { key: "installs", thisMonth: 4, lastMonth: 4 }, { key: "calls", thisMonth: 0, lastMonth: 6 },
  ],
};
const fed = { pipeline, projects, leads, schedule: feed, productivity: prod, now: new Date("2026-12-09T18:05:00Z") };

const states: Array<[string, DashInput]> = [
  ["data", { pipeline, projects, leads, now }],
  ["empty data", { pipeline, projects: { projects: [] }, leads: { opportunities: 0, inLeads: 0 }, now }],
  ["loading", { pipeline: "loading", projects: "loading", leads: "loading", now }],
  ["unavailable", { pipeline: "unavailable", projects: "unavailable", leads: "unavailable", now }],
  ["denied", { pipeline: "denied", projects: "denied", leads: "denied", schedule: "denied", productivity: "denied", now }],
  ["feeds", fed],
  ["feeds, week view", { ...fed, view: "week" }],
  ["feeds, empty week", { ...fed, schedule: { from: "2026-12-06", to: "2026-12-12", events: [], chips: [], undated: [] }, productivity: { ...prod, rows: prod.rows.map((r) => ({ ...r, thisMonth: 0, lastMonth: 0 })) } }],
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
    expect(bag.pgProjects.map((p: any) => p.money)).toEqual(["$10,000.00 contract", "unknown", "Install"]);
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
    expect([b.pgDatesSub, denver.pgDatesSub]).toEqual(["Soonest first · times are Central", "Soonest first · times are Mountain"]);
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

describe("A25b: the schedule from the Calendar feed", () => {
  const day = (b: Bag, i: number) => b.pgDays.find((d: any) => d.idx === i);
  const week = () => dashBag({ ...fed, view: "week" });

  it("shows the week Sunday to Saturday in the company's zone, with the strip, today and the pressed view", () => {
    const b = dashBag(fed);
    expect(b.pgStrip.map((d: any) => [d.w, d.n, d.on, d.cls])).toEqual([["Sun", "6", "false", ""], ["Mon", "7", "false", ""], ["Tue", "8", "false", ""], ["Wed", "9", "true", " is-today"], ["Thu", "10", "false", ""], ["Fri", "11", "false", ""], ["Sat", "12", "false", ""]]);
    expect(b.pgStrip[3].label).toBe("Wednesday, Dec 9, today. Show this day");
    expect(b.pgSchedPn).toMatchObject({ ready: true, first: false, loading: false, unavailable: false });
    expect(b.pgDayPressed).toBe("true");
    expect(b.pgWeekPressed).toBe("false");
    expect(b.pgDays.map((d: any) => d.head)).toEqual(["Wednesday, Dec 9"]);
    expect(b.pgCalAria).toBe("Wednesday, Dec 9, today, by the hour.");
    expect(week().pgDays.map((d: any) => d.head)).toEqual(["Sunday, Dec 6", "Monday, Dec 7", "Tuesday, Dec 8", "Wednesday, Dec 9", "Thursday, Dec 10", "Friday, Dec 11", "Saturday, Dec 12"]);
    expect(week()).toMatchObject({ pgCalCls: " is-week", pgDayPressed: "false", pgWeekPressed: "true", pgCalAria: "This week, Sunday Dec 6 to Saturday Dec 12, as a list, one day after another." });
  });

  it("the rows equal the feed's events: all-day first, timed in order, cancelled and declined hidden, nothing at 12:00", () => {
    const wed = day(week(), 3);
    expect(wed.agenda.filter((r: any) => r.isItem).map((r: any) => [r.when, r.title])).toEqual([
      ["All day", "Install P-1001"], ["All day", "Supplier day"], ["All day", "P-1001 SD signing window ends"], ["9:00 am", "Visit P-1001"], ["2:00 pm", "Roof inspection"],
    ]);
    expect(wed.count).toBe("5 items");
    expect(wed.all.some((r: any) => /Delivery cancelled|declined/.test(r.title))).toBe(false);
    expect(wed.all.some((r: any) => r.when === "12:00 pm")).toBe(false);
    // The day view's grid holds only the timed rows; an all-day row has no place on it and is listed under it.
    const d = day(dashBag(fed), 3);
    expect(d.items.filter((r: any) => r.isEv).map((r: any) => [r.t, r.span])).toEqual([["Visit P-1001", "9–10:30 am"], ["Roof inspection", "2–3 pm"]]);
    expect(d.agenda.map((r: any) => r.title)).toEqual(["Install P-1001", "Supplier day", "P-1001 SD signing window ends"]);
    expect(d).toMatchObject({ showGrid: true, weekView: true, empty: false });
  });

  it("a multi-day entry is an all-day row on every day it spans; a chip sits on its day; undated chips are left off", () => {
    const b = week();
    const subs = [2, 3, 4].map((i) => day(b, i).all.find((r: any) => r.title === "Install P-1001").sub);
    expect(subs).toEqual(["Install, Day 1 of 3", "Install, Day 2 of 3", "Install, Day 3 of 3"]);
    expect([0, 1, 5, 6].some((i) => day(b, i).all.some((r: any) => r.title === "Install P-1001"))).toBe(false);
    expect(b.pgDays.flatMap((d: any) => d.all).some((r: any) => /FTC/.test(r.title))).toBe(false);
    expect(day(b, 3).all.find((r: any) => /SD signing/.test(r.title))).toMatchObject({ href: `/projects/${P1}`, sym: "rts-agreement" });
  });

  it("links a row to its job when it has one, and to the Calendar when it has not", () => {
    const wed = day(week(), 3);
    expect(wed.all.find((r: any) => r.title === "Visit P-1001").href).toBe(`/projects/${P1}`);
    expect(wed.all.find((r: any) => r.title === "Supplier day").href).toBe("/tools#tool-cal");
  });

  it("widens the grid to the earliest and latest event and, for today, the current hour; an empty day says so", () => {
    const b = week();
    expect(day(b, 4).hours[0].t).toBe("8 am");
    expect(day(b, 5).hours[0].t).toBe("6 am"); // the 6:30 am delivery
    expect(day(b, 5).all[0]).toMatchObject({ sub: "Delivery, Tentative", when: "6:30 am" });
    expect(day(b, 3).hours.map((h: any) => h.t)[0]).toBe("8 am");
    const early = dashBag({ ...fed, now: new Date("2026-12-09T10:20:00Z") }); // 4:20 am Central
    expect(day(early, 3).hours[0].t).toBe("4 am");
    expect(day(b, 0)).toMatchObject({ empty: true, count: "", showGrid: false, weekView: false });
  });

  it("puts the Now row in the week agenda on today only, by the real time", () => {
    const b = week();
    const at = (i: number) => day(b, i).agenda.findIndex((r: any) => r.isNow);
    // 12:05 pm: after the three all-day rows and the 9:00 am visit, before the 2:00 pm inspection.
    expect(at(3)).toBe(4);
    expect([0, 1, 2, 4, 5, 6].map(at)).toEqual([-1, -1, -1, -1, -1, -1]);
    expect(b.pgNowMark).toBe("Now 12:05");
    const late = dashBag({ ...fed, view: "week", now: new Date("2026-12-09T23:30:00Z") }); // 5:30 pm
    expect(day(late, 3).agenda.findIndex((r: any) => r.isNow)).toBe(5);
    const dayView = day(dashBag(fed), 3);
    expect(dayView.agenda.some((r: any) => r.isNow)).toBe(false);
    expect(dayView.nowTop).toBe(`${Math.round((12 + 5 / 60 - 8) * 80) + 10}px`);
  });

  it("the picked day is the one shown, and the buttons report the view and the day", () => {
    const calls: unknown[] = [];
    const b = dashBag({ ...fed, selDay: "2026-12-11", onView: (v) => calls.push(v), onDay: (iso, i) => calls.push([iso, i]) });
    expect(b.pgDays.map((d: any) => d.head)).toEqual(["Friday, Dec 11"]);
    expect(b.pgCalAria).toBe("Friday, Dec 11, by the hour.");
    expect(b.pgStrip.map((d: any) => d.on)).toEqual(["false", "false", "false", "false", "false", "true", "false"]);
    b.pgShowWeek();
    b.pgShowDay(); // already the day view: no call
    b.pgStrip[1].pick();
    expect(calls).toEqual(["week", ["2026-12-07", 1]]);
    expect(dashBag({ ...fed, selDay: "2027-01-01" }).pgDays.map((d: any) => d.head)).toEqual(["Wednesday, Dec 9"]);
  });

  it("loading, unavailable and denied are the card's own states, never an empty schedule", () => {
    for (const [feedIn, key] of [["loading", "loading"], ["unavailable", "unavailable"], ["denied", "unavailable"]] as const) {
      const b = dashBag({ ...fed, schedule: feedIn });
      expect(b.pgSchedPn).toMatchObject({ ready: false, first: false, [key]: true });
      expect(b.pgDays).toEqual([]);
      expect(b.pgStrip).toEqual([]);
      expect(JSON.stringify(b.pgSchedPn)).not.toMatch(/Nothing scheduled/);
    }
    expect(dashBag({ ...fed, schedule: {} as any }).pgSchedPn).toMatchObject({ unavailable: true, ready: false });
    expect(dashBag({ ...fed, now: null }).pgSchedPn).toMatchObject({ ready: false, loading: true });
    expect(dashBag({ ...fed, now: null }).pgDays).toEqual([]);
  });

  it("keeps the clock banner off, and the day's rows hold no design sample text", () => {
    expect(dashBag(fed).pgClockBanner).toBeNull();
    const text = JSON.stringify(week().pgDays.map((d: any) => d.all));
    expect(text).not.toMatch(/Gabe|Canvass|Morgan|P-1041|P-1039|Brandon/);
  });
});

describe("A25b: productivity", () => {
  const stat = (b: Bag, name: string) => b.pgStats.find((s: any) => s.name === name);

  it("reads the six rows in order, with the real month names and the server's period", () => {
    const b = dashBag(fed);
    expect(b.pgStats.map((s: any) => s.name)).toEqual(["Leads filed", "Inspections", "Proposals sent", "Agreements signed", "Installs", "Calls logged"]);
    expect(b.pgStats.map((s: any) => [s.big, s.cmp])).toEqual([["3", "/ 10"], ["5", "/ 10"], ["0", "/ 0"], ["1", "/ 4"], ["4", "/ 4"], ["0", "/ 6"]]);
    expect(b.pgProdPeriod).toBe("Dec 1–10 vs all of November");
    expect(b.pgStatsAria).toBe("Work done, December 1 to 10, against all of November");
    expect(b.pgReportsOn).toBe(false);
    expect(b.pgStats.every((s: any) => s.go.startsWith("/pipeline#stage-") && !s.hasMine)).toBe(true);
  });

  it("is behind when this month's share of last month is under the month's pace (10 of 31 days)", () => {
    const b = dashBag(fed);
    expect(b.pgStats.map((s: any) => s.behind)).toEqual([true, false, false, true, false, true]);
    expect(stat(b, "Leads filed")).toMatchObject({ note: "7 to match", tip: "7 more by Dec 31 to match November", w: "30%", gap: "2.3%" });
    expect(stat(b, "Inspections")).toMatchObject({ note: "On pace", tip: "On pace to match November", w: "50%", gap: "0.0%" });
    expect(stat(b, "Installs")).toMatchObject({ w: "100%", behind: false });
    expect(b.pgProdLine).toBe("3 of 6 behind November’s pace");
    expect(stat(b, "Leads filed").sr).toBe("3 done, 10 in November, 30 percent of November, behind pace");
  });

  it("last month at 0 is not behind and says so, with no NaN or Infinity", () => {
    const s = stat(dashBag(fed), "Proposals sent");
    expect(s).toMatchObject({ behind: false, note: "None before", tip: "None last month, so there is no pace to match", w: "0%", gap: "0.0%" });
    const n = stat(dashBag({ ...fed, productivity: { ...prod, rows: prod.rows.map((r) => ({ ...r, thisMonth: 2, lastMonth: 0 })) } }), "Leads filed");
    expect(n).toMatchObject({ behind: false, w: "100%", big: "2" });
    const zero = dashBag({ ...fed, productivity: { ...prod, rows: prod.rows.map((r) => ({ ...r, thisMonth: 0, lastMonth: 0 })) } });
    expect(zero.pgProdLine).toBe("All 6 on November’s pace");
  });

  it("says all six are on pace only when they are", () => {
    const on = dashBag({ ...fed, productivity: { ...prod, rows: prod.rows.map((r) => ({ ...r, thisMonth: 10, lastMonth: 10 })) } });
    expect(on.pgProdLine).toBe("All 6 on November’s pace");
    // A month name follows the period, not the device: January's counts read against December.
    const jan = { ...prod, period: { thisStart: "2027-01-01", thisEnd: "2027-01-02", lastStart: "2026-12-01", lastEnd: "2026-12-31", dayOfMonth: 2, daysInMonth: 31 } };
    const j = dashBag({ ...fed, productivity: jan });
    expect(j.pgProdPeriod).toBe("Jan 1–2 vs all of December");
    expect(j.pgProdLine).toMatch(/December’s pace$/);
  });

  it("a row the server did not send is unknown, never 0, and the line does not claim a pace", () => {
    const b = dashBag({ ...fed, productivity: { ...prod, rows: prod.rows.filter((r) => r.key !== "calls") } });
    expect(stat(b, "Calls logged")).toMatchObject({ big: "–", cmp: "/ –", behind: false, hasMine: false });
    expect(b.pgStats).toHaveLength(6);
    expect(b.pgProdLine).toBe("1 of 6 counts cannot be shown right now");
  });

  it("Sales read their own count beside each; others have none", () => {
    const mine = prod.rows.map((r, i) => ({ ...r, thisMonth: i, lastMonth: 1 }));
    const b = dashBag({ ...fed, productivity: { ...prod, mine } });
    expect(b.pgStats.map((s: any) => [s.hasMine, s.mine])).toEqual([[true, "0"], [true, "1"], [true, "2"], [true, "3"], [true, "4"], [true, "5"]]);
    expect(b.pgStats[3].aria).toContain("Yours: 3");
    expect(dashBag(fed).pgStats.map((s: any) => s.hasMine)).toEqual([false, false, false, false, false, false]);
  });

  it("loading, unavailable and denied show no counts and never a pace", () => {
    for (const p of ["loading", "unavailable", "denied"] as const) {
      const b = dashBag({ ...fed, productivity: p });
      expect(b.pgStats, p).toEqual([]);
      expect(b.pgProdLine, p).not.toMatch(/pace/);
    }
    expect(dashBag({ ...fed, productivity: "loading" }).pgProdLine).toBe("Loading the counts…");
    expect(dashBag({ ...fed, productivity: "denied" }).pgProdPeriod).toBe("Dec 1–9 vs all of November"); // the clock's own wording
  });
});

describe("A25b: the Team Hub and the leads map stay as A25a left them", () => {
  it.each([["no feeds", input(0)], ["feeds", fed]])("Team Hub is the first-use state and the map is unchanged: %s", (_n, i) => {
    const b = dashBag(i);
    expect([b.pgCrew, b.pgBoardRows, b.pgBoardCols, b.pgChats]).toEqual([[], [], [], []]);
    expect([b.pgBoardCaption, b.pgUnread]).toEqual(["", "–"]);
    expect(b).toMatchObject({ kitMapShow: false, pgLegend: [], pgRefOn: false, pgRefNote: "", pgMapOn: true, pgOppOpen: 4, pgLeadsNow: 2 });
  });
});

describe("A26: the Approvals card, the Paperwork dates card and the clock banner", () => {
  const base = { pipeline: "loading", projects: "loading", leads: "loading" } as const;
  const dec9 = new Date("2026-12-09T18:05:00Z");
  const ap = (o: Partial<ApprovalsBody["approvals"] extends (infer R)[] | undefined ? R : never> = {}) => ({
    id: "v1", jobId: "J1", jobNumber: "P-1001", versionNumber: 2, isChangeOrder: false, preparedBy: { userId: "u1", name: "Gabe Prep" }, preparedAt: "2026-12-09T15:30:00Z", href: "/projects/J1/quote", ...o,
  });
  const pr = (o: Partial<PaperworkRow> & Pick<PaperworkRow, "kind">): PaperworkRow => ({ jobId: "J1", jobNumber: "P-1001", label: o.kind, dueAt: null, dueDay: null, href: "/projects/J1/agreement", ...o });
  // SD ends Mon Dec 14 2:10 pm Central (20:10 UTC); FTC Tue Dec 15; a later job's SD.
  const sd1 = pr({ kind: "sd_signing", dueAt: "2026-12-14T20:10:00.000Z", dueDay: "2026-12-14" });
  const ftc1 = pr({ kind: "ftc", dueDay: "2026-12-15" });
  const sd2 = pr({ kind: "sd_signing", jobId: "J2", jobNumber: "P-1002", dueAt: "2026-12-20T20:10:00.000Z", dueDay: "2026-12-20", href: "/projects/J2/agreement" });
  const full: PaperworkBody = { rows: [sd1, ftc1, pr({ kind: "refund", jobId: "J3", jobNumber: "P-1003", dueDay: "2026-12-16", href: "/projects/J3/payments" }), sd2,
    pr({ kind: "lien", jobId: "J4", jobNumber: "P-1004", dueDay: "2027-02-01", provisional: true }), pr({ kind: "hold", unknownReason: "mail grace is not set" })] };
  const bag = (o: Partial<DashInput>) => dashBag({ ...base, now: dec9, ...o });

  it("Approvals: the groups the server sent, change orders first; an absent group is not shown; an empty one says so", () => {
    const b = bag({ approvals: { approvals: [ap()], changeOrders: [ap({ id: "c1", isChangeOrder: true, versionNumber: 3, jobNumber: "P-1002" })], drafts: [] } });
    expect(b.pgAp.groups.map((g: any) => [g.head, g.empty, g.emptyText])).toEqual([["Approvals · 2", false, "Nothing waits on your approval."], ["Drafts · 0", true, "No draft waits on you."]]);
    expect(b.pgAp.groups[0].rows.map((r: any) => [r.kind, r.job, r.go, r.href])).toEqual([["Change order v3", "P-1002", "Review", "/projects/J1/quote"], ["Quote v2", "P-1001", "Review", "/projects/J1/quote"]]);
    expect(b.pgAp.groups[0].rows[1].who).toBe("from Gabe Prep, today, 9:30 am");
    expect(b.pgAp.groups[0].rows[1].aria).toBe("Quote v2, P-1001, from Gabe Prep, today, 9:30 am. Review");
    // A person with no approval permission sees only their drafts; one with none of the three sees no group.
    expect(bag({ approvals: { drafts: [] } }).pgAp.groups.map((g: any) => g.head)).toEqual(["Drafts · 0"]);
    expect(bag({ approvals: {} }).pgAp.groups).toEqual([]);
    expect(bag({ approvals: { approvals: [] } }).pgAp.groups[0]).toMatchObject({ head: "Approvals · 0", empty: true, emptyText: "Nothing waits on your approval." });
  });

  it("Drafts: waiting, returned with its note, withdrawn", () => {
    const d = (o: object) => ({ ...ap(), status: "draft" as const, withdrawn: false, returnNote: null, ...o });
    const rows = bag({ approvals: { drafts: [d({}), d({ status: "returned", returnNote: "Add the gutters" }), d({ status: "returned", withdrawn: true })] } }).pgAp.groups[0].rows;
    expect(rows.map((r: any) => [r.status, r.go])).toEqual([["Draft, waiting for approval", "Open"], ["Returned: Add the gutters", "Open"], ["Withdrawn", "Open"]]);
  });

  it("Approvals: loading, unavailable and denied never say nothing waits", () => {
    for (const a of ["loading", "unavailable", "denied", undefined] as const) {
      const g = bag({ approvals: a }).pgAp.groups;
      expect(g, String(a)).toHaveLength(1);
      expect(g[0]).toMatchObject({ empty: true, rows: [] });
      expect(JSON.stringify(g)).not.toMatch(/Nothing waits|No draft waits/);
    }
    expect(bag({ approvals: "unavailable" }).pgAp.groups[0].emptyText).toMatch(/cannot be shown right now/);
  });

  it("Paperwork dates: rows in the server's order with real times in the company's zone, unknown with its reason, lien provisional", () => {
    const b = bag({ paperwork: full });
    expect(b.pgDates.empty).toBe(false);
    expect(b.pgDates.rows.map((r: any) => [r.job, r.what, r.when, r.note])).toEqual([
      ["P-1001", "sd_signing", "Mon Dec 14, 2:10 pm", ""], ["P-1001", "ftc", "Tue Dec 15, 11:59 pm", ""], ["P-1003", "refund", "Wed Dec 16", ""], ["P-1002", "sd_signing", "Sun Dec 20, 2:10 pm", ""],
      ["P-1004", "lien", "Mon Feb 1", "provisional"], ["P-1001", "hold", "unknown", "mail grace is not set"],
    ]);
    expect(b.pgDates.rows[0]).toMatchObject({ href: "/projects/J1/agreement", chip: null, aria: "P-1001, sd_signing, Mon Dec 14, 2:10 pm. Open the source card" });
    // The same instant in Denver reads an hour earlier.
    expect(bag({ paperwork: full, timeZone: "America/Denver" }).pgDates.rows[0].when).toBe("Mon Dec 14, 1:10 pm");
    expect(bag({ paperwork: full, timeZone: "America/Denver" }).pgDatesSub).toBe("Soonest first · times are Mountain");
  });

  it("Paperwork dates: 'No legal clock is running.' only after a read that worked and found none", () => {
    expect(bag({ paperwork: { rows: [] } }).pgDates).toEqual({ rows: [], empty: true });
    for (const p of ["loading", "unavailable", "denied", undefined] as const) {
      const d = bag({ paperwork: p }).pgDates;
      expect(d.empty, String(p)).toBe(false);
      expect(d.rows, String(p)).toHaveLength(1);
      expect(d.rows[0].href).toBeUndefined();
    }
    expect(bag({ paperwork: "unavailable" }).pgDates.rows[0].what).toMatch(/cannot be shown right now/);
  });

  it("the banner names the job whose SD or FTC ends soonest, with that job's own ends, in the company's zone", () => {
    const b = bag({ paperwork: full });
    expect(b.pgClockBanner).toEqual({ job: "P-1001", href: "/projects/J1/agreement" });
    expect([b.pgBannerSd, b.pgBannerFtc]).toEqual([" Mon 2:10 pm · ", " Tue 11:59 pm"]);
    expect(bag({ paperwork: full, timeZone: "America/Denver" }).pgBannerSd).toBe(" Mon 1:10 pm · ");
    // Another job's clock is soonest: its ends, not the first job's.
    const other = bag({ paperwork: { rows: [sd2, pr({ kind: "ftc", jobId: "J2", jobNumber: "P-1002", dueDay: "2026-12-21", href: "/projects/J2/agreement" }), sd1] } });
    expect(other.pgClockBanner.job).toBe("P-1002");
    expect([other.pgBannerSd, other.pgBannerFtc]).toEqual([" Sun 2:10 pm · ", " Mon 11:59 pm"]);
    // Only the FTC window is left: the SD one has ended.
    expect([bag({ paperwork: { rows: [ftc1] } }).pgBannerSd, bag({ paperwork: { rows: [ftc1] } }).pgBannerFtc]).toEqual([" ended · ", " Tue 11:59 pm"]);
    // An unknown window says unknown.
    expect(bag({ paperwork: { rows: [sd1, pr({ kind: "ftc", unknownReason: "holiday table" })] } }).pgBannerFtc).toBe(" unknown");
  });

  it("only unknown legal clocks are running: the banner names that job and says unknown for each window; a dated one elsewhere still wins", () => {
    const unknownSd = pr({ kind: "sd_signing", unknownReason: "x" });
    const unknownFtc = pr({ kind: "ftc", unknownReason: "holiday table" });
    const b = bag({ paperwork: { rows: [pr({ kind: "refund", dueDay: "2026-12-16" }), unknownSd, unknownFtc, pr({ kind: "sd_signing", jobId: "J9", jobNumber: "P-1009", unknownReason: "y" })] } });
    expect(b.pgClockBanner).toEqual({ job: "P-1001", href: "/projects/J1/agreement" });
    expect([b.pgBannerSd, b.pgBannerFtc]).toEqual([" unknown · ", " unknown"]);
    // One of the two unknown: the other window is not in the list, so it has ended.
    const half = bag({ paperwork: { rows: [unknownFtc] } });
    expect([half.pgClockBanner.job, half.pgBannerSd, half.pgBannerFtc]).toEqual(["P-1001", " ended · ", " unknown"]);
    // A dated window on another job is the soonest running one: it names that job.
    expect(bag({ paperwork: { rows: [unknownSd, sd2] } }).pgClockBanner.job).toBe("P-1002");
  });

  it("no running legal clock, or no read that worked: no banner and no design text", () => {
    for (const p of [{ rows: [] }, { rows: [pr({ kind: "refund", dueDay: "2026-12-16" }), pr({ kind: "hold", unknownReason: "x" })] }, "loading", "unavailable", "denied", undefined] as Array<PaperworkBody | "loading" | "unavailable" | "denied" | undefined>) {
      const b = bag({ paperwork: p });
      expect([b.pgClockBanner, b.pgBannerSd, b.pgBannerFtc], JSON.stringify(p)).toEqual([null, "", ""]);
    }
    const text = JSON.stringify([bag({ paperwork: full, approvals: { approvals: [ap()] } }).pgAp, bag({ paperwork: full }).pgDates]);
    expect(text).not.toMatch(/P-1039|P-1041|P-1036|Mon 2:10 pm · |Carson|Morgan|Owner override|Sunday not counted/);
  });
});
