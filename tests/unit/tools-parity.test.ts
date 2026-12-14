import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { NO_TOOLS_UI, toolsValues, type ActivityAnswer, type NoteRecord, type TaskRecord, type ToolsData, type ToolsUi, type WebsiteAnswer } from "../../app/pages/tools/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";
import { rewrittenLogic } from "./rewritten-logic";

// A21 T3: the Tools page's values builder gives the same Notes and Tasks keys, with the same item field names, as the design's own logic
// (the Owner, a fresh story). The sample render stays on the design logic; this test keeps the two from drifting.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Tools.tsx");
// The board's design logic moved to the sample build (logic move, 2026-12-14: app/sample/tools-design.ts); it stands on the shared shell logic.
const logics = import.meta.glob("../../app/ui/legacy/*.logic.ts");

async function design(tool: "cal" | "notes" | "tasks" | "inbox" | "stats", state: Record<string, unknown> = {}): Promise<Bag> {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Tools.tsx"]!();
  const L = await rewrittenLogic("Tools", logics);
  const host = new DcHost({ file: "Tools", Logic: withInstance(L), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) });
  host.logic.state = { ...host.logic.state, pgTool: tool, ...state };
  if (host.logic.state.pgEv === "FIRST") host.logic.state = { ...host.logic.state, pgEv: (host.logic as unknown as { pgEvents(): { id: string }[] }).pgEvents()[0]!.id };
  const { bag, error } = host.bag();
  expect(error, "renderVals").toBeNull();
  return bag as Bag;
}

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const note = (id: string, over: Partial<NoteRecord> = {}): NoteRecord => ({ id, title: "Note " + id, body: "text", pinned: false, projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", updatedAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const task = (id: string, over: Partial<TaskRecord> = {}): TaskRecord => ({ id, title: "Task " + id, due: "2026-12-10", done: false, doneAt: null, group: "today", listId: "l1", projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const baseData = (): ToolsData => ({
    state: "ready", today: "2026-12-10", defaultListId: "l1", lists: [{ id: "l1", name: "Tasks", isDefault: true, open: 1, done: 1 }],
    notes: [note("n1", { pinned: true }), note("n2")], tasks: [task("t1", { jobNumber: "P-1042" }), task("t2", { group: "done", done: true })],
    jobs: [{ number: "P-1042", address: "4812 S Larkspur Ave" }],
    cal: {
      state: "ready", bookings: { bookings: [{ id: "r1", eventType: "inspection", requestedStart: "2026-12-15T22:00:00.000000Z", requestedEnd: "2026-12-15T23:00:00.000000Z", addressLine: null, notes: null, state: "pending", projectId: null, jobNumber: null, revision: 1 }] },
      contactText: "x@example.test", availability: { weekly: null, noticeHours: null, dailyCap: null, allowInspection: null, allowEstimateReview: null, revision: 0, fallbackWeekly: [null, { open: "08:00", close: "17:00" }, null, null, null, null, null] },
      feed: {
        from: "2026-12-06", to: "2026-12-12", today: "2026-12-10", timeZone: "America/Chicago", hasAny: true, can: { write: true, office: true, decide: true, settings: true },
        events: [{ source: "calendar", id: "c1", kind: "inspection", title: "Inspect", startsOn: "2026-12-10", endsOn: "2026-12-10", startTime: "09:00", endTime: null, state: "tentative", projectId: null, jobNumber: null, canEdit: true }],
        chips: [{ kind: "ftc", category: "legal", label: "x", jobNumber: "P-0001", projectId: "p1", sourceId: "k1", day: "2026-12-11" }], undated: [],
      },
    },
});
const mine = (tool: string, ui: Partial<ToolsUi> = {}) => toolsValues({ viewer: viewerFrom(record), tool, data: baseData(), ui: { ...NO_TOOLS_UI, ...ui } });

const keys = (b: Bag) => Object.keys(b).filter((k) => /^pg/.test(k)).sort();
const fields = (xs: Bag[]) => Object.keys(xs[0] ?? {}).sort();

describe("the Tools values builder matches the design logic's keys (A21)", () => {
  it("every pg key the Notes and Tasks panels read is a key the design gives and a key here", async () => {
    // The panels' own source: the tab strip, the Notes and Tasks panels and the three menus (the other tabs' panels are A22's and A23's).
    const src = readFileSync("app/ui/generated/_pages/Tools.tsx", "utf8");
    const part = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to));
    const read = new Set(
      [part("export function Page", "{(v.pgIsCal)"), part("{(v.pgIsNotes)", "{(v.pgIsInbox)"), part("{(v.shp?.PGLISTS)", "</>\n  );\n}\n\n")]
        .join("\n").match(/\bv\.(pg\w+)/g)!.map((m) => m.slice(2)),
    );
    expect(read.size).toBeGreaterThan(40);
    for (const tool of ["notes", "tasks"] as const) {
      const want = await design(tool);
      const got = mine(tool);
      expect([...read].filter((k) => !(k in want)), tool + ": read but not in the design").toEqual([]);
      expect([...read].filter((k) => !(k in got)), tool + ": read but missing here").toEqual([]);
    }
  }, 30_000);

  it("the Calendar tab: every key the panel and the event popover read is a key the design gives and a key here", async () => {
    const src = readFileSync("app/ui/generated/_pages/Tools.tsx", "utf8");
    const part = (from: string, to: string) => src.slice(src.indexOf(from), src.indexOf(to));
    const read = new Set([part("{(v.pgIsCal)", "{(v.pgIsNotes)"), part("{(v.shp?.PGEV)", "{(v.shp?.PGLISTS)")].join("\n").match(/\bv\.(pg\w+)/g)!.map((m) => m.slice(2)));
    expect(read.size).toBeGreaterThan(40);
    for (const k of ["pgCalRange", "pgCalCount", "pgCalFirst", "pgCols", "pgDays", "pgIsDay", "pgWeekCls", "pgWkThis", "pgWkNext", "pgCvDay", "pgCvWeek", "pgPickThis", "pgPickNext", "pgPickDay", "pgPickWeek", "pgNewAppt", "pgCanAdd", "pgTypes", "pgLink", "pgCopy", "pgCopyLabel", "pgCopyAria", "pgHours", "pgBkTabs", "pgBkList", "pgBkNone", "pgBkNoneText", "pgBkOpen", "pgBkRo", "pgBkDone", "pgBkMsg", "pgBkAcc", "pgBkFileShow", "pgBkFiled", "pgBkAccept", "pgBkDecline", "pgBkResched", "pgBkFile", "pgE", "pgEConfirm", "pgECancel"]) expect(read.has(k), "the panel reads " + k).toBe(true);
    const want = await design("cal", { pgEv: "FIRST" });
    const got = mine("cal", { pop: "PG-EV", evKey: "calendar:c1" });
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
  }, 30_000);

  it("the Calendar item shapes carry the same field names as the design's", async () => {
    const d = await design("cal");
    const dn = await design("cal", { pgWk: "next" });
    const g = mine("cal");
    expect(fields(g.pgCols)).toEqual(fields(d.pgCols));
    expect(fields(g.pgDays)).toEqual(fields(d.pgDays));
    const gi = (g.pgCols as Bag[]).flatMap((c) => c.items), di = (d.pgCols as Bag[]).flatMap((c) => c.items);
    expect(di.length).toBeGreaterThan(0);
    expect(fields(gi)).toEqual(fields(di));
    expect(fields(gi[0].parts)).toEqual(fields(di[0].parts));
    const gc = (g.pgCols as Bag[]).flatMap((c) => c.chips), dc = (dn.pgCols as Bag[]).flatMap((c) => c.chips);
    expect(dc.length).toBeGreaterThan(0);
    expect(fields(gc)).toEqual(fields(dc));
    for (const k of ["pgTypes", "pgHours", "pgBkTabs", "pgBkList"]) expect(fields(g[k]), k).toEqual(fields(d[k]));
    expect(g.pgBkTabs.map((x: Bag) => x.label.replace(/ · \d+$/, ""))).toEqual(d.pgBkTabs.map((x: Bag) => x.label.replace(/ · \d+$/, "")));
    expect(fields(g.pgCalFirst)).toEqual(fields(d.pgCalFirst));
    // The popover: every field it reads is in the design's pgE (an open event) and in ours.
    const popFields = [...new Set((readFileSync("app/ui/generated/_pages/Tools.tsx", "utf8").match(/v\.pgE\?\.(\w+)/g) ?? []).map((m) => m.slice(7)))];
    expect(popFields.length).toBeGreaterThan(8);
    const dp = await design("cal", { pgEv: "FIRST" });
    expect(dp.pgE, "the design's open event").toBeTruthy();
    const mp = mine("cal", { pop: "PG-EV", evKey: "calendar:c1" });
    expect(popFields.filter((k) => !(k in dp.pgE)), "popover fields not in the design").toEqual([]);
    expect(popFields.filter((k) => !(k in mp.pgE)), "popover fields missing here").toEqual([]);
  }, 30_000);

  it("the item shapes carry the same field names", async () => {
    const n = await design("notes");
    const g = mine("notes");
    expect(fields(g.pgPinned)).toEqual(fields(n.pgPinned));
    expect(fields(g.pgRecent)).toEqual(fields(n.pgRecent));
    expect(fields(g.pgLinkJobs)).toEqual(fields(n.pgLinkJobs));
    expect(fields(g.pgTabs)).toEqual(fields(n.pgTabs));
    const t = await design("tasks");
    const h = mine("tasks");
    expect(Object.keys(h.pgTaskGroups[0]).sort()).toEqual(Object.keys(t.pgTaskGroups[0]).sort());
    expect(fields(h.pgTaskGroups.flatMap((x: Bag) => x.items))).toEqual(fields(t.pgTaskGroups.flatMap((x: Bag) => x.items)));
    expect(fields(h.pgTaskJobs)).toEqual(fields(t.pgTaskJobs));
    expect(fields(h.pgListItems)).toEqual(fields(t.pgListItems));
    expect(h.pgTaskGroups.map((x: Bag) => x.name)).toEqual(t.pgTaskGroups.map((x: Bag) => x.name));
    expect(g.pgTabs.map((x: Bag) => x.label)).toEqual(n.pgTabs.map((x: Bag) => x.label));
    expect(g.pgTabs.map((x: Bag) => x.id)).toEqual(n.pgTabs.map((x: Bag) => x.id));
    expect(g.pgTabs.map((x: Bag) => x.icon)).toEqual(n.pgTabs.map((x: Bag) => x.icon));
  }, 30_000);

  // ---- Activity and Website (A23)
  const readOf = (from: string, to: string) => {
    const src = readFileSync("app/ui/generated/_pages/Tools.tsx", "utf8");
    return new Set(src.slice(src.indexOf(from), src.indexOf(to)).match(/\bv\.(pg\w+)/g)!.map((m) => m.slice(2)));
  };
  const answer: ActivityAnswer = {
    filter: null, today: "2026-12-10", timeZone: "America/Chicago", nextBefore: null, can: { money: true, audit: true, filters: ["all", "customers", "team", "approvals", "paperwork", "money", "needs"] },
    rows: [{ id: "1", kind: "team", code: "app.activity-step-entered", params: { job: "P-0042", step: "Quote" }, jobNumber: "P-0042", projectId: "p42", at: "2026-12-09T23:05:00.000000Z", actorName: "Eli Test" }],
  };
  const needsAnswer: ActivityAnswer = { ...answer, filter: "needs", rows: [{ id: "n1", kind: "needs", code: "app.needs-delivery-failed", params: { job: "P-0042", reason: "x" }, jobNumber: "P-0042", projectId: "p42", at: "2026-12-09T23:05:00.000000Z", actorName: "Eli Test" }] };
  const site: WebsiteAnswer = { range: "7d", today: "2026-12-10", timeZone: "America/Chicago", firstUse: true, inquiries: { count: 1, truncated: false, bySource: [], list: [{ id: "i1", source: "website_form", state: "open", inquiredAt: "2026-12-09T23:05:00.000000Z", jobNumber: null, addressLine: "12 Elm St", city: null, notes: null }] }, can: { file: true } };
  const withAct = (a: ActivityAnswer, ui: Partial<ToolsUi> = {}) => toolsValues({ viewer: viewerFrom(record), tool: "inbox", data: { ...baseData(), activity: { state: "ready", answer: a } }, ui: { ...NO_TOOLS_UI, ...ui } });
  const withSite = () => toolsValues({ viewer: viewerFrom(record), tool: "stats", data: { ...baseData(), website: { state: "ready", answer: site } } });

  it("the Activity tab: every key the panel and its detail read is a key the design gives and a key here", async () => {
    const read = readOf("{(v.pgIsInbox)", "{(v.pgIsStats)");
    expect(read.size).toBeGreaterThan(25);
    const want = await design("inbox", { pgActSel: "a1" });
    const got = withAct(answer, { actSel: "1" });
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
  }, 30_000);

  it("the Website tab: every key the panel reads is a key the design gives and a key here", async () => {
    const read = readOf("{(v.pgIsStats)", "{(v.shPageDenied)");
    expect(read.size).toBeGreaterThan(30);
    const want = await design("stats");
    const got = withSite();
    expect([...read].filter((k) => !(k in want)), "read but not in the design").toEqual([]);
    expect([...read].filter((k) => !(k in got)), "read but missing here").toEqual([]);
  }, 30_000);

  it("the Activity and Website item shapes carry the same field names as the design's", async () => {
    const d = await design("inbox", { pgActSel: "a1" });
    const g = withAct(answer, { actSel: "1" });
    for (const k of ["pgActFilters", "pgActRows"]) expect(fields(g[k]), k).toEqual(fields(d[k]));
    expect(fields([g.pgA])).toEqual(fields([d.pgA]));
    expect(Object.keys(g.pgActFirst).sort()).toEqual(Object.keys(d.pgActFirst).sort());
    const dn = await design("inbox", { pgActF: "need" });
    const gn = withAct(needsAnswer);
    expect(dn.pgNeedRows.length).toBeGreaterThan(0);
    expect(fields(gn.pgNeedRows)).toEqual(fields(dn.pgNeedRows));
    // The design's chip labels: ours are the engine-backed subset, each the design's own word.
    const labels = new Set((d.pgActFilters as Bag[]).map((f) => String(f.label).replace(/ · \d+$/, "")));
    for (const f of g.pgActFilters as Bag[]) expect(labels.has(f.label), f.label).toBe(true);
    const w = await design("stats");
    const gw = withSite();
    expect(fields(gw.pgReqs)).toEqual(fields(w.pgReqs));
    expect(Object.keys(gw.pgReqFirst).sort()).toEqual(Object.keys(w.pgReqFirst).sort());
  }, 30_000);
});
