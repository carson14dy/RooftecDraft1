// The rail's Notes (P-11) and Tasks (P-12) mini popups, from the member's own notes and tasks (A21). Pure: the rows come from
// the one Tools client's answer (app/pages/tools/client.ts, read by ../rail.ts), the calls are injected. The keys and row
// shapes are the shell template's own (app/ui/legacy/_shell.logic.ts "P-11 Notes", "P-12 Tasks"). Plain text only; the server's
// `today` and each task's `group` decide the headings; a task with no day is under "Coming up", never "Today"; one person, so
// the "Team" view has no rows. No sample row is ever drawn: an empty list is an empty list.
import { newKey } from "../../lib/api";
import type { Viewer } from "../../lib/viewer";
import type { Bag } from "../../ui/runtime";
import type { ToolsLoad } from "../../pages/tools/client";
import { dueText, groupKey, jobChip, whenText, type TaskRecord } from "../../pages/tools/values";

export type RailState = ToolsLoad;
/** Nothing read yet: the popups show their empty state. */
export const NO_RAIL: RailState = { state: "loading", notes: [], tasks: [], today: "", defaultListId: null, lists: [], jobs: [] };

/** What the rail says when a task cannot be added offline (the Tools page's own words). */
export const OFFLINE_ADD = "Adding a task needs a connection. Nothing was saved.";
/** What the rail says when a read failed: with the last good rows kept, and with none to keep. */
export const UNREAD_STALE = "Your notes and tasks could not be refreshed. What is shown may be out of date.";
export const UNREAD_NONE = "Your notes and tasks could not be read. Check the connection and try again.";

export interface RailActions {
  /** Saves the typed text as a note; the layout clears the draft when it is saved. */
  saveNote(text: string): void;
  addTask(text: string): void;
  toggleTask(t: TaskRecord, done: boolean): void;
  /** Says something in the shell's toast (an offline Enter in the task box). */
  say(text: string): void;
}
export const NO_RAIL_ACTIONS: RailActions = { saveNote: () => undefined, addTask: () => undefined, toggleTask: () => undefined, say: () => undefined };

/** The one person and company whose rows the rail holds: another person (or View as another) never sees these rows. */
export const railWho = (w: { userId: string; companyId: string }) => w.companyId + ":" + w.userId;

/** The rows the popups hold, with the person they were read for. */
export interface RailHeld {
  who: string;
  state: RailState;
}
export const NO_HELD: RailHeld = { who: "", state: NO_RAIL };

/**
 * What the popups hold after a read for `who`. A read that fails is never drawn as an empty list ("unknown is not zero"): the last
 * good rows for the same person stay, and `unread` says what to tell them. Rows read for another person are dropped.
 */
export function afterRead(held: RailHeld, who: string, d: RailState): { held: RailHeld; unread: "none" | "stale" | "empty" } {
  if (d.state === "ready") return { held: { who, state: d }, unread: "none" };
  if (held.who === who && held.state.state === "ready") return { held, unread: "stale" };
  return { held: { who, state: { ...NO_RAIL, state: "unavailable" } }, unread: "empty" };
}

/**
 * One idempotency key per draft (invariant 4): a press that gets no answer and is pressed again sends the same key, so the one
 * note or task is never made twice. A change to the draft (`sig`) starts a new key; so does a saved draft (`done`).
 */
export function heldKeys(make: () => string = newKey) {
  let held: { sig: string; key: string } | null = null;
  return {
    keyFor(sig: string): string {
      if (!held || held.sig !== sig) held = { sig, key: make() };
      return held.key;
    },
    done(): void {
      held = null;
    },
  };
}

/** The rail's user text: a note's or task's title. The words walk (app/shell/words.ts) leaves what has this attribute as typed. */
export const RAIL_USER_TEXT = '[data-sh-pop="P-11"] .rt-list .rt-tx > b, [data-sh-pop="P-12"] .rt-list .rt-tx > b';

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
    if (!text) return;
    if (i.offline) return i.act.say(OFFLINE_ADD);
    i.act.addTask(text);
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
