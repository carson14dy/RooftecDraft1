// A21 T5: the rail's Notes (P-11) and Tasks (P-12) popups from the member's own records: the rows, the empty case (no sample
// row), the calls, and the sample build's separation. Synthetic data only.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import type { NoteRecord, TaskRecord } from "../../app/pages/tools/values";
import { LIVE_LOCAL, liveValues } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { NO_RAIL, NO_RAIL_ACTIONS, type RailActions, type RailState } from "../../app/shell/popups/rail";
import { localStore } from "../../app/shell/popups/state";
import { titleOfText } from "../../app/shell/rail";
import { NO_PEOPLE, viewerRecord } from "../support/viewer-record";

const me = viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin", companyName: "Example Roofing" }));
const note = (id: string, over: Partial<NoteRecord> = {}): NoteRecord => ({ id, title: "Note " + id, body: "text", pinned: false, projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", updatedAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const task = (id: string, over: Partial<TaskRecord> = {}): TaskRecord => ({ id, title: "Task " + id, due: "2026-12-10", done: false, doneAt: null, group: "today", listId: "l1", projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const ready = (notes: NoteRecord[], tasks: TaskRecord[]): RailState => ({
  state: "ready", notes, tasks, today: "2026-12-10", defaultListId: "l1", lists: [{ id: "l1", name: "Tasks", isDefault: true, open: 1, done: 0 }], jobs: [{ id: "j1", number: "P-0007", address: null, stepName: "Quote", stepColor: "#123456" }],
});

function values(state: RailState, local = LIVE_LOCAL, act: RailActions = NO_RAIL_ACTIONS, extra: { offline?: boolean; onLocal?: (p: any) => void } = {}) {
  return liveValues(new PopupManager(localStore()), {
    viewer: me, query: "", offline: extra.offline ?? false, keys: true, onKeys: () => undefined, act: NO_PEOPLE, local, onLocal: extra.onLocal ?? (() => undefined), rail: { state, act },
  }) as Record<string, any>;
}

describe("the rail's Notes and Tasks popups show the member's own records (A21)", () => {
  it("lists pinned notes, then the newest three others, each linking to its note", () => {
    const v = values(ready([note("a", { pinned: true, jobNumber: "P-0007" }), note("b"), note("c"), note("d"), note("e")], []));
    expect(v.shNotesPinned).toEqual([{ title: "Note a", meta: "Pat Example · Yesterday · P-0007", href: "/tools/notes?note=a" }]);
    expect(v.shNotesRecent.map((n: any) => [n.title, n.href])).toEqual([["Note b", "/tools/notes?note=b"], ["Note c", "/tools/notes?note=c"], ["Note d", "/tools/notes?note=d"]]);
    expect(v.shNotesRecent[0]).toMatchObject({ init: me.initials });
  });

  it("groups tasks by the server's group; no-date is under Coming up, never Today", () => {
    const v = values(ready([], [task("o", { group: "overdue", due: "2026-12-08" }), task("t"), task("n", { group: "no-date", due: null }), task("l", { group: "later", due: "2026-12-11", jobNumber: "P-0007" }), task("x", { group: "done", done: true })]));
    const by = Object.fromEntries(v.shTaskGroups.map((g: any) => [g.name, g]));
    expect(by.Overdue.items.map((t: any) => t.title)).toEqual(["Task o"]);
    expect(by.Today.items.map((t: any) => t.title)).toEqual(["Task t"]);
    expect(by["Coming up"].items.map((t: any) => [t.title, t.due])).toEqual([["Task n", ""], ["Task l", "Tomorrow"]]);
    expect(by["Coming up"].items[1]).toMatchObject({ job: "P-0007 · Quote", c: "#123456", aria: "Mark done: Task l" });
    expect(by.Done.items[0]).toMatchObject({ done: "true", aria: "Done: Task x" });
    expect(by.Today.n).toBe("1 open");
  });

  it("empty or not read: no row and no sample row, and the team view has none", () => {
    for (const s of [NO_RAIL, ready([], []), { ...NO_RAIL, state: "unavailable" as const }]) {
      const v = values(s);
      expect(v.shNotesPinned).toEqual([]);
      expect(v.shNotesRecent).toEqual([]);
      expect(v.shTaskGroups.every((g: any) => !g.any && g.items.length === 0)).toBe(true);
    }
    const team = values(ready([], [task("t")]), { ...LIVE_LOCAL, taskView: "team" });
    expect(team.shTaskGroups.every((g: any) => !g.any)).toBe(true);
  });

  it("saves and adds through the calls, only with text and online", () => {
    const calls: string[] = [];
    const act: RailActions = { saveNote: (t) => calls.push("note:" + t), addTask: (t) => calls.push("task:" + t), toggleTask: (t, d) => calls.push("toggle:" + t.id + d) };
    const typed = { ...LIVE_LOCAL, note: " Call back ", task: "Order tomorrow" };
    const v = values(ready([], [task("t")]), typed, act);
    expect(v).toMatchObject({ shNoteEmpty: false, shTaskNo: false });
    v.shNoteSave();
    v.shNoteKey({ key: "Enter", metaKey: true, preventDefault: () => undefined });
    v.shTaskAdd();
    v.shTaskKey({ key: "Enter", preventDefault: () => undefined });
    v.shTaskGroups[1].items[0].toggle();
    expect(calls).toEqual(["note:Call back", "note:Call back", "task:Order tomorrow", "task:Order tomorrow", "toggle:ttrue"]);
    const empty = values(ready([], []), LIVE_LOCAL, act);
    expect(empty).toMatchObject({ shNoteEmpty: true, shTaskNo: true });
    empty.shNoteSave();
    empty.shTaskAdd();
    const off = values(ready([], []), typed, act, { offline: true });
    expect(off).toMatchObject({ shNoteEmpty: true, shTaskNo: true });
    off.shTaskAdd();
    expect(calls).toHaveLength(5);
  });

  it("typing goes to the layout's drafts", () => {
    let got: object = {};
    const v = values(NO_RAIL, LIVE_LOCAL, NO_RAIL_ACTIONS, { onLocal: (p) => (got = { ...got, ...p }) });
    v.shNoteInput({ target: { value: "n" } });
    v.shTaskInput({ target: { value: "t" } });
    expect(got).toEqual({ note: "n", task: "t" });
  });

  it("a note's title is its first line, cut at 80 letters", () => {
    expect(titleOfText("\n  Ridge vent plan  \nmore")).toBe("Ridge vent plan");
    expect(titleOfText("x".repeat(100))).toBe("x".repeat(79) + "…");
  });

  it("the sample build never reads these files: its frame is the design's own logic", () => {
    for (const f of ["../../app/sample/office.tsx"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src).not.toMatch(/shell\/rail|popups\/rail|popups\/live/);
    }
  });
});
