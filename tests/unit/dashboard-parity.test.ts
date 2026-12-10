import { describe, expect, it, vi } from "vitest";

import { dashBag } from "../../app/pages/dashboard/bag";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import type { HomeProject, LeadsBody, PipelineBody, ProjectsBody } from "../../server/dashboard-cards";

// A25a: the Dashboard's page bag, fed the design registry's values, gives the same card keys as the design's own logic (the Owner, a fresh
// story). The sample render stays on the design logic; this test is what keeps the production page bag and the design from drifting.
// What is compared is what the real page can know: the strip's "now" counts and wording (not the period's "entered" count, which is A17's log),
// each project's id, customer, address, step and "last worked" word (not its blocker, next action or the design's money wording, which A25a
// words as the job's own contract figure), and the two Opportunity-leads counts.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Artboard-brj7.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Artboard-brj7.logic.ts");

const NOW = new Date("2026-11-14T16:12:00Z"); // the design's own day: Saturday Nov 14, 10:12 am Central

/** The design's bag and its registry, evaluated afresh (the logic sets the page constant when first loaded). */
async function design() {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Artboard-brj7.tsx"]!();
  const l = await logics["../../app/ui/legacy/Artboard-brj7.logic.ts"]!();
  const registry = await import("../../fixtures/canvas/registry");
  const host = new DcHost({ file: "Artboard-brj7", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) });
  const { bag, error } = host.bag();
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
