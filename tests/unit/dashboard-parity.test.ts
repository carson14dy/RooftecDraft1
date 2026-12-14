import { describe, expect, it, vi } from "vitest";

import { dashBag } from "../../app/pages/dashboard/bag";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import { rewrittenLogic } from "./rewritten-logic";
import type { Bag } from "../../app/ui/runtime";
import type { HomeProject, LeadsBody, PipelineBody, ProductivityBody, ProjectsBody } from "../../server/dashboard-cards";
import type { CalendarFeedBody, CalendarFeedEvent } from "../../server/tools/calendar";

// A25a: the Dashboard's page bag, fed the design registry's values, gives the same card keys as the design's own logic (the Owner, a fresh
// story). The sample render stays on the design logic; this test is what keeps the production page bag and the design from drifting.
// What is compared is what the real page can know: the strip's "now" counts and wording (not the period's "entered" count, which is A17's log),
// each project's id, customer, address, step and "last worked" word (not its blocker, next action or the design's money wording, which A25a
// words as the job's own contract figure), and the two Opportunity-leads counts.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Artboard-brj7.tsx");
// The board's design logic moved to the sample build (logic move, 2026-12-14: app/sample/dashboard-design.ts); it stands on the shared shell logic.
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

const NOW = new Date("2026-11-14T16:12:00Z"); // the design's own day: Saturday Nov 14, 10:12 am Central

/** The design's bag and its registry, evaluated afresh (the logic sets the page constant when first loaded). */
async function design(opts: { week?: boolean; viewAs?: string } = {}) {
  vi.resetModules();
  // The design keeps its day or week choice in browser storage; a small stand-in holds it for this one evaluation.
  const kv = new Map<string, string>(opts.week ? [["rooftec.dash.view", "week"]] : []);
  vi.stubGlobal("window", { localStorage: { getItem: (k: string) => kv.get(k) ?? null, setItem: (k: string, v: string) => void kv.set(k, v), removeItem: (k: string) => void kv.delete(k) } });
  const s = await screens["../../app/ui/generated/Artboard-brj7.tsx"]!();
  const L = await rewrittenLogic("Artboard-brj7", logics);
  const registry = await import("../../fixtures/canvas/registry");
  const host = new DcHost({ file: "Artboard-brj7", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: opts.viewAs ?? "owner" }) });
  const { bag, error } = host.bag();
  vi.unstubAllGlobals();
  expect(error, "renderVals").toBeNull();
  return { bag: bag as Bag, registry };
}

/** An ISO time whose "last worked" word is `word` ("Today" or a weekday) as seen on NOW. */
function timeFor(word: string): string {
  for (let back = 0; back < 6; back++) {
    const at = new Date(NOW.getTime() - back * 86_400_000);
    const w = back === 0 ? "Today" : at.toLocaleDateString("en-US", { weekday: "short", timeZone: "America/Chicago" });
    if (w === word) return at.toISOString();
  }
  throw new Error("no day in the last week reads " + word);
}

describe("the Dashboard's page bag equals the design logic's on the registry's values (A25a)", () => {
  it("the strip, Projects and Opportunity leads keys are the same", async () => {
    const { bag: want, registry: R } = await design();
    const R2 = R as unknown as Record<string, any>;

    // The strip: each group's steps and the jobs in each now, from the registry's counts. The two Leads-group counts come from the registry's
    // own lead list (the design counts the leads that are not on a building, plus the canvass doors marked Interested) and its Leads-step count.
    const interested = R2.BUILDINGS.filter((b: { status: string }) => b.status === "Interested").length;
    const opportunities: number = R2.LEADS.filter((l: { building?: unknown }) => !l.building).length + interested;
    const inLeads: number = R2.COUNTS.steps.leads;
    const jobsIn = (s: string) => (s === "opportunity-leads" ? opportunities : s === "leads" ? inLeads : R2.COUNTS.steps[s]);
    const pipeline: PipelineBody = {
      groups: R2.GROUPS.map((g: { id: string; name: string; steps: string[] }) => {
        const steps = g.steps.map((s) => ({ step: s, jobs: jobsIn(s) as number }));
        return { key: g.id, label: g.name, now: steps.reduce((a, x) => a + x.jobs, 0), steps };
      }),
    };

    // Projects: the design's own rows (its order and "last worked" word), each job's facts from the registry.
    const projects: ProjectsBody = {
      projects: (want.pgProjects as Array<{ id: string; when: string }>).map((p): HomeProject => {
        const j = R2.JOBS[p.id];
        return {
          id: "00000000-0000-0000-0000-" + p.id.slice(2).padStart(12, "0"), jobNumber: p.id, address: j.addr || null, unit: null,
          customer: j.ownBuilding ? j.customer || null : null, step: j.step, lastWorkedAt: timeFor(p.when), contractCents: null, contractWord: "unknown",
        };
      }),
    };
    const leads: LeadsBody = { opportunities, inLeads };

    const got = dashBag({ pipeline, projects, leads, now: NOW });

    // The strip. `up` (entered this period) and the period's sentence in the aria text are A17's log, not read here.
    expect(want.pgTops.length).toBe(6);
    // The date line and the productivity period: the same text the design's own logic gives.
    expect(got.pgDateLine).toBe(want.pgDateLine);
    expect(got.pgProdPeriod).toBe(want.pgProdPeriod);
    // The other dates and times the page's text names: the week, the "Now" marker, the stats list's label and the two month headings.
    for (const k of ["pgStatsAria", "pgWeekAria", "pgNowTime", "pgNowLabel", "pgNowMark", "pgRevHead", "pgBoardHead"]) expect(got[k], k).toBe(want[k]);
    // The banner's SD and FTC runs are the design's literal text, not holes (repin-text-nodes.test.ts); the bag keeps the banner out until A25b.
    expect(want.pgClockBanner).toEqual({ job: "P-1039", href: "Project-Agreement.dc.html#job=P-1039&s=clocks" });
    const pick = (t: Bag) => ({ slug: t.slug, sym: t.sym, now: t.now, cls: t.cls, kids: t.kids, what: String(t.aria).split(". ")[0] });
    expect(got.pgTops.map(pick)).toEqual(want.pgTops.map(pick));

    // Projects.
    expect(got.pgProjects.length).toBeGreaterThan(0);
    expect(got.pgProjSub).toBe(want.pgProjSub);
    const row = (p: Bag) => ({ i: p.i, id: p.id, cust: p.cust, addr: p.addr, noAddr: p.noAddr, when: p.when, sid: p.sid, stage: p.stage, mid: p.mid });
    expect(got.pgProjects.map(row)).toEqual(want.pgProjects.map(row));
    expect(got.pgProjPn).toMatchObject({ ready: true, first: false });

    // Opportunity leads.
    expect(got.pgOppOpen).toBe(want.pgOppOpen);
    expect(got.pgLeadsNow).toBe(want.pgLeadsNow);
    expect(got.pgMapOn).toBe(want.pgMapOn);
  }, 30_000);
});

// A25b: the schedule and productivity keys. The feed is built from the design registry's own week (Sunday Nov 8 to Saturday Nov 14), so the
// production bag and the design logic are fed the same appointments. Compared: the strip, the day heads, the view buttons and labels, and each
// appointment's time, title, span and place on the grid and in the agenda (Sunday to Friday). Not compared, because the design's logic carries
// them and the Calendar feed cannot: the to-do rows and their ticks, gates and actions, the overdue list, the design's own hrefs, Saturday's
// grid (the design fixes today's grid at 10 am to 8 pm and adds sample to-dos), the design's hour reading (a start under 7 is read as pm; the feed
// carries 24-hour times, converted here), the badge a design "kind" wears, and the count of a day (it counts the to-dos).
const KIND: Record<string, { kind: string; source: CalendarFeedEvent["source"] }> = {
  "Roof inspection": { kind: "inspection", source: "booking" }, "Estimate review": { kind: "estimate_review", source: "booking" }, Install: { kind: "install", source: "schedule" },
  "First visit": { kind: "visit", source: "visit" }, Canvass: { kind: "office", source: "calendar" }, "Closeout walk": { kind: "closeout", source: "calendar" }, Delivery: { kind: "delivery", source: "calendar" },
};
const hhmm = (s: string) => { const [h, m] = s.split(":").map(Number); const hh = h! < 7 ? h! + 12 : h!; return `${String(hh).padStart(2, "0")}:${String(m).padStart(2, "0")}`; };

describe("the schedule and productivity keys equal the design logic's on the registry's values (A25b)", () => {
  const feedOf = (R2: Record<string, any>): CalendarFeedBody => ({
    from: "2026-11-08", to: "2026-11-14", chips: [], undated: [],
    events: R2.WEEK.flatMap((d: any, i: number) => d.items.filter((it: any) => !it.todo).map((it: any, j: number): CalendarFeedEvent => {
      const k = KIND[it.kind] ?? { kind: "office", source: "calendar" as const };
      const day = `2026-11-${String(8 + i).padStart(2, "0")}`;
      return { source: k.source, id: `w${i}-${j}`, kind: k.kind, title: it.title, startsOn: day, endsOn: day, startTime: hhmm(it.at), endTime: it.end ? hhmm(it.end) : null, state: "confirmed", projectId: null, jobNumber: null };
    })),
  });
  const base = { pipeline: "loading", projects: "loading", leads: "loading", now: NOW } as const;
  const evRows = (days: Bag[], i: number, key: "items" | "agenda") => (days.find((d) => d.idx === i)![key] as Bag[]).filter((r) => r.isEv || (key === "agenda" && r.isItem && !r.isTd)).filter((r) => !r.isTd)
    .map((r) => ({ when: r.when, title: key === "agenda" ? r.title : r.t, ...(key === "items" ? { span: r.span, top: r.top, h: r.h } : {}) }));

  it("the day view: the strip, the labels, the buttons and Sunday to Friday's grid rows", async () => {
    const { bag: want, registry } = await design();
    const feed = feedOf(registry as unknown as Record<string, any>);
    const got = dashBag({ ...base, schedule: feed });
    expect(got.pgStrip.map((d: Bag) => [d.w, d.n, d.on, d.cls, d.label])).toEqual(want.pgStrip.map((d: Bag) => [d.w, d.n, d.on, d.cls, d.label]));
    for (const k of ["pgDayPressed", "pgWeekPressed", "pgCalCls", "pgCalAria"]) expect(got[k], k).toBe(want[k]);
    expect(got.pgDays.map((d: Bag) => d.head)).toEqual(want.pgDays.map((d: Bag) => d.head));
    expect(got.pgSchedPn).toMatchObject({ ready: true });
    // Every other day, picked in turn (the design shows one day in this view).
    for (let i = 0; i < 6; i++) {
      const sel = dashBag({ ...base, schedule: feed, selDay: `2026-11-${String(8 + i).padStart(2, "0")}` });
      const wantDay = (registry as any).WEEK[i];
      expect(sel.pgDays[0].head).toBe(`${wantDay.day}, ${wantDay.date}`);
      expect(evRows(sel.pgDays, i, "items").length, "day " + i).toBe(wantDay.items.filter((it: any) => !it.todo).length);
    }
  }, 30_000);

  it("the week view: the label, the heads, and each appointment's time, title, span and place", async () => {
    const { bag: want, registry } = await design({ week: true });
    const feed = feedOf(registry as unknown as Record<string, any>);
    const got = dashBag({ ...base, schedule: feed, view: "week" });
    for (const k of ["pgDayPressed", "pgWeekPressed", "pgCalCls", "pgCalAria"]) expect(got[k], k).toBe(want[k]);
    expect(got.pgDays.map((d: Bag) => [d.idx, d.sid, d.head, d.today, d.selCls])).toEqual(want.pgDays.map((d: Bag) => [d.idx, d.sid, d.head, d.today, d.selCls]));
    for (let i = 0; i < 6; i++) {
      const g = got.pgDays.find((d: Bag) => d.idx === i)!;
      const w = want.pgDays.find((d: Bag) => d.idx === i)!;
      expect(evRows(got.pgDays, i, "items"), "grid " + i).toEqual(evRows(want.pgDays, i, "items"));
      expect(evRows(got.pgDays, i, "agenda"), "agenda " + i).toEqual(evRows(want.pgDays, i, "agenda"));
      expect(g.hours, "hours " + i).toEqual(w.hours);
      expect(g.empty).toBe(!(registry as any).WEEK[i].items.some((it: any) => !it.todo) && w.empty);
    }
    expect(evRows(got.pgDays, 1, "items")).toHaveLength(2); // Monday's two appointments are compared, not an empty list
    // Today carries the Now row in the week agenda in both.
    expect(got.pgDays[6].agenda.filter((r: Bag) => r.isNow)).toHaveLength(1);
    expect(want.pgDays[6].agenda.filter((r: Bag) => r.isNow)).toHaveLength(1);
    expect(got.pgNowMark).toBe(want.pgNowMark);
  }, 30_000);

  const prodOf = (R2: Record<string, any>, who?: string): ProductivityBody => {
    const keys = ["leads", "inspections", "proposals", "agreements", "installs", "calls"];
    const rows = R2.COUNTS.productivity.map((p: [string, number, number], i: number) => ({ key: keys[i], thisMonth: i === 0 ? R2.COUNTS.leadsFiledThisMonth : p[1], lastMonth: p[2] }));
    const body: ProductivityBody = { period: { thisStart: "2026-11-01", thisEnd: "2026-11-14", lastStart: "2026-10-01", lastEnd: "2026-10-31", dayOfMonth: 14, daysInMonth: 30 }, rows };
    if (who) body.mine = rows.map((r: { key: string }, i: number) => ({ key: r.key, thisMonth: R2.COUNTS.productivitySales[who][i], lastMonth: 0 }));
    return body;
  };
  // The design's names, with the one the reading changes ("Follow-up calls" is every call logged on a job: "Calls logged").
  const named = (s: Bag) => ({ ...s, name: s.name === "Calls logged" ? "Follow-up calls" : s.name });
  const pick = (s: Bag) => ({ name: s.name, big: s.big, cmp: s.cmp, note: s.note, w: s.w, gap: s.gap, behind: s.behind, tip: s.tip, sr: s.sr, hasMine: s.hasMine, mine: s.hasMine ? s.mine : "" }); // the design stringifies a missing count ("null")

  it("the Owner's six stat cards, the pace line and the period", async () => {
    const { bag: want, registry } = await design();
    const got = dashBag({ ...base, productivity: prodOf(registry as unknown as Record<string, any>) });
    expect(got.pgStats.map((s: Bag) => pick(named(s)))).toEqual(want.pgStats.map((s: Bag) => pick(s)));
    expect(got.pgProdLine).toBe(want.pgProdLine);
    expect(got.pgProdPeriod).toBe(want.pgProdPeriod);
    expect(got.pgStatsAria).toBe(want.pgStatsAria);
    expect(got.pgReportsOn).toBe(false); // the design shows the report link to a role that reads Reports; A25a keeps it off
  }, 30_000);

  it("Sales' own counts", async () => {
    const { bag: want, registry } = await design({ viewAs: "sales-gabe" });
    const R2 = registry as unknown as Record<string, any>;
    const got = dashBag({ ...base, productivity: prodOf(R2, "gabe") });
    // The design adds the leads Gabe filed in the walk (none yet); the counts are the registry's.
    expect(got.pgStats.map((s: Bag) => [s.hasMine, s.mine])).toEqual(want.pgStats.map((s: Bag) => [s.hasMine, s.mine]));
    expect(got.pgStats.every((s: Bag) => s.hasMine)).toBe(true);
  }, 30_000);
});

describe("the Approvals and Paperwork cards have the design logic's structure (A26)", () => {
  // Exclusions: the design's rows (P-1036, P-1041, rate changes, reply drafts, Owner override, its chips) are sample data; only the shape is compared.
  // Our rows carry no amount (nothing is summed here) and no chip; the design's Drafts "Reply draft" and "Rate change" kinds have no data yet.
  const approvals = { approvals: [{ id: "a", jobId: "j", jobNumber: "P-1001", versionNumber: 2, isChangeOrder: false, preparedBy: { userId: "u", name: "Gabe" }, preparedAt: "2026-11-14T15:00:00Z", href: "/projects/j/quote" }] };
  const paperwork = { rows: [
    { kind: "sd_signing" as const, jobId: "j", jobNumber: "P-1001", label: "SD signing window ends", dueAt: "2026-11-16T20:10:00Z", dueDay: "2026-11-16", href: "/projects/j/agreement" },
    { kind: "hold" as const, jobId: "j", jobNumber: "P-1001", label: "Order hold releases", dueAt: null, dueDay: null, unknownReason: "mail grace not set", href: "/projects/j/agreement" },
  ] };

  it("pgAp: the same keys as the design's Owner card, and groups with head, hasHead, rows, empty, emptyText", async () => {
    const { bag: want } = await design();
    const got = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: NOW, approvals: { ...approvals, drafts: [] }, paperwork }).pgAp;
    expect(Object.keys(got).sort()).toEqual(Object.keys(want.pgAp).sort());
    expect(got.title).toBe(want.pgAp.title);
    expect(got.sub).toBe(want.pgAp.sub);
    for (const [g, w] of got.groups.map((g: Bag, i: number) => [g, want.pgAp.groups[i]] as const)) {
      expect(Object.keys(g).sort()).toEqual(Object.keys(w).sort());
      expect(g.head).toMatch(new RegExp(`^${w.head.split(" · ")[0]} · \\d+$`));
    }
    expect(got.groups.map((g: Bag) => g.emptyText)).toEqual(want.pgAp.groups.map((g: Bag) => g.emptyText));
    // A row has the design's fields, bar the amount-less ones the design fills only for a change order.
    const row = got.groups[0].rows[0], wantRow = want.pgAp.groups[0].rows[0];
    for (const k of Object.keys(wantRow)) expect(k in row, k).toBe(true);
    expect(row).toMatchObject({ kind: "Quote v2", job: "P-1001", go: "Review", href: "/projects/j/quote" });
  });

  it("pgDates: the same row keys as the design's (key, job, what, when, note, chip, href, aria), and the unknown row says unknown", async () => {
    const { bag: want } = await design();
    const got = dashBag({ pipeline: "loading", projects: "loading", leads: "loading", now: NOW, approvals, paperwork }).pgDates;
    expect(Object.keys(got).sort()).toEqual(Object.keys(want.pgDates).sort());
    expect(Object.keys(got.rows[0]).sort()).toEqual(Object.keys(want.pgDates.rows[0]).sort());
    expect(got.rows[1]).toMatchObject({ when: "unknown", note: "mail grace not set" });
  });
});
