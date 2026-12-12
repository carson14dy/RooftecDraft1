// A21 T3: the Tools values builder (app/pages/tools/values.ts) from fixture data: the tab strip from LIVE_TOOLS, the Notes and Tasks panels,
// the groups from the server's own group, and Page(v) and PageAfter(v) drawn from it with none of the design's sample rows.
import { readFileSync } from "node:fs";

import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { ACTIVITY_AMOUNT_WORD, ACTIVITY_WORD, clockText, dueText, hoursRows, jobChip, LIVE_TOOLS, NO_TOOLS_UI, toolOf, toolsValues, zoneName, type BookingRecord, type CalChip, type CalEvent, type CalFeed, type CalRights, type ActivityAnswer, type ActivityRow, type CalendarData, type InquiryRecord, type NoteRecord, type TaskRecord, type ToolsData, type ToolsInput, type ToolsUi, type WebsiteAnswer } from "../../app/pages/tools/values";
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
    expect([...LIVE_TOOLS]).toEqual(["cal", "notes", "tasks", "inbox", "stats"]);
    const v = build("tasks");
    expect(v.pgTabs.map((t: Bag) => [t.id, t.label, t.on, t.ti])).toEqual([["pg-tab-cal", "Calendar", "false", "-1"], ["pg-tab-notes", "Notes", "false", "-1"], ["pg-tab-tasks", "Tasks", "true", "0"], ["pg-tab-inbox", "Activity", "false", "-1"], ["pg-tab-stats", "Website", "false", "-1"]]);
    expect(v).toMatchObject({ pgTabId: "pg-tab-tasks", pgIsNotes: false, pgIsTasks: true, pgIsCal: false, pgIsInbox: false, pgIsStats: false });
  });
  it("an unknown tool opens the first live tool; picking and arrow keys call go", () => {
    expect(toolOf("cal")).toBe("cal");
    expect(toolOf("inbox")).toBe("inbox");
    expect(toolOf("stats")).toBe("stats");
    expect(toolOf("planner")).toBe("cal");
    expect(toolOf(undefined)).toBe("cal");
    const go = vi.fn();
    const v = build("bogus", data(), { actions: { go } });
    expect(v.pgIsCal).toBe(true);
    v.pgTabs[1].pick();
    expect(go).toHaveBeenLastCalledWith("notes");
    v.pgTabs[0]!.key({ key: "ArrowLeft", preventDefault: () => {} });
    expect(go).toHaveBeenLastCalledWith("stats");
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

// ---- Calendar (A22)
const ALL: CalRights = { write: true, office: true, decide: true, settings: true };
const NONE: CalRights = { write: false, office: false, decide: false, settings: false };
const ev = (id: string, over: Partial<CalEvent> = {}): CalEvent => ({
  source: "calendar", id, kind: "inspection", title: "Inspect P-0042", startsOn: "2026-12-10", endsOn: "2026-12-10", startTime: "09:00", endTime: "10:00", state: "confirmed", cancelReason: null,
  projectId: "p42", jobNumber: "P-0042", crewMemberId: null, notes: null, revision: 1, canEdit: true, ...over,
});
const chip = (kind: string, over: Partial<CalChip> = {}): CalChip => ({ kind, category: kind === "refund" ? "money" : "legal", label: "The server's own English", jobNumber: "P-0042", projectId: "p42", sourceId: "k-" + kind, day: "2026-12-11", ...over });
const feed = (over: Partial<CalFeed> = {}): CalFeed => ({
  from: "2026-12-06", to: "2026-12-12", today: "2026-12-10", timeZone: "America/Chicago", hasAny: true, can: ALL, events: [], chips: [], undated: [], ...over,
});
const filledFeed = (over: Partial<CalFeed> = {}): CalFeed => feed({
  events: [
    ev("c1", { state: "tentative", notes: "Bring the ladder" }),
    ev("c2", { kind: "office", title: "Supplier call", startTime: null, endTime: null, projectId: null, jobNumber: null, state: "cancelled", cancelReason: "Rained out", canEdit: false }),
    ev("s1", { source: "schedule", kind: "install", title: "The server's Install", startsOn: "2026-12-08", endsOn: "2026-12-09", startTime: null, endTime: null, crewOverlap: true, readOnly: true, canEdit: undefined }),
    ev("b1", { source: "booking", kind: "estimate_review", title: "Estimate review", startsOn: "2026-12-11", endsOn: "2026-12-11", startTime: "14:00", endTime: "14:30", addressLine: "9 Elm St", projectId: null, jobNumber: null, readOnly: true, canEdit: undefined }),
    ev("c3", { startsOn: "2026-12-07", endsOn: "2026-12-07", title: "Walk the Elm job", kind: "closeout" }),
  ],
  chips: [chip("sd_signing"), chip("refund", { day: "2026-12-12", projectId: null })],
  undated: [chip("ftc", { day: undefined, unknownReason: "no sent date" })],
  ...over,
});
const booking = (id: string, over: Partial<BookingRecord> = {}): BookingRecord => ({
  id, eventType: "inspection", requestedStart: "2026-12-15T22:00:00.000000Z", requestedEnd: "2026-12-15T23:00:00.000000Z", addressLine: "77 Pine Rd", notes: null, state: "pending",
  projectId: null, jobNumber: null, revision: 1, outsideAvailability: true, availabilityReasons: ["notice"], ...over,
});
const calData = (f: CalFeed | null, over: Partial<CalendarData> = {}): ToolsData => data({
  cal: {
    state: "ready", feed: f, bookings: { can: f?.can, seesJobs: true, bookings: [booking("r1")] }, contactText: "bookings@example.test · 605 555 0100",
    availability: { weekly: [null, { open: "08:00", close: "17:30" }, { open: "08:00", close: "17:30" }, { open: "08:00", close: "17:30" }, { open: "08:00", close: "17:30" }, { open: "08:00", close: "17:30" }, { open: "09:00", close: "17:00" }], noticeHours: null, dailyCap: 4, allowInspection: true, allowEstimateReview: false, revision: 1, fallbackWeekly: null },
    ...over,
  },
});
const gcViewer = viewerFrom({ ...record, role: "general_contractor", isOwner: undefined });
const calBuild = (d: ToolsData, over: Partial<Omit<ToolsInput, "ui">> & { ui?: Partial<ToolsUi> } = {}) => build("cal", d, over);
const DESIGN_SAMPLE = ["Aspen Ridge", "Willow Way", "Larkspur", "P-1044", "P-1041", "P-1039", "P-1036", "Jaran", "Gabe", "Eli", "Nov 14", "Nov 15", "Week of Nov", "As of 10:12 am", "Carson", "Gabe, Eli", "45 min"];

describe("Calendar: the week from the feed", () => {
  it("builds seven columns from the feed's range, marks today, and puts events and chips on their own days", () => {
    const v = calBuild(calData(filledFeed()));
    expect(v.pgCols.map((c: Bag) => c.w + c.n)).toEqual(["Sun6", "Mon7", "Tue8", "Wed9", "Thu10", "Fri11", "Sat12"]);
    expect(v.pgCols.map((c: Bag) => c.cls)).toEqual(["", "", "", "", " is-today", "", ""]);
    expect(v.pgCols[4].label).toBe("Thursday, Dec 10, today");
    const by = (i: number) => v.pgCols[i].items.map((x: Bag) => x.title);
    expect(by(2)).toEqual(["Install P-0042"]);
    expect(by(3)).toEqual(["Install P-0042"]);
    expect(by(1)).toEqual(["Walk the Elm job"]);
    expect(by(4)).toEqual(["Inspect P-0042", "Supplier call"]);
    expect(by(5)).toEqual(["Estimate review"]);
    expect(v.pgCols[5].chips.map((c: Bag) => c.label)).toEqual(["SD signing window ends · P-0042"]);
    expect(v.pgCols[6].chips.map((c: Bag) => c.label)).toEqual(["Refund due · P-0042"]);
    expect(v.pgCols[0].none).toBe(true);
    expect(v).toMatchObject({ pgIsCal: true, pgReady: true, pgFirst: false, pgWkThis: "true", pgWkNext: "false", pgCvWeek: "true", pgIsDay: false, pgCalRange: "Week of Dec 6 to 12" });
    expect(v.pgDays).toHaveLength(7);
  });
  it("words come from the kind, never the server's English; a typed title stays as typed", () => {
    const v = calBuild(calData(filledFeed()));
    const all = (v.pgCols as Bag[]).flatMap((c) => c.items);
    expect(text(v)).not.toMatch(/server's/);
    expect(all.find((x: Bag) => x.title === "Estimate review")).toMatchObject({ state: "Confirmed", time: "2:00 pm" });
    expect(all.find((x: Bag) => x.title === "Install P-0042").parts).toEqual([{ t: "Install ", c: "" }, { t: "P-0042", c: "pg-nb" }]);
    expect(all.find((x: Bag) => x.title === "Supplier call")).toMatchObject({ time: "All day", cls: " is-off", state: "Cancelled" });
    expect(all.find((x: Bag) => x.title === "Inspect P-0042")).toMatchObject({ cls: " is-dash", state: "Tentative", sub: "Roof inspection · Bring the ladder" });
  });
  it("crew overlap is a warning in the sub line and the aria, never the late class", () => {
    const it = (calBuild(calData(filledFeed())).pgCols[2].items as Bag[])[0]!;
    expect(it.sub).toContain("Crew has another install these days");
    expect(it.aria).toContain("Crew has another install these days");
    expect(it.cls).not.toContain("is-late");
    expect(it.cls).not.toContain("is-dash");
  });
  it("chips link to the job page only when the project is present; undated chips never take a day", () => {
    const v = calBuild(calData(filledFeed()));
    expect(v.pgCols[5].chips[0]).toMatchObject({ isLink: true, isText: false, isClock: false, href: "/projects/p42" });
    expect(v.pgCols[6].chips[0]).toMatchObject({ isLink: false, isText: true, href: "" });
    expect((v.pgCols as Bag[]).flatMap((c) => c.chips)).toHaveLength(2);
    expect(v.pgCalCount).toBe("4 events · 2 dates · 1 date unknown · Times are Central");
  });
  it("this week and next week come from the feed's own range; the Day view shows the picked day", () => {
    const go = { calWeek: vi.fn(), calView: vi.fn(), calDay: vi.fn() };
    const next = calBuild(calData(feed({ from: "2026-12-13", to: "2026-12-19" })), { actions: go });
    expect(next).toMatchObject({ pgWkThis: "false", pgWkNext: "true", pgCalRange: "Week of Dec 13 to 19" });
    next.pgPickThis(); expect(go.calWeek).toHaveBeenCalledWith("this");
    next.pgPickNext(); expect(go.calWeek).toHaveBeenCalledTimes(1);
    const day = calBuild(calData(filledFeed()), { ui: { calView: "day" }, actions: go });
    expect(day).toMatchObject({ pgIsDay: true, pgCvDay: "true", pgWeekCls: " is-day", pgCalRange: "Today, Thursday Dec 10" });
    expect(day.pgCols).toHaveLength(1);
    expect(day.pgCols[0].w + day.pgCols[0].n).toBe("Thu10");
    expect(calBuild(calData(filledFeed()), { ui: { calView: "day", calDay: 1 } }).pgCalRange).toBe("Monday, Dec 7");
    day.pgDays[2].pick(); expect(go.calDay).toHaveBeenCalledWith(2);
    day.pgPickWeek(); expect(go.calView).toHaveBeenCalledWith("week");
    expect(calBuild(calData(feed({ from: "2026-11-29", to: "2026-12-05", today: "2026-12-02" }))).pgCalRange).toBe("Week of Nov 29 to Dec 5");
  });
  it("the zone line names the company's zone; one that cannot be named reads as stored; today comes from the feed", () => {
    expect(zoneName("America/Denver")).toBe("Mountain");
    expect(zoneName("Europe/Paris")).toBe("Europe/Paris");
    expect(calBuild(calData(feed({ timeZone: "America/New_York" }))).pgCalCount).toContain("Times are Eastern");
    expect(calBuild(calData(feed({ today: "2026-12-09" }))).pgCols[3].cls).toBe(" is-today");
  });
});

describe("Calendar: states", () => {
  it("first use is a company with nothing at all; an empty week with other days booked is not first use", () => {
    expect(calBuild(calData(feed({ hasAny: false })))).toMatchObject({ pgFirst: true, pgReady: false, pgLoading: false, pgUnavailable: false });
    expect(calBuild(calData(feed({ hasAny: false }))).pgCalFirst.first).toBe("No appointments yet.");
    expect(calBuild(calData(feed()))).toMatchObject({ pgFirst: false, pgReady: true });
    expect(calBuild(data())).toMatchObject({ pgLoading: true, pgReady: false });
    expect(calBuild(calData(null, { state: "unavailable" }))).toMatchObject({ pgUnavailable: true, pgFirst: false });
  });
  it("New appointment is never offered, and no Reschedule, Arrived or Record is wired", () => {
    const v = calBuild(calData(filledFeed()));
    expect(v.pgCanAdd).toBe(false);
    const open = calBuild(calData(filledFeed()), { ui: { pop: "PG-EV", evKey: "calendar:c1" } });
    expect(open.pgE.acts).toMatchObject({ resched: false, arrived: false, record: false });
  });
});

describe("Calendar: the event popover", () => {
  const pop = (key: string, d = calData(filledFeed()), over: Partial<Omit<ToolsInput, "ui">> = {}) => calBuild(d, { ui: { pop: "PG-EV", evKey: key }, ...over });
  it("a tentative calendar event the viewer may edit offers Confirm and Cancel; the actions reach the page", () => {
    const a = { confirmEvent: vi.fn(), cancelEvent: vi.fn() };
    const v = pop("calendar:c1", undefined, { actions: a });
    expect(v.shp.PGEV).toBe(true);
    expect(v.pgE).toMatchObject({ title: "Inspect P-0042", when: "Thu Dec 10, 9:00 am to 10:00 am Central", kind: "Roof inspection", state: "Tentative", hasJob: true, job: "P-0042", href: "/projects/p42", addr: "No address on file", noActs: false });
    expect(v.pgE.acts).toMatchObject({ confirm: true, cancel: true });
    v.pgEConfirm(); expect(a.confirmEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }));
    v.pgECancel({ currentTarget: "btn" }); expect(a.cancelEvent).toHaveBeenCalledWith(expect.objectContaining({ id: "c1" }), "btn");
  });
  it("a confirmed event offers Cancel only; a cancelled one shows its reason and no action", () => {
    const f = filledFeed({ events: [ev("c1"), ev("c2", { kind: "office", title: "Supplier call", state: "cancelled", cancelReason: "Rained out" })] });
    expect(pop("calendar:c1", calData(f)).pgE.acts).toMatchObject({ confirm: false, cancel: true });
    const c = pop("calendar:c2", calData(f)).pgE;
    expect(c.state).toBe("Cancelled: Rained out");
    expect(c.noActs).toBe(true);
  });
  it("schedule, visit and booking events have no actions, only a job link when there is one", () => {
    const v = pop("schedule:s1");
    expect(v.pgE).toMatchObject({ noActs: true, hasJob: true, href: "/projects/p42", kind: "Install" });
    const b = pop("booking:b1").pgE;
    expect(b).toMatchObject({ noActs: true, hasJob: false, addr: "9 Elm St" });
  });
  it("without the viewer's right, or without canEdit, no action", () => {
    expect(pop("calendar:c1", calData(filledFeed({ can: NONE }))).pgE.noActs).toBe(true);
    const f = filledFeed({ events: [ev("c1", { state: "tentative", canEdit: false })] });
    expect(pop("calendar:c1", calData(f)).pgE.noActs).toBe(true);
  });
  it("no open event: the popover is empty", () => {
    expect(calBuild(calData(filledFeed())).pgE).toEqual({ acts: {} });
  });
});

describe("Calendar: event types, booking contact, availability", () => {
  it("types come from the switches; only booking.settings toggles", () => {
    const t = vi.fn();
    const v = calBuild(calData(filledFeed()), { actions: { toggleType: t } });
    expect(v.pgTypes.map((x: Bag) => [x.name, x.on])).toEqual([["Roof inspection", "true"], ["Estimate review", "false"]]);
    v.pgTypes[1].toggle(); expect(t).toHaveBeenCalledWith("estimate_review", true);
    const ro = calBuild(calData(filledFeed({ can: { ...ALL, settings: false } })), { actions: { toggleType: t } });
    ro.pgTypes[0].toggle(); expect(t).toHaveBeenCalledTimes(1);
  });
  it("hours rows group equal days, fall back to business hours, and read Not set when empty", () => {
    const v = calBuild(calData(filledFeed()));
    expect(v.pgHours).toEqual([
      { d: "Monday to Friday", t: "8:00 am to 5:30 pm" }, { d: "Saturday", t: "9:00 am to 5:00 pm" }, { d: "Sunday", t: "Off" },
      { d: "Booking notice", t: "Not set" }, { d: "Most per day", t: "4" },
    ]);
    const fb = calBuild(calData(filledFeed(), { availability: { weekly: null, noticeHours: 12, dailyCap: null, allowInspection: null, allowEstimateReview: null, revision: 0, fallbackWeekly: [null, ...Array(5).fill({ open: "07:00", close: "16:00" }), null] } }));
    expect(fb.pgHours[0]).toEqual({ d: "Monday to Friday", t: "7:00 am to 4:00 pm" });
    expect(fb.pgHours.slice(-2)).toEqual([{ d: "Booking notice", t: "12 hours" }, { d: "Most per day", t: "Not set" }]);
    expect(fb.pgTypes.map((x: Bag) => x.on)).toEqual(["true", "true"]);
    expect(hoursRows(null)).toEqual([]);
    expect(clockText("00:05")).toBe("12:05 am");
    expect(clockText("13:30")).toBe("1:30 pm");
  });
  it("the booking contact shows to booking.decide holders only, and the copy control reports copied or the engine's reason", () => {
    const copy = vi.fn();
    const v = calBuild(calData(filledFeed()), { actions: { copyContact: copy } });
    expect(v).toMatchObject({ pgLink: "bookings@example.test · 605 555 0100", pgCopyLabel: "Copy booking contact", pgCopyAria: "Copy booking contact" });
    v.pgCopy(); expect(copy).toHaveBeenCalled();
    expect(calBuild(calData(filledFeed()), { ui: { copy: { state: "copied", reason: "" } } }).pgCopyLabel).toBe("Copied");
    const why = "No booking contact is set. The Owner or an Admin sets it in Settings.";
    const r = calBuild(calData(filledFeed()), { ui: { copy: { state: "refused", reason: why } } });
    expect(r.pgCopyLabel).toBe(why);
    expect(calBuild(calData(filledFeed({ can: NONE }))).pgLink).toBe("");
  });
});

describe("Calendar: a read that failed is never drawn as an answer (invariant 6)", () => {
  const UN = "The calendar cannot be shown right now. That is not the same as none.";
  const pendTab = (d: ToolsData) => calBuild(d, { ui: { bkTab: "pend" } });
  it("a failed bookings read is not 'No booking requests waiting.': the unavailable text, and nothing to accept or decline", () => {
    const v = pendTab(calData(filledFeed(), { bookings: null }));
    expect(v).toMatchObject({ pgBkNone: true, pgBkNoneText: UN, pgBkOpen: false, pgBkList: [] });
    expect(v.pgBkNoneText).not.toBe("No booking requests waiting.");
    expect(v.pgBkTabs[1].label).toBe("Pending");
    // A read that worked and found none says so.
    expect(pendTab(calData(filledFeed(), { bookings: { bookings: [] } })).pgBkNoneText).toBe("No booking requests waiting.");
  });
  it("a failed availability read is not 'Bookable', 'Off' or 'Not set': no type rows, no hours, the unavailable text", () => {
    const v = calBuild(calData(filledFeed(), { availability: null }));
    expect(v.pgTypes).toEqual([]);
    expect(v.pgHours).toEqual([{ d: UN, t: "" }]);
    expect(JSON.stringify([v.pgTypes, v.pgHours, v.pgCols.map((c: Bag) => c.hours)])).not.toMatch(/Bookable|Not set|Off/);
    expect(v.pgCols.map((c: Bag) => c.hours)).toEqual(Array(7).fill(""));
    // A read that worked and found nothing set does say "Not set".
    const set = calBuild(calData(filledFeed(), { availability: { weekly: null, noticeHours: null, dailyCap: null, allowInspection: null, allowEstimateReview: null, revision: 0, fallbackWeekly: null } }));
    expect(set.pgHours).toEqual([{ d: "Booking notice", t: "Not set" }, { d: "Most per day", t: "Not set" }]);
  });
  it("'matches no job' is said only when the viewer may read jobs: a hidden job is not no job", () => {
    const line = (seesJobs: boolean | undefined) => pendTab(calData(filledFeed(), { bookings: { seesJobs, bookings: [booking("r1")] } })).pgBkList[0].s;
    expect(line(true)).toBe("77 Pine Rd · matches no job · short notice");
    expect(line(false)).toBe("77 Pine Rd · short notice");
    expect(line(undefined)).toBe("77 Pine Rd · short notice");
  });
});

describe("Calendar: a write in flight holds Accept, Decline and Confirm", () => {
  it("busy makes the handlers do nothing and does not draw the offline line; idle calls them", () => {
    const a = { bkAccept: vi.fn(), bkDecline: vi.fn(), confirmEvent: vi.fn(), cancelEvent: vi.fn() };
    const busy = calBuild(calData(filledFeed()), { actions: a, ui: { bkTab: "pend", pop: "PG-EV", evKey: "calendar:c1", calBusy: true } });
    expect(busy.pgOff).toBe(false); // the offline line ("needs a connection") is for a real loss of connection only
    busy.pgBkAccept(); busy.pgBkDecline({ currentTarget: "x" }); busy.pgEConfirm(); busy.pgECancel({ currentTarget: "x" });
    for (const f of Object.values(a)) expect(f).not.toHaveBeenCalled();
    const idle = calBuild(calData(filledFeed()), { actions: a, ui: { bkTab: "pend", pop: "PG-EV", evKey: "calendar:c1" } });
    expect(idle.pgOff).toBe(false);
    idle.pgBkAccept(); idle.pgBkDecline(); idle.pgEConfirm(); idle.pgECancel();
    for (const f of Object.values(a)) expect(f).toHaveBeenCalledTimes(1);
  });
});

describe("Calendar: bookings", () => {
  const pend = (d = calData(filledFeed()), over: Partial<Omit<ToolsInput, "ui">> & { ui?: Partial<ToolsUi> } = {}) => calBuild(d, { ...over, ui: { bkTab: "pend", ...over.ui } });
  it("Pending lists the requests in the company's zone with the job, address and availability reason; Accept and Decline act on the first", () => {
    const a = { bkAccept: vi.fn(), bkDecline: vi.fn(), bkTab: vi.fn() };
    const v = pend(undefined, { actions: a });
    expect(v.pgBkList).toEqual([{ t: "Roof inspection · Tue Dec 15, 4:00 pm", s: "77 Pine Rd · matches no job · short notice", c: "#8A97A6" }]);
    expect(v.pgBkTabs.map((b: Bag) => [b.label, b.on])).toEqual([["Upcoming", "false"], ["Pending · 1", "true"], ["Past", "false"]]);
    expect(v).toMatchObject({ pgBkOpen: true, pgBkRo: false, pgBkDone: false, pgBkNone: false, pgBkFileShow: false, pgBkAcc: false, pgBkFiled: "", pgOff: false });
    v.pgBkAccept(); expect(a.bkAccept).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
    v.pgBkDecline({ currentTarget: "x" }); expect(a.bkDecline).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }), "x");
    v.pgBkTabs[0].pick(); expect(a.bkTab).toHaveBeenCalledWith("up");
    v.pgBkTabs[1].pick(); expect(a.bkTab).toHaveBeenCalledTimes(1);
    v.pgBkResched(); v.pgBkFile();
  });
  it("with no requests the lists draw the design's empty text; the answer shows its plain message", () => {
    const d = calData(filledFeed(), { bookings: { bookings: [] } });
    expect(pend(d)).toMatchObject({ pgBkNone: true, pgBkNoneText: "No booking requests waiting.", pgBkOpen: false });
    expect(calBuild(d, { ui: { bkTab: "past" } })).toMatchObject({ pgBkNone: true, pgBkNoneText: "Nothing here." });
    const done = pend(calData(filledFeed()), { ui: { bkMsg: "Accepted." } });
    expect(done).toMatchObject({ pgBkDone: true, pgBkMsg: "Accepted.", pgBkOpen: false, pgBkAcc: false });
  });
  it("Upcoming and Past are the viewer's visit-like events from today forward and from before today", () => {
    const f = filledFeed({ events: [ev("c1", { startsOn: "2026-12-10", endsOn: "2026-12-10" }), ev("c4", { startsOn: "2026-12-07", endsOn: "2026-12-07", startTime: "11:00" }), ev("b1", { source: "booking", kind: "estimate_review", startsOn: "2026-12-11", endsOn: "2026-12-11", startTime: "14:00", addressLine: "9 Elm St", projectId: null, jobNumber: null }), ev("c5", { kind: "install" }), ev("c6", { state: "cancelled" })] });
    const up = calBuild(calData(f)).pgBkList;
    expect(up.map((x: Bag) => x.t)).toEqual(["Roof inspection · Thu Dec 10, 9:00 am", "Estimate review · Fri Dec 11, 2:00 pm"]);
    expect(up[1].s).toBe("9 Elm St · Confirmed");
    expect(calBuild(calData(f), { ui: { bkTab: "past" } }).pgBkList.map((x: Bag) => x.t)).toEqual(["Roof inspection · Mon Dec 7, 11:00 am"]);
  });
  it("the General contractor (no booking.decide) gets the read-only line and no buttons", () => {
    const v = pend(calData(filledFeed({ can: NONE })), { viewer: gcViewer });
    expect(v).toMatchObject({ pgBkRo: true, pgBkOpen: false, pgNotGc: false });
    const out = html(v);
    expect(out).toContain("The office and sales answer booking requests.");
    expect(out).not.toContain("Accept");
  });
});

describe("Page(v) and PageAfter(v) drawn from the Calendar bag", () => {
  const cases: [string, ToolsData][] = [
    ["first use", calData(feed({ hasAny: false }), { bookings: { bookings: [] } })],
    ["an empty week with other days booked", calData(feed(), { bookings: { bookings: [] } })],
    ["filled with chips, undated, overlap and bookings", calData(filledFeed())],
    ["loading", data()],
    ["unavailable", calData(null, { state: "unavailable" })],
  ];
  for (const [name, d] of cases) {
    for (const [who, viewer, rights] of [["Owner", owner, ALL], ["GC", gcViewer, NONE]] as const) {
      it(`${name}, as ${who}: renders without throwing, without design samples or any amount`, () => {
        const dd = d.cal?.feed ? { ...d, cal: { ...d.cal, feed: { ...d.cal.feed, can: rights } } } : d;
        for (const ui of [{}, { bkTab: "pend" as const }, { calView: "day" as const }, { pop: "PG-EV" as const, evKey: "calendar:c1" }]) {
          const v = toolsValues({ viewer, tool: "cal", data: dd, ui: { ...NO_TOOLS_UI, ...ui } });
          const out = html(v);
          expect(out.length).toBeGreaterThan(200);
          for (const s of DESIGN_SAMPLE) expect(out, s).not.toContain(s);
          expect(out).not.toContain("1408 E Aspen Ridge Pl matches no job");
          expect(out).not.toMatch(/\$\s?\d/);
          expect(text(v)).not.toMatch(/\$\s?\d/);
          expect(out).not.toContain("New appointment");
        }
      });
    }
  }
  it("the filled week draws its events, chips, the undated count and the overlap warning", () => {
    const out = html(calBuild(calData(filledFeed())));
    for (const s of ["Week of Dec 6 to 12", "Install ", "P-0042", "Estimate review", "SD signing window ends · P-0042", "Refund due · P-0042", "1 date unknown", "Times are Central", "Crew has another install these days", "8:00 am to 5:30 pm", "Upcoming", "Pending · 1"]) expect(out, s).toContain(s);
    expect(out).toContain('href="/projects/p42"');
    expect(out).not.toContain("Reschedule");
  });
  it("first use draws the Calendar's first-use words and an empty week draws Nothing booked", () => {
    expect(html(calBuild(calData(feed({ hasAny: false }))))).toContain("No appointments yet.");
    const e = html(calBuild(calData(feed())));
    expect(e).toContain("Nothing booked");
    expect(e).toContain("0 events");
  });
  it("the owner's pending tab draws Accept and Decline; the popover draws Confirm and Cancel", () => {
    const out = html(calBuild(calData(filledFeed()), { ui: { bkTab: "pend", pop: "PG-EV", evKey: "calendar:c1" } }));
    for (const s of ["Accept", "Decline", "Confirm", "Cancel…"]) expect(out, s).toContain(s);
    expect(out).not.toContain("Mark arrived");
    expect(out).not.toContain("Record what happened");
  });
});

// ---- Activity and Website (A23)
const sales = viewerFrom({ ...record, role: "estimator", isOwner: undefined });
const gc = viewerFrom({ ...record, role: "general_contractor", isOwner: undefined });
const AT = "2026-12-09T23:05:00.000000Z"; // 5:05 pm in Chicago on the 9th
const arow = (id: string, over: Partial<ActivityRow> = {}): ActivityRow => ({
  id, kind: "team", code: "app.activity-step-entered", params: { job: "P-0042", step: "Quote" }, jobNumber: "P-0042", projectId: "p42", at: AT, actorName: "Eli Test", ...over,
});
const pay = (id: string, cents?: number): ActivityRow => arow(id, { kind: "money", code: "app.activity-payment-settled", params: { job: "P-0042" }, ...(cents === undefined ? {} : { amountCents: cents }) });
const answer = (over: Partial<ActivityAnswer> = {}): ActivityAnswer => ({
  filter: null, rows: [arow("9"), pay("8", 253_000), arow("7", { kind: "appr", code: "app.activity-version-approved", params: { job: "P-0042", version: "2" } })], nextBefore: null, today: "2026-12-10", timeZone: "America/Chicago",
  can: { money: true, audit: true, filters: ["all", "customers", "team", "approvals", "paperwork", "money", "needs", "audit"] }, ...over,
});
const actData = (a: ActivityAnswer | null, over: Partial<ToolsData> = {}): ToolsData => data({ activity: { state: "ready", answer: a }, ...over });
const need = (id: string, code: string, params: Record<string, unknown>, over: Partial<ActivityRow> = {}): ActivityRow => ({ id, kind: "needs", code, params, jobNumber: "P-0042", projectId: "p42", at: AT, actorName: "Eli Test", ...over });
const A23_SAMPLE = ["Pat Lindgren", "Jaran", "Gabe", "Eli mentioned", "Carson", "P-1036", "P-1039", "P-1041", "P-1043", "Deposit", "Mentions", "Audit", "Reply draft", "Mark done", "Send reply", "Review and approve", "Hand off the reply", "Clock detail", "As of 10:12 am", "Aspen", "Nov 14", "Quote form", "Storm-repair", "Reply…"];

describe("Activity: the filters, rows and detail", () => {
  it("is the Activity tab, from LIVE_TOOLS, with no As of", () => {
    const v = build("inbox", actData(answer()));
    expect(v).toMatchObject({ pgIsInbox: true, pgIsStats: false, pgIsCal: false, pgTabId: "pg-tab-inbox", pgAsOf: false, pgReady: true, pgFirst: false, pgActFeed: true, pgActNeed: false, pgActAudit: false });
  });
  it("a step in a row's params is drawn as its step label, not the stored key", () => {
    const v = build("inbox", actData(answer({ rows: [arow("1", { params: { job: "P-0042", step: "quote" } }), arow("2", { params: { job: "P-0042", step: "follow-up" } }), arow("3", { params: { job: "P-0042", step: "odd" } })] })));
    expect(v.pgActRows.map((r: Bag) => r.title)).toEqual(["Job P-0042 moved to step Quote", "Job P-0042 moved to step Follow Up", "Job P-0042 moved to step odd"]);
  });
  it("the chips come only from can.filters, in the design's words, with no Mentions and no Audit", () => {
    const v = build("inbox", actData(answer()));
    expect(v.pgActFilters.map((f: Bag) => f.label)).toEqual(["All", "Customers", "Team", "Approvals", "Paperwork", "Money", "Needs attention"]);
    expect(v.pgActFilters.map((f: Bag) => f.on)).toEqual(["true", "false", "false", "false", "false", "false", "false"]);
    const g = build("inbox", actData(answer({ can: { money: false, audit: false, filters: ["all", "customers", "team", "needs", "audit"] } })), { viewer: gc });
    expect(g.pgActFilters.map((f: Bag) => f.label)).toEqual(["All", "Customers", "Team", "Needs attention"]);
    expect(build("inbox", actData(null, {})).pgActFilters).toEqual([]);
  });
  it("picking a chip calls actFilter with the engine's name, and the chosen chip is the one the page holds", () => {
    const actFilter = vi.fn();
    const v = build("inbox", actData(answer()), { actions: { actFilter }, ui: { actFilter: "team" } });
    expect(v.pgActFilters.find((f: Bag) => f.label === "Team").on).toBe("true");
    v.pgActFilters[0].pick(); expect(actFilter).toHaveBeenCalledWith("all");
    v.pgActFilters[2].pick(); expect(actFilter).toHaveBeenCalledTimes(1);
    expect(build("inbox", actData(answer()), { ui: { actFilter: "audit" } }).pgActFilters[0].on).toBe("true");
  });
  it("a row's words come from its code and params, in the feed's zone; the actor is the name sent", () => {
    const v = build("inbox", actData(answer()));
    const [a, b, c] = v.pgActRows as [Bag, Bag, Bag];
    expect(a).toMatchObject({ title: "Job P-0042 moved to step Quote", meta: "Yesterday 5:05 pm · Eli Test", ini: "ET", sel: "false", cls: "" });
    expect(a.aria).toBe("Job P-0042 moved to step Quote, Yesterday 5:05 pm");
    expect(c.title).toBe("Version 2 approved · P-0042");
    expect(b.title).toBe("Payment recorded · $2,530.00 · P-0042");
    expect(b.ini).toBe("$");
  });
  it("the times are the feed's zone and today, never the browser's", () => {
    const west = build("inbox", actData(answer({ timeZone: "America/Los_Angeles", rows: [arow("1", { at: "2026-12-10T03:30:00.000000Z" })] })));
    expect(west.pgActRows[0].meta).toBe("Yesterday 7:30 pm · Eli Test");
    const east = build("inbox", actData(answer({ timeZone: "America/New_York", today: "2026-12-10", rows: [arow("1", { at: "2026-12-10T15:30:00.000000Z" })] })));
    expect(east.pgActRows[0].meta).toBe("Today 10:30 am · Eli Test");
  });
  it("a money row shows its amount only when amountCents is sent, and never says Deposit", () => {
    const owned = html(build("inbox", actData(answer()), { ui: { actSel: "8" } }));
    expect(owned).toContain("Payment recorded · $2,530.00 · P-0042");
    expect(owned).not.toContain("Deposit");
    const salesAns = answer({ rows: [pay("8"), arow("9")], can: { money: false, audit: false, filters: ["all", "customers", "team", "approvals", "paperwork", "needs"] } });
    const s = build("inbox", actData(salesAns), { viewer: sales, ui: { actSel: "8" } });
    expect(s.pgActRows[0].title).toBe("Payment recorded · P-0042");
    const out = html(s);
    expect(out).toContain("Payment recorded · P-0042");
    expect(out).not.toContain("$");
    expect(text(s)).not.toContain("$");
    expect(text(s)).not.toMatch(/2530|253000/);
  });
  it("the detail shows the row's text and job link, and no action", () => {
    const pick = vi.fn();
    const v = build("inbox", actData(answer()), { ui: { actSel: "9" }, actions: { actPick: pick } });
    expect(v).toMatchObject({ pgAd: true, pgAdNone: false });
    expect(v.pgA).toMatchObject({ title: "Job P-0042 moved to step Quote", text: "Job P-0042 moved to step Quote", job: "P-0042", href: "/projects/p42", who: "Eli Test", notDone: false, done: false, inline: false, p30: false, approve: false, clock: false, sent: false, noSend: true });
    const none = build("inbox", actData(answer()));
    expect(none).toMatchObject({ pgAd: false, pgAdNone: true, pgA: {} });
    none.pgActRows[1].pick(); expect(pick).not.toHaveBeenCalled();
    none.pgActRows[1].pick(); // not wired in this build: no action
    const wired = build("inbox", actData(answer()), { actions: { actPick: pick } });
    wired.pgActRows[1].pick(); expect(pick).toHaveBeenCalledWith("8");
    const open = html(v);
    for (const s of ["Mark done", "Send reply", "Review and approve", "Hand off the reply", "Clock detail", "Reply sent"]) expect(open, s).not.toContain(s);
    expect(open).toContain('href="/projects/p42"');
  });
  it("a row with no job has no link", () => {
    const v = build("inbox", actData(answer({ rows: [arow("1", { jobNumber: null, projectId: null })] })), { ui: { actSel: "1" } });
    expect(v.pgA.href).toBe("");
    expect(v.pgA.job).toBe("");
  });
  it("empty text only when the rows are empty and nextBefore is null; otherwise a more row that asks for the next page", () => {
    const first = build("inbox", actData(answer({ rows: [] })));
    expect(first).toMatchObject({ pgFirst: true, pgReady: false, pgActNone: false });
    expect(first.pgActFirst.first).toBe("Nothing new.");
    const more = vi.fn();
    const pending = build("inbox", actData(answer({ rows: [], nextBefore: "55" })), { actions: { actMore: more } });
    expect(pending).toMatchObject({ pgFirst: false, pgReady: true, pgActNone: false });
    expect(pending.pgActRows).toHaveLength(1);
    expect(pending.pgActRows[0].title).toBe("Show older activity");
    expect(html(pending)).not.toContain("Nothing new.");
    pending.pgActRows[0].pick(); expect(more).toHaveBeenCalledTimes(1);
    const some = build("inbox", actData(answer({ nextBefore: "5" })));
    expect(some.pgActRows).toHaveLength(4);
    expect(build("inbox", actData(answer())).pgActRows).toHaveLength(3);
  });
  it("loading and unavailable are not none", () => {
    expect(build("inbox", data())).toMatchObject({ pgLoading: true, pgFirst: false, pgReady: false });
    expect(build("inbox", data({ activity: { state: "unavailable", answer: null } }))).toMatchObject({ pgUnavailable: true, pgFirst: false, pgReady: false });
    expect(build("inbox", data({ activity: { state: "ready", answer: null } }))).toMatchObject({ pgUnavailable: true });
  });
});

describe("Activity: needs attention", () => {
  const needs = (rows: ActivityRow[]) => answer({ filter: "needs", rows });
  it("rows come from the needs answer, with the job link and no action", () => {
    const rows = [
      need("1", "app.needs-photo-pending", { job: "P-0042", since: "2026-12-08T15:00:00.000000Z" }),
      need("2", "app.needs-delivery-failed", { job: "P-0042", reason: "bounced" }),
      need("3", "app.needs-backup-failed", { reason: "disk full" }, { jobNumber: null, projectId: null, actorName: null }),
    ];
    const v = build("inbox", actData(needs(rows)));
    expect(v).toMatchObject({ pgActNeed: true, pgActFeed: false, pgReady: true, pgFirst: false, pgNeedNone: false, pgAdNone: false, pgAd: false });
    const n = v.pgNeedRows as Bag[];
    expect(n.map((r) => r.what)).toEqual(["Photo waiting to upload · P-0042 · since Tue 9:00 am", "Hand-over failed · P-0042 · bounced", "Backup failed · disk full"]);
    expect(n[0]).toMatchObject({ job: "P-0042", hasJob: true, href: "/projects/p42", open: true, resolved: false, canAssign: false, canResolve: false, retryOff: true, owner: "Owner of this: Eli Test" });
    expect(n[2]).toMatchObject({ hasJob: false, href: "", owner: "" });
  });
  it("a hidden job drops its own part, never a blank or null", () => {
    const v = build("inbox", actData(needs([need("1", "app.needs-photo-pending", { job: null, since: AT }, { jobNumber: null, projectId: null })])));
    expect(v.pgNeedRows[0].what).toBe("Photo waiting to upload · since Yesterday 5:05 pm");
    expect(text(v)).not.toMatch(/null|undefined/);
  });
  it("nothing needing attention says so, once the answer is in", () => {
    const v = build("inbox", actData(needs([])));
    expect(v).toMatchObject({ pgActNeed: true, pgNeedNone: true, pgReady: true });
    expect(html(v)).toContain("Nothing needs attention.");
    expect(html(v)).not.toContain("Retry");
  });
});

describe("Website: first use and the inquiry list", () => {
  const inq = (id: string, over: Partial<InquiryRecord> = {}): InquiryRecord => ({ id, source: "website_form", state: "open", inquiredAt: AT, jobNumber: null, addressLine: "12 Elm St", city: "Sioux Falls", notes: "Hail on the north side", ...over });
  const site = (over: Partial<WebsiteAnswer> = {}): WebsiteAnswer => ({
    range: "7d", today: "2026-12-10", timeZone: "America/Chicago", firstUse: true,
    inquiries: { count: 2, truncated: false, bySource: [], list: [inq("i1"), inq("i2", { state: "filed", jobNumber: "P-0043" })] }, can: { file: true }, ...over,
  });
  const siteData = (a: WebsiteAnswer | null) => data({ website: { state: "ready", answer: a } });
  it("is the Website tab and always draws the first-use card, with no figures, charts, revenue or site name", () => {
    const v = build("stats", siteData(site()));
    expect(v).toMatchObject({ pgIsStats: true, pgIsInbox: false, pgTabId: "pg-tab-stats", pgFirst: true, pgReady: true, pgSiteOn: false, pgReqShow: false, pgRevShow: false, pgKpis: [], pgFunnel: [], pgPages: [], pgRefs: [], pgDevices: [], pgLocs: [], pgGoals: [], pgBars: [], pgHourBars: [] });
    const out = html(v);
    expect(out).toContain("No website is connected.");
    for (const s of ["Pageviews", "Quote funnel", "Revenue from the website", "Top pages", "visitors now", "Date range", ...A23_SAMPLE]) expect(out, s).not.toContain(s);
  });
  it("even with visit figures or a revenue line in the answer, nothing is drawn (the figures path is an open item)", () => {
    const v = build("stats", siteData(site({ firstUse: false, visits: { sums: { visits: 9, views: null } }, revenueTotal: "unknown" })));
    expect(v.pgSiteOn).toBe(false);
    const out = html(v);
    // The first-use card is only for firstUse: a company with visit rows is not told no website is connected.
    expect(v.pgFirst).toBe(false);
    expect(out).not.toContain("No website is connected.");
    expect(out).not.toContain("Revenue from the website");
    expect(out).not.toMatch(/\$|>0</);
  });
  it("lists the inquiries: a filed one with its job, an open one with File only for lead.create holders", () => {
    const file = vi.fn();
    const v = build("stats", siteData(site()), { actions: { fileInquiry: file } });
    const [o, f] = v.pgReqs as [Bag, Bag];
    expect(o).toMatchObject({ when: "Yesterday 5:05 pm", site: "Website form", where: "12 Elm St, Sioux Falls", asked: "Hail on the north side", state: "Not filed", stCls: "pg-st is-dash", canFile: true, canReply: false, canHandle: false, wait: "", late: false });
    expect(f).toMatchObject({ state: "Filed as P-0043", stCls: "pg-st is-ok", canFile: false, canReply: false, canHandle: false });
    o.file({ currentTarget: "anchor" }); expect(file).toHaveBeenCalledWith(expect.objectContaining({ id: "i1" }), "anchor");
    f.file(); expect(file).toHaveBeenCalledTimes(1);
    // The pinned markup draws the Inquiries card inside the pgSiteOn block, so with pgSiteOn false the list is in the bag and not on the page.
    expect(v.pgReqNone).toBe(false);
  });
  it("with no filing action wired, File is not drawn even for a lead.create holder", () => {
    const v = build("stats", siteData(site()));
    expect(v.pgReqs[0]).toMatchObject({ canFile: false, where: "12 Elm St, Sioux Falls" });
    expect(() => v.pgReqs[0].file()).not.toThrow();
  });
  it("without can.file there is no File, and no address or note is claimed", () => {
    const file = vi.fn();
    const v = build("stats", siteData(site({ can: { file: false }, inquiries: { count: 1, truncated: false, bySource: [], list: [inq("i1", { addressLine: null, city: null, notes: null })] } })), { viewer: pm, actions: { fileInquiry: file } });
    expect(v.pgReqs[0]).toMatchObject({ canFile: false, where: "Address not shown", asked: "Notes not shown" });
    v.pgReqs[0].file(); expect(file).not.toHaveBeenCalled();
    expect(text(v)).not.toContain("12 Elm");
  });
  it("a holder's inquiry with no address or notes says none was sent", () => {
    const v = build("stats", siteData(site({ inquiries: { count: 1, truncated: false, bySource: [], list: [inq("i1", { addressLine: null, city: "Brandon", notes: null })] } })));
    expect(v.pgReqs[0]).toMatchObject({ where: "Brandon", asked: "No notes sent" });
    const none = build("stats", siteData(site({ inquiries: { count: 1, truncated: false, bySource: [], list: [inq("i1", { addressLine: null, city: null, notes: null })] } })));
    expect(none.pgReqs[0].where).toBe("No address sent");
  });
  it("an empty list, loading and unavailable", () => {
    const e = build("stats", siteData(site({ inquiries: { count: 0, truncated: false, bySource: [], list: [] } })));
    expect(e).toMatchObject({ pgReqNone: true, pgReqs: [], pgFirst: true });
    expect(build("stats", data())).toMatchObject({ pgLoading: true, pgFirst: false, pgReady: false, pgReqNone: false });
    expect(build("stats", data({ website: { state: "unavailable", answer: null } }))).toMatchObject({ pgUnavailable: true, pgFirst: false, pgReqNone: false });
    expect(html(build("stats", data()))).not.toContain("No website is connected.");
  });
});

describe("Page(v) and PageAfter(v) drawn from the Activity and Website bags", () => {
  const filled = (extra: Partial<ActivityAnswer> = {}) => answer(extra);
  const cases: [string, ToolsData, Partial<Omit<ToolsInput, "ui">> & { ui?: Partial<ToolsUi> }][] = [
    ["Activity empty", actData(answer({ rows: [] })), {}],
    ["Activity filled, Owner with amount", actData(filled()), { ui: { actSel: "8" } }],
    ["Activity more", actData(filled({ nextBefore: "3" })), {}],
    ["Activity, Sales without amount", actData(answer({ rows: [pay("8"), arow("9")], can: { money: false, audit: false, filters: ["all", "customers", "team", "approvals", "paperwork", "needs"] } })), { viewer: sales, ui: { actSel: "9" } }],
    ["Activity, General contractor", actData(answer({ rows: [arow("9")], can: { money: false, audit: false, filters: ["all", "customers", "team", "needs"] } })), { viewer: gc }],
    ["Activity needs", actData(answer({ filter: "needs", rows: [need("1", "app.needs-delivery-failed", { job: "P-0042", reason: "x" })] })), {}],
    ["Activity needs empty", actData(answer({ filter: "needs", rows: [] })), {}],
    ["Activity loading", data(), {}],
    ["Activity unavailable", data({ activity: { state: "unavailable", answer: null } }), {}],
  ];
  for (const [name, d, over] of cases) {
    it(name + ": renders without throwing, without the design's sample rows", () => {
      const out = html(build("inbox", d, over));
      expect(out.length).toBeGreaterThan(200);
      for (const s of A23_SAMPLE) expect(out, s).not.toContain(s);
      expect(out).not.toContain("Mentions");
      expect(out).not.toContain(">Audit<");
    });
  }
  it("the Owner's amount draws, and no non-holder's page holds a dollar sign", () => {
    expect(html(build("inbox", actData(answer()), { ui: { actSel: "8" } }))).toContain("$2,530.00");
    for (const [name, d, over] of cases.filter(([n]) => /Sales|General/.test(n))) expect(html(build("inbox", d, over)), name).not.toContain("$");
  });
  const siteAns: WebsiteAnswer = { range: "7d", today: "2026-12-10", timeZone: "America/Chicago", firstUse: true, inquiries: { count: 2, truncated: false, bySource: [], list: [
    { id: "i1", source: "website_form", state: "open", inquiredAt: AT, jobNumber: null, addressLine: "12 Elm St", city: null, notes: null },
    { id: "i2", source: "website_form", state: "filed", inquiredAt: AT, jobNumber: "P-0043", addressLine: null, city: null, notes: null }] }, can: { file: true } };
  const siteCases: [string, ToolsData][] = [
    ["Website first use", data({ website: { state: "ready", answer: { ...siteAns, inquiries: { ...siteAns.inquiries, list: [] } } } })],
    ["Website filed and open", data({ website: { state: "ready", answer: siteAns } })],
    ["Website, can.file false", data({ website: { state: "ready", answer: { ...siteAns, can: { file: false } } } })],
    ["Website loading", data()],
    ["Website unavailable", data({ website: { state: "unavailable", answer: null } })],
  ];
  for (const [name, d] of siteCases) {
    it(name + ": renders without throwing, without the design's sample rows or figures", () => {
      const out = html(build("stats", d));
      expect(out.length).toBeGreaterThan(200);
      for (const s of [...A23_SAMPLE, "Pageviews", "Revenue from the website", "Aspen", "/hail-damage"]) expect(out, s).not.toContain(s);
      expect(out).not.toContain("$");
    });
  }
  it("every Activity and Website phrase this builder draws is a word or one of the listed new phrases", () => {
    const en = JSON.parse(readFileSync("public/words/en.json", "utf8")) as Record<string, string>;
    for (const [k, v] of Object.entries(ACTIVITY_WORD)) expect(en[k], k).toBe(v);
    for (const [k, v] of Object.entries(ACTIVITY_AMOUNT_WORD)) expect(v.startsWith(ACTIVITY_WORD[k]!.split(" · ")[0]!), k).toBe(true);
  });
});

describe("debug-tools regressions", () => {
  it("tab strip arrows move focus with the selection, wrapping, and Home/End", () => {
    const go = vi.fn();
    const focused: string[] = [];
    const doc = { getElementById: (id: string) => ({ focus: () => focused.push(id) }) };
    const v = build("cal", data(), { actions: { go } });
    const press = (i: number, key: string) => v.pgTabs[i].key({ key, preventDefault: () => {}, currentTarget: { ownerDocument: doc } });
    press(0, "ArrowRight");
    expect(go).toHaveBeenLastCalledWith("notes");
    expect(focused.at(-1)).toBe("pg-tab-notes");
    press(0, "ArrowLeft");
    expect(focused.at(-1)).toBe("pg-tab-stats");
    press(4, "ArrowRight");
    expect(focused.at(-1)).toBe("pg-tab-cal");
    press(2, "End");
    expect(focused.at(-1)).toBe("pg-tab-stats");
    press(2, "Home");
    expect(focused.at(-1)).toBe("pg-tab-cal");
  });
  it("booking-type switches say why they do nothing for a role without booking.settings", () => {
    const rw = calBuild(calData(filledFeed({ can: { ...ALL, settings: false } })));
    for (const t of rw.pgTypes) {
      expect(t.meta).toMatch(/Only the Owner or an Admin can change this/);
      expect(t.aria).toMatch(/Only the Owner or an Admin can change this/);
    }
    const ok = calBuild(calData(filledFeed()));
    for (const t of ok.pgTypes) { expect(t.meta).not.toMatch(/Only the Owner/); expect(t.aria).not.toMatch(/Only the Owner/); }
  });
  it("a long job address is shortened in the Task Job select so the row stays on a phone", () => {
    const long = "1234 North Westerly Boulevard Extended, Unit 12B, Sioux Falls SD 57104";
    const v = build("tasks", data({ jobs: [{ number: "P-1042", address: long, stepName: "Quote", stepColor: "#2E7D32" }] }));
    const label = v.pgTaskJobs[1].label as string;
    expect(label.length).toBeLessThanOrEqual(40);
    expect(label.startsWith("P-1042 · 1234 North")).toBe(true);
    expect(label.endsWith("…")).toBe(true);
    expect(build("tasks").pgTaskJobs[1].label).toBe("P-1042 · 4812 S Larkspur Ave");
  });
});
