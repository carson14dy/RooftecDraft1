import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { NO_TOOLS_UI, toolsValues, type NoteRecord, type TaskRecord, type ToolsData, type ToolsUi } from "../../app/pages/tools/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";

// A21 T3: the Tools page's values builder gives the same Notes and Tasks keys, with the same item field names, as the design's own logic
// (the Owner, a fresh story). The sample render stays on the design logic; this test keeps the two from drifting.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Tools.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Tools.logic.ts");

async function design(tool: "cal" | "notes" | "tasks", state: Record<string, unknown> = {}): Promise<Bag> {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Tools.tsx"]!();
  const l = await logics["../../app/ui/legacy/Tools.logic.ts"]!();
  const host = new DcHost({ file: "Tools", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) });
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
    expect(g.pgTabs.map((x: Bag) => x.label)).toEqual(n.pgTabs.map((x: Bag) => x.label).filter((l: string) => ["Calendar", "Notes", "Tasks"].includes(l)));
    expect(g.pgTabs.map((x: Bag) => x.id)).toEqual(n.pgTabs.map((x: Bag) => x.id).filter((i: string) => ["pg-tab-cal", "pg-tab-notes", "pg-tab-tasks"].includes(i)));
  }, 30_000);
});
