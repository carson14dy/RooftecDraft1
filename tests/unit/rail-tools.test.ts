// A21 T5: the rail's Notes (P-11) and Tasks (P-12) popups from the member's own records: the rows, the empty case (no sample
// row), the calls, and the sample build's separation. Synthetic data only.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { viewerFrom } from "../../app/lib/viewer";
import type { NoteRecord, TaskRecord } from "../../app/pages/tools/values";
import { afterFailedSave, TOOLS_UNDRAWN } from "../../app/pages/tools/values";
import { OfficeFrame } from "../../app/shell/Frame";
import { LIVE_LOCAL, liveValues, officeBag } from "../../app/shell/popups/live";
import { PopupManager } from "../../app/shell/popups/manager";
import { NO_HELD, NO_RAIL, NO_RAIL_ACTIONS, OFFLINE_ADD, RAIL_USER_TEXT, afterRead, heldKeys, railWho, type RailActions, type RailState } from "../../app/shell/popups/rail";
import { localStore } from "../../app/shell/popups/state";
import { titleOfText } from "../../app/shell/rail";
import { Page } from "../../app/ui/generated/_pages/Tools";
import { attr, parseHtml, selectAll } from "../support/mini-select";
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
    const act: RailActions = { saveNote: (t) => calls.push("note:" + t), addTask: (t) => calls.push("task:" + t), toggleTask: (t, d) => calls.push("toggle:" + t.id + d), say: (t) => calls.push("say:" + t) };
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
    // Enter offline says why nothing was added, in the Tools page's own words, and saves nothing.
    off.shTaskKey({ key: "Enter", preventDefault: () => undefined });
    expect(calls.slice(5)).toEqual(["say:" + OFFLINE_ADD, "say:" + OFFLINE_ADD]);
    expect(OFFLINE_ADD).toBe("Adding a task needs a connection. Nothing was saved.");
    expect(calls).toHaveLength(7);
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

  it("a read that failed is never drawn as an empty list: the last good rows stay for the same person, none for another", () => {
    const a = railWho({ userId: "u1", companyId: "c1" });
    const b = railWho({ userId: "u2", companyId: "c1" });
    const good = ready([note("a")], [task("t")]);
    const down: RailState = { ...NO_RAIL, state: "unavailable" };
    const first = afterRead(NO_HELD, a, good);
    expect(first).toMatchObject({ unread: "none", held: { who: a, state: good } });
    // The same person, the read failed: the rows stay, and the person is told they may be old.
    const kept = afterRead(first.held, a, down);
    expect(kept.unread).toBe("stale");
    expect(kept.held.state).toBe(good);
    // A person's own first read failed: nothing to keep; it is the unavailable state (told to the person), never "ready" and empty.
    const none = afterRead(NO_HELD, a, down);
    expect(none.unread).toBe("empty");
    expect(none.held.state.state).toBe("unavailable");
    // Another person (or View as): a failed read never brings the first person's rows along.
    const other = afterRead(first.held, b, down);
    expect(other.unread).toBe("empty");
    expect(other.held).toMatchObject({ who: b, state: { state: "unavailable", notes: [], tasks: [] } });
    // A good read replaces what was held, for whoever asked.
    expect(afterRead(first.held, b, ready([], [])).held).toMatchObject({ who: b, state: { state: "ready", notes: [] } });
    // The rows drawn from an unavailable state are none (the toast, not an empty list, is what tells the person).
    expect(values(none.held.state).shNotesRecent).toEqual([]);
  });

  it("one idempotency key per draft: a retry sends the same key; a changed draft or a saved one starts a new key", () => {
    let n = 0;
    const k = heldKeys(() => "k" + ++n);
    expect(k.keyFor("Call Pat")).toBe("k1");
    expect(k.keyFor("Call Pat")).toBe("k1"); // pressed again after a lost answer
    expect(k.keyFor("Call Pat tomorrow")).toBe("k2"); // the draft changed
    expect(k.keyFor("Call Pat tomorrow")).toBe("k2");
    k.done(); // saved
    expect(k.keyFor("Call Pat tomorrow")).toBe("k3"); // the same words typed again are a new task
    expect(n).toBe(3);
  });

  it("a failed note save: retry later while the page is here, one more keepalive try once it has gone, then stop", () => {
    expect(afterFailedSave(false, false)).toBe("later");
    expect(afterFailedSave(false, true)).toBe("once-more");
    expect(afterFailedSave(true, true)).toBe("stop");
    expect(afterFailedSave(true, false)).toBe("stop");
  });

  /** The office frame as the layout draws it with the rail rows read, in `language`, with popup `id` open. */
  function frame(id: string, language: "en" | "es") {
    const v = viewerFrom(viewerRecord({ userId: "u1", name: "Pat Example", role: "owner_admin", companyName: "Example Roofing", language }));
    const m = new PopupManager(localStore());
    m.open(id, null);
    const bag = officeBag(m, {
      viewer: v, pathname: "/", side: { open: true, touched: false, toggle: () => undefined }, narrow: false, act: NO_PEOPLE, offline: false, keys: true,
      onKeys: () => undefined, query: "", onQuery: () => undefined, local: LIVE_LOCAL, onLocal: () => undefined, now: new Date("2026-12-10T15:00:00-06:00"),
      rail: { state: ready([note("a", { pinned: true }), note("b")], [task("t")]), act: NO_RAIL_ACTIONS },
    });
    return parseHtml(renderToStaticMarkup(createElement(OfficeFrame, { bag, children: null })));
  }

  it("the rail's undrawn parts are found by place: exactly the mention button and the My tasks / Team switch, in either language", () => {
    const css = readFileSync(new URL("../../app/shell/popups/live.css", import.meta.url), "utf8");
    const rule = (pop: string) => css.split("\n").find((l) => l.includes(`data-sh-pop="${pop}"`))!.replace(/[,\s{]+$/, "").trim();
    for (const language of ["en", "es"] as const) {
      const mention = selectAll(frame("P-11", language), rule("P-11"));
      expect(mention.map((e) => [e.nodeName, attr(e, "aria-label")]), language).toEqual([["button", "Mention a teammate"]]);
      const team = selectAll(frame("P-12", language), rule("P-12"));
      expect(team.map((e) => [e.nodeName, attr(e, "aria-label")]), language).toEqual([["div", "Whose tasks"]]);
    }
    // The three formatting buttons and the job button beside the mention button stay drawn.
    const bar = selectAll(frame("P-11", "en"), '[data-sh-pop="P-11"] .rt-edbar > button').map((e) => attr(e, "aria-label"));
    expect(bar).toEqual(["Bold", "Italic", "Checklist", "Mention a teammate", "Link a job"]);
  });

  it("the rail's note and task titles are marked as the person's own text (the words walk leaves them as typed)", () => {
    const titles = (id: string) => selectAll(frame(id, "es"), RAIL_USER_TEXT).map((e) => e.childNodes.map((c) => (c as unknown as { value?: string }).value ?? (c.childNodes?.[0] as unknown as { value?: string })?.value).join(""));
    expect(titles("P-11")).toEqual(["Note a", "Note b"]);
    expect(titles("P-12")).toEqual(["Task t"]);
  });

  it("the Tools page's undrawn parts are found by place, never by label: Español rewrites labels", () => {
    expect(TOOLS_UNDRAWN.join(" ")).not.toMatch(/aria-label|\[/);
    const notes = parseHtml(renderToStaticMarkup(createElement("div", null, Page({ shPageOk: true, pgIsNotes: true, pgReady: true, pgHasNote: true }))));
    const hidden = TOOLS_UNDRAWN.flatMap((sel) => selectAll(notes, sel));
    expect(hidden.map((e) => attr(e, "aria-label") ?? attr(e, "class"))).toEqual(["Bold", "Italic", "Strikethrough", "pg-bsep", "Heading", "Mention a teammate"]);
    expect(selectAll(notes, ".pg-bar > button").map((e) => attr(e, "aria-label"))).toEqual(["Bold", "Italic", "Strikethrough", "Heading", "Link a job", "Mention a teammate"]);
    const tasks = parseHtml(renderToStaticMarkup(createElement("div", null, Page({ shPageOk: true, pgIsTasks: true, pgReady: true, pgIsList: true, pgOwner: true }))));
    expect(TOOLS_UNDRAWN.flatMap((sel) => selectAll(tasks, sel)).map((e) => attr(e, "aria-label"))).toEqual(["Whose tasks"]);
    expect(selectAll(tasks, ".rt-seg").map((e) => attr(e, "aria-label"))).toEqual(["Whose tasks", "Layout"]); // the Layout switch stays
  });

  it("the sample build never reads these files: its frame is the design's own logic", () => {
    for (const f of ["../../app/sample/office.tsx"]) {
      const src = readFileSync(new URL(f, import.meta.url), "utf8");
      expect(src).not.toMatch(/shell\/rail|popups\/rail|popups\/live/);
    }
  });
});
