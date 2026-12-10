// A21 T3: the Tools values builder (app/pages/tools/values.ts) from fixture data: the tab strip from LIVE_TOOLS, the Notes and Tasks panels,
// the groups from the server's own group, and Page(v) and PageAfter(v) drawn from it with none of the design's sample rows.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { dueText, jobChip, LIVE_TOOLS, NO_TOOLS_UI, toolOf, toolsValues, type NoteRecord, type TaskRecord, type ToolsData, type ToolsInput, type ToolsUi } from "../../app/pages/tools/values";
import { viewerFrom, type ViewerRecord } from "../../app/lib/viewer";
import { Page, PageAfter } from "../../app/ui/generated/_pages/Tools";
import type { Bag } from "../../app/ui/runtime";

const record: ViewerRecord = {
  userId: "u1", id: "m1", name: "Test Owner", role: "owner_admin", isOwner: true, language: "en", companyId: "c1", companyName: "Example Roofing", companyRevision: 1,
  teamId: "t1", teamName: "Team 1", companies: [], teams: [], revenueTotals: true,
};
const owner = viewerFrom(record);
const pm = viewerFrom({ ...record, role: "project_manager", isOwner: undefined });

const note = (id: string, over: Partial<NoteRecord> = {}): NoteRecord => ({ id, title: "Note " + id, body: "plain text " + id, pinned: false, projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", updatedAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const task = (id: string, over: Partial<TaskRecord> = {}): TaskRecord => ({ id, title: "Task " + id, due: "2026-12-10", done: false, doneAt: null, group: "today", listId: "l1", projectId: null, jobNumber: null, createdAt: "2026-12-09T15:00:00.000000Z", revision: 1, ...over });
const data = (over: Partial<ToolsData> = {}): ToolsData => ({
  state: "ready", today: "2026-12-10", defaultListId: "l1",
  lists: [{ id: "l1", name: "Tasks", isDefault: true, open: 3, done: 1 }, { id: "l2", name: "Supplier calls", isDefault: false, open: 0, done: 0 }],
  notes: [note("n1", { pinned: true, jobNumber: "P-1042" }), note("n2", { title: "Gutter measure" })],
  tasks: [
    task("over", { due: "2026-12-08", group: "overdue" }), task("now"), task("soon", { due: "2026-12-12", group: "later", jobNumber: "P-1042" }),
    task("nodate", { due: null, group: "no-date" }), task("fin", { group: "done", done: true }),
  ],
  jobs: [{ number: "P-1042", address: "4812 S Larkspur Ave", stepName: "Quote", stepColor: "#2E7D32" }, { number: "P-1050", address: null }],
  ...over,
});
const build = (tool: string, d: ToolsData = data(), over: Partial<Omit<ToolsInput, "ui">> & { ui?: Partial<ToolsUi> } = {}) =>
  toolsValues({ viewer: owner, tool, data: d, ...over, ui: { ...NO_TOOLS_UI, ...over.ui } });
const text = (x: unknown) => JSON.stringify(x, (_k, v) => (typeof v === "function" ? undefined : v));
const html = (v: Bag) => renderToStaticMarkup(createElement("div", null, Page(v), PageAfter(v)));

describe("the tab strip", () => {
  it("is built from LIVE_TOOLS, in the design's words, and marks the open tool", () => {
    expect([...LIVE_TOOLS]).toEqual(["notes", "tasks"]);
    const v = build("tasks");
    expect(v.pgTabs.map((t: Bag) => [t.id, t.label, t.on, t.ti])).toEqual([["pg-tab-notes", "Notes", "false", "-1"], ["pg-tab-tasks", "Tasks", "true", "0"]]);
    expect(v).toMatchObject({ pgTabId: "pg-tab-tasks", pgIsNotes: false, pgIsTasks: true, pgIsCal: false, pgIsInbox: false, pgIsStats: false });
  });
  it("an unknown tool opens the first live tool; picking and arrow keys call go", () => {
    expect(toolOf("cal")).toBe("notes");
    expect(toolOf(undefined)).toBe("notes");
    const go = vi.fn();
    const v = build("bogus", data(), { actions: { go } });
    expect(v.pgIsNotes).toBe(true);
    v.pgTabs[1].pick();
    expect(go).toHaveBeenLastCalledWith("tasks");
    v.pgTabs[0]!.key({ key: "ArrowLeft", preventDefault: () => {} });
    expect(go).toHaveBeenLastCalledWith("tasks");
    v.pgTabs[0].pick();
    expect(go).toHaveBeenCalledTimes(2);
  });
});

describe("Notes", () => {
  it("lists pinned then recent, selects the first note, and has no team-share, checklist or As of", () => {
    const v = build("notes");
    expect(v.pgPinned.map((n: Bag) => n.title)).toEqual(["Note n1"]);
    expect(v.pgRecent.map((n: Bag) => n.title)).toEqual(["Gutter measure"]);
    expect(v.pgPinned[0]).toMatchObject({ on: "true", init: "TO", meta: "Test Owner · Yesterday · P-1042" });
    expect(v).toMatchObject({ pgAnyPinned: true, pgHasNote: true, pgNoteTitle: "Note n1", pgNoteIsInstall: false, pgAsOf: false, pgReady: true, pgFirst: false, pgOwner: true });
    expect(v.pgNoteMeta).not.toMatch(/shared with the team/);
    expect(v.pgChecks).toEqual([]);
  });
  it("search, typed titles and the saved indicator", () => {
    const v = build("notes", data(), { ui: { noteQ: " PLAIN text N2 ", titles: { n2: "" }, saved: "saved", noteId: "n2" } });
    expect(v.pgPinned).toEqual([]);
    expect(v.pgNoHit).toBe(false);
    expect(v.pgRecent[0].title).toBe("Untitled note");
    expect(v).toMatchObject({ pgNoteTitle: "", pgSavedShow: true, pgEditing: false });
    const none = build("notes", data(), { ui: { noteQ: "zzz" } });
    expect(none).toMatchObject({ pgNoHit: true, pgNoHitText: "No note matches “zzz”." });
  });
  it("the callbacks reach the page's actions", () => {
    const a = { pickNote: vi.fn(), newNote: vi.fn(), noteTitle: vi.fn(), search: vi.fn(), noteInput: vi.fn(), linkJob: vi.fn() };
    const v = build("notes", data(), { actions: a });
    v.pgRecent[0].pick(); v.pgPinned[0].pick();
    expect(a.pickNote).toHaveBeenCalledTimes(1); expect(a.pickNote).toHaveBeenCalledWith("n2");
    v.pgNewNote(); expect(a.newNote).toHaveBeenCalled();
    v.pgNoteTitleIn({ target: { value: "New" } }); expect(a.noteTitle).toHaveBeenCalledWith("n1", "New");
    v.pgNoteSearch({ target: { value: "x" } }); expect(a.search).toHaveBeenCalledWith("x");
    v.pgNoteInput(); expect(a.noteInput).toHaveBeenCalled();
    expect(v.pgLinkJobs.map((j: Bag) => j.label)).toEqual(["P-1042 · 4812 S Larkspur Ave", "P-1050 · no address yet"]);
    v.pgLinkJobs[0].pick(); expect(a.linkJob).toHaveBeenCalledWith("P-1042");
  });
  it("first use, loading and unavailable", () => {
    expect(build("notes", data({ notes: [] }))).toMatchObject({ pgFirst: true, pgReady: false, pgHasNote: false });
    expect(build("notes", data({ notes: [] })).pgNotesFirst.first).toBe("No notes yet.");
    expect(build("notes", data({ state: "loading", notes: [] }))).toMatchObject({ pgLoading: true, pgFirst: false, pgReady: false });
    expect(build("notes", data({ state: "unavailable", notes: [] }))).toMatchObject({ pgUnavailable: true, pgFirst: false });
  });
});

describe("Tasks", () => {
  it("groups come from the server's group; no-date is under Coming up with no due line, never Today", () => {
    const g = build("tasks").pgTaskGroups as Bag[];
    expect(g.map((x) => [x.name, x.n, x.items.map((i: Bag) => i.title)])).toEqual([
      ["Overdue", "1 open", ["Task over"]], ["Today", "1 open", ["Task now"]], ["Coming up", "2 open", ["Task soon", "Task nodate"]], ["Done", "1 done", ["Task fin"]],
    ]);
    const nodate = g[2]!.items.find((i: Bag) => i.title === "Task nodate");
    expect(nodate.due).toBe("");
    expect(g[1]!.items.map((i: Bag) => i.title)).not.toContain("Task nodate");
    expect(g.map((x) => x.style)).toEqual(["color:var(--alert-ink)", "", "", ""]);
  });
  it("a group comes from the server's word, not from the due date", () => {
    const g = build("tasks", data({ tasks: [task("x", { due: "2026-12-01", group: "later" })] })).pgTaskGroups as Bag[];
    expect(g.map((x) => x.items.length)).toEqual([0, 0, 1, 0]);
  });
  it("due words, done state and the job chip with the step's name and colour", () => {
    const items = (build("tasks").pgTaskGroups as Bag[]).flatMap((x) => x.items);
    const by = (t: string) => items.find((i: Bag) => i.title === t);
    expect(by("Task now")).toMatchObject({ due: "Today", hasJob: false, job: "", done: "false", cls: "", aria: "Mark done: Task now", cbId: "pg-tk-now" });
    expect(by("Task over").due).toBe("Dec 8");
    expect(by("Task soon")).toMatchObject({ due: "Sat", hasJob: true, job: "P-1042 · Quote", c: "#2E7D32" });
    expect(by("Task fin")).toMatchObject({ done: "true", cls: " is-done", aria: "Done: Task fin" });
    expect(dueText("2026-12-11", "2026-12-10")).toBe("Tomorrow");
    expect(dueText(null, "2026-12-10")).toBe("");
  });
  it("a job with no known step shows its number and address on the neutral colour", () => {
    expect(jobChip("P-1050", data().jobs)).toEqual({ label: "P-1050", color: "#8A97A6" });
    expect(jobChip("P-1050", [{ number: "P-1050", address: "9 Elm St" }])).toEqual({ label: "P-1050 · 9 Elm St", color: "#8A97A6" });
    expect(jobChip("P-9999", [])).toEqual({ label: "P-9999", color: "#8A97A6" });
  });
  it("the saved lists, the Lists button for the Owner only, and the list's own tasks", () => {
    const v = build("tasks");
    expect(v.pgListItems.map((l: Bag) => [l.label, l.n, l.checked])).toEqual([["Tasks", "3", "true"], ["Supplier calls", "", "false"]]);
    expect(v).toMatchObject({ pgOwner: true, pgListsLabel: "Lists", pgIsList: true, pgIsQ: false });
    const pick = vi.fn(); const w = build("tasks", data({ tasks: [task("a"), task("b", { listId: "l2" })] }), { ui: { listId: "l2" }, actions: { pickList: pick } });
    expect(w.pgListsLabel).toBe("Supplier calls");
    expect((w.pgTaskGroups as Bag[]).flatMap((x) => x.items).map((i: Bag) => i.title)).toEqual(["Task b"]);
    w.pgListItems[0].pick(); expect(pick).toHaveBeenCalledWith("l1");
    expect(toolsValues({ viewer: pm, tool: "tasks", data: data() }).pgOwner).toBe(false);
  });
  it("the add row, the job and due pickers, the board toggle and toggling a task", () => {
    const a = { addTask: vi.fn(), taskInput: vi.fn(), pickJob: vi.fn(), dueIn: vi.fn(), setView: vi.fn(), toggleTask: vi.fn() };
    const v = build("tasks", data(), { ui: { taskDraft: "Call Pat", taskDue: "tomorrow", taskJob: "P-1042", taskErr: "bad" }, actions: a });
    expect(v).toMatchObject({ pgTaskDraft: "Call Pat", pgTaskTyped: true, pgTaskDue: "tomorrow", pgTaskJob: "P-1042", pgTaskErr: "bad", pgTaskErrOn: "true", pgTvIsList: true });
    expect(v.pgTaskJobs.map((o: Bag) => o.v)).toEqual(["", "P-1042", "P-1050"]);
    v.pgTaskKey({ key: "Enter", preventDefault: () => {} }); v.pgTaskAdd();
    expect(a.addTask).toHaveBeenCalledTimes(2);
    v.pgTaskInput({ target: { value: "x" } }); expect(a.taskInput).toHaveBeenCalledWith("x");
    v.pgTaskJobPick({ target: { value: "P-1050" } }); expect(a.pickJob).toHaveBeenCalledWith("P-1050");
    v.pgTaskDueIn({ target: { value: "fri" } }); expect(a.dueIn).toHaveBeenCalledWith("fri");
    v.pgTvPickBoard(); expect(a.setView).toHaveBeenCalledWith("board");
    v.pgTaskGroups[1].items[0].toggle(); expect(a.toggleTask).toHaveBeenCalledWith(expect.objectContaining({ id: "now" }), true);
    v.pgTaskGroups[3].items[0].toggle(); expect(a.toggleTask).toHaveBeenLastCalledWith(expect.objectContaining({ id: "fin" }), false);
    expect(build("tasks", data(), { ui: { taskView: "board" } })).toMatchObject({ pgTvIsBoard: true, pgTvBoard: "true", pgTvIsList: false });
  });
  it("empty, loading and unavailable", () => {
    expect(build("tasks", data({ tasks: [] }))).toMatchObject({ pgFirst: true, pgReady: false, pgTaskNone: true });
    expect(build("tasks", data({ tasks: [] })).pgTasksFirst.first).toBe("No tasks yet.");
    expect(build("tasks", data({ state: "loading", tasks: [] }))).toMatchObject({ pgLoading: true });
    expect(build("tasks", data({ state: "unavailable", tasks: [] }))).toMatchObject({ pgUnavailable: true });
  });
});

describe("Page(v) and PageAfter(v) drawn from the bag", () => {
  const sample = ["Install day", "Tarp the beds", "Counsel questions", "CPA questions", "shared with the team", "Pat Lindgren", "As of 10:12 am", "Magnet sweep", "Checklist", "Call Pat", "P-1039"];
  for (const tool of ["notes", "tasks"]) {
    for (const [name, d] of [["empty", data({ notes: [], tasks: [], lists: [], jobs: [] })], ["filled", data()], ["loading", data({ state: "loading", notes: [], tasks: [] })], ["unavailable", data({ state: "unavailable", notes: [], tasks: [] })]] as const) {
      it(`${tool}, ${name}: renders without throwing and without the design's sample rows`, () => {
        const out = html(build(tool, d));
        expect(out.length).toBeGreaterThan(200);
        for (const s of sample) expect(out, s).not.toContain(s);
      });
    }
  }
  it("filled Notes and Tasks draw the fixture's rows", () => {
    const n = html(build("notes"));
    expect(n).toContain("Gutter measure");
    expect(n).toContain("Note editor");
    const t = html(build("tasks"));
    for (const s of ["Coming up", "Overdue", "Task soon", "P-1042 · Quote"]) expect(t, s).toContain(s);
    expect(html(build("tasks", data(), { ui: { pop: "PG-LISTS" } }))).toContain("Supplier calls");
    expect(html(build("notes", data(), { ui: { pop: "PG-LINKJOB" } }))).toContain("P-1050 · no address yet");
    expect(html(build("tasks", data({ tasks: [task("x")] }), { ui: { taskView: "board" } }))).toContain("Nothing here.");
  });
  it("the new-task box's hint is the live one, never the design's sample (A21 re-pin)", () => {
    expect(build("tasks").pgTaskPh).toBe("Add a task… try “Call the supplier tomorrow”");
    expect(html(build("tasks"))).toContain('placeholder="Add a task… try “Call the supplier tomorrow”"');
  });
  it("the data has no sample strings of its own", () => {
    expect(text(build("tasks"))).not.toMatch(/Install day|Tarp the beds|Pat Lindgren/);
  });
});
