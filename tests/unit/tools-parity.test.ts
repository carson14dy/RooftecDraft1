import { readFileSync } from "node:fs";

import { describe, expect, it, vi } from "vitest";

import { toolsValues, type NoteRecord, type TaskRecord } from "../../app/pages/tools/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { withInstance } from "../../app/sample/office";
import { DcHost, boardProps, type BoardMeta, type LogicClass, type Screen } from "../../app/ui/dc";
import type { Bag } from "../../app/ui/runtime";

// A21 T3: the Tools page's values builder gives the same Notes and Tasks keys, with the same item field names, as the design's own logic
// (the Owner, a fresh story). The sample render stays on the design logic; this test keeps the two from drifting.
type ScreenModule = { default: Screen; meta: BoardMeta };
const screens = import.meta.glob<ScreenModule>("../../app/ui/generated/Tools.tsx");
const logics = import.meta.glob<{ default: LogicClass }>("../../app/ui/legacy/Tools.logic.ts");

async function design(tool: "notes" | "tasks"): Promise<Bag> {
  vi.resetModules();
  const s = await screens["../../app/ui/generated/Tools.tsx"]!();
  const l = await logics["../../app/ui/legacy/Tools.logic.ts"]!();
  const host = new DcHost({ file: "Tools", Logic: withInstance(l.default), screen: s.default, props: boardProps(s.meta, { viewAs: "owner" }) });
  host.logic.state = { ...host.logic.state, pgTool: tool };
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
const mine = (tool: string) => toolsValues({
  viewer: viewerFrom(record), tool,
  data: {
    state: "ready", today: "2026-12-10", defaultListId: "l1", lists: [{ id: "l1", name: "Tasks", isDefault: true, open: 1, done: 1 }],
    notes: [note("n1", { pinned: true }), note("n2")], tasks: [task("t1", { jobNumber: "P-1042" }), task("t2", { group: "done", done: true })],
    jobs: [{ number: "P-1042", address: "4812 S Larkspur Ave" }],
  },
});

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
    expect(g.pgTabs.map((x: Bag) => x.label)).toEqual(n.pgTabs.map((x: Bag) => x.label).filter((l: string) => ["Notes", "Tasks"].includes(l)));
    expect(g.pgTabs.map((x: Bag) => x.id)).toEqual(n.pgTabs.map((x: Bag) => x.id).filter((i: string) => ["pg-tab-notes", "pg-tab-tasks"].includes(i)));
  }, 30_000);
});
