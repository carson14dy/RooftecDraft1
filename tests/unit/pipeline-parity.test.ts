import { describe, expect, it, vi } from "vitest";

import { pipelineBag, type Chip, type PipelineInput } from "../../app/pages/pipeline/bag";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import type { PipelineListBody, PipelineRow } from "../../server/pipeline";

// A27a: the Pipeline's page bag, fed the design registry's values, gives the same strip, rows and chip counts as the design's own logic
// (the Owner, a fresh story). The sample render stays on the design logic; this test keeps the production page bag and the design from drifting.
// The server's flags are not read off the design's chip counts (that would be circular): each chip is picked in the design, the jobs it lists
// are noted, and those notes are the flags of the rows the bag is fed. What is compared is what the real page can know: the strip's "now"
// counts and structure (not the period's "entered" count, which is A17's log), each row's id, address, step and "last worked" word (not its
// blocker, next action or money wording, which A27a words from the job's own facts), the chip counts and the sort names.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Pipeline.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Pipeline.logic.ts");

const NOW = new Date("2026-11-14T16:12:00Z"); // the design's own day: Saturday Nov 14, 10:12 am Central
const CHIPS: Chip[] = ["all", "mine", "wait", "overdue", "held"];

async function design(extra: Bag = {}) {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Pipeline.tsx"]!();
  const l = await logics["../../app/ui/legacy/Pipeline.logic.ts"]!();
  const registry = (await import("../../fixtures/canvas/registry")) as unknown as Record<string, any>;
  const host = new DcHost({ file: "Pipeline", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner", ...extra }) });
  /** The design's bag with some of its page state set (the chip, the sort, the step, the highlighted group). */
  const initial = { ...host.logic.state };
  const bagWith = (state: Bag = {}) => {
    host.logic.state = { ...initial, ...state };
    const { bag, error } = host.bag();
    expect(error, "renderVals").toBeNull();
    return bag as Bag;
  };
  return { bagWith, R: registry };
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

const uuid = (id: string) => "00000000-0000-0000-0000-" + id.slice(2).padStart(12, "0");

describe("the Pipeline's page bag equals the design logic's on the registry's values (A27a)", () => {
  it("the strip, the tree, the rows, the chip counts and the sorts are the same", async () => {
    const { bagWith, R } = await design();
    const want = bagWith();
    const chipRows = (c: Chip) => (bagWith({ pgChip: c }).pgRows as Array<{ id: string }>).map((r) => r.id);
    const flagged = Object.fromEntries(CHIPS.map((c) => [c, new Set(chipRows(c))])) as Record<Chip, Set<string>>;
    const open = chipRows("all");
    expect(open.length).toBeGreaterThan(3);

    // The strip's counts, from the registry's own lead list and step counts (as the Dashboard's parity test does).
    const interested = R.BUILDINGS.filter((b: { status: string }) => b.status === "Interested").length;
    const opportunities: number = R.LEADS.filter((l: { building?: unknown }) => !l.building).length + interested;
    const jobsIn = (s: string) => (s === "opportunity-leads" ? opportunities : s === "leads" ? R.COUNTS.steps.leads : R.COUNTS.steps[s]);
    const groups = R.GROUPS.map((g: { id: string; name: string; steps: string[] }) => {
      const steps = g.steps.map((s) => ({ step: s, jobs: jobsIn(s) as number }));
      return { key: g.id, label: g.name, now: steps.reduce((a, x) => a + x.jobs, 0), steps };
    });
    const rowOf = (id: string, wantRow?: Bag): PipelineRow => {
      const j = R.JOBS[id];
      return {
        id: uuid(id), jobNumber: id, address: j.addr || null, unit: null, city: null, customer: j.ownBuilding ? j.customer || null : null, workType: "re_roof", step: j.step,
        nextAction: null, nextActionDue: null, accountableUserId: null, lastActivityAt: timeFor(wantRow?.when ?? "Today"),
        flags: { mine: flagged.mine.has(id), wait: flagged.wait.has(id), overdue: flagged.overdue.has(id), held: flagged.held.has(id) },
        contractCents: null, contractWord: "unknown",
      };
    };
    const rows = (want.pgRows as Bag[]).map((r) => rowOf(r.id, r));
    const body: PipelineListBody = {
      rows, steps: { groups }, today: "2026-11-14",
      chips: Object.fromEntries(CHIPS.map((c) => [c, c === "all" ? open.length : open.filter((id) => flagged[c].has(id)).length])) as Record<Chip, number>,
    };
    const input: PipelineInput = { data: body, chip: "all", sort: "last", step: "", hl: "", now: NOW };
    const got = pipelineBag(input);

    // The strip and the tree.
    const top = (t: Bag) => ({ slug: t.slug, name: t.name, sym: t.sym, c: t.c, n: t.n, pct: t.pct, now: t.now, cls: t.cls, cur: t.cur, hlCls: t.hlCls, ticks: t.ticks });
    expect(got.pgTops.map(top)).toEqual(want.pgTops.map(top));
    expect(got.pgTreeF.map(top)).toEqual(want.pgTreeF.map(top));
    expect(got.pgTreeB.map(top)).toEqual(want.pgTreeB.map(top));
    const kid = (k: Bag) => ({ id: k.id, name: k.name, now: k.now, kcls: k.kcls, anchor: k.anchor, on: k.on });
    expect(got.pgKidsF.map(kid)).toEqual(want.pgKidsF.map(kid));
    expect(got.pgKidsB.map(kid)).toEqual(want.pgKidsB.map(kid));
    expect(got.pgTreeCls).toBe(want.pgTreeCls);

    // The rows (the design's order is the order the server would send for the sort).
    const row = (r: Bag) => ({ id: r.id, addr: r.addr, noAddr: r.noAddr, where: r.noAddr ? r.where : "", when: r.when, sid: r.sid, stage: r.stage, mid: r.mid });
    expect(got.pgRows.map(row)).toEqual(want.pgRows.map(row));
    expect(got.pgTitle).toBe(want.pgTitle);
    expect(got.pgJobsTitle).toBe(want.pgJobsTitle);
    expect(got.pgJobsSub).toBe(want.pgJobsSub);
    expect(got.pgReady).toBe(want.pgReady);
    expect(got.pgFirst).toBe(want.pgFirst);
    expect(got.pgEmpty).toBe(want.pgEmpty);

    // The chips: the same five, in the same order, with the same counts; the design says "Carson" where the app says the Owner.
    expect(got.pgChips.map((c: Bag) => [c.n, c.on])).toEqual(want.pgChips.map((c: Bag) => [c.n, c.on]));
    expect(got.pgChips.map((c: Bag) => String(c.label).replace("the Owner", "Carson"))).toEqual(want.pgChips.map((c: Bag) => c.label));
    // Each chip, picked: the empty-state wording and the filtered list's emptiness.
    for (const c of CHIPS) {
      const w = bagWith({ pgChip: c });
      const g = pipelineBag({ ...input, chip: c, data: { ...body, rows: rows.filter((r) => c === "all" || r.flags[c]) } });
      expect(g.pgRows.map((r: Bag) => r.id), c).toEqual(w.pgRows.map((r: Bag) => r.id));
      expect(g.pgEmpty, c).toBe(w.pgEmpty);
      expect(g.pgEmptyAct, c).toBe(w.pgEmptyAct);
      expect(String(g.pgEmptyText).replace("the Owner", "Carson"), c).toBe(w.pgEmptyText);
      expect(g.pgChips.map((x: Bag) => x.on), c).toEqual(w.pgChips.map((x: Bag) => x.on));
    }

    // The sorts: the same three, by name, and the label of the one chosen.
    expect(got.pgSorts.map((s: Bag) => [s.label, s.on])).toEqual(want.pgSorts.map((s: Bag) => [s.label, s.on]));
    for (const k of ["due", "last", "step"] as const) expect(pipelineBag({ ...input, sort: k }).pgSortLabel, k).toBe(bagWith({ pgSort: k }).pgSortLabel);

    // A group emphasized and a step chosen.
    const hl = bagWith({ pgHl: "install" });
    const gotHl = pipelineBag({ ...input, hl: "install" });
    expect(gotHl.pgTops.map(top)).toEqual(hl.pgTops.map(top));
    expect(gotHl.pgKidsB.map(kid)).toEqual(hl.pgKidsB.map(kid));
    expect(gotHl.pgTreeCls).toBe(hl.pgTreeCls);
    const quote = bagWith({ pgStep: "quote", pgHl: "bids" });
    const inQuote = open.filter((id) => R.JOBS[id].step === "quote").map((id) => rowOf(id, (want.pgRows as Bag[]).find((r) => r.id === id)));
    const gotQuote = pipelineBag({ ...input, step: "quote", hl: "bids", data: { ...body, rows: inQuote } });
    expect(gotQuote.pgRows.map(row)).toEqual(quote.pgRows.map(row));
    for (const k of ["pgJobsTitle", "pgJobsSub", "pgStepOn", "pgBarOn", "pgLostOn", "pgEmpty"]) expect(gotQuote[k], k).toEqual(quote[k]);
    expect(gotQuote.pgKidsF.map(kid)).toEqual(quote.pgKidsF.map(kid));
  }, 60_000);

  it("a company with no jobs is the design's first-use state", async () => {
    const { bagWith } = await design({ emptyStates: true });
    const want = bagWith();
    const empty: PipelineListBody = {
      rows: [], today: "2026-11-14", chips: { all: 0, mine: 0, wait: 0, overdue: 0, held: 0 },
      steps: { groups: [{ key: "leads", label: "Leads", now: 0, steps: [{ step: "opportunity-leads", jobs: 0 }, { step: "leads", jobs: 0 }, { step: "inspection", jobs: 0 }] }] },
    };
    const got = pipelineBag({ data: empty, chip: "all", sort: "last", step: "", hl: "", now: NOW });
    for (const k of ["pgFirst", "pgReady", "pgFirstTitle", "pgLoading", "pgUnavailable"]) expect(got[k], k).toEqual(want[k]);
  });
});
