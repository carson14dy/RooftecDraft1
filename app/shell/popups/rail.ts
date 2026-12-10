// The rail's Notes (P-11) and Tasks (P-12) mini popups, from the member's own notes and tasks (A21). Pure: the rows come from
// the one Tools client's answer (app/pages/tools/client.ts, read by ../rail.ts), the calls are injected. The keys and row
// shapes are the shell template's own (app/ui/legacy/_shell.logic.ts "P-11 Notes", "P-12 Tasks"). Plain text only; the server's
// `today` and each task's `group` decide the headings; a task with no day is under "Coming up", never "Today"; one person, so
// the "Team" view has no rows. No sample row is ever drawn: an empty list is an empty list.
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { ToolsLoad } from "../../pages/tools/client";
import { dueText, groupKey, jobChip, whenText, type TaskRecord } from "../../pages/tools/values";

export type RailState = ToolsLoad;
/** Nothing read yet: the popups show their empty state. */
export const NO_RAIL: RailState = { state: "loading", notes: [], tasks: [], today: "", defaultListId: null, lists: [], jobs: [] };

export interface RailActions {
  /** Saves the typed text as a note; the layout clears the draft when it is saved. */
  saveNote(text: string): void;
  addTask(text: string): void;
  toggleTask(t: TaskRecord, done: boolean): void;
}
export const NO_RAIL_ACTIONS: RailActions = { saveNote: () => undefined, addTask: () => undefined, toggleTask: () => undefined };

const AVATAR = "background:#E7EEF7;color:#1F3A5F";
const ZONE = "America/Chicago";
const RECENT = 3;
const GROUPS = [
  { key: "overdue", name: "Overdue", style: "color:var(--alert-ink)" },
  { key: "today", name: "Today", style: "" },
  { key: "later", name: "Coming up", style: "" },
  { key: "done", name: "Done", style: "" },
] as const;

export interface RailInput {
  viewer: Viewer;
  state: RailState;
  act: RailActions;
  offline: boolean;
  /** What is typed in each box (kept by the layout). */
  note: string;
  task: string;
  taskView: "mine" | "team";
  onNote: (text: string) => void;
  onTask: (text: string) => void;
}

/** The note's heading in the list: its title, or "Untitled note". */
export const noteTitle = (t: string) => t.trim() || "Untitled note";

/** The keys P-11 and P-12 read, from the member's own records. */
export function railValues(i: RailInput): Bag {
  const { viewer, state: d } = i;
  const ready = d.state === "ready";
  const notes = ready ? d.notes : [];
  const meta = (n: (typeof notes)[number]) => viewer.name + " · " + whenText(n.updatedAt, d.today, ZONE) + (n.jobNumber ? " · " + n.jobNumber : "");
  const href = (id: string) => "/tools/notes?note=" + encodeURIComponent(id);
  // The first saved list's tasks, as the Tasks page shows them; no list read: all of them.
  const listId = d.defaultListId;
  const mine = ready ? (listId && d.lists.length ? d.tasks.filter((t) => t.listId === listId) : [...d.tasks]) : [];
  const vis = i.taskView === "team" ? [] : mine;
  const mk = (t: TaskRecord) => {
    const chip = t.jobNumber ? jobChip(t.jobNumber, d.jobs) : null;
    return {
      title: t.title,
      job: chip?.label ?? "",
      c: chip?.color ?? "#8A97A6",
      due: dueText(t.due, d.today),
      who: viewer.name,
      init: viewer.initials,
      avs: AVATAR,
      done: t.done ? "true" : "false",
      cls: t.done ? " is-done" : "",
      aria: (t.done ? "Done: " : "Mark done: ") + t.title,
      toggle: () => i.act.toggleTask(t, !t.done),
    };
  };
  const save = () => {
    const text = i.note.trim();
    if (text && !i.offline) i.act.saveNote(text);
  };
  const add = () => {
    const text = i.task.trim();
    if (text && !i.offline) i.act.addTask(text);
  };
  return {
    shNoteDraft: i.note,
    shNoteEmpty: i.offline || !i.note.trim(),
    shNoteInput: (e: { target: { value: string } }) => i.onNote(e.target.value),
    shNoteSave: save,
    shNoteKey: (e: { key: string; metaKey?: boolean; ctrlKey?: boolean; preventDefault: () => void }) => {
      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        save();
      }
    },
    shNotesPinned: notes.filter((n) => n.pinned).map((n) => ({ title: noteTitle(n.title), meta: meta(n), href: href(n.id) })),
    shNotesRecent: notes.filter((n) => !n.pinned).slice(0, RECENT).map((n) => ({ title: noteTitle(n.title), meta: meta(n), init: viewer.initials, avs: AVATAR, href: href(n.id) })),
    shTaskDraft: i.task,
    shTaskNo: i.offline || !i.task.trim(),
    shTaskInput: (e: { target: { value: string } }) => i.onTask(e.target.value),
    shTaskAdd: add,
    shTaskKey: (e: { key: string; preventDefault: () => void }) => {
      if (e.key === "Enter") {
        e.preventDefault();
        add();
      }
    },
    shTaskGroups: GROUPS.map((g) => {
      const its = vis.filter((t) => (g.key === "done" ? t.group === "done" : t.group !== "done" && groupKey(t.group) === g.key)).map(mk);
      return { name: g.name, style: g.style, any: its.length > 0, n: its.length + (g.key === "done" ? " done" : " open"), items: its };
    }),
  };
}
